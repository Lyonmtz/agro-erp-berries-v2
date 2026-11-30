"""QA Lab Checklist persistente por área/fase y bandera es_sintetico en personas.

Revision ID: 0030_qa_lab_y_dato_real_personas
Revises: 0029_tarifa_cubeta_arandano
Create Date: 2026-11-29
"""

from alembic import op

revision = "0030_qa_lab_y_dato_real"
down_revision = "0029_tarifa_cubeta_arandano"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1) Bandera es_sintetico en personas (FALSE = DATO REAL de catálogo maestro; TRUE = ENSAYO/SINTÉTICO)
    op.execute(
        """
        ALTER TABLE personas
            ADD COLUMN IF NOT EXISTS es_sintetico BOOLEAN NOT NULL DEFAULT FALSE;
        """
    )

    # Marcar automáticamente a la plantilla de simulación SIM-FRAMB-* como sintética
    op.execute(
        """
        UPDATE personas p
           SET es_sintetico = TRUE
          FROM relaciones_laborales rl
         WHERE rl.persona_id = p.id
           AND rl.numero_empleado LIKE 'SIM-FRAMB-%';
        """
    )

    # 2) Tabla persistente de Control de Pruebas QA (Laboratorio -> Producción)
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS qa_lab_checklist_items (
            id SERIAL PRIMARY KEY,
            codigo VARCHAR(40) NOT NULL UNIQUE,
            area_orden SMALLINT NOT NULL,
            area_codigo VARCHAR(30) NOT NULL,
            area_nombre VARCHAR(80) NOT NULL,
            orden SMALLINT NOT NULL,
            titulo VARCHAR(160) NOT NULL,
            criterio_prueba TEXT NOT NULL,
            prueba_auto_ok BOOLEAN NOT NULL DEFAULT FALSE,
            prueba_manual_ok BOOLEAN NOT NULL DEFAULT FALSE,
            notas TEXT,
            validado_por VARCHAR(80),
            validado_en TIMESTAMPTZ,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )

    # 3) Seed de 32 pasos de verificación organizados en 7 áreas
    op.execute(
        """
        INSERT INTO qa_lab_checklist_items
            (codigo, area_orden, area_codigo, area_nombre, orden, titulo, criterio_prueba, prueba_auto_ok)
        VALUES
            -- ÁREA 1: RECLUTAMIENTO & LANDING QR
            ('RH_LAND_01', 1, 'RECLUTAMIENTO', '1. Reclutamiento & Landing QR', 1,
             'Abrir Landing Pública QR (?origen=)',
             'Entrar a /reclutamiento?origen=VOLANTE y verificar carga móvil sin login.', TRUE),
            ('RH_LAND_02', 1, 'RECLUTAMIENTO', '1. Reclutamiento & Landing QR', 2,
             'Rechazo de CURP inválida',
             'Intentar registrar un candidato con CURP mal formada y confirmar rechazo inmediato.', TRUE),
            ('RH_LAND_03', 1, 'RECLUTAMIENTO', '1. Reclutamiento & Landing QR', 3,
             'Registro de candidato real + entrevista',
             'Registrar solicitud válida, capturar entrevista/evaluación y confirmar avance en RH.', TRUE),
            ('RH_LAND_04', 1, 'RECLUTAMIENTO', '1. Reclutamiento & Landing QR', 4,
             'Banco de prospectos históricos (2,090)',
             'Buscar un ex-trabajador histórico por nombre/teléfono y promoverlo a selección.', TRUE),

            -- ÁREA 2: RH ALTAS, EXPEDIENTE, CONTRATOS & NIP
            ('RH_ALTA_01', 2, 'RH_ALTAS', '2. RH: Altas, Expediente, Contratos y NIP', 1,
             'Alta de persona REAL + número de empleado',
             'Dar de alta trabajador real (es_sintetico=FALSE) con circuito IMSS_MERQRY o ESPECIAL_CONTABILIDAD.', TRUE),
            ('RH_ALTA_02', 2, 'RH_ALTAS', '2. RH: Altas, Expediente, Contratos y NIP', 2,
             'Asignar NIP (bcrypt) y verificar bloqueo 5 intentos',
             'Configurar NIP de 4 dígitos y probar 1 fallo + 1 acierto en Tablet.', TRUE),
            ('RH_ALTA_03', 2, 'RH_ALTAS', '2. RH: Altas, Expediente, Contratos y NIP', 3,
             'Subir documentos reales cifrados en expediente',
             'Subir INE/CURP/contrato real en Ficha 360 y volver a descargarlo para confirmar lectura.', TRUE),
            ('RH_ALTA_04', 2, 'RH_ALTAS', '2. RH: Altas, Expediente, Contratos y NIP', 4,
             'Generar contrato / papel de contratación PDF/DOCX',
             'Generar documento legal de contratación desde plantillas versionadas de RH.', TRUE),
            ('RH_ALTA_05', 2, 'RH_ALTAS', '2. RH: Altas, Expediente, Contratos y NIP', 5,
             'Crear persona ficticia y eliminarla manualmente',
             'Crear 1 persona de ensayo (SINTÉTICO), confirmar que no pasa al catálogo real y borrarla desde QA Lab.', TRUE),

            -- ÁREA 3: CATÁLOGOS, MÓDULOS Y CURVAS
            ('PROD_CUR_01', 3, 'CURVAS', '3. Catálogos, Módulos y Curvas', 1,
             'Verificar medidas Grower de los 19 lotes',
             'Revisar módulos de Frambuesa (M1.1, M01-M11), Arándano (M1.2, M2.1, M2.2) y Fresa (M21-M22).', TRUE),
            ('PROD_CUR_02', 3, 'CURVAS', '3. Catálogos, Módulos y Curvas', 2,
             'Revisar 4 curvas oficiales + Consolidado 3 cultivos',
             'Validar FRAMB_CL, FRAMB_PRIMO derivada, ARAND, FRESA y vista Consolidado.', TRUE),
            ('PROD_CUR_03', 3, 'CURVAS', '3. Catálogos, Módulos y Curvas', 3,
             'Ventana Precio Fijo Contrato ($19 USD)',
             'Confirmar sombreado S01-S12 y KPIs de cajas dentro/fuera de ventana.', TRUE),
            ('PROD_CUR_04', 3, 'CURVAS', '3. Catálogos, Módulos y Curvas', 4,
             'Sincronizar reales desde Campo/Empaque a Curvas',
             'Pulsar Sincronizar Campo/Empaque y verificar aparición de cajas reales sobre la curva.', TRUE),

            -- ÁREA 4: LABORES CULTURALES (GROWER -> YDANIA -> TABLET)
            ('CULT_01', 4, 'CULTURALES', '4. Labores Culturales (Grower · Ydania · Tablet)', 1,
             'Plan del Grower (encargo hoy y mañana)',
             'Crear encargo de hoy y otro de mañana sin depender de camión de trasplante.', TRUE),
            ('CULT_02', 4, 'CULTURALES', '4. Labores Culturales (Grower · Ydania · Tablet)', 2,
             'Reparto de Jefatura (Ydania) en pareja + bloqueo 409',
             'Asignar pareja (2 personas) y confirmar rechazo 409 si intentan asignar a alguien ocupado.', TRUE),
            ('CULT_03', 4, 'CULTURALES', '4. Labores Culturales (Grower · Ydania · Tablet)', 3,
             'Confirmar equipo en Tablet con NIP + bloqueo jornada futura',
             'Confirmar pareja con NIP e intentar iniciar labor de mañana (aviso inline junto al botón).', TRUE),
            ('CULT_04', 4, 'CULTURALES', '4. Labores Culturales (Grower · Ydania · Tablet)', 4,
             'Pausa individual (Comida/Baño) y captura sin doble conteo',
             'Pausar 1 integrante, capturar +1 línea (solo atribuye al activo y cuenta 1 vez al módulo) y +1 Retrabajo.', TRUE),
            ('CULT_05', 4, 'CULTURALES', '4. Labores Culturales (Grower · Ydania · Tablet)', 5,
             'Cierre de turno con reprogramación automática de saldo',
             'Cerrar turno con saldo pendiente y verificar que las líneas restantes se reprogramen a mañana.', TRUE),

            -- ÁREA 5: COSECHA 3 CULTIVOS (TABLET + OFFLINE + NIP)
            ('COS_01', 5, 'COSECHA', '5. Cosecha 3 Cultivos (Tablet + Offline + NIP)', 1,
             'Cosecha Frambuesa: cajas + clams sueltos + NIP',
             'Capturar cajas Exp + clams sueltos (0-11) en Tablet firmando con NIP del cosechador.', TRUE),
            ('COS_02', 5, 'COSECHA', '5. Cosecha 3 Cultivos (Tablet + Offline + NIP)', 2,
             'Cosecha Fresa: clams individuales por cosechador + NIP',
             'Capturar clams en módulo Fresa (8 o 12 clams/caja) y verificar conversión automática.', TRUE),
            ('COS_03', 5, 'COSECHA', '5. Cosecha 3 Cultivos (Tablet + Offline + NIP)', 3,
             'Cosecha Arándano: rotación de hoy + cubetas + lado N/S',
             'Verificar banner del medio módulo del día, aplicar con 1 toque y capturar cubetas con NIP.', TRUE),
            ('COS_04', 5, 'COSECHA', '5. Cosecha 3 Cultivos (Tablet + Offline + NIP)', 4,
             'Bloqueo fitosanitario PHI y modo offline (Outbox)',
             'Probar captura sin Wi-Fi (queda en Outbox IndexedDB) y sincronizar al reconectar sin duplicados.', TRUE),

            -- ÁREA 6: EMPAQUE (PESAJE 2.140 KG + ROTACIÓN ARÁNDANO)
            ('EMP_01', 6, 'EMPAQUE', '6. Empaque (Pesaje 2.140 kg + Rotación Arándano)', 1,
             'Abrir caja 12x6 oz y pesar 12 clams sin tara (meta 2.140 kg)',
             'Registrar 12 pesos individuales (~178.5g), verificar semáforo y barra de progreso 2.140 kg.', TRUE),
            ('EMP_02', 6, 'EMPAQUE', '6. Empaque (Pesaje 2.140 kg + Rotación Arándano)', 2,
             'Eliminar/repesar 1 clam y cerrar caja',
             'Corregir 1 clam antes de cerrar, completar 12/12 y cerrar caja.', TRUE),
            ('EMP_03', 6, 'EMPAQUE', '6. Empaque (Pesaje 2.140 kg + Rotación Arándano)', 3,
             'Editar rotación semanal de 6 medios módulos',
             'Cambiar un día en Lun-Sáb y confirmar que la Tablet refleja el cambio de inmediato.', TRUE),
            ('EMP_04', 6, 'EMPAQUE', '6. Empaque (Pesaje 2.140 kg + Rotación Arándano)', 4,
             'Armar tarima CHEP y etiqueta 2 líneas + alerta >3 días cooler',
             'Validar etiqueta 2 líneas basada en fecha de cosecha y bloqueo si excede 3 días.', TRUE),

            -- ÁREA 7: PRENÓMINA, CIRCUITOS Y RECIBOS PDF
            ('PRE_01', 7, 'PRENOMINA', '7. Prenómina, Circuitos y Recibos PDF', 1,
             'Configurar tarifas destajo ($28 / Meta $30 / Dom $40 / Cubeta)',
             'Verificar reglas de destajo y tarifa por cubeta de Arándano en Tarifas Destajo.', TRUE),
            ('PRE_02', 7, 'PRENOMINA', '7. Prenómina, Circuitos y Recibos PDF', 2,
             'Resumen operativo + Autorización de capturas de la semana',
             'Revisar pendientes por cultivo y culturales Pro; autorizar capturas del rango en 1 clic.', TRUE),
            ('PRE_03', 7, 'PRENOMINA', '7. Prenómina, Circuitos y Recibos PDF', 3,
             'Separación estricta IMSS_MERQRY vs ESPECIAL_CONTABILIDAD',
             'Generar prenómina y verificar totales separados, ajuste mínimo $2,350 y nómina por fuera.', TRUE),
            ('PRE_04', 7, 'PRENOMINA', '7. Prenómina, Circuitos y Recibos PDF', 4,
             'Descargar Recibos Semanales PDF y CSV + sello PAGABLE',
             'Imprimir/descargar Recibo PDF individual y grupal y validar cierre inmutable SHA-256.', TRUE),
            ('PRE_05', 7, 'PRENOMINA', '7. Prenómina, Circuitos y Recibos PDF', 5,
             'Respaldo Postgres y Exportación de Catálogos Limpios',
             'Confirmar respaldo .sql.gz y exportación limpia (catálogos + personas REALES, cero sintéticos).', TRUE)
        ON CONFLICT (codigo) DO NOTHING;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS qa_lab_checklist_items;")
    op.execute("ALTER TABLE personas DROP COLUMN IF EXISTS es_sintetico;")
