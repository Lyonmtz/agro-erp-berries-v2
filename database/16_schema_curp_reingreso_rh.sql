-- ============================================================================
-- AGRO-ERP BERRIES V2 - VALIDACION CURP Y CONTROL DE REINGRESO POR PERIODO (RH)
-- ============================================================================

ALTER TABLE solicitudes_empleo
    ADD COLUMN IF NOT EXISTS es_reingreso BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS alerta_reingreso TEXT,
    ADD COLUMN IF NOT EXISTS periodo_clave VARCHAR(20) NOT NULL DEFAULT '2026-2027',
    ADD COLUMN IF NOT EXISTS solicitud_anterior_id UUID REFERENCES solicitudes_empleo(id);

CREATE INDEX IF NOT EXISTS ix_solicitudes_empleo_curp
    ON solicitudes_empleo (UPPER(curp), creado_en DESC);
