-- ============================================================================
-- AGRO-ERP BERRIES V2 - PERFIL COMPLETO DE EVALUACION EN SOLICITUDES RH (0013)
-- ============================================================================

ALTER TABLE solicitudes_empleo
    ADD COLUMN IF NOT EXISTS escolaridad VARCHAR(40),
    ADD COLUMN IF NOT EXISTS requiere_transporte BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS requiere_villas BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS perfil_evaluacion_json JSONB NOT NULL DEFAULT '{}'::jsonb;
