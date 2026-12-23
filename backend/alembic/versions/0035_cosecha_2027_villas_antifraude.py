"""Cosecha 2026-2027: parámetros temporada, Villas 160 camas, SOBRANTE_MODULO,
ajustes auditados NIP, conciliación diaria, histórico 25-26 y CONASAMI 2027.

Revision ID: 0035_cosecha_2027_antifraude
Revises: 0034_vacaciones_imss_especial
Create Date: 2026-12-23 06:15:00.000000
"""

from alembic import op

revision = "0035_cosecha_2027_antifraude"
down_revision = "0034_vacaciones_imss_especial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Parámetros configurables por temporada (cero hardcoding)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS parametros_temporada (
            id SERIAL PRIMARY KEY,
            temporada VARCHAR(20) NOT NULL UNIQUE,
            salario_minimo_jornalero_dia NUMERIC(10, 2) NOT NULL DEFAULT 393.56,
            piso_semanal_7_dias NUMERIC(10, 2) NOT NULL DEFAULT 2754.92,
            carga_social_pct NUMERIC(6, 4) NOT NULL DEFAULT 0.3847,
            esquema_frambuesa VARCHAR(20) NOT NULL DEFAULT 'RETROACTIVO'
                CHECK (esquema_frambuesa IN ('ESCALONADO', 'RETROACTIVO', 'PLANO')),
            tarifa_frambuesa_base NUMERIC(10, 2) NOT NULL DEFAULT 28.00,
            umbral_cajas_bono INT NOT NULL DEFAULT 120,
            tarifa_frambuesa_bono NUMERIC(10, 2) NOT NULL DEFAULT 30.00,
            factor_kg_caja_arandano NUMERIC(6, 3) NOT NULL DEFAULT 2.160,
            capacidad_camas_villas INT NOT NULL DEFAULT 160,
            costo_fijo_villas_mensual NUMERIC(12, 2) NOT NULL DEFAULT 30579.76,
            costo_comida_semanal NUMERIC(10, 2) NOT NULL DEFAULT 600.00,
            umbral_merma_candado_pct NUMERIC(5, 2) NOT NULL DEFAULT 3.00,
            alerta_cajas_dia_amarilla INT NOT NULL DEFAULT 40,
            alerta_cajas_dia_roja INT NOT NULL DEFAULT 45,
            precio_venta_bruto_frambuesa_mxn NUMERIC(10, 2) NOT NULL DEFAULT 380.00,
            comision_comercializadora_pct NUMERIC(5, 2) NOT NULL DEFAULT 30.00,
            punto_equilibrio_villas INT NOT NULL DEFAULT 21,
            rendimiento_minimo_villa_dia NUMERIC(6, 2) NOT NULL DEFAULT 15.00,
            parametros_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            activo BOOLEAN NOT NULL DEFAULT TRUE,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    # 2. Vigencia CONASAMI 2027 (DOF 21 dic 2026, vigente 1 ene 2027)
    op.execute(
        """
        INSERT INTO cat_salarios_minimos_conasami (
            anio, zona, salario_minimo_general, salario_minimo_jornalero_agricola,
            vigente_desde, vigente_hasta, activo, notas
        )
        SELECT
            2027, 'RESTO_DEL_PAIS', 348.12, 393.56,
            DATE '2027-01-01', DATE '2027-12-31', TRUE,
            'CONASAMI / DOF 21 dic 2026 (piso semanal jornalero 7 dias = $2,754.92 MXN)'
        WHERE NOT EXISTS (
            SELECT 1 FROM cat_salarios_minimos_conasami
            WHERE anio = 2027 AND zona = 'RESTO_DEL_PAIS'
        )
        """
    )

    # 3. Control de Villas y Asignación de Camas (capacidad 160)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS villas_camas (
            id SERIAL PRIMARY KEY,
            numero_cama INT NOT NULL UNIQUE CHECK (numero_cama BETWEEN 1 AND 200),
            villa_cuarto VARCHAR(30) NOT NULL,
            tipo_colchon VARCHAR(30) NOT NULL DEFAULT 'ESTANDAR',
            disponible BOOLEAN NOT NULL DEFAULT TRUE,
            observaciones TEXT NULL,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS asignaciones_villa (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            cama_id INT NOT NULL REFERENCES villas_camas(id),
            persona_id UUID NULL REFERENCES personas(id) ON DELETE SET NULL,
            nombre_ocupante VARCHAR(180) NOT NULL,
            origen VARCHAR(15) NOT NULL DEFAULT 'FORANEO' CHECK (origen IN ('LOCAL', 'FORANEO')),
            fecha_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
            fecha_salida DATE NULL,
            recibio_comedor BOOLEAN NOT NULL DEFAULT TRUE,
            kit_entregado BOOLEAN NOT NULL DEFAULT FALSE,
            reglamento_firmado BOOLEAN NOT NULL DEFAULT FALSE,
            promedio_cajas_dia_actual NUMERIC(6, 2) NULL,
            alerta_bajo_rendimiento BOOLEAN NOT NULL DEFAULT FALSE,
            observaciones TEXT NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_asignaciones_villa_activas
        ON asignaciones_villa (cama_id) WHERE fecha_salida IS NULL
        """
    )

    # 4. Extensiones compatibles en personas, relaciones_laborales y campo_capturas_cosecha
    op.execute("ALTER TABLE personas ADD COLUMN IF NOT EXISTS origen VARCHAR(15) NOT NULL DEFAULT 'LOCAL'")
    op.execute("ALTER TABLE personas ADD COLUMN IF NOT EXISTS fuente_captacion VARCHAR(40) NULL")
    op.execute("ALTER TABLE personas ADD COLUMN IF NOT EXISTS referido_por_id UUID NULL REFERENCES personas(id) ON DELETE SET NULL")
    op.execute("ALTER TABLE personas ADD COLUMN IF NOT EXISTS segmento_historico VARCHAR(35) NULL")
    op.execute("ALTER TABLE personas ADD COLUMN IF NOT EXISTS alerta_auditoria TEXT NULL")

    op.execute("ALTER TABLE relaciones_laborales ADD COLUMN IF NOT EXISTS dia_descanso_asignado VARCHAR(12) NOT NULL DEFAULT 'DOMINGO'")

    op.execute("ALTER TABLE campo_capturas_cosecha ADD COLUMN IF NOT EXISTS es_sobrante_modulo BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("ALTER TABLE campo_capturas_cosecha ADD COLUMN IF NOT EXISTS estatus_dia VARCHAR(20) NOT NULL DEFAULT 'ASISTIO'")
    op.execute("ALTER TABLE campo_capturas_cosecha ADD COLUMN IF NOT EXISTS cajas_despues_horario NUMERIC(8, 2) NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE campo_capturas_cosecha ADD COLUMN IF NOT EXISTS firmado_en TIMESTAMPTZ NULL")
    op.execute("ALTER TABLE campo_capturas_cosecha ALTER COLUMN persona_id DROP NOT NULL")
    op.execute("ALTER TABLE campo_capturas_cosecha ALTER COLUMN relacion_laboral_id DROP NOT NULL")
    op.execute("ALTER TABLE campo_capturas_cosecha DROP CONSTRAINT IF EXISTS chk_campo_persona_o_sobrante")
    op.execute(
        """
        ALTER TABLE campo_capturas_cosecha
        ADD CONSTRAINT chk_campo_persona_o_sobrante CHECK (
            (es_sobrante_modulo = TRUE AND persona_id IS NULL) OR
            (es_sobrante_modulo = FALSE AND persona_id IS NOT NULL)
        )
        """
    )

    # 5. Solicitudes de ajuste sobre registros FIRMADO_INMUTABLE
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS campo_ajustes_cosecha (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            captura_id UUID NOT NULL REFERENCES campo_capturas_cosecha(id) ON DELETE CASCADE,
            cajas_anterior NUMERIC(8, 2) NOT NULL,
            cajas_nueva NUMERIC(8, 2) NOT NULL,
            motivo TEXT NOT NULL,
            estatus VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
                CHECK (estatus IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
            solicitado_por_usuario_id UUID NULL REFERENCES usuarios(id),
            aprobado_por_usuario_id UUID NULL REFERENCES usuarios(id),
            aprobado_en TIMESTAMPTZ NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    # 6. Conciliación diaria por módulo (antifraude sobrantes)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS conciliacion_diaria_modulo (
            id SERIAL PRIMARY KEY,
            fecha DATE NOT NULL,
            lote_id INT NOT NULL REFERENCES lotes_produccion(id),
            cajas_embarcadas_fisicas NUMERIC(10, 2) NOT NULL,
            cajas_sobrante_declaradas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_merma_empaque NUMERIC(10, 2) NOT NULL DEFAULT 0,
            validado_por VARCHAR(120) NULL,
            observaciones TEXT NULL,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (fecha, lote_id)
        )
        """
    )

    # 7. Extensiones prenómina 2027 en prenomina_semanal_detalle
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS tuvo_descanso BOOLEAN NOT NULL DEFAULT TRUE")
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS piso_legal_proporcional_mxn NUMERIC(12, 2) NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS subsidio_piso_mxn NUMERIC(12, 2) NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS provision_carga_social_mxn NUMERIC(12, 2) NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS bono_permanencia_devengado_mxn NUMERIC(10, 2) NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE prenomina_semanal_detalle ADD COLUMN IF NOT EXISTS candado_calidad_aplicado BOOLEAN NOT NULL DEFAULT FALSE")

    # 8. Proyección oficial 2026-2027 (29 semanas, 3 cultivos + headcount + déficit camas)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS prod_proyeccion_cosecha_2026_2027 (
            id SERIAL PRIMARY KEY,
            temporada VARCHAR(20) NOT NULL DEFAULT '2026-2027',
            anio_ref INT NOT NULL,
            semana_iso INT NOT NULL,
            cajas_frambuesa INT NOT NULL DEFAULT 0,
            cajas_arandano INT NOT NULL DEFAULT 0,
            kilos_arandano_est NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_fresa INT NOT NULL DEFAULT 0,
            cajas_totales INT NOT NULL DEFAULT 0,
            cos_frambuesa INT NOT NULL DEFAULT 0,
            pes_frambuesa INT NOT NULL DEFAULT 0,
            sup_frambuesa INT NOT NULL DEFAULT 0,
            enc_frambuesa INT NOT NULL DEFAULT 0,
            aux_frambuesa INT NOT NULL DEFAULT 0,
            cos_arandano_exacto NUMERIC(6, 2) NOT NULL DEFAULT 0,
            cos_arandano_entero INT NOT NULL DEFAULT 0,
            pes_arandano INT NOT NULL DEFAULT 0,
            cos_fresa INT NOT NULL DEFAULT 0,
            plantilla_total_visible INT NOT NULL DEFAULT 0,
            deficit_camas_villas INT NOT NULL DEFAULT 0,
            UNIQUE (temporada, anio_ref, semana_iso)
        )
        """
    )

    # 9. Tablas de histórico real 2025-2026 (calibración, Banco VIP 146 y motor antifraude)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS hist_cosechadores_25_26 (
            id SERIAL PRIMARY KEY,
            id_cosechador_hist VARCHAR(20) NOT NULL UNIQUE,
            nombre_completo VARCHAR(180) NOT NULL,
            nombre_normalizado VARCHAR(180) NOT NULL,
            persona_id UUID NULL REFERENCES personas(id) ON DELETE SET NULL,
            tipo_historico VARCHAR(20) NOT NULL DEFAULT 'NUEVO',
            semanas_totales INT NOT NULL DEFAULT 0,
            primera_semana INT NULL,
            ultima_semana INT NULL,
            cajas_totales NUMERIC(10, 2) NOT NULL DEFAULT 0,
            salario_total_mxn NUMERIC(12, 2) NOT NULL DEFAULT 0,
            promedio_semanal_general NUMERIC(8, 2) NOT NULL DEFAULT 0,
            semanas_pico_s9_s15 INT NOT NULL DEFAULT 0,
            promedio_semanal_pico NUMERIC(8, 2) NOT NULL DEFAULT 0,
            salario_promedio_pico_mxn NUMERIC(10, 2) NOT NULL DEFAULT 0,
            segmento_recontratacion VARCHAR(40) NOT NULL DEFAULT 'REGULAR_EVALUAR',
            estatus_confirmacion VARCHAR(30) NOT NULL DEFAULT 'POR_CONTACTAR',
            alerta_auditoria TEXT NULL,
            notas_rh TEXT NULL,
            actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS hist_cosecha_semanal_25_26 (
            id SERIAL PRIMARY KEY,
            id_cosechador_hist VARCHAR(20) NOT NULL REFERENCES hist_cosechadores_25_26(id_cosechador_hist) ON DELETE CASCADE,
            temporada VARCHAR(20) NOT NULL DEFAULT '2025-2026',
            cultivo VARCHAR(20) NOT NULL DEFAULT 'FRAMBUESA',
            semana INT NOT NULL,
            nombre_completo VARCHAR(180) NOT NULL,
            cajas_acumuladas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            salario_pagado_mxn NUMERIC(12, 2) NOT NULL DEFAULT 0,
            tipo_historico VARCHAR(20) NOT NULL DEFAULT 'NUEVO',
            UNIQUE (temporada, cultivo, semana, id_cosechador_hist)
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS hist_cosecha_diaria_25_26 (
            id BIGSERIAL PRIMARY KEY,
            temporada VARCHAR(20) NOT NULL DEFAULT '2025-2026',
            semana INT NOT NULL,
            dia_semana VARCHAR(15) NOT NULL,
            id_cosechador_hist VARCHAR(20) NOT NULL REFERENCES hist_cosechadores_25_26(id_cosechador_hist) ON DELETE CASCADE,
            nombre_completo VARCHAR(180) NOT NULL,
            status_semana VARCHAR(30) NULL,
            estatus_dia VARCHAR(20) NOT NULL DEFAULT 'ASISTIO',
            cajas_dia NUMERIC(8, 2) NOT NULL DEFAULT 0,
            alerta_outlier_45_cajas BOOLEAN NOT NULL DEFAULT FALSE,
            UNIQUE (temporada, semana, dia_semana, id_cosechador_hist)
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS hist_auditoria_anomalias_25_26 (
            id SERIAL PRIMARY KEY,
            temporada VARCHAR(20) NOT NULL DEFAULT '2025-2026',
            semana INT NOT NULL,
            cosechadores_hoja1 INT NOT NULL DEFAULT 0,
            cajas_cosechadores_hoja1 NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_apoyo_registradas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            total_cajas_hoja NUMERIC(10, 2) NOT NULL DEFAULT 0,
            cajas_reportadas NUMERIC(10, 2) NOT NULL DEFAULT 0,
            diferencia_reportadas_vs_cosech NUMERIC(10, 2) NOT NULL DEFAULT 0,
            trabajadores_7_dias_sin_descanso INT NOT NULL DEFAULT 0,
            pct_sin_descanso_semanal NUMERIC(6, 2) NOT NULL DEFAULT 0,
            jornadas_outlier_45_mas_cajas INT NOT NULL DEFAULT 0,
            UNIQUE (temporada, semana)
        )
        """
    )

    # 10. Vistas SQL de auditoría y economía de villas
    op.execute(
        """
        CREATE OR REPLACE VIEW v_conciliacion_diaria AS
        SELECT
            c.fecha,
            l.codigo_lote AS modulo,
            cu.nombre AS cultivo,
            COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = FALSE THEN c.cajas_exportacion ELSE 0 END), 0) AS cajas_pagadas_cosechadores,
            COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = TRUE THEN c.cajas_exportacion ELSE 0 END), 0) AS cajas_sobrante_sistema,
            cm.cajas_embarcadas_fisicas,
            (cm.cajas_embarcadas_fisicas - COALESCE(SUM(c.cajas_exportacion), 0)) AS diferencia_no_explicada,
            CASE
                WHEN cm.cajas_embarcadas_fisicas IS NULL THEN 'FALTA_CIERRE_EMBARQUE'
                WHEN ABS(cm.cajas_embarcadas_fisicas - COALESCE(SUM(c.cajas_exportacion), 0)) > 2 THEN 'ALERTA_DESCUADRE'
                WHEN COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = TRUE THEN c.cajas_exportacion ELSE 0 END), 0) = 0
                     AND COALESCE(SUM(c.cajas_exportacion), 0) > 400 THEN 'REVISAR_CERO_SOBRANTE'
                ELSE 'OK'
            END AS estatus_auditoria
        FROM campo_capturas_cosecha c
        JOIN lotes_produccion l ON l.id = c.lote_id
        JOIN cultivos cu ON cu.id = c.cultivo_id
        LEFT JOIN conciliacion_diaria_modulo cm ON cm.fecha = c.fecha AND cm.lote_id = c.lote_id
        GROUP BY c.fecha, l.codigo_lote, cu.nombre, cm.cajas_embarcadas_fisicas
        """
    )

    op.execute(
        """
        CREATE OR REPLACE VIEW v_alertas_pesaje_diario AS
        SELECT
            c.fecha,
            l.codigo_lote AS modulo,
            TRIM(CONCAT_WS(' ', p.nombre, p.apellido_paterno, p.apellido_materno)) AS cosechador,
            c.cajas_exportacion AS cajas_entregadas,
            c.nip_confirmado AS firmado_con_nip,
            CASE
                WHEN c.cajas_exportacion >= 45 THEN 'ROJA_OUTLIER_45_MAS'
                WHEN c.cajas_exportacion >= 40 THEN 'AMARILLA_OUTLIER_40_44'
                WHEN c.nip_confirmado = FALSE AND c.cajas_exportacion > 0 THEN 'SIN_FIRMA_NIP'
                ELSE 'NORMAL'
            END AS nivel_alerta
        FROM campo_capturas_cosecha c
        JOIN personas p ON p.id = c.persona_id
        JOIN lotes_produccion l ON l.id = c.lote_id
        WHERE c.es_sobrante_modulo = FALSE
          AND (c.cajas_exportacion >= 40 OR (c.nip_confirmado = FALSE AND c.cajas_exportacion > 0))
        """
    )

    op.execute(
        """
        CREATE OR REPLACE VIEW v_economia_villas AS
        SELECT
            COUNT(av.id) AS ocupantes_activos,
            pt.capacidad_camas_villas,
            (pt.capacidad_camas_villas - COUNT(av.id)) AS camas_disponibles,
            pt.costo_fijo_villas_mensual,
            CASE WHEN COUNT(av.id) > 0 THEN ROUND(pt.costo_fijo_villas_mensual / COUNT(av.id), 2) ELSE NULL END AS costo_fijo_mensual_por_ocupante,
            CASE WHEN COUNT(av.id) > 0 THEN ROUND((pt.costo_fijo_villas_mensual / 4.3333) / COUNT(av.id) + pt.costo_comida_semanal, 2) ELSE NULL END AS costo_semanal_villa_mas_comida,
            CASE WHEN COUNT(av.id) < pt.punto_equilibrio_villas THEN 'BAJO_PUNTO_EQUILIBRIO_SUBSIDIO_ALTO' ELSE 'OPERACION_RENTABLE' END AS alerta_equilibrio
        FROM parametros_temporada pt
        LEFT JOIN asignaciones_villa av ON av.fecha_salida IS NULL
        WHERE pt.activo = TRUE
        GROUP BY pt.capacidad_camas_villas, pt.costo_fijo_villas_mensual, pt.costo_comida_semanal, pt.punto_equilibrio_villas
        """
    )


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS v_economia_villas")
    op.execute("DROP VIEW IF EXISTS v_alertas_pesaje_diario")
    op.execute("DROP VIEW IF EXISTS v_conciliacion_diaria")
    op.execute("DROP TABLE IF EXISTS hist_auditoria_anomalias_25_26")
    op.execute("DROP TABLE IF EXISTS hist_cosecha_diaria_25_26")
    op.execute("DROP TABLE IF EXISTS hist_cosecha_semanal_25_26")
    op.execute("DROP TABLE IF EXISTS hist_cosechadores_25_26")
    op.execute("DROP TABLE IF EXISTS prod_proyeccion_cosecha_2026_2027")
    op.execute("DROP TABLE IF EXISTS conciliacion_diaria_modulo")
    op.execute("DROP TABLE IF EXISTS campo_ajustes_cosecha")
    op.execute("DROP TABLE IF EXISTS asignaciones_villa")
    op.execute("DROP TABLE IF EXISTS villas_camas")
    op.execute("DROP TABLE IF EXISTS parametros_temporada")
