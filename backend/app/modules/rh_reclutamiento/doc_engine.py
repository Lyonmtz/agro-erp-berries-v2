"""
Motor documental para plantillas RH editables/versionadas (renderizado de marcadores,
exportacion DOCX/PDF sin dependencias externas fragiles, sanitizacion de canal_origen
y rate-limit en memoria para endpoints publicos).
"""

from collections import defaultdict, deque
import hashlib
import io
import re
import time
from typing import Any, Dict, List
from xml.sax.saxutils import escape as xml_escape
import zipfile

SUPPORTED_MARKERS: List[str] = [
    "empresa_razon_social",
    "empresa_rfc",
    "nombre_completo",
    "curp",
    "rfc",
    "nss",
    "domicilio",
    "puesto",
    "area",
    "modulo_asignado",
    "esquema_pago",
    "salario_o_tarifa",
    "fecha_inicio",
    "fecha_fin",
    "equipo_entregado",
    "folio_solicitud",
]

_MARKER_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")
_CANAL_SAFE_RE = re.compile(r"[^A-Z0-9_-]+")

# Rate limiter ligero en memoria para endpoints publicos (30 req / 60s por IP)
_PUBLIC_BUCKETS: Dict[str, deque] = defaultdict(deque)


def check_public_rate_limit(client_key: str, max_requests: int = 30, window_seconds: int = 60) -> bool:
    now = time.monotonic()
    q = _PUBLIC_BUCKETS[client_key]
    while q and (now - q[0]) > window_seconds:
        q.popleft()
    if len(q) >= max_requests:
        return False
    q.append(now)
    return True


def sanitize_canal_origen(raw: str | None) -> str:
    if not raw or not raw.strip():
        return "DIRECTO"
    normalized = _CANAL_SAFE_RE.sub("_", raw.strip().upper()).strip("_")
    return (normalized[:50] or "DIRECTO")


def extract_markers(template_text: str) -> List[str]:
    found = sorted(set(_MARKER_RE.findall(template_text or "")))
    return found


def render_template_text(template_text: str, variables: Dict[str, Any]) -> str:
    def _replace(match: re.Match) -> str:
        key = match.group(1)
        val = variables.get(key)
        if val is None or str(val).strip() == "":
            return f"[{key.upper()}_PENDIENTE]"
        return str(val)

    return _MARKER_RE.sub(_replace, template_text)


def compute_snapshot_sha256(rendered_text: str) -> str:
    return hashlib.sha256(rendered_text.encode("utf-8")).hexdigest()


def build_docx_bytes(title: str, rendered_text: str) -> bytes:
    """Construye un archivo .docx (Office Open XML) valido y descargable en memoria."""
    paragraphs_xml = [
        f'<w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">{xml_escape(title)}</w:t></w:r></w:p>'
    ]
    for line in rendered_text.splitlines():
        safe = xml_escape(line)
        paragraphs_xml.append(
            f'<w:p><w:r><w:t xml:space="preserve">{safe}</w:t></w:r></w:p>'
        )

    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        + "".join(paragraphs_xml)
        + "<w:sectPr/></w:body></w:document>"
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        "</Relationships>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml.encode("utf-8"))
        zf.writestr("_rels/.rels", rels_xml.encode("utf-8"))
        zf.writestr("word/document.xml", document_xml.encode("utf-8"))
    return buf.getvalue()


def _pdf_escape(text: str) -> str:
    # Latin-1 compatible para Helvetica estandar PDF 1.4
    latin = text.encode("latin-1", errors="replace").decode("latin-1")
    return latin.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf_bytes(title: str, rendered_text: str) -> bytes:
    """Construye un archivo PDF 1.4 valido y legible en memoria sin dependencias nativas."""
    lines = [title, "=" * min(len(title), 78), ""]
    for raw in rendered_text.splitlines():
        if not raw:
            lines.append("")
            continue
        while len(raw) > 88:
            lines.append(raw[:88])
            raw = raw[88:]
        lines.append(raw)

    # Paginar a 50 lineas por hoja carta
    pages_lines = [lines[i : i + 50] for i in range(0, max(1, len(lines)), 50)]

    objects: List[bytes] = []
    # Obj 1: Catalog, Obj 2: Pages, Obj 3: Font
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    page_obj_ids = [4 + idx * 2 for idx in range(len(pages_lines))]
    kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects.append(f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_obj_ids)} >>".encode("ascii"))
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")

    for idx, plines in enumerate(pages_lines):
        content_obj_id = 5 + idx * 2
        stream_cmds = ["BT", "/F1 10 Tf", "45 750 Td", "14 TL"]
        for ln in plines:
            stream_cmds.append(f"({_pdf_escape(ln)}) Tj T*")
        stream_cmds.append("ET")
        stream_bytes = "\n".join(stream_cmds).encode("latin-1", errors="replace")

        page_dict = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_obj_id} 0 R >>"
        ).encode("ascii")
        content_obj = (
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )
        objects.append(page_dict)
        objects.append(content_obj)

    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj_num, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{obj_num} 0 obj\n".encode("ascii"))
        out.write(body)
        out.write(b"\nendobj\n")

    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("ascii"))
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return out.getvalue()
