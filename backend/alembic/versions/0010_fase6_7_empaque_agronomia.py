"""Fase 6 (Empaque, Cuarto Frio, Embarques, Manifiesto y Consignacion) + Fase 7 (Fertirrigacion Priva CE/pH y Sanidad PHI/REI).

Revision ID: 0010_fase6_7_empaque_agronomia
Revises: 0009_fase5_rh_reclutamiento
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0010_fase6_7_empaque_agronomia"
down_revision: Union[str, None] = "0009_fase5_rh_reclutamiento"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    "CREATE SEQUENCE IF NOT EXISTS seq_tarima_empaque_folio START 1001",
    "CREATE SEQUENCE IF NOT EXISTS seq_embarque_logistica_folio START 1001",
    """
    CREATE TABLE IF NOT EXISTS tarimas_empaque (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        folio_tarima VARCHAR(25) UNIQUE NOT NULL,
        empresa_id INT NOT NULL REFERENCES empresas(id),
        cultivo_id INT NOT NULL REFERENCES cultivos(id),
        contrato_id UUID NOT NULL REFERENCES contratos_comerciales_config(id),
        presentacion_id UUID NOT NULL REFERENCES presentaciones_empaque_config(id),
        lote_id INT REFERENCES lotes_produccion(id),
        fecha_cosecha DATE NOT NULL,
        fecha_empaque DATE NOT NULL DEFAULT CURRENT_DATE,
        cajas_totales INT NOT NULL CHECK (cajas_totales > 0),
        peso_neto_kg NUMERIC(12,3) NOT NULL CHECK (peso_neto_kg > 0),
        peso_bruto_con_sobrepeso_kg NUMERIC(12,3) NOT NULL CHECK (peso_bruto_con_sobrepeso_kg >= peso_neto_kg),
        etiqueta_linea_1 VARCHAR(20) NOT NULL,
        etiqueta_linea_2 VARCHAR(20) NOT NULL,
        temp_preenfrio_c NUMERIC(5,2),
        estatus VARCHAR(20) NOT NULL DEFAULT 'ARMADA' CHECK (
            estatus IN ('ARMADA', 'EN_PREENFRIO', 'EMBARCADA', 'RECHAZADA')
        ),
        observaciones TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_tarimas_empaque_empresa_estatus ON tarimas_empaque (empresa_id, estatus, fecha_cosecha DESC)",
    """
    CREATE TABLE IF NOT EXISTS embarques_logistica (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        folio_embarque VARCHAR(25) UNIQUE NOT NULL,
        empresa_id INT NOT NULL REFERENCES empresas(id),
        contrato_id UUID NOT NULL REFERENCES contratos_comerciales_config(id),
        fecha_embarque DATE NOT NULL DEFAULT CURRENT_DATE,
        fecha_recepcion_cooler DATE NOT NULL,
        chofer_nombre VARCHAR(120) NOT NULL,
        placas_unidad VARCHAR(30) NOT NULL,
        unidad_capacidad_ton NUMERIC(6,2) NOT NULL DEFAULT 3.50,
        destino_cooler VARCHAR(180) NOT NULL,
        total_tarimas INT NOT NULL CHECK (total_tarimas > 0),
        total_cajas INT NOT NULL CHECK (total_cajas > 0),
        peso_neto_total_kg NUMERIC(12,3) NOT NULL CHECK (peso_neto_total_kg > 0),
        monto_preenfrio_separado NUMERIC(12,2) NOT NULL DEFAULT 0.00,
        moneda_preenfrio VARCHAR(10) NOT NULL DEFAULT 'MXN',
        retencion_material_consignado NUMERIC(12,2) NOT NULL DEFAULT 0.00,
        moneda_retencion VARCHAR(10) NOT NULL DEFAULT 'MXN',
        estatus VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADO' CHECK (
            estatus IN ('PROGRAMADO', 'EN_TRANSITO', 'RECIBIDO_COOLER', 'LIQUIDADO')
        ),
        sha256_manifiesto VARCHAR(64) NOT NULL,
        observaciones TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_embarques_empresa_fecha ON embarques_logistica (empresa_id, fecha_embarque DESC)",
    """
    CREATE TABLE IF NOT EXISTS embarques_tarimas (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        embarque_id UUID NOT NULL REFERENCES embarques_logistica(id) ON DELETE CASCADE,
        tarima_id UUID NOT NULL UNIQUE REFERENCES tarimas_empaque(id),
        dias_folio_calculados INT NOT NULL CHECK (dias_folio_calculados >= 0),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS kardex_material_consignado (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        empresa_id INT NOT NULL REFERENCES empresas(id),
        contrato_id UUID NOT NULL REFERENCES contratos_comerciales_config(id),
        fecha_movimiento DATE NOT NULL DEFAULT CURRENT_DATE,
        tipo_movimiento VARCHAR(30) NOT NULL CHECK (
            tipo_movimiento IN ('ENTRADA_PROVEEDOR', 'SALIDA_EMBARQUE', 'MERMA_DANO', 'AJUSTE_CONCILIACION')
        ),
        material_tipo VARCHAR(25) NOT NULL CHECK (
            material_tipo IN ('TARIMA_CHEP', 'CARTON', 'CLAMSHELL')
        ),
        cantidad INT NOT NULL CHECK (cantidad <> 0),
        referencia_folio VARCHAR(60),
        observaciones TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_kardex_consignado_contrato ON kardex_material_consignado (contrato_id, material_tipo, fecha_movimiento DESC)",
    """
    CREATE TABLE IF NOT EXISTS bitacora_fertirrigacion (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        empresa_id INT NOT NULL REFERENCES empresas(id),
        cultivo_id INT NOT NULL REFERENCES cultivos(id),
        modulo_codigo VARCHAR(40) NOT NULL,
        fecha_lectura DATE NOT NULL DEFAULT CURRENT_DATE,
        turno VARCHAR(15) NOT NULL DEFAULT 'MANANA' CHECK (turno IN ('MANANA', 'TARDE')),
        ph_entrada NUMERIC(4,2) NOT NULL CHECK (ph_entrada > 0 AND ph_entrada <= 14),
        ce_entrada_ms NUMERIC(5,2) NOT NULL CHECK (ce_entrada_ms >= 0),
        ph_drenaje NUMERIC(4,2) NOT NULL CHECK (ph_drenaje > 0 AND ph_drenaje <= 14),
        ce_drenaje_ms NUMERIC(5,2) NOT NULL CHECK (ce_drenaje_ms >= 0),
        porcentaje_drenaje NUMERIC(5,2) NOT NULL CHECK (porcentaje_drenaje >= 0 AND porcentaje_drenaje <= 100),
        pulsos_riego INT NOT NULL DEFAULT 1 CHECK (pulsos_riego >= 0),
        alerta_ph BOOLEAN NOT NULL DEFAULT FALSE,
        alerta_ce_drenaje BOOLEAN NOT NULL DEFAULT FALSE,
        diagnostico_automatico TEXT NOT NULL,
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_fertirrigacion_empresa_fecha ON bitacora_fertirrigacion (empresa_id, modulo_codigo, fecha_lectura DESC)",
    """
    CREATE TABLE IF NOT EXISTS monitoreo_plagas_sanidad (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        empresa_id INT NOT NULL REFERENCES empresas(id),
        cultivo_id INT NOT NULL REFERENCES cultivos(id),
        lote_id INT REFERENCES lotes_produccion(id),
        modulo_codigo VARCHAR(40) NOT NULL,
        fecha_monitoreo DATE NOT NULL DEFAULT CURRENT_DATE,
        plaga_o_enfermedad VARCHAR(40) NOT NULL CHECK (
            plaga_o_enfermedad IN (
                'DROSOPHILA_SUZUKII', 'ARANA_ROJA', 'TRIPS',
                'BOTRYTIS', 'ROYA', 'PULGON', 'OTRA'
            )
        ),
        incidencia_pct NUMERIC(5,2) NOT NULL CHECK (incidencia_pct >= 0 AND incidencia_pct <= 100),
        severidad VARCHAR(15) NOT NULL CHECK (severidad IN ('BAJA', 'MEDIA', 'ALTA', 'CRITICA')),
        umbral_superado BOOLEAN NOT NULL DEFAULT FALSE,
        accion_recomendada TEXT NOT NULL,
        requiere_bloqueo_phi BOOLEAN NOT NULL DEFAULT FALSE,
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_monitoreo_plagas_empresa_fecha ON monitoreo_plagas_sanidad (empresa_id, modulo_codigo, fecha_monitoreo DESC)",
    """
    INSERT INTO permisos (codigo, modulo, descripcion) VALUES
        ('empaque_embarques.leer',     'empaque_embarques', 'Consultar tarimas, embarques, manifiestos y kardex de material consignado'),
        ('empaque_embarques.escribir', 'empaque_embarques', 'Armar tarimas, generar embarques/manifiestos y registrar kardex consignado'),
        ('agronomia.leer',             'agronomia_sanidad', 'Consultar bitacora de fertirrigacion Priva y monitoreo fitosanitario'),
        ('agronomia.escribir',         'agronomia_sanidad', 'Registrar lecturas CE/pH/drenaje, monitoreo de plagas y bloqueos PHI')
    ON CONFLICT (codigo) DO UPDATE SET
        modulo = EXCLUDED.modulo,
        descripcion = EXCLUDED.descripcion
    """,
    """
    INSERT INTO roles_permisos (rol_id, permiso_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permisos p ON (
        (r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA', 'GERENTE_OPERACIONES') AND p.codigo IN (
            'empaque_embarques.leer', 'empaque_embarques.escribir', 'agronomia.leer', 'agronomia.escribir'
        ))
        OR (r.codigo IN ('SUPERVISOR_CAMPO', 'TECNICO_INOCUIDAD') AND p.codigo IN (
            'empaque_embarques.leer', 'empaque_embarques.escribir', 'agronomia.leer', 'agronomia.escribir'
        ))
        OR (r.codigo IN ('CONTABILIDAD') AND p.codigo IN ('empaque_embarques.leer', 'agronomia.leer'))
    )
    ON CONFLICT DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS monitoreo_plagas_sanidad")
    op.execute("DROP TABLE IF EXISTS bitacora_fertirrigacion")
    op.execute("DROP TABLE IF EXISTS kardex_material_consignado")
    op.execute("DROP TABLE IF EXISTS embarques_tarimas")
    op.execute("DROP TABLE IF EXISTS embarques_logistica")
    op.execute("DROP TABLE IF EXISTS tarimas_empaque")
    op.execute("DROP SEQUENCE IF EXISTS seq_embarque_logistica_folio")
    op.execute("DROP SEQUENCE IF EXISTS seq_tarima_empaque_folio")
