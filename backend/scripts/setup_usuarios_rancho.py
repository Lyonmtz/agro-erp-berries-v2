"""
Crea o actualiza los usuarios operativos reales del rancho con sus roles RBAC y contraseñas iniciales.
Idempotente: si el usuario ya existe, conserva sus datos y solo asegura roles/estatus activo.

Uso:
  docker exec agro_v2_backend python scripts/setup_usuarios_rancho.py
"""

import asyncio
import os
import bcrypt
import asyncpg


USUARIOS_RANCHO = [
    ("grower.campo", "Grower Campo", "Grower2026!", "JEFE_PRODUCCION"),
    ("ydania.jefatura", "Ydania (Jefatura Mano de Obra)", "Ydania2026!", "JEFE_CAMPO"),
    ("sup.modulo1", "Supervisión Campo 1", "SupCampo1!", "SUPERVISOR_CAMPO"),
    ("sup.modulo2", "Supervisión Campo 2", "SupCampo2!", "SUPERVISOR_CAMPO"),
    ("sup.modulo3", "Supervisión Campo 3", "SupCampo3!", "SUPERVISOR_CAMPO"),
    ("empaque.jefe", "Estación Empaque y Pesaje", "Empaque2026!", "JEFE_EMPAQUE"),
    ("oficina.nomina", "Oficina / Prenómina", "Nomina2026!", "NOMINA_OFICINA"),
]


def _hash_pw(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


async def main() -> None:
    pg_url = os.environ["DATABASE_URL"].replace("+asyncpg", "")
    conn = await asyncpg.connect(pg_url)
    try:
        # Obtener rol fallback si el código exacto no existe en la tabla roles
        roles_map = {
            r["codigo"]: r["id"]
            for r in await conn.fetch("SELECT id, codigo FROM roles")
        }
        fallback_role_id = (
            roles_map.get("SUPERVISOR_CAMPO")
            or roles_map.get("OPERADOR_CAMPO")
            or next(iter(roles_map.values()))
        )

        print("=== Configurando usuarios operativos del rancho ===")
        for username, nombre, pwd, rol_cod in USUARIOS_RANCHO:
            existing = await conn.fetchrow("SELECT id::text FROM usuarios WHERE username = $1", username)
            if existing:
                uid = existing["id"]
                await conn.execute("UPDATE usuarios SET activo = TRUE WHERE id = CAST($1 AS uuid)", uid)
                status = "EXISTENTE (activo)"
            else:
                uid = await conn.fetchval(
                    """
                    INSERT INTO usuarios (username, password_hash, nombre_completo, activo)
                    VALUES ($1, $2, $3, TRUE)
                    RETURNING id::text
                    """,
                    username,
                    _hash_pw(pwd),
                    nombre,
                )
                status = f"CREADO (clave inicial: {pwd})"

            rid = roles_map.get(rol_cod, fallback_role_id)
            await conn.execute(
                """
                INSERT INTO usuario_roles (usuario_id, rol_id, empresa_id, activo)
                VALUES (CAST($1 AS uuid), $2, 1, TRUE)
                ON CONFLICT DO NOTHING
                """,
                uid,
                rid,
            )
            await conn.execute(
                """
                INSERT INTO usuario_roles (usuario_id, rol_id, empresa_id, activo)
                VALUES (CAST($1 AS uuid), $2, 2, TRUE)
                ON CONFLICT DO NOTHING
                """,
                uid,
                rid,
            )
            print(f"  - {username:<18} | {nombre:<32} | {status}")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
