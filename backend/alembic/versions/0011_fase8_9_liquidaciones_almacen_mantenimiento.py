"""Fase 8 (Liquidaciones Reales Multi-Comercializador) + Fase 9 (Almacen Agricola, Mantenimiento LOTO y Bitacora 3.5t).

Revision ID: 0011_fase8_9_liquidaciones_almacen_mantenimiento
Revises: 0010_fase6_7_empaque_agronomia
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0011_fase8_9_liq_almacen_mant"
down_revision: Union[str, None] = "0010_fase6_7_empaque_agronomia"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    "CREATE SEQUENCE IF NOT EXISTS seq_liquidacion_comercial_folio START 1001",
    "CREATE SEQUENCE IF NOT EXISTS seq_orden_trabajo_mant_folio START 1001",
    """
    CREATE TABLE IF NOT EXISTS liquidaciones_comerciales (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        folio_liquidacion VARCHAR(25) UNIQUE NOT NULL,
        empresa_id INT NOT NULL REFERENCES empresas(id),
        contrato_id UUID NOT NULL REFERENCES contratos_comerciales_config(id),
        embarque_id UUID REFERENCES embarques_logistica(id),
        temporada VARCHAR(30) NOT NULL DEFAULT '2026-2027',
        semana_numero INT NOT NULL CHECK (semana_numero BETWEEN 1 AND 53),
        fecha_inicio_semana DATE NOT NULL,
        fecha_fin_semana DATE NOT NULL,
        fecha_deposito_esperada DATE,
        cajas_embarcadas INT NOT NULL DEFAULT 0 CHECK (cajas_embarcadas >= 0),
        cajas_liquidadas INT NOT NULL CHECK (cajas_liquidadas >= 0),
        diferencia_cajas INT NOT NULL DEFAULT 0,
        precio_unitario_liquidado NUMERIC(12,4) NOT NULL CHECK (precio_unitario_liquidado >= 0),
        moneda VARCHAR(10) NOT NULL DEFAULT 'USD',
        ingreso_bruto NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        retencion_planta_nueva NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        deduccion_preenfrio NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        retencion_material_consignado NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        otras_deducciones NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        monto_neto_deposito NUMERIC(14,2) NOT NULL DEFAULT 0.00,
        estatus VARCHAR(25) NOT NULL DEFAULT 'CONCILIADA' CHECK (
            estatus IN ('BORRADOR', 'CONCILIADA', 'CON_DISCREPANCIA', 'PAGADA')
        ),
        referencia_deposito VARCHAR(100),
        observaciones TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS ix_liquidaciones_empresa_semana ON liquidaciones_comerciales (empresa_id, temporada, semana_numero DESC)",
    """
    CREATE TABLE IF NOT EXISTS almacen_insumos_stock (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        codigo_insumo VARCHAR(40) UNIQUE NOT NULL,
        empresa_id INT NOT NULL REFERENCES empresas(id),
        nombre VARCHAR(140) NOT NULL,
        categoria VARCHAR(30) NOT NULL CHECK (
            categoria IN ('FERTILIZANTE', 'AGROQUIMICO', 'SUSTRATO', 'REFACCION', 'EMPAQUE')
        ),
        unidad_medida VARCHAR(20) NOT NULL DEFAULT 'KG',
        stock_actual NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (stock_actual >= 0),
        stock_minimo NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (stock_minimo >= 0),
        lote_proveedor VARCHAR(60),
        fecha_caducidad DATE,
        autorizado_primusgfs BOOLEAN NOT NULL DEFAULT TRUE,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS almacen_movimientos (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        insumo_id UUID NOT NULL REFERENCES almacen_insumos_stock(id) ON DELETE CASCADE,
        tipo_movimiento VARCHAR(25) NOT NULL CHECK (
            tipo_movimiento IN ('ENTRADA', 'SALIDA_CAMPO', 'AJUSTE_INVENTARIO')
        ),
        cantidad NUMERIC(12,2) NOT NULL CHECK (cantidad > 0),
        stock_anterior NUMERIC(12,2) NOT NULL,
        stock_nuevo NUMERIC(12,2) NOT NULL CHECK (stock_nuevo >= 0),
        modulo_destino VARCHAR(60),
        referencia VARCHAR(80),
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS mantenimiento_ordenes_trabajo (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        folio_ot VARCHAR(25) UNIQUE NOT NULL,
        empresa_id INT NOT NULL REFERENCES empresas(id),
        area_equipo VARCHAR(30) NOT NULL CHECK (
            area_equipo IN ('BOMBAS_RIEGO', 'INVERNADERO', 'CUARTO_FRIO', 'UNIDAD_TRANSPORTE', 'ELECTRICO_PRIVA')
        ),
        modulo_o_ubicacion VARCHAR(80) NOT NULL,
        tipo_mantenimiento VARCHAR(20) NOT NULL CHECK (tipo_mantenimiento IN ('PREVENTIVO', 'CORRECTIVO')),
        prioridad VARCHAR(15) NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('BAJA', 'MEDIA', 'ALTA', 'CRITICA')),
        descripcion_falla TEXT NOT NULL,
        loto_aplicado BOOLEAN NOT NULL DEFAULT FALSE,
        epp_verificado BOOLEAN NOT NULL DEFAULT FALSE,
        refacciones_usadas TEXT,
        estatus VARCHAR(15) NOT NULL DEFAULT 'ABIERTA' CHECK (estatus IN ('ABIERTA', 'EN_PROCESO', 'CERRADA')),
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        fecha_cierre TIMESTAMPTZ
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS transporte_bitacora_previaje (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        empresa_id INT NOT NULL REFERENCES empresas(id),
        fecha_viaje DATE NOT NULL DEFAULT CURRENT_DATE,
        placas_unidad VARCHAR(30) NOT NULL,
        chofer_nombre VARCHAR(120) NOT NULL,
        licencia_vigente BOOLEAN NOT NULL,
        luces_frenos_llantas_ok BOOLEAN NOT NULL,
        limpieza_inocuidad_ok BOOLEAN NOT NULL,
        temp_caja_fria_c NUMERIC(5,2),
        kilometraje_salida INT NOT NULL CHECK (kilometraje_salida >= 0),
        destino VARCHAR(160) NOT NULL,
        apto_para_salir BOOLEAN NOT NULL,
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    INSERT INTO permisos (codigo, modulo, descripcion) VALUES
        ('liquidaciones.leer',             'liquidaciones_comerciales', 'Consultar liquidaciones semanales multi-comercializador y exportar CSV'),
        ('liquidaciones.escribir',         'liquidaciones_comerciales', 'Registrar y conciliar liquidaciones comerciales contra embarques'),
        ('almacen_mantenimiento.leer',     'almacen_mantenimiento',     'Consultar inventario agricola, ordenes de trabajo y bitacora pre-viaje 3.5t'),
        ('almacen_mantenimiento.escribir', 'almacen_mantenimiento',     'Registrar entradas/salidas de almacen, OTs de mantenimiento y pre-viaje')
    ON CONFLICT (codigo) DO UPDATE SET
        modulo = EXCLUDED.modulo,
        descripcion = EXCLUDED.descripcion
    """,
    """
    INSERT INTO roles_permisos (rol_id, permiso_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permisos p ON (
        (r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA', 'GERENTE_OPERACIONES', 'CONTABILIDAD') AND p.codigo IN (
            'liquidaciones.leer', 'liquidaciones.escribir', 'almacen_mantenimiento.leer', 'almacen_mantenimiento.escribir'
        ))
        OR (r.codigo IN ('SUPERVISOR_CAMPO', 'TECNICO_INOCUIDAD') AND p.codigo IN (
            'almacen_mantenimiento.leer', 'almacen_mantenimiento.escribir'
        ))
    )
    ON CONFLICT DO NOTHING
    """,
    """
    INSERT INTO almacen_insumos_stock (
        codigo_insumo, empresa_id, nombre, categoria, unidad_medida,
        stock_actual, stock_minimo, lote_proveedor, fecha_caducidad, autorizado_primusgfs
    )
    SELECT v.cod, e.id, v.nom, v.cat, v.um, v.st, v.smin, v.lote, v.cad, TRUE
    FROM (VALUES
        ('NFA', 'FERT-NITRATO-CA',  'Nitrato de Calcio Soluble (Fertirrigación Priva)', 'FERTILIZANTE', 'KG', 1250.00, 300.00, 'LOT-NC-2026A', DATE '2027-06-30'),
        ('NFA', 'AGRO-SPINOSAD-B',  'Spinosad Orgánico / Control Drosophila suzukii',   'AGROQUIMICO',  'LT',   45.00,  15.00, 'LOT-SP-2026B', DATE '2027-03-31'),
        ('BIO', 'FERT-ACIDO-FOSF',  'Ácido Fosfórico 85% (Regulación pH 5.2-5.6)',      'FERTILIZANTE', 'LT',  320.00,  80.00, 'LOT-AF-2026A', DATE '2027-12-31'),
        ('NFA', 'REF-GOTERO-2L',    'Gotero Autocompensado 2 L/h (Línea Riego)',        'REFACCION',    'PZA', 850.00, 200.00, 'LOT-GT-2026',  NULL)
    ) AS v(emp_cl, cod, nom, cat, um, st, smin, lote, cad)
    JOIN empresas e ON e.clave = v.emp_cl
    ON CONFLICT (codigo_insumo) DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS transporte_bitacora_previaje")
    op.execute("DROP TABLE IF EXISTS mantenimiento_ordenes_trabajo")
    op.execute("DROP TABLE IF EXISTS almacen_movimientos")
    op.execute("DROP TABLE IF EXISTS almacen_insumos_stock")
    op.execute("DROP TABLE IF EXISTS liquidaciones_comerciales")
    op.execute("DROP SEQUENCE IF EXISTS seq_orden_trabajo_mant_folio")
    op.execute("DROP SEQUENCE IF EXISTS seq_liquidacion_comercial_folio")
