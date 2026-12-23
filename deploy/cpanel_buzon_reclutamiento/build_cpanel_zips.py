"""Genera los paquetes ZIP de cPanel para nfamexico.com (con Buzon 24/7) y bosmexico.com."""

from __future__ import annotations

import pathlib
import secrets
import zipfile


def main() -> None:
    root = pathlib.Path(__file__).resolve().parents[2]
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
        "return [\n"
        "    'erp_public_base' => 'https://empleos.nfamexico.com',\n"
        f"    'buzon_secret' => '{secret}',\n"
        "    'notify_email' => 'rh@nfamexico.com',\n"
        "    'erp_timeout_seconds' => 4,\n"
        "];\n"
    )

    dl = pathlib.Path.home() / "Downloads"
    buzon_src = root / "deploy" / "cpanel_buzon_reclutamiento"
    pub = root / "frontend" / "public"

    def prep_html(src_html: str) -> str:
        return (
            src_html.replace("/reclutamiento?", "https://nfamexico.com/reclutamiento/?")
            .replace('"/reclutamiento"', '"https://nfamexico.com/reclutamiento/"')
        )

    # 1. NFA ZIP (landing + /reclutamiento/ buzon 24/7)
    nfa_zip = dl / "nfamexico_com_cpanel.zip"
    with zipfile.ZipFile(nfa_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "index.html",
            prep_html((pub / "landing" / "nfa" / "index.html").read_text(encoding="utf-8")),
        )
        zf.write(pub / "brand" / "logo-nfa.png", "brand/logo-nfa.png")
        for img in [
            "invernaderos-rancho.jpg",
            "cultivo-frambuesa.jpg",
            "cultivo-fresa.jpg",
            "cert-primusgfs.jpg",
            "cert-senasica.png",
        ]:
            zf.write(pub / "landing" / img, f"landing/{img}")
        zf.write(buzon_src / "index.html", "reclutamiento/index.html")
        zf.write(buzon_src / "api.php", "reclutamiento/api.php")
        zf.write(buzon_src / "vacantes_default.json", "reclutamiento/vacantes_default.json")
        zf.write(buzon_src / "storage" / ".htaccess", "reclutamiento/storage/.htaccess")
        zf.writestr("reclutamiento/config.php", config_php)

    # 2. BIO ZIP (landing apuntando al portal 24/7 de nfamexico.com/reclutamiento/)
    bio_zip = dl / "bosmexico_com_cpanel.zip"
    with zipfile.ZipFile(bio_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "index.html",
            prep_html((pub / "landing" / "bio" / "index.html").read_text(encoding="utf-8")),
        )
        zf.write(pub / "brand" / "logo-bio.png", "brand/logo-bio.png")
        for img in [
            "invernaderos-rancho.jpg",
            "cultivo-arandano.jpg",
            "cert-primusgfs.jpg",
            "cert-senasica.png",
        ]:
            zf.write(pub / "landing" / img, f"landing/{img}")

    print(f"ZIPS_OK nfa={nfa_zip.stat().st_size} bio={bio_zip.stat().st_size}")


if __name__ == "__main__":
    main()
