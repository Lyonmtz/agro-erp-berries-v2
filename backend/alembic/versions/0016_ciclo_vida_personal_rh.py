"""Ciclo de vida completo de personal RH: onboarding, movimientos, incidencias/actas y baja formal.

Revision ID: 0016_ciclo_vida_personal_rh
Revises: 0015_config_maestra_erp
Create Date: 2026-11-22
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0016_ciclo_vida_personal_rh"
down_revision: Union[str, None] = "0015_config_maestra_erp"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS personal_onboarding_checklist (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        etapa_codigo VARCHAR(40) NOT NULL CHECK (
            etapa_codigo IN (
                'CONTRATO_FIRMADO',
                'ALTA_IMSS_O_CIRCUITO',
                'ENTREGA_EPP_Y_GAFETE_QR',
                'INDUCCION_PRIMUSGFS',
                'REGLAMENTO_INTERIOR',
                'CUENTA_BANCARIA_O_PAGO',
                'ASIGNACION_MODULO_CUADRILLA',
                'BENEFICIARIOS_ART501'
            )
        ),
        completado BOOLEAN NOT NULL DEFAULT FALSE,
        fecha_completado TIMESTAMPTZ,
        observaciones TEXT,
        actualizado_por_usuario_id UUID REFERENCES usuarios(id),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (relacion_laboral_id, etapa_codigo)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_onboarding_rel ON personal_onboarding_checklist(relacion_laboral_id)",
    """
    CREATE TABLE IF NOT EXISTS personal_movimientos (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        tipo_movimiento VARCHAR(35) NOT NULL CHECK (
            tipo_movimiento IN (
                'ALTA_INICIAL',
                'CAMBIO_PUESTO',
                'PROMOCION',
                'TRANSFERENCIA_MODULO',
                'CAMBIO_CIRCUITO',
                'RENOVACION_CONTRATO',
                'REINGRESO_TEMPORADA'
            )
        ),
        fecha_efectiva DATE NOT NULL DEFAULT CURRENT_DATE,
        valor_anterior VARCHAR(180),
        valor_nuevo VARCHAR(180) NOT NULL,
        puesto_nuevo_id INT REFERENCES puestos(id),
        motivo TEXT NOT NULL,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_movimientos_rel ON personal_movimientos(relacion_laboral_id, fecha_efectiva DESC)",
    """
    CREATE TABLE IF NOT EXISTS personal_incidencias_actas (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        tipo_evento VARCHAR(35) NOT NULL CHECK (
            tipo_evento IN (
                'VACACIONES',
                'INCAPACIDAD_IMSS',
                'PERMISO_CON_GOCE',
                'PERMISO_SIN_GOCE',
                'FALTA_INJUSTIFICADA',
                'AMONESTACION_VERBAL',
                'ACTA_ADMINISTRATIVA',
                'SUSPENSION_DISCIPLINARIA'
            )
        ),
        fecha_inicio DATE NOT NULL DEFAULT CURRENT_DATE,
        fecha_fin DATE,
        dias_afectados NUMERIC(6,2) NOT NULL DEFAULT 1,
        folio_referencia VARCHAR(60),
        articulo_lft_o_reglamento VARCHAR(120),
        motivo_detalle TEXT NOT NULL,
        testigos TEXT,
        estatus VARCHAR(20) NOT NULL DEFAULT 'REGISTRADA' CHECK (
            estatus IN ('REGISTRADA', 'APROBADA', 'APLICADA', 'CANCELADA')
        ),
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_incidencias_rel ON personal_incidencias_actas(relacion_laboral_id, fecha_inicio DESC)",
    """
    CREATE TABLE IF NOT EXISTS personal_procesos_baja (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        causa_baja VARCHAR(35) NOT NULL CHECK (
            causa_baja IN (
                'RENUNCIA_VOLUNTARIA',
                'TERMINO_TEMPORADA',
                'DESPIDO_JUSTIFICADO',
                'DESPIDO_INJUSTIFICADO',
                'ABANDONO_EMPLEO',
                'MUTUO_ACUERDO'
            )
        ),
        fecha_baja_efectiva DATE NOT NULL DEFAULT CURRENT_DATE,
        estatus_proceso VARCHAR(20) NOT NULL DEFAULT 'EN_PROCESO' CHECK (
            estatus_proceso IN ('EN_PROCESO', 'LIBERADA', 'CERRADA', 'CANCELADA')
        ),
        entrega_herramienta_epp BOOLEAN NOT NULL DEFAULT FALSE,
        entrega_gafete_qr BOOLEAN NOT NULL DEFAULT FALSE,
        no_adeudo_almacen_villas BOOLEAN NOT NULL DEFAULT FALSE,
        baja_imss_o_cierre_circuito BOOLEAN NOT NULL DEFAULT FALSE,
        entrevista_salida_realizada BOOLEAN NOT NULL DEFAULT FALSE,
        firma_carta_renuncia_o_convenio BOOLEAN NOT NULL DEFAULT FALSE,
        monto_finiquito_mxn NUMERIC(12,2),
        motivo_salida_entrevista TEXT,
        observaciones TEXT,
        ejecutado_por_usuario_id UUID REFERENCES usuarios(id),
        cerrado_en TIMESTAMPTZ,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (relacion_laboral_id)
    )
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS personal_procesos_baja")
    op.execute("DROP TABLE IF EXISTS personal_incidencias_actas")
    op.execute("DROP TABLE IF EXISTS personal_movimientos")
    op.execute("DROP TABLE IF EXISTS personal_onboarding_checklist")
