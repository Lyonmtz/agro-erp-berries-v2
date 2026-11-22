-- ============================================================================
-- 12_schema_config_operativa_comercial.sql
-- Configuracion parametrizable y versionada por modulo, ciclo y esquema
-- multi-comercializador (Mastronardi, Hortifrut sin exclusividad, canales
-- adicionales y venta nacional directa). Cero valores hardcodeados.
--
-- Incluye:
--   1. Estandar Frambuesa actualizado a 240 cajas/tarima CHEP (reemplaza 200).
--   2. Alta de variedad confirmada Fresa Victor (100% M21 y M22).
--   3. Tabla versionada config_modulos_cultivo:
--        * Frambuesa NFA (Diamond Jubilee, Modulo 1.1): 13 tuneles x 8 tramos
--          de 180 m x 327 macetas/tramo (0.55 m, FLOOR_BASE_327) = 2,616
--          macetas/tunel = 34,008 macetas totales x 2 plantas = 68,016 plantas;
--          merma 3.0% a 5.0% ajustable por embarque; 240 cajas/tarima CHEP.
--        * Arandano BIO (100% Azra Blue, Modulos 1.2, 2.1, 2.2): 66,000 plantas
--          en maceta 35L (base editable 22,000/modulo), merma umbral 1.0%,
--          orden escalonado de entrada a cosecha 2.1 -> 1.2 -> 2.2 (editable).
--        * Fresa NFA (100% Victor, Modulos 21 y 22): canaleta elevada slab coco,
--          rango 8 a 9 plantas/slab editable, merma umbral 5.0%, presentaciones
--          nacionales Media Libra (0.5 lb / 8 oz) y Una Libra (1.0 lb / 16 oz).
--   4. Modelo multi-comercializador (contratos_comerciales_config,
--      presentaciones_empaque_config, contratos_adeudos_diferidos,
--      contratos_adeudos_amortizaciones y contratos_material_consignado_conciliacion):
--        * Mastronardi: $19.00 USD/caja fijo, 4 semanas gracia (0% retencion),
--          deduccion posterior configurable, adeudo historico $58,505.35 USD
--          en cuenta diferida estrictamente separada.
--        * Hortifrut (~30% sin exclusividad, cooler Parque Industrial El Venado,
--          Carr. Irapuato-Abasolo): 6 presentaciones configurables (6oz 2.04kg/240,
--          12x18oz 6.12kg/100, Pinta 11oz 3.70kg/108, Japon 4.4oz 1.50kg,
--          11oz Japon 3.75kg, Jumbo >=19mm 9.8oz Naturipe tope 3.5t 190-198 cajas),
--          sobrepeso +3.0% por deshidratacion (pago sobre peso neto), tarifa de
--          preenfrio facturada aparte, material consignado con retencion $1.00 MXN/caja
--          y conciliacion de cierre, ciclo semanal Dom-Sab (S1 entrega, S2 cont.,
--          S3 factura, martes S4 deposito), etiqueta 2 lineas por fecha de cosecha
--          y control de dias folio (>3 dias alerta/bloqueo, vida anaquel 15 dias).
-- ============================================================================

-- 1. Estandar de empaque Frambuesa -> 240 cajas/tarima CHEP (actualiza valor previo 200)
ALTER TABLE cultivos
    ALTER COLUMN cajas_por_tarima SET DEFAULT 240;

UPDATE cultivos
   SET cajas_por_tarima = 240
 WHERE codigo = 'FRAMB' AND cajas_por_tarima <> 240;

-- 2. Variedad confirmada Victor para Fresa (NFA M21 y M22) y sincronia basica de lotes
INSERT INTO variedades_cultivo (
    cultivo_id, codigo, nombre, cohorte, presentacion_planta_default,
    codigo_genetico, casa_genetica, confirmado_tecnico, fuente_documental, notas
)
SELECT
    c.id,
    'FRESA-VICTOR',
    'Victor',
    'TEMPORAL',
    'RAIZ_DESNUDA',
    'VICTOR',
    'UC Davis',
    TRUE,
    'Configuracion operativa vigente ciclo 2026-2027 (M21 y M22 100% Victor en canaleta elevada slab coco)',
    '100% variedad Victor en Modulos 21 y 22; canaleta elevada con slab de fibra de coco, 8-9 plantas/slab, merma umbral 5.0%.'
FROM cultivos c
WHERE c.codigo = 'FRESA'
ON CONFLICT (codigo) DO UPDATE SET
    nombre             = EXCLUDED.nombre,
    confirmado_tecnico = TRUE,
    fuente_documental  = EXCLUDED.fuente_documental,
    notas              = EXCLUDED.notas,
    activo             = TRUE;

UPDATE lotes_produccion
   SET variedad        = 'Victor',
       variedad_id     = (SELECT id FROM variedades_cultivo WHERE codigo = 'FRESA-VICTOR'),
       contenedor_tipo = 'SLAB_FIBRA_COCO_CANALETA_ELEVADA'
 WHERE codigo_lote IN ('NFA-FRESA-M21', 'NFA-FRESA-M22');

UPDATE lotes_produccion
   SET variedad        = 'Azra Blue',
       contenedor_tipo = 'MACETA_35L',
       total_macetas   = 22000
 WHERE codigo_lote IN ('BIO-ARAND-M1.2', 'BIO-ARAND-M2.1', 'BIO-ARAND-M2.2');

UPDATE lotes_produccion
   SET numero_tuneles  = 13,
       total_macetas   = 34008
 WHERE codigo_lote = 'NFA-FRAMB-M1.1';

-- 3. Tabla versionada de configuracion operativa por modulo y ciclo
CREATE TABLE IF NOT EXISTS config_modulos_cultivo (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    empresa_id INT NOT NULL REFERENCES empresas(id),
    cultivo_id INT NOT NULL REFERENCES cultivos(id),
    lote_id INT REFERENCES lotes_produccion(id),
    modulo_codigo VARCHAR(40) NOT NULL,
    modulo_nombre VARCHAR(80) NOT NULL,
    ciclo_clave VARCHAR(30) NOT NULL,
    variedad_nombre VARCHAR(100) NOT NULL,
    porcentaje_variedad NUMERIC(5,2) NOT NULL DEFAULT 100.00 CHECK (porcentaje_variedad > 0 AND porcentaje_variedad <= 100),
    sistema_cultivo VARCHAR(60) NOT NULL,
    contenedor_especificacion VARCHAR(80),
    orden_entrada_cosecha INT CHECK (orden_entrada_cosecha IS NULL OR orden_entrada_cosecha >= 1),
    -- Geometria y densidad parametrizable
    tuneles INT CHECK (tuneles IS NULL OR tuneles > 0),
    lineas_por_tunel INT CHECK (lineas_por_tunel IS NULL OR lineas_por_tunel > 0),
    lados_por_linea INT CHECK (lados_por_linea IS NULL OR lados_por_linea > 0),
    tramos_por_tunel INT CHECK (tramos_por_tunel IS NULL OR tramos_por_tunel > 0),
    largo_tramo_m NUMERIC(8,2) CHECK (largo_tramo_m IS NULL OR largo_tramo_m > 0),
    espaciamiento_m NUMERIC(6,3) CHECK (espaciamiento_m IS NULL OR espaciamiento_m > 0),
    criterio_calculo_densidad VARCHAR(40) NOT NULL DEFAULT 'DIRECTO' CHECK (
        criterio_calculo_densidad IN (
            'FLOOR_55CM',
            'FLOOR_BASE_327',
            'GEOMETRIA_TRAMO',
            'DIRECTO_MACETA_35L',
            'RANGO_PLANTAS_SLAB',
            'DIRECTO'
        )
    ),
    macetas_por_tramo INT CHECK (macetas_por_tramo IS NULL OR macetas_por_tramo > 0),
    macetas_por_tunel INT CHECK (macetas_por_tunel IS NULL OR macetas_por_tunel > 0),
    macetas_totales INT CHECK (macetas_totales IS NULL OR macetas_totales >= 0),
    plantas_por_maceta NUMERIC(6,2) CHECK (plantas_por_maceta IS NULL OR plantas_por_maceta > 0),
    plantas_totales INT NOT NULL DEFAULT 0 CHECK (plantas_totales >= 0),
    -- Parametros especificos para canaleta elevada / slab (Fresa u otros)
    slabs_totales INT CHECK (slabs_totales IS NULL OR slabs_totales >= 0),
    plantas_por_slab_min NUMERIC(5,2) CHECK (plantas_por_slab_min IS NULL OR plantas_por_slab_min > 0),
    plantas_por_slab_max NUMERIC(5,2) CHECK (plantas_por_slab_max IS NULL OR plantas_por_slab_max > 0),
    plantas_por_slab_objetivo NUMERIC(5,2) CHECK (plantas_por_slab_objetivo IS NULL OR plantas_por_slab_objetivo > 0),
    CHECK (
        plantas_por_slab_min IS NULL
        OR plantas_por_slab_max IS NULL
        OR plantas_por_slab_max >= plantas_por_slab_min
    ),
    -- Mermas y estandar de empaque
    merma_recepcion_min_pct NUMERIC(5,2) CHECK (merma_recepcion_min_pct IS NULL OR (merma_recepcion_min_pct >= 0 AND merma_recepcion_min_pct <= 100)),
    merma_recepcion_max_pct NUMERIC(5,2) CHECK (merma_recepcion_max_pct IS NULL OR (merma_recepcion_max_pct >= 0 AND merma_recepcion_max_pct <= 100)),
    CHECK (
        merma_recepcion_min_pct IS NULL
        OR merma_recepcion_max_pct IS NULL
        OR merma_recepcion_max_pct >= merma_recepcion_min_pct
    ),
    merma_umbral_pct NUMERIC(5,2) NOT NULL CHECK (merma_umbral_pct >= 0 AND merma_umbral_pct <= 100),
    merma_ajustable_por_embarque BOOLEAN NOT NULL DEFAULT FALSE,
    cajas_por_tarima INT NOT NULL DEFAULT 240 CHECK (cajas_por_tarima > 0),
    tipo_tarima VARCHAR(30) NOT NULL DEFAULT 'CHEP',
    -- Versionado y trazabilidad
    version_num INT NOT NULL DEFAULT 1 CHECK (version_num >= 1),
    vigente_desde DATE NOT NULL DEFAULT CURRENT_DATE,
    vigente_hasta DATE,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    motivo_ajuste TEXT NOT NULL DEFAULT 'Configuración inicial parametrizable de ciclo',
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    creado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_config_modulo_vigente
    ON config_modulos_cultivo (empresa_id, modulo_codigo, ciclo_clave)
    WHERE activo = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_config_modulo_version
    ON config_modulos_cultivo (empresa_id, modulo_codigo, ciclo_clave, version_num);

CREATE INDEX IF NOT EXISTS ix_config_modulo_lookup
    ON config_modulos_cultivo (empresa_id, cultivo_id, activo, ciclo_clave);

-- 4. Tabla versionada multi-comercializador (contratos, canales y reglas comerciales)
CREATE TABLE IF NOT EXISTS contratos_comerciales_config (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    empresa_id INT NOT NULL REFERENCES empresas(id),
    cultivo_id INT NOT NULL REFERENCES cultivos(id),
    codigo_contrato VARCHAR(50) NOT NULL,
    comprador_nombre VARCHAR(120) NOT NULL,
    canal_tipo VARCHAR(35) NOT NULL DEFAULT 'EXPORTACION_CONTRATO' CHECK (
        canal_tipo IN (
            'EXPORTACION_CONTRATO',
            'EXPORTACION_SIN_EXCLUSIVIDAD',
            'COMERCIALIZADOR_ADICIONAL',
            'VENTA_NACIONAL_DIRECTA'
        )
    ),
    exclusivo BOOLEAN NOT NULL DEFAULT FALSE,
    participacion_objetivo_pct NUMERIC(5,2) CHECK (participacion_objetivo_pct IS NULL OR (participacion_objetivo_pct > 0 AND participacion_objetivo_pct <= 100)),
    volumen_objetivo_cajas INT CHECK (volumen_objetivo_cajas IS NULL OR volumen_objetivo_cajas > 0),
    punto_entrega VARCHAR(180),
    temporada VARCHAR(30) NOT NULL,
    adendum_num INT NOT NULL DEFAULT 0 CHECK (adendum_num >= 0),
    moneda VARCHAR(10) NOT NULL DEFAULT 'USD',
    precio_fijo_caja NUMERIC(10,4) NOT NULL DEFAULT 0.0000 CHECK (precio_fijo_caja >= 0),
    precio_referencia_kg NUMERIC(10,4) CHECK (precio_referencia_kg IS NULL OR precio_referencia_kg >= 0),
    semanas_contrato_precio_fijo JSONB NOT NULL DEFAULT '[]'::jsonb,
    cajas_por_tarima_estandar INT NOT NULL DEFAULT 240 CHECK (cajas_por_tarima_estandar > 0),
    tipo_tarima VARCHAR(30) NOT NULL DEFAULT 'CHEP',
    -- Esquema de amortizacion de planta nueva (Mastronardi u otros)
    semanas_gracia_planta_nueva INT NOT NULL DEFAULT 0 CHECK (semanas_gracia_planta_nueva >= 0),
    retencion_gracia_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (retencion_gracia_pct = 0.00),
    deduccion_planta_por_caja NUMERIC(10,4) NOT NULL DEFAULT 0.0000 CHECK (deduccion_planta_por_caja >= 0),
    -- Servicio de preenfrio facturado aparte (sin alterar precio/kg de fruta)
    preenfrio_facturado_aparte BOOLEAN NOT NULL DEFAULT FALSE,
    tarifa_preenfrio_por_caja NUMERIC(10,4) NOT NULL DEFAULT 0.0000 CHECK (tarifa_preenfrio_por_caja >= 0),
    moneda_preenfrio VARCHAR(10) NOT NULL DEFAULT 'MXN',
    -- Material consignado y retencion por caja (cierre de temporada factura solo diferencias reales)
    material_en_consignacion BOOLEAN NOT NULL DEFAULT FALSE,
    retencion_material_por_caja NUMERIC(10,4) NOT NULL DEFAULT 0.0000 CHECK (retencion_material_por_caja >= 0),
    moneda_retencion_material VARCHAR(10) NOT NULL DEFAULT 'MXN',
    conciliacion_material_cierre_temporada BOOLEAN NOT NULL DEFAULT FALSE,
    -- Ciclo de liquidacion semanal (ej. Dom-Sab: S1 entrega, S2 cont., S3 factura, martes S4 deposito)
    ciclo_semana_inicio_dia VARCHAR(15) NOT NULL DEFAULT 'DOMINGO',
    ciclo_semana_fin_dia VARCHAR(15) NOT NULL DEFAULT 'SABADO',
    ciclo_base_fecha VARCHAR(30) NOT NULL DEFAULT 'RECEPCION_COOLER',
    semana_facturacion_offset INT NOT NULL DEFAULT 2 CHECK (semana_facturacion_offset >= 0),
    semana_deposito_offset INT NOT NULL DEFAULT 3 CHECK (semana_deposito_offset >= 0),
    dia_deposito VARCHAR(15) NOT NULL DEFAULT 'MARTES',
    -- Trazabilidad etiqueta 2 lineas y control de dias folio (vida de anaquel)
    requiere_etiqueta_2_lineas BOOLEAN NOT NULL DEFAULT FALSE,
    vida_anaquel_dias INT NOT NULL DEFAULT 15 CHECK (vida_anaquel_dias > 0),
    dias_transito_destino INT NOT NULL DEFAULT 8 CHECK (dias_transito_destino >= 0),
    dias_venta_anaquel_min INT NOT NULL DEFAULT 7 CHECK (dias_venta_anaquel_min >= 0),
    dias_venta_anaquel_max INT NOT NULL DEFAULT 8 CHECK (dias_venta_anaquel_max >= 0),
    max_dias_folio_cosecha_a_cooler INT NOT NULL DEFAULT 3 CHECK (max_dias_folio_cosecha_a_cooler >= 0),
    accion_exceso_dias_folio VARCHAR(15) NOT NULL DEFAULT 'BLOQUEAR' CHECK (
        accion_exceso_dias_folio IN ('ALERTA', 'BLOQUEAR')
    ),
    frecuencia_embarque_sugerida JSONB NOT NULL DEFAULT '["MARTES","JUEVES","SABADO"]'::jsonb,
    vigente_desde DATE NOT NULL,
    vigente_hasta DATE,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    motivo_cambio TEXT NOT NULL DEFAULT 'Contrato comercial base de temporada',
    notas TEXT,
    creado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_contrato_comercial_activo
    ON contratos_comerciales_config (empresa_id, codigo_contrato)
    WHERE activo = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_contrato_comercial_adendum
    ON contratos_comerciales_config (empresa_id, codigo_contrato, adendum_num);

-- 5. Presentaciones de empaque y factores kg_netos_por_caja / estiba / sobrepeso (versionadas)
CREATE TABLE IF NOT EXISTS presentaciones_empaque_config (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    empresa_id INT NOT NULL REFERENCES empresas(id),
    cultivo_id INT NOT NULL REFERENCES cultivos(id),
    contrato_id UUID REFERENCES contratos_comerciales_config(id),
    codigo_presentacion VARCHAR(50) NOT NULL,
    nombre_presentacion VARCHAR(120) NOT NULL,
    categoria_calibre VARCHAR(40) NOT NULL CHECK (
        categoria_calibre IN ('STANDARD', 'STANDARD_JAPON', 'JUMBO', 'NACIONAL', 'EXPORTACION_GENERAL')
    ),
    calibre_min_mm NUMERIC(5,2) CHECK (calibre_min_mm IS NULL OR calibre_min_mm > 0),
    calibre_max_mm NUMERIC(5,2) CHECK (calibre_max_mm IS NULL OR calibre_max_mm > 0),
    CHECK (calibre_min_mm IS NULL OR calibre_max_mm IS NULL OR calibre_max_mm >= calibre_min_mm),
    formato_envase VARCHAR(60) NOT NULL,
    kg_netos_por_caja NUMERIC(8,4) NOT NULL CHECK (kg_netos_por_caja > 0),
    sobrepeso_deshidratacion_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (sobrepeso_deshidratacion_pct >= 0 AND sobrepeso_deshidratacion_pct <= 50),
    estiba_max_cajas_tarima INT CHECK (estiba_max_cajas_tarima IS NULL OR estiba_max_cajas_tarima > 0),
    tipo_tarima VARCHAR(30) NOT NULL DEFAULT 'CHEP',
    etiqueta_marca_base VARCHAR(60),
    tope_operativo_transporte_ton NUMERIC(6,2) CHECK (tope_operativo_transporte_ton IS NULL OR tope_operativo_transporte_ton > 0),
    tope_operativo_cajas_min INT CHECK (tope_operativo_cajas_min IS NULL OR tope_operativo_cajas_min > 0),
    tope_operativo_cajas_max INT CHECK (tope_operativo_cajas_max IS NULL OR tope_operativo_cajas_max > 0),
    CHECK (
        tope_operativo_cajas_min IS NULL
        OR tope_operativo_cajas_max IS NULL
        OR tope_operativo_cajas_max >= tope_operativo_cajas_min
    ),
    version_num INT NOT NULL DEFAULT 1 CHECK (version_num >= 1),
    vigente_desde DATE NOT NULL DEFAULT CURRENT_DATE,
    vigente_hasta DATE,
    CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    motivo_cambio TEXT NOT NULL DEFAULT 'Presentación comercial inicial',
    notas TEXT,
    creado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_presentacion_empaque_activa
    ON presentaciones_empaque_config (empresa_id, codigo_presentacion)
    WHERE activo = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS ux_presentacion_empaque_version
    ON presentaciones_empaque_config (empresa_id, codigo_presentacion, version_num);

-- 6. Partida de adeudo diferido estrictamente separada de la retencion corriente de planta
CREATE TABLE IF NOT EXISTS contratos_adeudos_diferidos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    empresa_id INT NOT NULL REFERENCES empresas(id),
    contrato_id UUID REFERENCES contratos_comerciales_config(id),
    codigo_partida VARCHAR(50) UNIQUE NOT NULL,
    acreedor_nombre VARCHAR(120) NOT NULL,
    concepto VARCHAR(200) NOT NULL,
    moneda VARCHAR(10) NOT NULL DEFAULT 'USD',
    monto_original NUMERIC(14,2) NOT NULL CHECK (monto_original > 0),
    monto_amortizado NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (monto_amortizado >= 0),
    saldo_pendiente NUMERIC(14,2) NOT NULL CHECK (saldo_pendiente >= 0),
    CHECK (saldo_pendiente = monto_original - monto_amortizado),
    independiente_retencion_planta BOOLEAN NOT NULL DEFAULT TRUE CHECK (independiente_retencion_planta = TRUE),
    estatus VARCHAR(20) NOT NULL DEFAULT 'ACTIVO' CHECK (estatus IN ('ACTIVO', 'LIQUIDADO', 'REESTRUCTURADO')),
    creado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contratos_adeudos_amortizaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    adeudo_id UUID NOT NULL REFERENCES contratos_adeudos_diferidos(id),
    fecha_aplicacion DATE NOT NULL,
    monto_amortizacion NUMERIC(14,2) NOT NULL CHECK (monto_amortizacion > 0),
    saldo_anterior NUMERIC(14,2) NOT NULL,
    saldo_nuevo NUMERIC(14,2) NOT NULL CHECK (saldo_nuevo >= 0),
    referencia_pago VARCHAR(100) NOT NULL,
    origen_pago VARCHAR(40) NOT NULL DEFAULT 'ACUERDO_DIFERIDO' CHECK (
        origen_pago IN ('ACUERDO_DIFERIDO', 'TRANSFERENCIA_DIRECTA', 'NOTA_CREDITO_INDEPENDIENTE')
    ),
    observaciones TEXT,
    registrado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_adeudo_amortizaciones_adeudo
    ON contratos_adeudos_amortizaciones (adeudo_id, fecha_aplicacion DESC);

-- 7. Conciliacion de cierre de temporada para material en consignacion (Hortifrut)
CREATE TABLE IF NOT EXISTS contratos_material_consignado_conciliacion (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    empresa_id INT NOT NULL REFERENCES empresas(id),
    contrato_id UUID NOT NULL REFERENCES contratos_comerciales_config(id),
    temporada VARCHAR(30) NOT NULL,
    fecha_corte DATE NOT NULL,
    cajas_liquidadas_temporada INT NOT NULL CHECK (cajas_liquidadas_temporada >= 0),
    retencion_por_caja_aplicada NUMERIC(10,4) NOT NULL CHECK (retencion_por_caja_aplicada >= 0),
    retencion_acumulada_total NUMERIC(14,2) NOT NULL CHECK (retencion_acumulada_total >= 0),
    tarimas_diferencia INT NOT NULL DEFAULT 0,
    carton_diferencia INT NOT NULL DEFAULT 0,
    clamshells_diferencia INT NOT NULL DEFAULT 0,
    valor_diferencias_reales NUMERIC(14,2) NOT NULL CHECK (valor_diferencias_reales >= 0),
    saldo_neto_cierre NUMERIC(14,2) NOT NULL, -- >0 a devolver al productor, <0 saldo a facturar por merma excedente
    moneda VARCHAR(10) NOT NULL DEFAULT 'MXN',
    observaciones TEXT,
    creado_por_usuario_id UUID REFERENCES usuarios(id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Permisos RBAC (idempotentes)
INSERT INTO permisos (codigo, modulo, descripcion) VALUES
    ('config_operativa.leer',     'config_operativa', 'Consultar configuracion parametrizable de modulos, presentaciones, trazabilidad y contratos comerciales'),
    ('config_operativa.escribir', 'config_operativa', 'Crear/versionar densidades por modulo, presentaciones, contratos comerciales y adeudos/conciliaciones')
ON CONFLICT (codigo) DO UPDATE SET
    modulo      = EXCLUDED.modulo,
    descripcion = EXCLUDED.descripcion;

INSERT INTO roles_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r
JOIN permisos p ON (
    (r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA', 'GERENTE_OPERACIONES', 'CONTABILIDAD') AND p.codigo IN (
        'config_operativa.leer', 'config_operativa.escribir'
    ))
    OR (r.codigo IN ('JEFE_RH', 'TECNICO_INOCUIDAD', 'SUPERVISOR_CAMPO') AND p.codigo = 'config_operativa.leer')
)
ON CONFLICT DO NOTHING;

-- 9. Seeds idempotentes de configuracion operativa por modulo (ciclo 2026-2027)
-- 9A-1. Frambuesa NFA — Modulos 1 al 8 (10 tuneles x 4 lineas x 137 macetas [65 N + 72 S] = 5,480 macetas / 10,960 plantas c/u -> 43,840 macetas / 87,680 plantas)
INSERT INTO config_modulos_cultivo (
    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
    orden_entrada_cosecha,
    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel, largo_tramo_m,
    espaciamiento_m, criterio_calculo_densidad, macetas_por_tramo, macetas_por_tunel,
    macetas_totales, plantas_por_maceta, plantas_totales,
    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
    version_num, vigente_desde, activo, motivo_ajuste, metadata_json
)
SELECT
    e.id, c.id, l.id, v.mod_cod, v.mod_nom, '2026-2027',
    'Diamond Jubilee', 100.00, 'MACETA_LINEA_TUNEL', 'Maceta 7L fibra de coco',
    v.ord,
    10, 4, 2, 4, 76.00,
    0.550, 'FLOOR_55CM', 137, 548,
    5480, 2.00, 10960,
    3.00, 5.00, 5.00,
    TRUE, 240, 'CHEP',
    1, DATE '2026-11-01', TRUE,
    'Base tecnica M1-M8: 10 tuneles (9.60m, 7,296 m2) x 4 lineas x (Norte 36m=65 + Sur 40m=72 = 137 macetas/linea a 0.55m FLOOR_55CM) = 548/tunel = 5,480 macetas / 10,960 plantas.',
    '{"ancho_tunel_m": 9.60, "superficie_m2": 7296.0, "largo_norte_m": 36, "macetas_norte_linea": 65, "largo_sur_m": 40, "macetas_sur_linea": 72}'::jsonb
FROM (VALUES
    ('NFA-FRAMB-M01', 'Módulo 1', 2),
    ('NFA-FRAMB-M02', 'Módulo 2', 3),
    ('NFA-FRAMB-M03', 'Módulo 3', 4),
    ('NFA-FRAMB-M04', 'Módulo 4', 5),
    ('NFA-FRAMB-M05', 'Módulo 5', 6),
    ('NFA-FRAMB-M06', 'Módulo 6', 7),
    ('NFA-FRAMB-M07', 'Módulo 7', 8),
    ('NFA-FRAMB-M08', 'Módulo 8', 9)
) AS v(mod_cod, mod_nom, ord)
JOIN empresas e ON e.clave = 'NFA'
JOIN cultivos c ON c.codigo = 'FRAMB'
LEFT JOIN lotes_produccion l ON l.codigo_lote = v.mod_cod
WHERE NOT EXISTS (
    SELECT 1 FROM config_modulos_cultivo x
    WHERE x.empresa_id = e.id AND x.modulo_codigo = v.mod_cod AND x.ciclo_clave = '2026-2027'
);

-- 9A-2. Frambuesa NFA — Modulos 9, 10 y 11 (9 tuneles x 4 lineas x 137 macetas = 4,932 macetas / 9,864 plantas c/u -> 14,796 macetas / 29,592 plantas)
INSERT INTO config_modulos_cultivo (
    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
    orden_entrada_cosecha,
    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel, largo_tramo_m,
    espaciamiento_m, criterio_calculo_densidad, macetas_por_tramo, macetas_por_tunel,
    macetas_totales, plantas_por_maceta, plantas_totales,
    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
    version_num, vigente_desde, activo, motivo_ajuste, metadata_json
)
SELECT
    e.id, c.id, l.id, v.mod_cod, v.mod_nom, '2026-2027',
    'Diamond Jubilee', 100.00, 'MACETA_LINEA_TUNEL', 'Maceta 7L fibra de coco',
    v.ord,
    9, 4, 2, 4, 76.00,
    0.550, 'FLOOR_55CM', 137, 548,
    4932, 2.00, 9864,
    3.00, 5.00, 5.00,
    TRUE, 240, 'CHEP',
    1, DATE '2026-11-01', TRUE,
    'Base tecnica M9-M11: 9 tuneles (9.60m, 6,566.4 m2) x 4 lineas x (Norte 36m=65 + Sur 40m=72 = 137 macetas/linea a 0.55m FLOOR_55CM) = 548/tunel = 4,932 macetas / 9,864 plantas.',
    '{"ancho_tunel_m": 9.60, "superficie_m2": 6566.4, "largo_norte_m": 36, "macetas_norte_linea": 65, "largo_sur_m": 40, "macetas_sur_linea": 72}'::jsonb
FROM (VALUES
    ('NFA-FRAMB-M09', 'Módulo 9',  10),
    ('NFA-FRAMB-M10', 'Módulo 10', 11),
    ('NFA-FRAMB-M11', 'Módulo 11', 12)
) AS v(mod_cod, mod_nom, ord)
JOIN empresas e ON e.clave = 'NFA'
JOIN cultivos c ON c.codigo = 'FRAMB'
LEFT JOIN lotes_produccion l ON l.codigo_lote = v.mod_cod
WHERE NOT EXISTS (
    SELECT 1 FROM config_modulos_cultivo x
    WHERE x.empresa_id = e.id AND x.modulo_codigo = v.mod_cod AND x.ciclo_clave = '2026-2027'
);

-- 9A-3. Frambuesa NFA — Diamond Jubilee — Modulo 1.1 (Gran total Frambuesa: 92,644 macetas / 185,288 plantas)
INSERT INTO config_modulos_cultivo (
    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
    orden_entrada_cosecha,
    tuneles, lineas_por_tunel, lados_por_linea, tramos_por_tunel, largo_tramo_m,
    espaciamiento_m, criterio_calculo_densidad, macetas_por_tramo, macetas_por_tunel,
    macetas_totales, plantas_por_maceta, plantas_totales,
    merma_recepcion_min_pct, merma_recepcion_max_pct, merma_umbral_pct,
    merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
    version_num, vigente_desde, activo, motivo_ajuste, metadata_json
)
SELECT
    e.id, c.id, l.id, 'NFA-FRAMB-M1.1', 'Módulo 1.1', '2026-2027',
    'Diamond Jubilee', 100.00, 'MACETA_LINEA_TUNEL', 'Maceta 7L',
    1,
    13, 4, 2, 8, 180.00,
    0.550, 'FLOOR_BASE_327', 327, 2616,
    34008, 2.00, 68016,
    3.00, 5.00, 5.00,
    TRUE, 240, 'CHEP',
    1, DATE '2026-11-01', TRUE,
    'Base tecnica Modulo 1.1: 13 tuneles x 4 lineas x 2 lados (Norte/Sur) = 8 tramos de 180m x 327 macetas (0.55m, FLOOR_BASE_327) = 34,008 macetas / 68,016 plantas; 240 cajas/tarima CHEP.',
    '{"lados": ["NORTE", "SUR"], "estandar_empaque": "240 cajas/tarima CHEP"}'::jsonb
FROM empresas e
JOIN cultivos c ON c.codigo = 'FRAMB'
LEFT JOIN lotes_produccion l ON l.codigo_lote = 'NFA-FRAMB-M1.1'
WHERE e.clave = 'NFA'
  AND NOT EXISTS (
      SELECT 1 FROM config_modulos_cultivo x
      WHERE x.empresa_id = e.id AND x.modulo_codigo = 'NFA-FRAMB-M1.1' AND x.ciclo_clave = '2026-2027'
  );

-- 9B. Arandano BIO — 100% variedad Azra Blue — Modulos 1.2, 2.1 y 2.2 (orden escalonado 2.1 -> 1.2 -> 2.2)
INSERT INTO config_modulos_cultivo (
    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
    orden_entrada_cosecha,
    criterio_calculo_densidad, macetas_totales, plantas_por_maceta, plantas_totales,
    merma_umbral_pct, merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
    version_num, vigente_desde, activo, motivo_ajuste, metadata_json
)
SELECT
    e.id, c.id, l.id, v.mod_cod, v.mod_nom, '2026-2027',
    'Azra Blue', 100.00, 'MACETA_35L', 'Maceta 35L',
    v.orden_cosecha,
    'DIRECTO_MACETA_35L', 22000, 1.00, 22000,
    1.00, FALSE, 240, 'CHEP',
    1, DATE '2026-11-01', TRUE,
    'Base tecnica Arandano BIO 100% Azra Blue: 66,000 plantas totales en maceta 35L (22,000/modulo editable), umbral merma 1.0% y entrada escalonada 2.1 -> 1.2 -> 2.2.',
    '{"meta_total_empresa_plantas": 66000, "volumen_maceta_l": 35, "secuencia_cosecha_base": ["BIO-ARAND-M2.1","BIO-ARAND-M1.2","BIO-ARAND-M2.2"]}'::jsonb
FROM (VALUES
    ('BIO-ARAND-M2.1', 'Módulo 2.1', 1),
    ('BIO-ARAND-M1.2', 'Módulo 1.2', 2),
    ('BIO-ARAND-M2.2', 'Módulo 2.2', 3)
) AS v(mod_cod, mod_nom, orden_cosecha)
JOIN empresas e ON e.clave = 'BIO'
JOIN cultivos c ON c.codigo = 'ARAND'
LEFT JOIN lotes_produccion l ON l.codigo_lote = v.mod_cod
WHERE NOT EXISTS (
    SELECT 1 FROM config_modulos_cultivo x
    WHERE x.empresa_id = e.id AND x.modulo_codigo = v.mod_cod AND x.ciclo_clave = '2026-2027'
);

-- 9C. Fresa NFA — 100% variedad Victor — Modulos 21 y 22 (canaleta elevada slab coco, 8-9 plantas/slab, merma 5.0%)
INSERT INTO config_modulos_cultivo (
    empresa_id, cultivo_id, lote_id, modulo_codigo, modulo_nombre, ciclo_clave,
    variedad_nombre, porcentaje_variedad, sistema_cultivo, contenedor_especificacion,
    orden_entrada_cosecha,
    criterio_calculo_densidad, slabs_totales, plantas_por_slab_min, plantas_por_slab_max,
    plantas_por_slab_objetivo, plantas_totales,
    merma_umbral_pct, merma_ajustable_por_embarque, cajas_por_tarima, tipo_tarima,
    version_num, vigente_desde, activo, motivo_ajuste, metadata_json
)
SELECT
    e.id, c.id, l.id, v.mod_cod, v.mod_nom, '2026-2027',
    'Victor', 100.00, 'CANALETA_ELEVADA_SLAB_COCO', 'Slab de fibra de coco en canaleta elevada',
    v.orden_cosecha,
    'RANGO_PLANTAS_SLAB', 6000, 8.00, 9.00,
    8.50, 51000,
    5.00, FALSE, 120, 'CHEP',
    1, DATE '2026-11-01', TRUE,
    'Base tecnica Fresa NFA 100% Victor: canaleta elevada slab coco, 8-9 plantas/slab editable, umbral merma 5.0%, presentaciones Media Libra (0.5 lb / 8 oz) y Una Libra (1.0 lb / 16 oz).',
    '{"estructura": "CANALETA_ELEVADA", "sustrato": "FIBRA_DE_COCO", "presentaciones_nacionales": ["Media Libra (0.5 lb / 8 oz)", "Una Libra (1.0 lb / 16 oz)"]}'::jsonb
FROM (VALUES
    ('NFA-FRESA-M21', 'Módulo 21', 1),
    ('NFA-FRESA-M22', 'Módulo 22', 2)
) AS v(mod_cod, mod_nom, orden_cosecha)
JOIN empresas e ON e.clave = 'NFA'
JOIN cultivos c ON c.codigo = 'FRESA'
LEFT JOIN lotes_produccion l ON l.codigo_lote = v.mod_cod
WHERE NOT EXISTS (
    SELECT 1 FROM config_modulos_cultivo x
    WHERE x.empresa_id = e.id AND x.modulo_codigo = v.mod_cod AND x.ciclo_clave = '2026-2027'
);

-- 10. Seeds multi-comercializador: Mastronardi, Hortifrut (sin exclusividad ~30%) y Venta Nacional Fresa
-- 10A. Mastronardi Produce Limited (Frambuesa NFA)
INSERT INTO contratos_comerciales_config (
    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
    exclusivo, participacion_objetivo_pct, punto_entrega, temporada, adendum_num,
    moneda, precio_fijo_caja, semanas_contrato_precio_fijo,
    cajas_por_tarima_estandar, tipo_tarima,
    semanas_gracia_planta_nueva, retencion_gracia_pct, deduccion_planta_por_caja,
    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja,
    material_en_consignacion, retencion_material_por_caja, conciliacion_material_cierre_temporada,
    vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, 'MPL-FRAMB-2026-2027', 'Mastronardi Produce Limited', 'EXPORTACION_CONTRATO',
    FALSE, 100.00, 'Punto de acopio / embarque Mastronardi', '2026-2027', 0,
    'USD', 19.0000, '["S01","S02","S03","S04","S05","S06","S07","S08","S09","S10","S11","S12"]'::jsonb,
    240, 'CHEP',
    4, 0.00, 2.5000,
    FALSE, 0.0000,
    FALSE, 0.0000, FALSE,
    DATE '2026-11-01', TRUE,
    'Contrato comercial Mastronardi 2026-2027: precio fijo $19.00 USD/caja, 4 semanas iniciales de gracia (0% retencion) y deduccion posterior configurable.',
    'Adeudo historico de $58,505.35 USD estrictamente separado en contratos_adeudos_diferidos.'
FROM empresas e
JOIN cultivos c ON c.codigo = 'FRAMB'
WHERE e.clave = 'NFA'
  AND NOT EXISTS (
      SELECT 1 FROM contratos_comerciales_config x
      WHERE x.empresa_id = e.id AND x.codigo_contrato = 'MPL-FRAMB-2026-2027'
  );

INSERT INTO contratos_adeudos_diferidos (
    empresa_id, contrato_id, codigo_partida, acreedor_nombre, concepto,
    moneda, monto_original, monto_amortizado, saldo_pendiente,
    independiente_retencion_planta, estatus
)
SELECT
    e.id,
    cc.id,
    'MPL-ADEUDO-HIST-2026',
    'Mastronardi Produce Limited',
    'Adeudo histórico diferido separado de la retención semanal corriente de planta nueva',
    'USD',
    58505.35,
    0.00,
    58505.35,
    TRUE,
    'ACTIVO'
FROM empresas e
JOIN contratos_comerciales_config cc
  ON cc.empresa_id = e.id AND cc.codigo_contrato = 'MPL-FRAMB-2026-2027' AND cc.activo = TRUE
WHERE e.clave = 'NFA'
ON CONFLICT (codigo_partida) DO NOTHING;

-- 10B. Hortifrut (Arandano BIO, ~30% sin exclusividad, cooler Parque Industrial El Venado, Carr. Irapuato-Abasolo)
INSERT INTO contratos_comerciales_config (
    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
    exclusivo, participacion_objetivo_pct, punto_entrega, temporada, adendum_num,
    moneda, precio_fijo_caja, precio_referencia_kg,
    cajas_por_tarima_estandar, tipo_tarima,
    semanas_gracia_planta_nueva, retencion_gracia_pct, deduccion_planta_por_caja,
    preenfrio_facturado_aparte, tarifa_preenfrio_por_caja, moneda_preenfrio,
    material_en_consignacion, retencion_material_por_caja, moneda_retencion_material,
    conciliacion_material_cierre_temporada,
    ciclo_semana_inicio_dia, ciclo_semana_fin_dia, ciclo_base_fecha,
    semana_facturacion_offset, semana_deposito_offset, dia_deposito,
    requiere_etiqueta_2_lineas, vida_anaquel_dias, dias_transito_destino,
    dias_venta_anaquel_min, dias_venta_anaquel_max,
    max_dias_folio_cosecha_a_cooler, accion_exceso_dias_folio, frecuencia_embarque_sugerida,
    vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, 'HF-ARAND-2026-2027', 'Hortifrut', 'EXPORTACION_SIN_EXCLUSIVIDAD',
    FALSE, 30.00, 'Cooler Parque Industrial El Venado, Carr. Irapuato-Abasolo', '2026-2027', 0,
    'USD', 0.0000, 6.5000,
    240, 'CHEP',
    0, 0.00, 0.0000,
    TRUE, 8.5000, 'MXN',
    TRUE, 1.0000, 'MXN',
    TRUE,
    'DOMINGO', 'SABADO', 'RECEPCION_COOLER',
    2, 3, 'MARTES',
    TRUE, 15, 8,
    7, 8,
    3, 'BLOQUEAR', '["MARTES","JUEVES","SABADO"]'::jsonb,
    DATE '2026-11-01', TRUE,
    'Esquema Hortifrut sin exclusividad (~30% volumen Arandano BIO): entrega cooler Parque Industrial El Venado, sobrepeso +3%, preenfrio aparte, material consignado ($1.00 MXN/caja), ciclo Dom-Sab deposito martes S4 y control dias folio <=3.',
    'Etiqueta 2 lineas basada estrictamente en FECHA DE COSECHA: L1=MMDDAA+SS, L2=PPPP+H+VVV.'
FROM empresas e
JOIN cultivos c ON c.codigo = 'ARAND'
WHERE e.clave = 'BIO'
  AND NOT EXISTS (
      SELECT 1 FROM contratos_comerciales_config x
      WHERE x.empresa_id = e.id AND x.codigo_contrato = 'HF-ARAND-2026-2027'
  );

-- 10C. Venta Nacional Directa (Fresa NFA — Victor)
INSERT INTO contratos_comerciales_config (
    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
    exclusivo, participacion_objetivo_pct, punto_entrega, temporada, adendum_num,
    moneda, precio_fijo_caja, cajas_por_tarima_estandar, tipo_tarima,
    vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, 'NAC-FRESA-2026-2027', 'Mercado Nacional Directo', 'VENTA_NACIONAL_DIRECTA',
    FALSE, 100.00, 'Empaque / Distribución Nacional NFA', '2026-2027', 0,
    'MXN', 0.0000, 120, 'CHEP',
    DATE '2026-11-01', TRUE,
    'Canal nacional Fresa Victor (presentaciones Media Libra 0.5 lb / 8 oz y Una Libra 1.0 lb / 16 oz).',
    'Permite asignar precios y ventanas comerciales semanales sin exclusividad.'
FROM empresas e
JOIN cultivos c ON c.codigo = 'FRESA'
WHERE e.clave = 'NFA'
  AND NOT EXISTS (
      SELECT 1 FROM contratos_comerciales_config x
      WHERE x.empresa_id = e.id AND x.codigo_contrato = 'NAC-FRESA-2026-2027'
  );

-- 10D. Venta Nacional Directa (Frambuesa NFA)
INSERT INTO contratos_comerciales_config (
    empresa_id, cultivo_id, codigo_contrato, comprador_nombre, canal_tipo,
    exclusivo, participacion_objetivo_pct, punto_entrega, temporada, adendum_num,
    moneda, precio_fijo_caja, cajas_por_tarima_estandar, tipo_tarima,
    vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, 'NAC-FRAMB-2026-2027', 'Mercado Nacional Directo Frambuesa', 'VENTA_NACIONAL_DIRECTA',
    FALSE, 10.00, 'Empaque / Distribución Nacional NFA', '2026-2027', 0,
    'MXN', 0.0000, 240, 'CHEP',
    DATE '2026-11-01', TRUE,
    'Canal complementario de venta nacional directa por caja para Frambuesa NFA.',
    'Complementario al contrato de exportación Mastronardi.'
FROM empresas e
JOIN cultivos c ON c.codigo = 'FRAMB'
WHERE e.clave = 'NFA'
  AND NOT EXISTS (
      SELECT 1 FROM contratos_comerciales_config x
      WHERE x.empresa_id = e.id AND x.codigo_contrato = 'NAC-FRAMB-2026-2027'
  );

-- 11. Seeds de Presentaciones de Empaque (Hortifrut Arandano + Nacional Fresa)
-- 11A. 6 presentaciones Hortifrut Arandano BIO (todas con sobrepeso deshidratacion +3.0%)
INSERT INTO presentaciones_empaque_config (
    empresa_id, cultivo_id, contrato_id, codigo_presentacion, nombre_presentacion,
    categoria_calibre, calibre_min_mm, calibre_max_mm, formato_envase,
    kg_netos_por_caja, sobrepeso_deshidratacion_pct, estiba_max_cajas_tarima, tipo_tarima,
    etiqueta_marca_base, tope_operativo_transporte_ton, tope_operativo_cajas_min, tope_operativo_cajas_max,
    version_num, vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, cc.id, v.cod, v.nom,
    v.cat, v.cmin, v.cmax, v.fmt,
    v.kg, 3.00, v.estiba, 'CHEP',
    v.marca, v.ton, v.tmin, v.tmax,
    1, DATE '2026-11-01', TRUE,
    'Tabla inicial de presentaciones y factores Hortifrut (editable por vigencia)',
    v.notas
FROM (VALUES
    ('HF-ARAND-STD-6OZ',      'Standard 6 oz (12–18.9 mm)',            'STANDARD',       12.00, 18.90, '6 oz',                    2.0400, 240,  NULL,       NULL, NULL, NULL, 'Estiba maxima 240 cajas/tarima CHEP; sobrepeso empaque +3.0%.'),
    ('HF-ARAND-STD-12X18OZ',  'Standard 12x18 oz (12–18.9 mm)',        'STANDARD',       12.00, 18.90, '12x18 oz',                6.1200, 100,  NULL,       NULL, NULL, NULL, 'Estiba maxima 100 cajas/tarima CHEP; sobrepeso empaque +3.0%.'),
    ('HF-ARAND-STD-PINTA11OZ','Standard Pinta 11 oz plana/cubo',       'STANDARD',       12.00, 18.90, 'Pinta 11 oz (plana/cubo)',3.7000, 108,  NULL,       NULL, NULL, NULL, 'Estiba maxima 108 cajas/tarima CHEP; sobrepeso empaque +3.0%.'),
    ('HF-ARAND-JAP-4.4OZ',    'Standard Japón 4.4 oz (12–18.9 mm)',    'STANDARD_JAPON', 12.00, 18.90, '4.4 oz',                  1.5000, 240,  NULL,       NULL, NULL, NULL, 'Exportacion Japon 4.4 oz; 1.50 kg netos/caja; sobrepeso +3.0%.'),
    ('HF-ARAND-JAP-11OZ',     'Standard Japón 11 oz Japón (12–18.9mm)','STANDARD_JAPON', 12.00, 18.90, '11 oz Japón',             3.7500, 108,  NULL,       NULL, NULL, NULL, 'Exportacion Japon 11 oz; 3.75 kg netos/caja; sobrepeso +3.0%.'),
    ('HF-ARAND-JUMBO-9.8OZ',  'Jumbo 9.8 oz (>= 19 mm) Naturipe',      'JUMBO',          19.00, NULL,  '9.8 oz',                  3.3300, 198,  'Naturipe', 3.50, 190,  198,  'Productor foraneo etiqueta base Naturipe; peso/estiba configurables y tope operativo unidad 3.5 ton (~190-198 cajas).')
) AS v(cod, nom, cat, cmin, cmax, fmt, kg, estiba, marca, ton, tmin, tmax, notas)
JOIN empresas e ON e.clave = 'BIO'
JOIN cultivos c ON c.codigo = 'ARAND'
JOIN contratos_comerciales_config cc
  ON cc.empresa_id = e.id AND cc.codigo_contrato = 'HF-ARAND-2026-2027' AND cc.activo = TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM presentaciones_empaque_config x
    WHERE x.empresa_id = e.id AND x.codigo_presentacion = v.cod
);

-- 11B. 2 presentaciones nacionales Fresa NFA (Victor): Media Libra (0.5 lb / 8 oz) y Una Libra (1.0 lb / 16 oz)
INSERT INTO presentaciones_empaque_config (
    empresa_id, cultivo_id, contrato_id, codigo_presentacion, nombre_presentacion,
    categoria_calibre, formato_envase, kg_netos_por_caja, sobrepeso_deshidratacion_pct,
    estiba_max_cajas_tarima, tipo_tarima, version_num, vigente_desde, activo, motivo_cambio, notas
)
SELECT
    e.id, c.id, cc.id, v.cod, v.nom,
    'NACIONAL', v.fmt, v.kg, 0.00,
    120, 'CHEP', 1, DATE '2026-11-01', TRUE,
    'Presentaciones nacionales base Fresa Victor (M21 y M22)',
    v.notas
FROM (VALUES
    ('NFA-FRESA-NAC-0.5LB', 'Fresa Nacional Media Libra (0.5 lb / 8 oz)', 'Media Libra (0.5 lb / 8 oz)', 1.8144, 'Caja 8x8oz (0.5 lb por clamshell) configurable por cliente nacional.'),
    ('NFA-FRESA-NAC-1.0LB', 'Fresa Nacional Una Libra (1.0 lb / 16 oz)',  'Una Libra (1.0 lb / 16 oz)',  3.6287, 'Caja 8x1lb (1.0 lb / 16 oz por clamshell) configurable por cliente nacional.')
) AS v(cod, nom, fmt, kg, notas)
JOIN empresas e ON e.clave = 'NFA'
JOIN cultivos c ON c.codigo = 'FRESA'
JOIN contratos_comerciales_config cc
  ON cc.empresa_id = e.id AND cc.codigo_contrato = 'NAC-FRESA-2026-2027' AND cc.activo = TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM presentaciones_empaque_config x
    WHERE x.empresa_id = e.id AND x.codigo_presentacion = v.cod
);
