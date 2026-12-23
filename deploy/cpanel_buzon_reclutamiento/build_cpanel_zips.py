"""Genera paquetes ZIP versionados de cPanel para nfamexico.com (con Buzon 24/7) y bosmexico.com."""

from __future__ import annotations

import json
import pathlib
import secrets
import zipfile


def main() -> None:
    root = pathlib.Path(__file__).resolve().parents[2]
    ver_meta = json.loads((root / "VERSION.json").read_text(encoding="utf-8"))
    web_ver = ver_meta["web_version"]  # ej. v2.1
    erp_ver = ver_meta["erp_version"]  # ej. 2.1.0
    date_tag = ver_meta["release_date"].replace("-", "")  # ej. 20261223
    suffix = f"{web_ver}_{date_tag}"

    env_path = root / ".env"
    env_text = env_path.read_text(encoding="utf-8") if env_path.exists() else ""
    lines = [line for line in env_text.splitlines() if line.strip()]
    env_map: dict[str, str] = {}
    for line in lines:
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            env_map[k.strip()] = v.strip()

    secret = env_map.get("RH_BUZON_SECRET") or secrets.token_urlsafe(32)
    buzon_url = "https://nfamexico.com/reclutamiento/api.php"

    changed = False
    if "RH_BUZON_URL" not in env_map:
        lines.append(f"RH_BUZON_URL={buzon_url}")
        changed = True
    if "RH_BUZON_SECRET" not in env_map:
        lines.append(f"RH_BUZON_SECRET={secret}")
        changed = True
    if changed:
        env_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    config_php = (
        "<?php\n"
        f"// Generado automaticamente para version {web_ver} (ERP {erp_ver})\n"
        "return [\n"
        "    'erp_public_base' => 'https://empleos.nfamexico.com',\n"
        f"    'buzon_secret' => '{secret}',\n"
        "    'notify_email' => 'rh@nfamexico.com',\n"
        "    'erp_timeout_seconds' => 4,\n"
        "];\n"
    )

    version_txt = (
        f"AGRO-ERP Berries Web Package\n"
        f"web_version: {web_ver}\n"
        f"erp_version: {erp_ver}\n"
        f"release_date: {ver_meta['release_date']}\n"
    )

    dl = pathlib.Path.home() / "Downloads"
    buzon_src = root / "deploy" / "cpanel_buzon_reclutamiento"
    pub = root / "frontend" / "public"

    # Eliminar ZIPs viejos sin version o v2.1 con permisos 0600 para evitar confusiones
    for legacy in [
        "nfamexico_com_cpanel.zip",
        "bosmexico_com_cpanel.zip",
        "nfamexico_com_cpanel_v2.1_20261223.zip",
        "bosmexico_com_cpanel_v2.1_20261223.zip",
    ]:
        p = dl / legacy
        if p.exists():
            p.unlink()

    def write_text_644(zf: zipfile.ZipFile, arcname: str, content: str) -> None:
        zi = zipfile.ZipInfo(arcname)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o100644 << 16  # rw-r--r-- para LiteSpeed / Apache en cPanel
        zf.writestr(zi, content.encode("utf-8"))

    def write_file_644(zf: zipfile.ZipFile, src: pathlib.Path, arcname: str) -> None:
        zi = zipfile.ZipInfo(arcname)
        zi.compress_type = zipfile.ZIP_DEFLATED
        zi.external_attr = 0o100644 << 16
        zf.writestr(zi, src.read_bytes())

    def prep_html(src_html: str) -> str:
        return (
            src_html.replace("/reclutamiento?", "https://nfamexico.com/reclutamiento/?")
            .replace('"/reclutamiento"', '"https://nfamexico.com/reclutamiento/"')
        )

    # 1. NFA ZIP versionado (landing + /reclutamiento/ buzon 24/7)
    nfa_zip = dl / f"nfamexico_com_cpanel_{suffix}.zip"
    with zipfile.ZipFile(nfa_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        write_text_644(zf, "VERSION.txt", version_txt)
        write_text_644(
            zf,
            "index.html",
            prep_html((pub / "landing" / "nfa" / "index.html").read_text(encoding="utf-8")),
        )
        write_file_644(zf, pub / "brand" / "logo-nfa.png", "brand/logo-nfa.png")
        for img in [
            "invernaderos-rancho.jpg",
            "cultivo-frambuesa.jpg",
            "cultivo-fresa.jpg",
            "cert-primusgfs.jpg",
            "cert-senasica.png",
        ]:
            write_file_644(zf, pub / "landing" / img, f"landing/{img}")
        write_file_644(zf, buzon_src / "index.html", "reclutamiento/index.html")
        write_file_644(zf, buzon_src / "api.php", "reclutamiento/api.php")
        write_file_644(zf, buzon_src / "vacantes_default.json", "reclutamiento/vacantes_default.json")
        write_file_644(zf, buzon_src / "storage" / ".htaccess", "reclutamiento/storage/.htaccess")
        write_text_644(zf, "reclutamiento/config.php", config_php)

    # 2. BIO ZIP versionado (landing apuntando al portal 24/7)
    bio_zip = dl / f"bosmexico_com_cpanel_{suffix}.zip"
    with zipfile.ZipFile(bio_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        write_text_644(zf, "VERSION.txt", version_txt)
        write_text_644(
            zf,
            "index.html",
            prep_html((pub / "landing" / "bio" / "index.html").read_text(encoding="utf-8")),
        )
        write_file_644(zf, pub / "brand" / "logo-bio.png", "brand/logo-bio.png")
        for img in [
            "invernaderos-rancho.jpg",
            "cultivo-arandano.jpg",
            "cert-primusgfs.jpg",
            "cert-senasica.png",
        ]:
            write_file_644(zf, pub / "landing" / img, f"landing/{img}")

    print(f"VERSIONED_ZIPS_OK {nfa_zip.name} ({nfa_zip.stat().st_size} B) | {bio_zip.name} ({bio_zip.stat().st_size} B)")


if __name__ == "__main__":
    main()
