"""RH integral 12 puntos: ficha 360 salud/emergencia, uploads, entrevistas+VoBo, capacitaciones, CONASAMI, multicultivo y plantilla autorizada.

Revision ID: 0021_rh_integral_12_puntos
Revises: 0020_grower_v2_sustratos
Create Date: 2026-11-23
"""

from typing import Sequence, Union
from alembic import op

revision: str = "0021_rh_integral_12_puntos"
down_revision: Union[str, None] = "0020_grower_v2_sustratos"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    ALTER TABLE personas
        ADD COLUMN IF NOT EXISTS contacto_emergencia_nombre VARCHAR(140),
        ADD COLUMN IF NOT EXISTS contacto_emergencia_parentesco VARCHAR(60),
        ADD COLUMN IF NOT EXISTS contacto_emergencia_telefono VARCHAR(30),
        ADD COLUMN IF NOT EXISTS tipo_sangre VARCHAR(10),
        ADD COLUMN IF NOT EXISTS alergias TEXT,
        ADD COLUMN IF NOT EXISTS condiciones_medicas TEXT
    """,
    """
    ALTER TABLE relaciones_laborales
        ADD COLUMN IF NOT EXISTS multicultivo_habilitado BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS cultivos_autorizados JSONB NOT NULL DEFAULT '["FRAMB","ARAND","FRESA"]'::jsonb,
        ADD COLUMN IF NOT EXISTS actividades_autorizadas JSONB NOT NULL DEFAULT '["CULTURALES","COSECHA"]'::jsonb,
        ADD COLUMN IF NOT EXISTS aplica_calculo_comidas_destajo BOOLEAN NOT NULL DEFAULT TRUE
    """,
    """
    ALTER TABLE expedientes_trabajadores_docs
        ADD COLUMN IF NOT EXISTS nombre_archivo VARCHAR(200),
        ADD COLUMN IF NOT EXISTS ruta_archivo TEXT,
        ADD COLUMN IF NOT EXISTS mime_type VARCHAR(80),
        ADD COLUMN IF NOT EXISTS tamano_bytes INT,
        ADD COLUMN IF NOT EXISTS subido_en TIMESTAMPTZ
    """,
    """
    ALTER TABLE evaluaciones_candidatos
        ADD COLUMN IF NOT EXISTS respuestas_detalle_json JSONB NOT NULL DEFAULT '{}'::jsonb
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_paquetes_entrevista_puesto (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        area_funcional VARCHAR(30) NOT NULL,
        nombre_paquete VARCHAR(150) NOT NULL,
        requiere_vobo_direccion BOOLEAN NOT NULL DEFAULT FALSE,
        preguntas_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        criterios_aprobacion TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_entrevistas_candidatos (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
        paquete_id INT REFERENCES rh_paquetes_entrevista_puesto(id),
        entrevistador_nombre VARCHAR(140) NOT NULL,
        fecha_entrevista DATE NOT NULL DEFAULT CURRENT_DATE,
        respuestas_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        fortalezas TEXT,
        areas_oportunidad TEXT,
        recomendacion VARCHAR(30) NOT NULL DEFAULT 'RECOMENDADO' CHECK (
            recomendacion IN ('RECOMENDADO', 'RECOMENDADO_CON_RESERVAS', 'NO_RECOMENDADO')
        ),
        vobo_estatus VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE' CHECK (
            vobo_estatus IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')
        ),
        vobo_por_usuario_id UUID REFERENCES usuarios(id),
        vobo_notas TEXT,
        vobo_en TIMESTAMPTZ,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_entrevistas_sol ON rh_entrevistas_candidatos(solicitud_id)",
    """
    CREATE TABLE IF NOT EXISTS rh_capacitaciones_personal (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        relacion_laboral_id UUID NOT NULL REFERENCES relaciones_laborales(id) ON DELETE CASCADE,
        curso_nombre VARCHAR(160) NOT NULL,
        categoria VARCHAR(40) NOT NULL DEFAULT 'INOCUIDAD_PRIMUSGFS',
        fecha_curso DATE NOT NULL DEFAULT CURRENT_DATE,
        fecha_vencimiento DATE,
        estatus VARCHAR(20) NOT NULL DEFAULT 'COMPLETADA' CHECK (
            estatus IN ('COMPLETADA', 'PENDIENTE', 'VENCIDA')
        ),
        calificacion NUMERIC(5,2),
        instructor VARCHAR(120),
        constancia_folio VARCHAR(60),
        observaciones TEXT,
        registrado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_capacitaciones_rel ON rh_capacitaciones_personal(relacion_laboral_id)",
    """
    CREATE TABLE IF NOT EXISTS cat_salarios_minimos_conasami (
        id SERIAL PRIMARY KEY,
        anio INT NOT NULL,
        zona VARCHAR(40) NOT NULL DEFAULT 'RESTO_DEL_PAIS',
        salario_minimo_general NUMERIC(8,2) NOT NULL,
        salario_minimo_jornalero_agricola NUMERIC(8,2) NOT NULL,
        vigente_desde DATE NOT NULL,
        vigente_hasta DATE,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        notas TEXT,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (anio, zona)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_plantilla_autorizada_depto (
        id SERIAL PRIMARY KEY,
        empresa_clave VARCHAR(20) NOT NULL DEFAULT 'NFA',
        departamento VARCHAR(60) NOT NULL,
        puesto_nombre VARCHAR(120) NOT NULL,
        circuito_pago VARCHAR(30) NOT NULL DEFAULT 'IMSS_MERQRY' CHECK (
            circuito_pago IN ('IMSS_MERQRY', 'ESPECIAL_CONTABILIDAD')
        ),
        plazas_autorizadas INT NOT NULL DEFAULT 1 CHECK (plazas_autorizadas >= 0),
        salario_diario_base NUMERIC(10,2) NOT NULL CHECK (salario_diario_base > 0),
        factor_carga_social NUMERIC(5,3) NOT NULL DEFAULT 1.320,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        notas TEXT,
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (empresa_clave, departamento, puesto_nombre)
    )
    """,
    """
    INSERT INTO cat_salarios_minimos_conasami (
        anio, zona, salario_minimo_general, salario_minimo_jornalero_agricola, vigente_desde, notas
    ) VALUES
        (2026, 'RESTO_DEL_PAIS', 278.80, 315.04, '2026-01-01', 'Salario mínimo general y profesional jornalero agrícola vigente 2026 (configurable para ajuste de enero).')
    ON CONFLICT (anio, zona) DO NOTHING
    """,
    "ALTER TABLE tabulador_niveles DROP CONSTRAINT IF EXISTS tabulador_niveles_nivel_numero_check",
    "ALTER TABLE tabulador_niveles ADD CONSTRAINT tabulador_niveles_nivel_numero_check CHECK (nivel_numero BETWEEN 1 AND 20)",
    """
    INSERT INTO tabulador_niveles (
        nivel_numero, nombre_nivel, tipo_pago_default, salario_minimo_diario, salario_maximo_diario, aplica_bono_productividad, descripcion_reglas
    ) VALUES
        (5, 'Nivel 5: Cosecha a Destajo (Garantía + Bono)', 'DESTAJO', 315.04, 750.00, TRUE, 'Pago por caja con garantía semanal mínima y regla de comidas en destajo.'),
        (6, 'Nivel 6: Mantenimiento General, Eléctrico y LOTO', 'FIJO_MENSUAL', 480.00, 950.00, FALSE, 'Técnicos de mantenimiento, bombas, invernaderos, soldadura y protocolos LOTO.'),
        (7, 'Nivel 7: Normatividad, Inocuidad y PrimusGFS', 'FIJO_MENSUAL', 520.00, 1100.00, FALSE, 'Auditores internos, control inocuidad, trazabilidad, PHI/REI y certificaciones.'),
        (8, 'Nivel 8: Empaque, Cuarto Frío y Logística 3.5t', 'MIXTO', 360.00, 680.00, TRUE, 'Empacadores, estibadores CHEP, operador cuarto frío y choferes 3.5t.'),
        (9, 'Nivel 9: Almacén Agrícola y Control Inventarios', 'FIJO_MENSUAL', 420.00, 780.00, FALSE, 'Almacenistas de agroquímicos, fertilizantes y materiales consignados.'),
        (10, 'Nivel 10: Administración, RH, Contabilidad y Grower', 'FIJO_MENSUAL', 650.00, 2400.00, FALSE, 'Personal administrativo, reclutamiento, nómina, contabilidad y grower.')
    ON CONFLICT (nivel_numero) DO NOTHING
    """,
    """
    INSERT INTO rh_paquetes_entrevista_puesto (
        codigo, area_funcional, nombre_paquete, requiere_vobo_direccion, preguntas_json, criterios_aprobacion
    ) VALUES
        ('ENT-COSECHA-OP', 'COSECHA', 'Entrevista Operativa — Cosecha y Culturales', FALSE,
         '["¿Tiene experiencia previa en corte de berries (frambuesa, arándano o fresa) y manejo de fruta delicada?","¿Está disponible para rotar entre cultivos (arándano en mañana / frambuesa en tarde) o hacer labores culturales?","¿Tiene disponibilidad de horario en temporada pico y traslado (transporte o villas)?","¿Conoce y acepta las reglas de inocuidad (cero joyería, lavado de manos, reporte de enfermedad)?"]'::jsonb,
         'Disponibilidad verificada, actitud de apego a inocuidad y referencias sin incidentes graves.'),
        ('ENT-SUP-LIDER', 'PRODUCCION', 'Entrevista Supervisión — Líderes y Supervisores de Campo', TRUE,
         '["Describe cómo organizas una cuadrilla de 25+ personas en pico de cosecha sin elevar la merma.","¿Cómo manejas un conflicto o baja productividad con un trabajador en invernadero?","¿Qué controles aplicas para asegurar cumplimiento de PHI/REI e inocuidad PrimusGFS?","¿Qué experiencia tienes reportando metas diarias y manejando tablet/indicadores?"]'::jsonb,
         'Requiere VoBo de Gerencia de Producción o Dirección.'),
        ('ENT-MANT-LOTO', 'MANTENIMIENTO', 'Entrevista Técnica — Mantenimiento e Instalaciones', TRUE,
         '["¿Qué experiencia tienes en bombas de riego, tableros eléctricos, sistemas Priva o estructuras de invernadero?","Explica paso a paso cómo aplicas el bloqueo y etiquetado LOTO antes de intervenir un equipo.","¿Cómo documentas mantenimientos preventivos y refacciones usadas?"]'::jsonb,
         'Dominio técnico práctico + cumplimiento estricto de seguridad LOTO.'),
        ('ENT-ADMIN-NORM', 'ADMINISTRATIVO', 'Entrevista Staff — Normatividad, RH y Administración', TRUE,
         '["¿Qué experiencia tienes en auditorías PrimusGFS / GlobalG.A.P. o gestión administrativa/RH en agroindustria?","¿Cómo aseguras confidencialidad y control documental sin errores ante auditorías?","¿Cuál es tu expectativa salarial y disponibilidad de incorporación?"]'::jsonb,
         'Requiere VoBo obligatorio de Dirección General.')
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    INSERT INTO rh_plantilla_autorizada_depto (
        empresa_clave, departamento, puesto_nombre, circuito_pago, plazas_autorizadas, salario_diario_base, factor_carga_social, notas
    ) VALUES
        ('NFA', 'PRODUCCION', 'Operador Labores Culturales (Multicultivo)', 'IMSS_MERQRY', 24, 330.00, 1.320, 'Plantilla base cultural Frambuesa y Fresa.'),
        ('NFA', 'COSECHA', 'Cortador de Berries (Base Fija Temporada)', 'IMSS_MERQRY', 45, 380.00, 1.320, 'Base de cosecha multicultivo; picos se cubren con eventuales según curva.'),
        ('NFA', 'EMPAQUE_LOGISTICA', 'Empacador / Cuarto Frío / Chofer 3.5t', 'IMSS_MERQRY', 10, 400.00, 1.320, 'Estiba CHEP, preenfrío y traslados.'),
        ('NFA', 'MANTENIMIENTO', 'Técnico de Mantenimiento e Invernaderos', 'IMSS_MERQRY', 4, 560.00, 1.320, 'Riego, bombas, plásticos y LOTO.'),
        ('NFA', 'NORMATIVIDAD_INOCUIDAD', 'Coordinador / Auxiliar PrimusGFS e Inocuidad', 'IMSS_MERQRY', 3, 620.00, 1.320, 'Auditorías, trazabilidad y sanidad.'),
        ('NFA', 'ALMACEN', 'Almacenista Agrícola y Consignados', 'IMSS_MERQRY', 2, 480.00, 1.320, 'Agroquímicos, fertilizantes y clamshells.'),
        ('NFA', 'ADMIN_RH', 'RH, Nómina, Administración y Grower', 'IMSS_MERQRY', 6, 950.00, 1.320, 'Staff administrativo y dirección técnica.'),
        ('BIO', 'PRODUCCION', 'Operador Cultural Arándano Azra Blue', 'IMSS_MERQRY', 12, 330.00, 1.320, 'Módulos 1.2, 2.1 y 2.2.'),
        ('BIO', 'COSECHA', 'Cortador Arándano (Base Fija Temporada)', 'IMSS_MERQRY', 25, 390.00, 1.320, 'Rotable con NFA según demanda mañana/tarde.')
    ON CONFLICT (empresa_clave, departamento, puesto_nombre) DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_plantilla_autorizada_depto")
    op.execute("DROP TABLE IF EXISTS cat_salarios_minimos_conasami")
    op.execute("DROP TABLE IF EXISTS rh_capacitaciones_personal")
    op.execute("DROP TABLE IF EXISTS rh_entrevistas_candidatos")
    op.execute("DROP TABLE IF EXISTS rh_paquetes_entrevista_puesto")
