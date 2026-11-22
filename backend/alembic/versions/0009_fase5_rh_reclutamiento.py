"""Fase 5: RH, Reclutamiento Publico QR (?origen=), 18 Perfiles, 12 Baterias P1-A3 y Motor de Plantillas Legales Versionadas.

Revision ID: 0009_fase5_rh_reclutamiento
Revises: 0008_config_operativa_comercial
Create Date: 2026-11-22 04:50:00
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0009_fase5_rh_reclutamiento"
down_revision: Union[str, None] = "0008_config_operativa_comercial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS puestos_perfiles (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(140) NOT NULL,
        area_funcional VARCHAR(25) NOT NULL CHECK (
            area_funcional IN ('PRODUCCION', 'COSECHA', 'MANTENIMIENTO', 'ADMINISTRATIVO')
        ),
        empresa_aplicable VARCHAR(10) NOT NULL DEFAULT 'AMBAS' CHECK (
            empresa_aplicable IN ('NFA', 'BIO', 'AMBAS')
        ),
        esquema_pago_base VARCHAR(25) NOT NULL DEFAULT 'JORNAL' CHECK (
            esquema_pago_base IN ('JORNAL', 'DESTAJO', 'SUELDO_FIJO', 'ESPECIAL_EFECTIVO')
        ),
        responsabilidades TEXT NOT NULL,
        requisitos TEXT NOT NULL,
        vacante_publica_activa BOOLEAN NOT NULL DEFAULT TRUE,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS baterias_pruebas_area (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(10) UNIQUE NOT NULL,
        area_funcional VARCHAR(25) NOT NULL CHECK (
            area_funcional IN ('PRODUCCION', 'COSECHA', 'MANTENIMIENTO', 'ADMINISTRATIVO')
        ),
        nombre VARCHAR(140) NOT NULL,
        ponderacion_maxima NUMERIC(5,2) NOT NULL CHECK (ponderacion_maxima > 0 AND ponderacion_maxima <= 100),
        puntaje_minimo_aprobatorio NUMERIC(5,2) NOT NULL CHECK (puntaje_minimo_aprobatorio >= 0 AND puntaje_minimo_aprobatorio <= ponderacion_maxima),
        obligatorio BOOLEAN NOT NULL DEFAULT TRUE,
        puntaje_global_minimo_area NUMERIC(5,2) NOT NULL CHECK (puntaje_global_minimo_area > 0 AND puntaje_global_minimo_area <= 100),
        criterios_evaluacion TEXT NOT NULL,
        orden INT NOT NULL DEFAULT 1,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE SEQUENCE IF NOT EXISTS seq_solicitud_empleo_folio START 1001",
    """
    CREATE TABLE IF NOT EXISTS solicitudes_empleo (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        folio VARCHAR(20) UNIQUE NOT NULL,
        empresa_preferida VARCHAR(10) NOT NULL DEFAULT 'AMBAS' CHECK (
            empresa_preferida IN ('NFA', 'BIO', 'AMBAS')
        ),
        nombre_completo VARCHAR(180) NOT NULL,
        telefono VARCHAR(30) NOT NULL,
        telefono_whatsapp VARCHAR(30),
        email VARCHAR(120),
        curp VARCHAR(18),
        rfc VARCHAR(13),
        nss VARCHAR(15),
        domicilio TEXT,
        municipio VARCHAR(100),
        localidad VARCHAR(120),
        edad SMALLINT CHECK (edad IS NULL OR (edad >= 16 AND edad <= 85)),
        experiencia_berries TEXT,
        disponibilidad VARCHAR(80),
        area_interes VARCHAR(25) NOT NULL CHECK (
            area_interes IN ('PRODUCCION', 'COSECHA', 'MANTENIMIENTO', 'ADMINISTRATIVO')
        ),
        puesto_id INT NOT NULL REFERENCES puestos_perfiles(id),
        canal_origen VARCHAR(50) NOT NULL DEFAULT 'DIRECTO',
        esquema_pago_propuesto VARCHAR(25) NOT NULL DEFAULT 'JORNAL' CHECK (
            esquema_pago_propuesto IN ('JORNAL', 'DESTAJO', 'SUELDO_FIJO', 'ESPECIAL_EFECTIVO')
        ),
        estado VARCHAR(25) NOT NULL DEFAULT 'NUEVO' CHECK (
            estado IN ('NUEVO', 'EN_SELECCION', 'PRUEBAS_APROBADAS', 'DOCUMENTACION', 'CONTRATADO', 'DESCARTADO')
        ),
        observaciones TEXT,
        persona_id UUID REFERENCES personas(id),
        relacion_laboral_id UUID REFERENCES relaciones_laborales(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS ix_solicitudes_empleo_filtros
        ON solicitudes_empleo (area_interes, estado, canal_origen, creado_en DESC)
    """,
    """
    CREATE TABLE IF NOT EXISTS evaluaciones_candidatos (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
        prueba_id INT NOT NULL REFERENCES baterias_pruebas_area(id),
        evaluador_id UUID REFERENCES usuarios(id),
        calificacion NUMERIC(5,2) NOT NULL CHECK (calificacion >= 0 AND calificacion <= 100),
        resultado VARCHAR(15) NOT NULL CHECK (resultado IN ('APTO', 'NO_APTO', 'PENDIENTE')),
        observaciones TEXT,
        fecha_evaluacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (solicitud_id, prueba_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS expedientes_documentos (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
        tipo_documento VARCHAR(35) NOT NULL CHECK (
            tipo_documento IN (
                'INE', 'CURP', 'CSF_RFC', 'NSS_IMSS',
                'COMPROBANTE_DOMICILIO', 'ACTA_NACIMIENTO',
                'CERTIFICADO_MEDICO', 'LICENCIA_CONDUCIR'
            )
        ),
        estatus VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE' CHECK (
            estatus IN ('PENDIENTE', 'RECIBIDO', 'VALIDADO', 'NO_APLICA')
        ),
        obligatorio_segun_esquema BOOLEAN NOT NULL DEFAULT TRUE,
        ruta_archivo TEXT,
        observaciones TEXT,
        validado_por_usuario_id UUID REFERENCES usuarios(id),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (solicitud_id, tipo_documento)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS plantillas_documentos_rh (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        codigo_plantilla VARCHAR(40) NOT NULL,
        nombre VARCHAR(160) NOT NULL,
        categoria VARCHAR(35) NOT NULL CHECK (
            categoria IN ('CONTRATO', 'CARTA_COMPROMISO', 'RESPONSIVA', 'CONVENIO', 'PRIVACIDAD')
        ),
        empresa_aplicable VARCHAR(10) NOT NULL DEFAULT 'AMBAS' CHECK (
            empresa_aplicable IN ('NFA', 'BIO', 'AMBAS')
        ),
        esquema_aplicable VARCHAR(80) NOT NULL DEFAULT 'TODOS',
        contenido_texto TEXT NOT NULL,
        marcadores_usados JSONB NOT NULL DEFAULT '[]'::jsonb,
        archivo_docx_base_ruta TEXT,
        version_num INT NOT NULL DEFAULT 1 CHECK (version_num >= 1),
        vigente_desde DATE NOT NULL DEFAULT CURRENT_DATE,
        vigente_hasta DATE,
        CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        motivo_cambio TEXT NOT NULL DEFAULT 'Seed inicial desde documentos de Downloads / NFA-BIO',
        fuente_documento TEXT,
        creado_por_usuario_id UUID REFERENCES usuarios(id),
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE UNIQUE INDEX IF NOT EXISTS ux_plantilla_rh_activa
        ON plantillas_documentos_rh (codigo_plantilla)
        WHERE activo = TRUE
    """,
    """
    CREATE UNIQUE INDEX IF NOT EXISTS ux_plantilla_rh_version
        ON plantillas_documentos_rh (codigo_plantilla, version_num)
    """,
    """
    CREATE TABLE IF NOT EXISTS documentos_emitidos_rh (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        solicitud_id UUID NOT NULL REFERENCES solicitudes_empleo(id) ON DELETE CASCADE,
        plantilla_id UUID NOT NULL REFERENCES plantillas_documentos_rh(id),
        codigo_plantilla VARCHAR(40) NOT NULL,
        version_plantilla INT NOT NULL,
        titulo_documento VARCHAR(180) NOT NULL,
        contenido_renderizado TEXT NOT NULL,
        variables_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        formato_descarga VARCHAR(10) NOT NULL DEFAULT 'DOCX' CHECK (formato_descarga IN ('DOCX', 'PDF', 'TXT')),
        sha256_snapshot CHAR(64) NOT NULL,
        emitido_por_usuario_id UUID REFERENCES usuarios(id),
        emitido_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE INDEX IF NOT EXISTS ix_documentos_emitidos_solicitud
        ON documentos_emitidos_rh (solicitud_id, emitido_en DESC)
    """,
    """
    INSERT INTO permisos (codigo, modulo, descripcion) VALUES
        ('rh.fase5.leer',              'rh_reclutamiento', 'Consultar pipeline de reclutamiento, metricas por canal, pruebas y plantillas RH'),
        ('rh.fase5.gestionar',         'rh_reclutamiento', 'Evaluar candidatos, validar expedientes, emitir paquetes documentales y contratar'),
        ('rh.fase5.plantillas.editar', 'rh_reclutamiento', 'Editar y versionar plantillas legales y formatos documentales RH')
    ON CONFLICT (codigo) DO UPDATE SET
        modulo      = EXCLUDED.modulo,
        descripcion = EXCLUDED.descripcion
    """,
    """
    INSERT INTO roles_permisos (rol_id, permiso_id)
    SELECT r.id, p.id
    FROM roles r
    JOIN permisos p ON (
        (r.codigo IN ('DIRECCION_GENERAL', 'ADMIN_SISTEMA', 'JEFE_RH') AND p.codigo IN (
            'rh.fase5.leer', 'rh.fase5.gestionar', 'rh.fase5.plantillas.editar'
        ))
        OR (r.codigo IN ('AUXILIAR_RH', 'GERENTE_OPERACIONES') AND p.codigo IN (
            'rh.fase5.leer', 'rh.fase5.gestionar'
        ))
        OR (r.codigo IN ('CONTABILIDAD', 'SUPERVISOR_CAMPO') AND p.codigo = 'rh.fase5.leer')
    )
    ON CONFLICT DO NOTHING
    """,
    """
    INSERT INTO puestos_perfiles (
        codigo, nombre, area_funcional, empresa_aplicable, esquema_pago_base,
        responsabilidades, requisitos, vacante_publica_activa, activo
    ) VALUES
        ('PROD-ING-MOD',  'Ingeniero(a) de Producción / Jefe de Módulo', 'PRODUCCION', 'AMBAS', 'SUELDO_FIJO',
         'Planear y supervisar programa fenológico, poda, tutoreo, fertirrigación, control fitosanitario y productividad por módulo (Frambuesa/Arándano/Fresa).',
         'Ingeniería en Agronomía o afín; experiencia comprobable en berries en agricultura protegida, manejo de sustrato coco y liderazgo de cuadrillas.', TRUE, TRUE),
        ('PROD-TEC-RIEGO','Técnico de Riego y Fertirrigación (Priva)', 'PRODUCCION', 'AMBAS', 'SUELDO_FIJO',
         'Operar cabezal de riego y control climático/fertirrigación Priva; monitoreo diario de CE, pH, porcentaje de drenaje y calibración de inyectores.',
         'Carrera técnica o ingeniería agrícola/hidráulica; dominio de sistemas Priva, manejo de soluciones nutritivas y bitácoras de drenaje.', TRUE, TRUE),
        ('PROD-TEC-FITO', 'Técnico de Fitosanidad y Monitoreo', 'PRODUCCION', 'AMBAS', 'SUELDO_FIJO',
         'Realizar muestreo semanal de plagas y enfermedades, validar umbrales de acción, supervisar aplicaciones y garantizar cumplimiento estricto de intervalos de seguridad (PHI/REI).',
         'Agronomía o técnico fitosanitario; conocimiento en MIP para berries, calibración de equipos de aspersión y normatividad BUMA/PrimusGFS.', TRUE, TRUE),
        ('PROD-SUP-CULT', 'Supervisor de Labores Culturales', 'PRODUCCION', 'AMBAS', 'SUELDO_FIJO',
         'Coordinar cuadrillas en trasplante, poda, deshije, tutoreo y deshierbe; verificar avance diario por surco/planta y calidad técnica.',
         'Experiencia en supervisión de personal agrícola, manejo de metas diarias y cumplimiento de reglas de inocuidad.', TRUE, TRUE),
        ('COS-SUP',       'Supervisor de Cosecha', 'COSECHA', 'AMBAS', 'SUELDO_FIJO',
         'Dirigir cuadrillas de corte en módulos asignados, controlar calidad de fruta, merma <= umbral, rotación de descansos y cierre técnico diario en tablet.',
         'Experiencia en cosecha de berries de exportación, manejo de indicadores de merma/calidad y liderazgo en campo.', TRUE, TRUE),
        ('COS-APUNT',     'Apuntador / Capturista de Campo', 'COSECHA', 'AMBAS', 'JORNAL',
         'Registrar en tablet offline-first las cajas por trabajador/lote, validar QR/NIP, controlar folios de trazabilidad y apoyar cierres de unidad.',
         'Manejo ágil de tablet/celular, atención al detalle, honestidad comprobable y disponibilidad de horario en temporada alta.', TRUE, TRUE),
        ('COS-CORTADOR',  'Cosechador(a) / Cortador(a)', 'COSECHA', 'AMBAS', 'DESTAJO',
         'Cosechar fruta con calibre, color y madurez óptimos; llenar domos con peso correcto sin mezclar tonos y cumplir al 100% normas BPM/PrimusGFS.',
         'Disponibilidad para trabajo en invernadero, destreza manual, compromiso con higiene e inocuidad; deseable experiencia en berries.', TRUE, TRUE),
        ('COS-BOTERO',    'Botero / Acarreador de Línea', 'COSECHA', 'AMBAS', 'JORNAL',
         'Abastecer cajas/domos vacíos en líneas, trasladar fruta cosechada con cuidado hacia sombreadero/acopio y mantener orden e inocuidad en pasillos.',
         'Buena condición física, responsabilidad en manejo delicado de fruta fresca y cumplimiento de BPM.', TRUE, TRUE),
        ('COS-EMP',       'Seleccionador(a) / Empacador(a)', 'COSECHA', 'AMBAS', 'DESTAJO',
         'Seleccionar fruta por calibre (Standard/Jumbo), controlar peso neto + sobrepeso por deshidratación (+3%), armar cajas y estibar tarimas CHEP (240/108/100 cajas).',
         'Atención al detalle, precisión en báscula, cumplimiento estricto de higiene y manejo de estándares de exportación.', TRUE, TRUE),
        ('COS-FRIO',      'Encargado(a) de Cuarto Frío / Preenfrío y Embarque', 'COSECHA', 'AMBAS', 'SUELDO_FIJO',
         'Controlar cadena de frío, túneles de preenfrío, trazabilidad de etiquetas de 2 líneas por fecha de cosecha, control de días folio (<=3 días) y despacho a cooler.',
         'Experiencia en cuartos fríos/postcosecha de berries, control de temperaturas, inventarios FIFO y bitácoras PrimusGFS.', TRUE, TRUE),
        ('MANT-JEFE',     'Jefe / Supervisor de Mantenimiento', 'MANTENIMIENTO', 'AMBAS', 'SUELDO_FIJO',
         'Planear y ejecutar mantenimiento preventivo y correctivo de equipos de bombeo, sistemas eléctricos, cuartos fríos, estructuras de invernadero y flotilla.',
         'Ingeniería electromecánica/industrial o experiencia sólida como jefe de mantenimiento agroindustrial; manejo de bitácoras y refacciones.', TRUE, TRUE),
        ('MANT-ELECTRO',  'Técnico Electromecánico / Bombas y Riego', 'MANTENIMIENTO', 'AMBAS', 'SUELDO_FIJO',
         'Diagnosticar y reparar bombas, variadores, tableros eléctricos, válvulas solenoides y líneas principales de riego/fertirrigación.',
         'Técnico electromecánico o eléctrico; lectura de diagramas, uso estricto de EPP y atención a emergencias operativas.', TRUE, TRUE),
        ('MANT-INV',      'Mantenimiento General de Invernaderos', 'MANTENIMIENTO', 'AMBAS', 'JORNAL',
         'Reparar plásticos, mallas antiáfidos, canaletas elevadas, tutoreo estructural, cortinas y sellado sanitario de naves e invernaderos.',
         'Experiencia en trabajo en alturas con EPP, soldadura básica/herrería y mantenimiento de estructuras agrícolas.', TRUE, TRUE),
        ('MANT-CHOFER',   'Chofer / Operador de Unidad de Transporte (3.5 ton)', 'MANTENIMIENTO', 'AMBAS', 'SUELDO_FIJO',
         'Trasladar fruta refrigerada/fresca a cooler (Parque Industrial El Venado u otros), respetando tope operativo (3.5 ton / ~190-198 cajas), cadena de frío y bitácoras.',
         'Licencia de conducir vigente tipo chofer/federal aplicable, historial vial limpio y experiencia en unidades de 3.5 toneladas.', TRUE, TRUE),
        ('ADM-INOC',      'Coordinador(a) / Auxiliar de Inocuidad y Calidad (PrimusGFS)', 'ADMINISTRATIVO', 'AMBAS', 'SUELDO_FIJO',
         'Administrar sistema de gestión PrimusGFS/SRRC/FSMA, auditorías internas, capacitación BPM, trazabilidad de lotes y análisis de agua/producto.',
         'Ingeniería en Alimentos/Agronomía/QFB; conocimiento comprobable en PrimusGFS v3.2+, HACCP, BPM y auditorías de certificación.', TRUE, TRUE),
        ('ADM-FACT',      'Auxiliar Administrativo / Facturación', 'ADMINISTRATIVO', 'AMBAS', 'SUELDO_FIJO',
         'Controlar facturación CFDI, conciliación de liquidaciones semanales multi-comercializador (Mastronardi, Hortifrut, Nacional), gastos y archivo fiscal.',
         'Licenciatura o técnico en Contabilidad/Administración; dominio de Excel, facturación SAT y control administrativo.', TRUE, TRUE),
        ('ADM-ALM',       'Almacenista', 'ADMINISTRATIVO', 'AMBAS', 'SUELDO_FIJO',
         'Controlar entradas, salidas, lotes/caducidades de agroquímicos, fertilizantes y material de empaque en consignación (CHEP, cartón, clamshells).',
         'Experiencia en inventarios PEPS/Promedio, manejo de almacén agrícola/empaque y captura en ERP.', TRUE, TRUE),
        ('ADM-RH',        'Auxiliar de RH / Control de Asistencia y Nómina', 'ADMINISTRATIVO', 'AMBAS', 'SUELDO_FIJO',
         'Gestionar reclutamiento, expedientes digitales, contratos/cartas compromiso, incidencias semanales y separación estricta de circuitos IMSS vs Especial.',
         'Licenciatura en RH/Administración/Psicología; conocimiento básico de LFT, IMSS, control de asistencia y Excel intermedio.', TRUE, TRUE)
    ON CONFLICT (codigo) DO UPDATE SET
        nombre                 = EXCLUDED.nombre,
        area_funcional         = EXCLUDED.area_funcional,
        empresa_aplicable      = EXCLUDED.empresa_aplicable,
        esquema_pago_base      = EXCLUDED.esquema_pago_base,
        responsabilidades      = EXCLUDED.responsabilidades,
        requisitos             = EXCLUDED.requisitos,
        vacante_publica_activa = EXCLUDED.vacante_publica_activa,
        activo                 = TRUE,
        actualizado_en         = NOW()
    """,
    """
    INSERT INTO baterias_pruebas_area (
        codigo, area_funcional, nombre, ponderacion_maxima, puntaje_minimo_aprobatorio,
        obligatorio, puntaje_global_minimo_area, criterios_evaluacion, orden, activo
    ) VALUES
        ('P1', 'PRODUCCION', 'P1. Fertirrigación, Sustrato y Control Priva', 40.00, 32.00, TRUE, 80.00,
         'CE/pH entrada y drenaje en fibra de coco (7L/35L/slab); pH 5.2-5.6 arándano vs 5.6-6.0 frambuesa/fresa; % drenaje, pulsos por radiación y drenaje > 0.8 mS/cm en Priva.', 1, TRUE),
        ('P2', 'PRODUCCION', 'P2. Sanidad Vegetal y Umbrales de Acción', 35.00, 28.00, TRUE, 80.00,
         'Drosophila suzukii, araña roja, trips, botrytis, royas; muestreo y PHI; mermas 3-5% frambuesa, 1% arándano, 5% fresa; cero tolerancia a moléculas prohibidas o violación de PHI.', 2, TRUE),
        ('P3', 'PRODUCCION', 'P3. Caso Práctico de Módulo y Labores', 25.00, 20.00, FALSE, 80.00,
         'Poda, desbrote y tutoreo en long cane Diamond Jubilee y carga/poda en Azra Blue para ventana feb-abr; control de densidad y cuadrillas.', 3, TRUE),
        ('C1', 'COSECHA', 'C1. Corte Selectivo, Calibre y Color', 45.00, 36.00, TRUE, 85.00,
         'Arándano Standard 12-18.9 mm vs Jumbo >= 19 mm con bloom; frambuesa sin desgranar ni pedúnculo; fresa con cáliz verde y 75-100% color; menos de 3% fuera de punto en muestra de 100 frutos.', 1, TRUE),
        ('C2', 'COSECHA', 'C2. Peso Neto, Sobrepeso y Empaque', 30.00, 24.00, TRUE, 85.00,
         'Sobrepeso +3% por deshidratación sobre peso neto (ej. 2.04 kg en 6 oz); estiba 240/100/108 o tope unidad; etiqueta 2 líneas por fecha de cosecha MMDDAA+SS y <= 3 días a cooler; cero cajas bajo peso neto.', 2, TRUE),
        ('C3', 'COSECHA', 'C3. Higiene e Inocuidad (BPM)', 25.00, 25.00, TRUE, 85.00,
         'Lavado y desinfección de manos, sin esmalte ni joyería, fruta caída al suelo descartada, reporte de heridas/síntomas; 100% obligatorio PrimusGFS (25/25).', 3, TRUE),
        ('M1', 'MANTENIMIENTO', 'M1. Diagnóstico Técnico del Puesto', 50.00, 40.00, TRUE, 80.00,
         'Electromecánico/riego: presión diferencial filtros, purga, electroválvulas, inyectores, tablero; invernaderos: plástico, tutoreo, canaleta fresa, malla; chofer 3.5 ton: licencia vigente, pre-viaje y reversa en andén.', 1, TRUE),
        ('M2', 'MANTENIMIENTO', 'M2. Seguridad Industrial y Uso de EPP', 30.00, 24.00, TRUE, 80.00,
         'LOTO eléctrico/bombas, arnés y línea de vida en altura 9.60 m/canaleta, manejo seguro de ácidos/fertilizantes; cero omisiones críticas.', 2, TRUE),
        ('M3', 'MANTENIMIENTO', 'M3. Bitácora Preventiva y Respuesta', 20.00, 16.00, FALSE, 80.00,
         'Priorización de fallas críticas vs menores, orden de trabajo y control de refacciones.', 3, TRUE),
        ('A1', 'ADMINISTRATIVO', 'A1. Caso Práctico Especializado', 50.00, 40.00, TRUE, 80.00,
         'Inocuidad PrimusGFS/Módulo 9 y trazabilidad hacia atrás; facturación Hortifrut precio/kg a caja (ej. 2.04 kg) y preenfrío separado + Manifiesto/Packing List; almacén consignación y retención $1/caja; RH destajo y expediente.', 1, TRUE),
        ('A2', 'ADMINISTRATIVO', 'A2. Manejo de Excel / Herramientas Digitales', 30.00, 24.00, TRUE, 80.00,
         'Tablas dinámicas, BUSCARV/XLOOKUP, filtros, fechas y reportes de corte/embarque.', 2, TRUE),
        ('A3', 'ADMINISTRATIVO', 'A3. Psicométrica / Atención al Detalle', 20.00, 16.00, FALSE, 80.00,
         'Cruce de 15 folios de embarque/tarimas contra remisiones en menos de 10 minutos.', 3, TRUE)
    ON CONFLICT (codigo) DO UPDATE SET
        area_funcional             = EXCLUDED.area_funcional,
        nombre                     = EXCLUDED.nombre,
        ponderacion_maxima         = EXCLUDED.ponderacion_maxima,
        puntaje_minimo_aprobatorio = EXCLUDED.puntaje_minimo_aprobatorio,
        obligatorio                = EXCLUDED.obligatorio,
        puntaje_global_minimo_area = EXCLUDED.puntaje_global_minimo_area,
        criterios_evaluacion       = EXCLUDED.criterios_evaluacion,
        orden                      = EXCLUDED.orden,
        activo                     = TRUE
    """,
    """
    INSERT INTO plantillas_documentos_rh (
        codigo_plantilla, nombre, categoria, empresa_aplicable, esquema_aplicable,
        contenido_texto, marcadores_usados, version_num, vigente_desde, activo,
        motivo_cambio, fuente_documento
    )
    SELECT v.cod, v.nom, v.cat, v.emp, v.esq, v.body, CAST(v.vars AS JSONB), 1, DATE '2026-11-01', TRUE,
           'Seed inicial desde documentos de Downloads / NFA-BIO', v.fuente
    FROM (VALUES
        (
            'DOC_CONTRATO_TEMP',
            'Contrato Individual de Trabajo por Temporada / Obra Determinada',
            'CONTRATO', 'AMBAS', 'JORNAL,DESTAJO',
            E'CONTRATO INDIVIDUAL DE TRABAJO POR TEMPORADA / OBRA DETERMINADA\\nFolio Solicitud: {{folio_solicitud}}\\n\\nCelebrado entre {{empresa_razon_social}} (RFC: {{empresa_rfc}}), en lo sucesivo "LA EMPRESA", y {{nombre_completo}}, con CURP {{curp}}, RFC {{rfc}}, NSS {{nss}} y domicilio en {{domicilio}}, en lo sucesivo "EL TRABAJADOR", al tenor de los artículos 35, 37 y 39-F de la Ley Federal del Trabajo.\\n\\nCLÁUSULAS PRINCIPALES:\\nPRIMERA (Puesto y Área).- EL TRABAJADOR prestará sus servicios personales subordinados en el puesto de {{puesto}}, adscrito al área de {{area}} y módulo/centro asignado {{modulo_asignado}}, realizando actividades culturales, cosecha o apoyo operativo conforme a la etapa del ciclo agrícola.\\nSEGUNDA (Vigencia Temporal).- La presente contratación es por temporada agrícola del {{fecha_inicio}} al {{fecha_fin}}, sujeta a la duración natural del ciclo productivo.\\nTERCERA (Esquema de Pago y Salario).- El esquema aplicable es {{esquema_pago}}, con salario/tarifa pactada de {{salario_o_tarifa}}, pagadero en moneda nacional conforme a la política vigente de nómina y deducciones legales aplicables.\\nCUARTA (Jornada y Descanso).- Conforme al artículo 59 y 69 LFT, con 30 minutos de descanso para alimentos y un día de descanso semanal (rolado en temporada alta de cosecha).\\nQUINTA (Reglamento, Inocuidad y Capacitación).- EL TRABAJADOR se obliga a cumplir el Reglamento Interior, las normas de inocuidad BPM/PrimusGFS, la prohibición absoluta de fumar en instalaciones y los programas de capacitación obligatoria.\\nSEXTA (Confidencialidad y Herramientas).- Toda herramienta, equipo y documentación es propiedad exclusiva de LA EMPRESA.\\n\\nLeído y ratificado de conformidad en Actopan, Hidalgo, el {{fecha_inicio}}.\\n\\nPOR LA EMPRESA: {{empresa_razon_social}}          EL TRABAJADOR: {{nombre_completo}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","rfc","nss","domicilio","puesto","area","modulo_asignado","esquema_pago","salario_o_tarifa","fecha_inicio","fecha_fin","folio_solicitud"]',
            'Downloads/CONTRATOS bio.docx + Downloads/CONDICIONES DE TRABAJO JUNIO 2026.docx (normalizado LFT Art. 37/39-F)'
        ),
        (
            'DOC_CONTRATO_INDET',
            'Contrato Individual de Trabajo por Tiempo Indeterminado con Periodo de Prueba',
            'CONTRATO', 'AMBAS', 'SUELDO_FIJO,JORNAL',
            E'CONTRATO INDIVIDUAL DE TRABAJO POR TIEMPO INDETERMINADO CON PERIODO DE PRUEBA\\nFolio Solicitud: {{folio_solicitud}}\\n\\nContrato Individual de Trabajo por TIEMPO INDETERMINADO que celebran por una parte {{empresa_razon_social}} (RFC: {{empresa_rfc}}), representada por su Representante Legal, con domicilio en Km 3.5 Camino a Cañada Chica-Caxuxi, Actopan, Hidalgo, C.P. 42500 ("LA EMPRESA"); y por la otra {{nombre_completo}}, con CURP {{curp}}, RFC {{rfc}}, NSS {{nss}} y domicilio para efectos del Art. 47 LFT en {{domicilio}} ("EL TRABAJADOR").\\n\\nCLÁUSULAS (Base NFA/BIO 19 Cláusulas + Art. 39-A LFT):\\nPRIMERA.- EL TRABAJADOR desempeñará el puesto de {{puesto}} en el área de {{area}} (módulo/ubicación: {{modulo_asignado}}), bajo la dirección y dependencia de LA EMPRESA.\\nSEGUNDA (Periodo de Prueba).- Conforme al artículo 39-A de la Ley Federal del Trabajo, se establece un periodo de prueba inicial a partir del {{fecha_inicio}} (hasta {{fecha_fin}} si aplica), a fin de verificar que EL TRABAJADOR cumple los requisitos y conocimientos necesarios del puesto.\\nTERCERA (Salario y Pago).- Bajo esquema {{esquema_pago}}, EL TRABAJADOR percibirá {{salario_o_tarifa}}, pagadero en moneda nacional mediante depósito bancario, autorizando las deducciones fiscales y de seguridad social de ley.\\nCUARTA (Jornada y Descanso).- Jornada legal conforme a los artículos 59 y 69 LFT (Lunes a Sábado en turno asignado con 30 minutos para alimentos y descanso semanal preferentemente domingo).\\nQUINTA (Prestaciones de Ley).- Vacaciones (Arts. 76-81 LFT), prima vacacional (Art. 80 LFT) y aguinaldo anual (Art. 87 LFT).\\nSEXTA (Capacitación, Reglamento y Rescisión).- Cumplimiento obligatorio de programas de capacitación, prohibición absoluta de fumar en instalaciones y causales del Art. 47 LFT.\\nSÉPTIMA (Propiedad Intelectual, Equipo y Confidencialidad).- Reserva estricta de información, procedimientos y secretos industriales incluso concluida la relación laboral.\\n\\nFirmado en Actopan, Hidalgo, a {{fecha_inicio}}.\\n\\nPOR LA EMPRESA: {{empresa_razon_social}}          EL TRABAJADOR: {{nombre_completo}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","rfc","nss","domicilio","puesto","area","modulo_asignado","esquema_pago","salario_o_tarifa","fecha_inicio","fecha_fin","folio_solicitud"]',
            'Downloads/CONTRATOS bio.docx (contrato real 19 clausulas NFA/BIO, normalizado con Art. 39-A LFT)'
        ),
        (
            'DOC_CARTA_COMPROMISO',
            'Carta Compromiso / Convenio de Condiciones en Esquema Especial o Pago en Efectivo',
            'CARTA_COMPROMISO', 'AMBAS', 'ESPECIAL_EFECTIVO,DESTAJO,JORNAL',
            E'CARTA COMPROMISO LABORAL Y CONDICIONES OPERATIVAS\\nFolio Solicitud: {{folio_solicitud}}\\n\\nPor medio de la presente, {{empresa_razon_social}} (RFC: {{empresa_rfc}}) y {{nombre_completo}} (CURP: {{curp}}, Domicilio: {{domicilio}}), a quien se asigna el puesto de {{puesto}} en el área de {{area}} (Módulo: {{modulo_asignado}}), acuerdan las siguientes condiciones de trabajo vigentes a partir del {{fecha_inicio}} (y hasta {{fecha_fin}}):\\n\\n1. MODALIDAD Y ESQUEMA DE PAGO: Esquema {{esquema_pago}} con tarifa/compensación acordada de {{salario_o_tarifa}}. En etapa inicial el trabajador podrá apoyar en actividades culturales sujetas a cumplimiento de metas diarias y, cuando la operación lo autorice formalmente, incorporarse a cosecha o destajo.\\n2. JORNADA Y HORARIOS: Staff/Culturales de lunes a sábado con 30 minutos de alimentos y descanso en domingo; Cosecha de lunes a domingo hasta término de corte con día de descanso rolado entre semana.\\n3. REGLAS DE CALIDAD DE FRUTA: Las cajas deben entregarse completas, los domos con peso exacto sin sobrellenar ni mezclar tonos; cualquier producto fuera de especificación deberá corregirse antes de ser contabilizado.\\n4. DÍAS DE PAGO Y PERMISOS: Tareas L-V pagaderas el sábado inmediato y sábado el lunes inmediato; destajo L-D pagadero el lunes posterior a las 14:30 hrs. Todo permiso requiere formato y autorización previa de supervisor y RH.\\n5. COMPROMISO: Confirmo que este documento me fue leído y explicado en lenguaje claro, comprometiéndome a cumplir el reglamento de trabajo, inocuidad y villas (si aplica).\\n\\nFirma Trabajador: {{nombre_completo}}          Autoriza RH / Operación: {{empresa_razon_social}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","domicilio","puesto","area","modulo_asignado","esquema_pago","salario_o_tarifa","fecha_inicio","fecha_fin","folio_solicitud"]',
            'Downloads/CONDICIONES DE TRABAJO JUNIO 2026.docx + Downloads/Paquete_RRHH_Condiciones_Frambuesa_2026_v1.docx'
        ),
        (
            'DOC_RESP_INOCUIDAD',
            'Carta Responsiva de Inocuidad y Buenas Prácticas de Manufactura (BPM / PrimusGFS)',
            'RESPONSIVA', 'AMBAS', 'TODOS',
            E'CARTA RESPONSIVA DE INOCUIDAD Y BUENAS PRÁCTICAS DE MANUFACTURA (BPM · PrimusGFS)\\nFolio Solicitud: {{folio_solicitud}}\\n\\nYo, {{nombre_completo}}, con CURP {{curp}}, asignado(a) al puesto de {{puesto}} en el área de {{area}} (Módulo: {{modulo_asignado}}) de {{empresa_razon_social}}, declaro haber recibido la inducción obligatoria de Inocuidad Alimentaria y Buenas Prácticas Agrícolas y de Manufactura (PrimusGFS) el {{fecha_inicio}}, comprometiéndome al cumplimiento estricto e incondicional de:\\n\\n1. Lavado y desinfección obligatoria de manos antes de ingresar a módulos/empaque, después de ir al sanitario, comer o tocar superficies contaminadas.\\n2. Prohibición absoluta de portar joyería, relojes, uñas largas/pintadas, pestañas postizas, vidrio o artículos sueltos en áreas de cultivo y empaque.\\n3. Prohibición absoluta de fumar, ingerir alimentos, escupir o introducir bebidas distintas a agua autorizada dentro de invernaderos, empaque y cuarto frío.\\n4. Obligación inmediata de reportar al supervisor y al área de Inocuidad cualquier herida abierta, síntoma gastrointestinal, fiebre o infección.\\n5. Respeto irrestricto a los letreros de bloqueo fitosanitario (PHI/REI) y calidad de domos/cajas.\\n\\nEntiendo que cualquier falta grave a la inocuidad compromete la certificación de exportación y es causal de sanción conforme al Reglamento Interior.\\n\\nFirma de Conformidad: {{nombre_completo}}          Fecha: {{fecha_inicio}}',
            '["empresa_razon_social","nombre_completo","curp","puesto","area","modulo_asignado","fecha_inicio","folio_solicitud"]',
            'Downloads/Paquete_RRHH_Condiciones_Frambuesa_2026_v1.docx + estandar PrimusGFS/BPM (sin documento aislado previo en Downloads)'
        ),
        (
            'DOC_RESP_EPP_HERR',
            'Resguardo de Equipo de Protección Personal (EPP), Herramienta y Unidad',
            'RESPONSIVA', 'AMBAS', 'TODOS',
            E'RESGUARDO DE EQUIPO DE PROTECCIÓN PERSONAL (EPP), HERRAMIENTA Y/O UNIDAD (Formato Base F11)\\nFolio Solicitud: {{folio_solicitud}}\\n\\nEmpresa: {{empresa_razon_social}} (RFC: {{empresa_rfc}})\\nTrabajador(a): {{nombre_completo}} | CURP: {{curp}} | Puesto: {{puesto}} | Área: {{area}} | Módulo: {{modulo_asignado}}\\nFecha de entrega: {{fecha_inicio}}\\n\\nEQUIPO / HERRAMIENTA / UNIDAD ENTREGADA EN RESGUARDO:\\n{{equipo_entregado}}\\n\\nCOMPROMISOS DE RESGUARDO:\\n1. Reconozco recibir en óptimas condiciones el equipo, EPP, herramienta y/o unidad descrita, propiedad exclusiva de {{empresa_razon_social}}.\\n2. Me obligo a utilizar el EPP en todo momento durante mis labores, conservar el equipo en buen estado y no sustraerlo sin autorización escrita.\\n3. Reportaré de inmediato cualquier falla, daño o extravío y devolveré el equipo al término de mi asignación o relación laboral para liberar mi cierre de no adeudo.\\n\\nRecibe Trabajador: {{nombre_completo}}          Entrega Almacén / RH: {{empresa_razon_social}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","puesto","area","modulo_asignado","fecha_inicio","equipo_entregado","folio_solicitud"]',
            'Downloads/Paquete_Formatos_Ciclo_Laboral_IMSS_Especial_Mixta_v0_2.docx (Formato F11 Resguardo)'
        ),
        (
            'DOC_CONFIDENCIALIDAD',
            'Convenio de Confidencialidad y Propiedad de la Información',
            'CONVENIO', 'AMBAS', 'TODOS',
            E'CONVENIO DE CONFIDENCIALIDAD, RESERVA DE INFORMACIÓN Y PROPIEDAD INTELECTUAL\\nFolio Solicitud: {{folio_solicitud}}\\n\\nCelebrado entre {{empresa_razon_social}} (RFC: {{empresa_rfc}}) y {{nombre_completo}} (CURP: {{curp}}, RFC: {{rfc}}), en su carácter de {{puesto}} en el área de {{area}} a partir del {{fecha_inicio}}.\\n\\nCLÁUSULAS (Derivado de Cláusula Décima Octava NFA/BIO):\\nPRIMERA.- EL TRABAJADOR reconoce que son propiedad exclusiva de {{empresa_razon_social}} todas las fórmulas de fertirrigación, recetas Priva, curvas de cosecha, listas de clientes/comercializadores, precios, nóminas, software, manuales, planos, fotografías y documentos elaborados o conocidos con motivo de su relación laboral.\\nSEGUNDA.- EL TRABAJADOR se obliga a guardar estricta reserva y a no divulgar, copiar ni utilizar en beneficio propio o de terceros —directa o indirectamente— información confidencial, procedimientos técnicos o secretos comerciales e industriales de LA EMPRESA, obligación que subsistirá incluso después de concluida la relación laboral.\\nTERCERA.- Al término de su relación o cuando LA EMPRESA lo requiera, deberá devolver toda documentación física o digital en su poder.\\n\\nFirma Trabajador: {{nombre_completo}}          Por la Empresa: {{empresa_razon_social}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","rfc","puesto","area","fecha_inicio","folio_solicitud"]',
            'Downloads/CONTRATOS bio.docx (Clausula Decima Octava real NFA/BIO)'
        ),
        (
            'DOC_AVISO_PRIVACIDAD',
            'Aviso de Privacidad Integral para Candidatos y Personal (LFPDPPP)',
            'PRIVACIDAD', 'AMBAS', 'TODOS',
            E'AVISO DE PRIVACIDAD INTEGRAL PARA CANDIDATOS Y COLABORADORES\\nFolio Solicitud: {{folio_solicitud}}\\n\\n{{empresa_razon_social}} (RFC: {{empresa_rfc}}), con domicilio en Actopan, Hidalgo, es responsable del tratamiento de los datos personales recabados de {{nombre_completo}} (CURP: {{curp}}, RFC: {{rfc}}, NSS: {{nss}}, Domicilio: {{domicilio}}) para las finalidades primarias de: reclutamiento, evaluación de competencias para el puesto de {{puesto}} ({{area}}), integración de expediente laboral, alta ante IMSS/autoridades fiscales (cuando aplique), control de asistencia, nómina y cumplimiento de auditorías de inocuidad (PrimusGFS).\\n\\nDERECHOS ARCO: El titular podrá ejercer sus derechos de Acceso, Rectificación, Cancelación y Oposición (ARCO) mediante solicitud escrita ante el departamento de Recursos Humanos de {{empresa_razon_social}}.\\n\\nCONSENTIMIENTO: Manifiesto haber leído y comprendido el presente Aviso de Privacidad Integral, otorgando mi consentimiento expreso para el tratamiento de mis datos personales y sensibles (certificado médico) exclusivamente para fines laborales.\\n\\nNombre y Firma del Titular: {{nombre_completo}}          Fecha: {{fecha_inicio}}',
            '["empresa_razon_social","empresa_rfc","nombre_completo","curp","rfc","nss","domicilio","puesto","area","fecha_inicio","folio_solicitud"]',
            'Base estandar LFPDPPP (no se localizo formato aislado de Aviso de Privacidad en Downloads; sin datos de terceros)'
        )
    ) AS v(cod, nom, cat, emp, esq, body, vars, fuente)
    WHERE NOT EXISTS (
        SELECT 1 FROM plantillas_documentos_rh x WHERE x.codigo_plantilla = v.cod
    )
    """,
    """
    INSERT INTO auditoria_universal (
        actor_username, rol_codigo, modulo, accion, tipo_entidad, id_entidad, datos_despues
    )
    SELECT
        'SYSTEM_SEED', 'ADMIN_SISTEMA', 'rh_reclutamiento', 'SEED_PLANTILLAS_RH',
        'plantillas_documentos_rh', 'SEED_V1_NFA_BIO',
        '{"motivo_cambio":"Seed inicial desde documentos de Downloads / NFA-BIO","plantillas_cargadas":7}'::jsonb
    WHERE NOT EXISTS (
        SELECT 1 FROM auditoria_universal
        WHERE modulo = 'rh_reclutamiento' AND accion = 'SEED_PLANTILLAS_RH' AND id_entidad = 'SEED_V1_NFA_BIO'
    )
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS documentos_emitidos_rh")
    op.execute("DROP TABLE IF EXISTS plantillas_documentos_rh")
    op.execute("DROP TABLE IF EXISTS expedientes_documentos")
    op.execute("DROP TABLE IF EXISTS evaluaciones_candidatos")
    op.execute("DROP TABLE IF EXISTS solicitudes_empleo")
    op.execute("DROP SEQUENCE IF EXISTS seq_solicitud_empleo_folio")
    op.execute("DROP TABLE IF EXISTS baterias_pruebas_area")
    op.execute("DROP TABLE IF EXISTS puestos_perfiles")
