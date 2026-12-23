-- ============================================================================
-- AGRO-ERP BERRIES — MODELO DE DATOS POSTGRESQL / SUPABASE (TEMPORADA 2026-2027)
-- Diseñado para entorno de staging ("laboratorio") y despliegue a producción.
-- ============================================================================

-- 1. PARÁMETROS CONFIGURABLES POR TEMPORADA (CERO HARDCODING)
CREATE TABLE IF NOT EXISTS parametros_temporada (
    id SERIAL PRIMARY KEY,
    temporada VARCHAR(20) NOT NULL UNIQUE, -- ej. '2026-2027'
    salario_minimo_jornalero_dia NUMERIC(10,2) NOT NULL DEFAULT 393.56,
    piso_semanal_7_dias NUMERIC(10,2) NOT NULL DEFAULT 2754.92,
    carga_social_pct NUMERIC(6,4) NOT NULL DEFAULT 0.3847,
    esquema_frambuesa VARCHAR(20) NOT NULL DEFAULT 'RETROACTIVO'
        CHECK (esquema_frambuesa IN ('ESCALONADO', 'RETROACTIVO', 'PLANO')),
    tarifa_frambuesa_base NUMERIC(10,2) NOT NULL DEFAULT 28.00,
    umbral_cajas_bono INT NOT NULL DEFAULT 120,
    tarifa_frambuesa_bono NUMERIC(10,2) NOT NULL DEFAULT 30.00,
    factor_kg_caja_arandano NUMERIC(6,3) NOT NULL DEFAULT 2.160,
    capacidad_camas_villas INT NOT NULL DEFAULT 160,
    costo_fijo_villas_mensual NUMERIC(12,2) NOT NULL DEFAULT 30579.76,
    costo_comida_semanal NUMERIC(10,2) NOT NULL DEFAULT 600.00,
    umbral_merma_candado_pct NUMERIC(5,2) NOT NULL DEFAULT 3.00,
    alerta_cajas_dia_amarilla INT NOT NULL DEFAULT 40,
    alerta_cajas_dia_roja INT NOT NULL DEFAULT 45,
    precio_venta_bruto_frambuesa_mxn NUMERIC(10,2) NOT NULL DEFAULT 380.00,
    comision_comercializadora_pct NUMERIC(5,2) NOT NULL DEFAULT 30.00,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CATÁLOGO DE MÓDULOS E INVERNADEROS
CREATE TABLE IF NOT EXISTS modulos (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(20) NOT NULL UNIQUE, -- ej. 'MOD-01', 'MOD-11', 'ARA-01', 'FRE-01'
    nombre VARCHAR(80) NOT NULL,
    cultivo VARCHAR(20) NOT NULL CHECK (cultivo IN ('FRAMBUESA', 'ARANDANO', 'FRESA')),
    jefe_modulo_nombre VARCHAR(120), -- ej. 'VITE', 'CRISTOPHER'
    tiene_malla_sombra BOOLEAN DEFAULT FALSE,
    pintado_blanqueo BOOLEAN DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. PADRÓN ÚNICO DE PERSONAL DE CAMPO (RH & RECLUTAMIENTO)
CREATE TABLE IF NOT EXISTS personal_campo (
    id SERIAL PRIMARY KEY,
    codigo_empleado VARCHAR(20) UNIQUE, -- ej. 'COS-001'
    nombre_completo VARCHAR(180) NOT NULL,
    curp VARCHAR(18) UNIQUE,
    nss VARCHAR(15) UNIQUE,
    telefono VARCHAR(20),
    puesto VARCHAR(30) NOT NULL DEFAULT 'COSECHADOR'
        CHECK (puesto IN ('COSECHADOR', 'PESADOR', 'SUPERVISORA', 'ENCARGADA', 'AUXILIAR', 'JEFE_MODULO', 'STAFF_APOYO')),
    origen VARCHAR(15) NOT NULL DEFAULT 'LOCAL' CHECK (origen IN ('LOCAL', 'FORANEO')),
    fuente_captacion VARCHAR(40), -- 'VIP_REINGRESO', 'REFERIDO', 'META_ADS_FB', 'EX_TOMATE', etc.
    referido_por_id INT REFERENCES personal_campo(id),
    segmento_historico VARCHAR(35), -- 'VIP_A_ELITE', 'VIP_B_SOLIDO', 'REGULAR_EVALUAR', 'NUEVO'
    estatus_reclutamiento VARCHAR(30) DEFAULT 'ACTIVO'
        CHECK (estatus_reclutamiento IN ('POR_CONTACTAR', 'CONFIRMADO_ESCRITO', 'ACTIVO', 'BAJA', 'DESCARTADO')),
    dia_descanso_asignado VARCHAR(12) DEFAULT 'DOMINGO'
        CHECK (dia_descanso_asignado IN ('LUNES','MARTES','MIERCOLES','JUEVES','VIERNES','SABADO','DOMINGO')),
    nip_hash VARCHAR(128), -- Hash del NIP de 4 dígitos para firma en tablet
    qr_token VARCHAR(64) UNIQUE,
    fecha_ingreso DATE,
    fecha_baja DATE,
    alta_imss_verificada BOOLEAN NOT NULL DEFAULT FALSE,
    contrato_temporada_firmado BOOLEAN NOT NULL DEFAULT FALSE,
    alerta_auditoria TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_personal_nombre ON personal_campo (nombre_completo);
CREATE INDEX IF NOT EXISTS idx_personal_estatus ON personal_campo (estatus_reclutamiento, origen);

-- 4. CONTROL DE VILLAS Y ASIGNACIÓN DE CAMAS (CAPACIDAD 160)
CREATE TABLE IF NOT EXISTS villas_camas (
    id SERIAL PRIMARY KEY,
    numero_cama INT NOT NULL UNIQUE CHECK (numero_cama BETWEEN 1 AND 200),
    villa_cuarto VARCHAR(30) NOT NULL,
    tipo_colchon VARCHAR(30) DEFAULT 'ESTANDAR', -- 'HOSPITAL_FORRADO', 'INFLABLE', 'PENDIENTE'
    disponible BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS asignaciones_villa (
    id SERIAL PRIMARY KEY,
    cama_id INT NOT NULL REFERENCES villas_camas(id),
    personal_id INT NOT NULL REFERENCES personal_campo(id),
    fecha_entrada DATE NOT NULL,
    fecha_salida DATE,
    recibio_comedor BOOLEAN NOT NULL DEFAULT TRUE,
    kit_entregado BOOLEAN NOT NULL DEFAULT FALSE,
    reglamento_firmado BOOLEAN NOT NULL DEFAULT FALSE,
    observaciones TEXT
);

-- 5. REGISTRO DIARIO DE COSECHA EN TABLET (CON FIRMA NIP)
CREATE TABLE IF NOT EXISTS cosecha_diaria (
    id BIGSERIAL PRIMARY KEY,
    temporada VARCHAR(20) NOT NULL DEFAULT '2026-2027',
    semana_iso INT NOT NULL CHECK (semana_iso BETWEEN 1 AND 53),
    fecha DATE NOT NULL,
    modulo_id INT REFERENCES modulos(id),
    cultivo VARCHAR(20) NOT NULL CHECK (cultivo IN ('FRAMBUESA', 'ARANDANO', 'FRESA')),
    personal_id INT REFERENCES personal_campo(id), -- NULL permitido solo si es_sobrante_modulo = TRUE
    es_sobrante_modulo BOOLEAN NOT NULL DEFAULT FALSE,
    pesador_id INT REFERENCES personal_campo(id),
    estatus_dia VARCHAR(20) NOT NULL DEFAULT 'ASISTIO'
        CHECK (estatus_dia IN ('ASISTIO', 'DESCANSO', 'FALTA', 'PERMISO', 'INCAPACIDAD', 'BAJA', 'STAFF')),
    cajas_entregadas NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (cajas_entregadas >= 0),
    kilos_entregados NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (kilos_entregados >= 0),
    clamshells_rechazados INT NOT NULL DEFAULT 0 CHECK (clamshells_rechazados >= 0),
    cajas_despues_horario NUMERIC(8,2) NOT NULL DEFAULT 0,
    firmado_con_nip BOOLEAN NOT NULL DEFAULT FALSE,
    firmado_en TIMESTAMPTZ,
    origen_captura VARCHAR(20) DEFAULT 'TABLET_NIP', -- 'TABLET_NIP', 'IMPORT_HIST_25_26'
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_persona_o_sobrante CHECK (
        (es_sobrante_modulo = TRUE AND personal_id IS NULL) OR
        (es_sobrante_modulo = FALSE AND personal_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_cosecha_fecha_mod ON cosecha_diaria (fecha, modulo_id);
CREATE INDEX IF NOT EXISTS idx_cosecha_pers_sem ON cosecha_diaria (temporada, semana_iso, personal_id);

-- 6. CONCILIACIÓN DIARIA POR MÓDULO (ANTIFRAUDE SOBRANTES)
CREATE TABLE IF NOT EXISTS conciliacion_diaria_modulo (
    id SERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    modulo_id INT NOT NULL REFERENCES modulos(id),
    cajas_embarcadas_fisicas NUMERIC(10,2) NOT NULL,
    cajas_sobrante_declaradas NUMERIC(10,2) NOT NULL DEFAULT 0,
    cajas_merma_empaque NUMERIC(10,2) NOT NULL DEFAULT 0,
    validado_por VARCHAR(120),
    observaciones TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (fecha, modulo_id)
);

-- 7. PROYECCIÓN SEMANAL 2026-2027 (PLAN vs REAL)
CREATE TABLE IF NOT EXISTS proyeccion_semanal (
    id SERIAL PRIMARY KEY,
    temporada VARCHAR(20) NOT NULL DEFAULT '2026-2027',
    anio_ref INT NOT NULL,
    semana_iso INT NOT NULL,
    cajas_frambuesa INT NOT NULL DEFAULT 0,
    cajas_arandano INT NOT NULL DEFAULT 0,
    cajas_fresa INT NOT NULL DEFAULT 0,
    cos_frambuesa INT NOT NULL DEFAULT 0,
    pes_frambuesa INT NOT NULL DEFAULT 0,
    sup_frambuesa INT NOT NULL DEFAULT 0,
    enc_frambuesa INT NOT NULL DEFAULT 0,
    aux_frambuesa INT NOT NULL DEFAULT 0,
    cos_arandano INT NOT NULL DEFAULT 0,
    pes_arandano INT NOT NULL DEFAULT 0,
    cos_fresa INT NOT NULL DEFAULT 0,
    UNIQUE (temporada, anio_ref, semana_iso)
);

-- 8. PRENÓMINA SEMANAL CONGELADA (CIERRE LUNES 8:00 AM)
CREATE TABLE IF NOT EXISTS prenomina_semanal (
    id SERIAL PRIMARY KEY,
    temporada VARCHAR(20) NOT NULL,
    semana_iso INT NOT NULL,
    personal_id INT NOT NULL REFERENCES personal_campo(id),
    dias_asistidos INT NOT NULL DEFAULT 0,
    tuvo_descanso BOOLEAN NOT NULL DEFAULT TRUE,
    faltas INT NOT NULL DEFAULT 0,
    cajas_totales NUMERIC(10,2) NOT NULL DEFAULT 0,
    pct_rechazo_calidad NUMERIC(5,2) NOT NULL DEFAULT 0,
    pago_destajo_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
    piso_legal_proporcional_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
    subsidio_piso_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
    salario_bruto_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
    provision_carga_social_mxn NUMERIC(12,2) NOT NULL DEFAULT 0,
    bono_permanencia_devengado_mxn NUMERIC(10,2) NOT NULL DEFAULT 0,
    cerrado_para_pago BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (temporada, semana_iso, personal_id)
);

-- ============================================================================
-- VISTAS ANALÍTICAS Y DE AUDITORÍA CLAVE
-- ============================================================================

-- VISTA A: Conciliación diaria de cajas pagadas vs embarcadas (control sobrantes)
CREATE OR REPLACE VIEW v_conciliacion_diaria AS
SELECT
    c.fecha,
    m.codigo AS modulo,
    m.cultivo,
    COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = FALSE THEN c.cajas_entregadas ELSE 0 END), 0) AS cajas_pagadas_cosechadores,
    COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = TRUE THEN c.cajas_entregadas ELSE 0 END), 0) AS cajas_sobrante_sistema,
    cm.cajas_embarcadas_fisicas,
    (cm.cajas_embarcadas_fisicas - COALESCE(SUM(c.cajas_entregadas), 0)) AS diferencia_no_explicada,
    CASE
        WHEN cm.cajas_embarcadas_fisicas IS NULL THEN 'FALTA_CIERRE_EMBARQUE'
        WHEN ABS(cm.cajas_embarcadas_fisicas - COALESCE(SUM(c.cajas_entregadas), 0)) > 2 THEN 'ALERTA_DESCUADRE'
        WHEN COALESCE(SUM(CASE WHEN c.es_sobrante_modulo = TRUE THEN c.cajas_entregadas ELSE 0 END), 0) = 0
             AND COALESCE(SUM(c.cajas_entregadas), 0) > 400 THEN 'REVISAR_CERO_SOBRANTE'
        ELSE 'OK'
    END AS estatus_auditoria
FROM cosecha_diaria c
JOIN modulos m ON m.id = c.modulo_id
LEFT JOIN conciliacion_diaria_modulo cm ON cm.fecha = c.fecha AND cm.modulo_id = c.modulo_id
GROUP BY c.fecha, m.codigo, m.cultivo, cm.cajas_embarcadas_fisicas;

-- VISTA B: Alertas automáticas de outliers diarios (>=40 / >=45 cajas)
CREATE OR REPLACE VIEW v_alertas_pesaje_diario AS
SELECT
    c.temporada,
    c.semana_iso,
    c.fecha,
    m.codigo AS modulo,
    p.nombre_completo AS cosechador,
    pes.nombre_completo AS pesador,
    c.cajas_entregadas,
    c.firmado_con_nip,
    CASE
        WHEN c.cajas_entregadas >= 45 THEN 'ROJA_OUTLIER_45_MAS'
        WHEN c.cajas_entregadas >= 40 THEN 'AMARILLA_OUTLIER_40_44'
        WHEN c.firmado_con_nip = FALSE AND c.cajas_entregadas > 0 THEN 'SIN_FIRMA_NIP'
        ELSE 'NORMAL'
    END AS nivel_alerta
FROM cosecha_diaria c
JOIN personal_campo p ON p.id = c.personal_id
LEFT JOIN personal_campo pes ON pes.id = c.pesador_id
LEFT JOIN modulos m ON m.id = c.modulo_id
WHERE c.cajas_entregadas >= 40 OR (c.firmado_con_nip = FALSE AND c.cajas_entregadas > 0);

-- VISTA C: Ocupación y economía en vivo de Villas
CREATE OR REPLACE VIEW v_economia_villas AS
SELECT
    COUNT(av.id) AS ocupantes_activos,
    pt.capacidad_camas_villas,
    (pt.capacidad_camas_villas - COUNT(av.id)) AS camas_disponibles,
    pt.costo_fijo_villas_mensual,
    CASE WHEN COUNT(av.id) > 0 THEN ROUND(pt.costo_fijo_villas_mensual / COUNT(av.id), 2) ELSE NULL END AS costo_fijo_mensual_por_ocupante,
    CASE WHEN COUNT(av.id) > 0 THEN ROUND((pt.costo_fijo_villas_mensual / 4.3333) / COUNT(av.id) + pt.costo_comida_semanal, 2) ELSE NULL END AS costo_semanal_villa_mas_comida,
    CASE WHEN COUNT(av.id) < 21 THEN 'BAJO_PUNTO_EQUILIBRIO_SUBSIDIO_ALTO' ELSE 'OPERACION_RENTABLE' END AS alerta_equilibrio
FROM parametros_temporada pt
LEFT JOIN asignaciones_villa av ON av.fecha_salida IS NULL
WHERE pt.activo = TRUE
GROUP BY pt.capacidad_camas_villas, pt.costo_fijo_villas_mensual, pt.costo_comida_semanal;
