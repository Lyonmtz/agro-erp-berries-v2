-- ============================================================================
-- AGRO-ERP BERRIES V2 - ACTUALIZACION OFICIAL GROWER MODULOS (0019)
-- Dimensiones, m2, lineas/invernadero, plantas oficiales y Norte 36m / Sur 40m
-- ============================================================================

ALTER TABLE config_modulos_cultivo
    ADD COLUMN IF NOT EXISTS dimensiones_texto VARCHAR(60),
    ADD COLUMN IF NOT EXISTS superficie_m2 NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS lineas_totales INT,
    ADD COLUMN IF NOT EXISTS largo_norte_m NUMERIC(6,2),
    ADD COLUMN IF NOT EXISTS largo_sur_m NUMERIC(6,2);

-- Frambuesa 1 al 8: 96 m x 80 m | 7,680 m2 | 13,920 plantas | 10 tuneles | 40 lineas | 36m Norte / 40m Sur
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '96 m x 80 m',
       superficie_m2 = 7680.00,
       tuneles = 10,
       lineas_totales = 40,
       largo_norte_m = 36.00,
       largo_sur_m = 40.00,
       macetas_totales = 6960,
       plantas_totales = 13920,
       motivo_ajuste = 'Actualización oficial Grower (96x80m, 36m Norte / 40m Sur, 13,920 plantas)'
 WHERE modulo_codigo IN (
     'NFA-FRAMB-M01','NFA-FRAMB-M02','NFA-FRAMB-M03','NFA-FRAMB-M04',
     'NFA-FRAMB-M05','NFA-FRAMB-M06','NFA-FRAMB-M07','NFA-FRAMB-M08'
 ) AND activo = TRUE;

-- Frambuesa 9 al 11: 86.4 m x 80 m | 6,912 m2 | 12,528 plantas | 9 tuneles | 36 lineas | 36m Norte / 40m Sur
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '86.4 m x 80 m',
       superficie_m2 = 6912.00,
       tuneles = 9,
       lineas_totales = 36,
       largo_norte_m = 36.00,
       largo_sur_m = 40.00,
       macetas_totales = 6264,
       plantas_totales = 12528,
       motivo_ajuste = 'Actualización oficial Grower (86.4x80m, 36m Norte / 40m Sur, 12,528 plantas)'
 WHERE modulo_codigo IN ('NFA-FRAMB-M09','NFA-FRAMB-M10','NFA-FRAMB-M11')
   AND activo = TRUE;

-- Frambuesa 1.1: 149.5 m x 185 m | 27,565 m2 | 53,040 plantas | 13 tuneles | 65 lineas
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '149.5 m x 185 m',
       superficie_m2 = 27565.00,
       tuneles = 13,
       lineas_totales = 65,
       largo_norte_m = NULL,
       largo_sur_m = NULL,
       macetas_totales = 26520,
       plantas_totales = 53040,
       motivo_ajuste = 'Actualización oficial Grower (149.5x185m, 13 túneles, 65 líneas, 53,040 plantas)'
 WHERE modulo_codigo = 'NFA-FRAMB-M1.1' AND activo = TRUE;

-- Fresa 21 y 22: 96 m x 136.5 m | 13,104 m2 | 108,000 plantas | 15 tuneles | 150 lineas | 12,000 slabs (9 pl/slab)
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '96 m x 136.5 m',
       superficie_m2 = 13104.00,
       tuneles = 15,
       lineas_totales = 150,
       slabs_totales = 12000,
       plantas_por_slab_objetivo = 9.00,
       plantas_totales = 108000,
       motivo_ajuste = 'Actualización oficial Grower (96x136.5m, 15 túneles, 150 líneas, 108,000 plantas en slabs)'
 WHERE modulo_codigo IN ('NFA-FRESA-M21','NFA-FRESA-M22') AND activo = TRUE;

-- Arandano 1.2: 149.5 m x 185 m | 27,565 m2 | 20,020 plantas | 13 tuneles | 154 lineas
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '149.5 m x 185 m',
       superficie_m2 = 27565.00,
       tuneles = 13,
       lineas_totales = 154,
       macetas_totales = 20020,
       plantas_totales = 20020,
       motivo_ajuste = 'Actualización oficial Grower (149.5x185m, 13 túneles, 154 líneas, 20,020 plantas)'
 WHERE modulo_codigo = 'BIO-ARAND-M1.2' AND activo = TRUE;

-- Arandano 2.1: 150 m x 185 m | 27,750 m2 | 20,020 plantas | 15 tuneles | 150 lineas
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '150 m x 185 m',
       superficie_m2 = 27750.00,
       tuneles = 15,
       lineas_totales = 150,
       macetas_totales = 20020,
       plantas_totales = 20020,
       motivo_ajuste = 'Actualización oficial Grower (150x185m, 15 túneles, 150 líneas, 20,020 plantas)'
 WHERE modulo_codigo = 'BIO-ARAND-M2.1' AND activo = TRUE;

-- Arandano 2.2: 150 m x 185 m | 27,750 m2 | 20,750 plantas | 15 tuneles | 148 lineas
UPDATE config_modulos_cultivo
   SET dimensiones_texto = '150 m x 185 m',
       superficie_m2 = 27750.00,
       tuneles = 15,
       lineas_totales = 148,
       macetas_totales = 20750,
       plantas_totales = 20750,
       motivo_ajuste = 'Actualización oficial Grower (150x185m, 15 túneles, 148 líneas, 20,750 plantas)'
 WHERE modulo_codigo = 'BIO-ARAND-M2.2' AND activo = TRUE;
