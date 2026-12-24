"""Catalogo completo formatos F01-F30 + Adendum + seguimiento firmas + requisiciones + prestamos.

Revision ID: 0038_formatos_req_prestamos
Revises: 0037_empaques_compra_consig
Create Date: 2026-12-24 11:40:00.000000
"""

from alembic import op

revision = "0038_formatos_req_prestamos"
down_revision = "0037_empaques_compra_consig"
branch_labels = None
depends_on = None


TEMPLATES_SEED = [
    (
        "DOC_ADENDUM_CONTRATO",
        "Adéndum / Modificación a Contrato Individual de Trabajo",
        "ADENDUM",
        "AMBAS",
        "TODOS",
        "ADÉNDUM AL CONTRATO INDIVIDUAL DE TRABAJO\n\n"
        "Empresa: {{empresa_razon_social}} (RFC: {{empresa_rfc}})\n"
        "Trabajador: {{nombre_completo}} | CURP: {{curp}}\n"
        "Puesto / Área: {{puesto}} ({{area}}) | Fecha efectiva: {{fecha_inicio}}\n\n"
        "CLÁUSULA ÚNICA: Las partes acuerdan modificar las condiciones vigentes en cuanto a:\n"
        "- Esquema de pago / Tarifa actualizada: {{esquema_pago}} — {{salario_o_tarifa}}\n"
        "- Asignación operativa: {{modulo_asignado}}\n"
        "Quedan vigentes y sin cambio el resto de cláusulas del contrato original.\n\n"
        "Firma Trabajador: _______________________   Firma RH / Patrón: _______________________",
    ),
    (
        "DOC_F06_CONDICIONES_2026",
        "F06 · Condiciones Laborales y Modalidad (Cosechador / Pesador / Supervisor)",
        "CONDICIONES",
        "AMBAS",
        "TODOS",
        "CONDICIONES DE TRABAJO Y MODALIDAD OPERATIVA (F06)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | CURP: {{curp}}\n"
        "Puesto: {{puesto}} | Área: {{area}} | Inicio: {{fecha_inicio}}\n"
        "Esquema: {{esquema_pago}} | Tarifa / Salario: {{salario_o_tarifa}}\n\n"
        "1. El trabajador conoce su jornada, descansos de ley, normas de inocuidad PrimusGFS y metas de calidad.\n"
        "2. La asignación es por puesto y área operativa, pudiendo rotar de módulo según necesidad del cultivo.\n"
        "3. Se respetará estrictamente el salario mínimo legal y el esquema pactado.\n\n"
        "Recibí y acepto: _______________________   RH: _______________________",
    ),
    (
        "DOC_F07_ACUSE_REGLAMENTO",
        "F07 · Acuse de Reglamento Interior y Reglas Operativas",
        "CONDICIONES",
        "AMBAS",
        "TODOS",
        "ACUSE DE CONOCIMIENTO DE REGLAMENTO Y REGLAS OPERATIVAS (F07)\n\n"
        "Yo, {{nombre_completo}} (CURP: {{curp}}), en mi carácter de {{puesto}} en {{empresa_razon_social}}, "
        "hago constar que recibí y comprendí las reglas internas de seguridad, horarios, puntualidad, respeto laboral, "
        "uso de checador/QR y políticas de inocuidad agrícola vigentes.\n\n"
        "Fecha: {{fecha_inicio}} | Firma Trabajador: _______________________",
    ),
    (
        "DOC_F08_POLITICA_PAGO_DESTAJO",
        "F08 · Acuse de Política de Pago, Destajo y Productividad",
        "CONDICIONES",
        "AMBAS",
        "DESTAJO",
        "ACUSE DE POLÍTICA DE PAGO, DESTAJO Y CALIDAD (F08)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | Puesto: {{puesto}}\n"
        "Esquema aplicable: {{esquema_pago}} | Tarifa vigente: {{salario_o_tarifa}}\n\n"
        "1. El pago semanal se calcula sobre cajas/unidades válidas capturadas con firma NIP en tablet.\n"
        "2. El bono de productividad aplica conforme al umbral de cajas y cumpliendo el límite máximo de rechazo de calidad.\n"
        "3. En ningún caso el pago semanal será inferior al piso mínimo legal proporcional a los días laborados.\n\n"
        "Firma de conformidad: _______________________   Fecha: {{fecha_inicio}}",
    ),
    (
        "DOC_F09_VILLAS_COMEDOR_TRANSP",
        "F09 · Acuse de Hospedaje en Villas, Mobiliario, Comedor y Transporte",
        "RESPONSIVA",
        "AMBAS",
        "TODOS",
        "ACUSE DE HOSPEDAJE EN VILLAS, MOBILIARIO, COMEDOR Y TRANSPORTE (F09)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | CURP: {{curp}}\n"
        "Fecha de ingreso: {{fecha_inicio}} | Área: {{area}}\n\n"
        "Recibo en buen estado el espacio asignado en Villas (cama/colchón/cobija), el Reglamento de Villas, "
        "las reglas de uso de comedor y rutas de transporte del rancho, comprometiéndome a mantener higiene, "
        "orden, respeto y entregar el mobiliario en buen estado al término de mi estancia.\n\n"
        "Firma Trabajador: _______________________   Responsable Villas / RH: _______________________",
    ),
    (
        "DOC_F10_BENEFICIARIOS_501",
        "F10 · Nombramiento de Beneficiarios (Art. 501 LFT)",
        "CONTRATO",
        "AMBAS",
        "TODOS",
        "DESIGNACIÓN DE BENEFICIARIOS (ART. 25 FRACC. X Y ART. 501 LFT) (F10)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | CURP: {{curp}} | NSS: {{nss}}\n\n"
        "Designo como mis beneficiarios para el pago de salarios y prestaciones devengadas en caso de fallecimiento "
        "o desaparición derivada de un acto delincuencial a:\n"
        "1. Nombre: _________________________________ Parentesco: ____________ %: _____\n"
        "2. Nombre: _________________________________ Parentesco: ____________ %: _____\n\n"
        "Fecha: {{fecha_inicio}} | Firma Trabajador: _______________________",
    ),
    (
        "DOC_F12_ASIGNACION_PUESTO",
        "F12 · Asignación de Puesto y Área de Trabajo",
        "ADMINISTRACION",
        "AMBAS",
        "TODOS",
        "ASIGNACIÓN DE PUESTO Y ÁREA DE TRABAJO (F12)\n\n"
        "Trabajador: {{nombre_completo}} | CURP: {{curp}} | Empresa: {{empresa_razon_social}}\n"
        "Puesto asignado: {{puesto}} | Área: {{area}} | Referencia operativa: {{modulo_asignado}}\n"
        "Fecha efectiva: {{fecha_inicio}}\n\n"
        "Firma Trabajador: _______________________   Jefe de Área / RH: _______________________",
    ),
    (
        "DOC_F13_MOVIMIENTO_LABORAL",
        "F13 · Movimiento de Puesto, Labor o Modalidad (IMSS / Especial)",
        "ADMINISTRACION",
        "AMBAS",
        "TODOS",
        "FORMATO DE MOVIMIENTO DE PUESTO, LABOR O MODALIDAD (F13)\n\n"
        "Trabajador: {{nombre_completo}} | CURP: {{curp}} | Empresa: {{empresa_razon_social}}\n"
        "Nuevo puesto / área: {{puesto}} ({{area}}) | Nuevo esquema: {{esquema_pago}} ({{salario_o_tarifa}})\n"
        "Fecha efectiva del cambio: {{fecha_inicio}}\n\n"
        "Firma Trabajador: _______________________   Autoriza RH / Dirección: _______________________",
    ),
    (
        "DOC_F14_PERMISO_VACACIONES",
        "F14 · Solicitud de Vacaciones o Permiso (Entrada Tarde / Salida Temprano)",
        "ADMINISTRACION",
        "AMBAS",
        "TODOS",
        "SOLICITUD DE VACACIONES O PERMISO LABORAL (F14 / RH-F03)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | Puesto: {{puesto}}\n"
        "Tipo: [ ] Vacaciones IMSS  [ ] Vacaciones Especial  [ ] Permiso con goce  [ ] Permiso sin goce  [ ] Entrada tarde / Salida temprano\n"
        "Del: {{fecha_inicio}}  Al: {{fecha_fin}}  | Motivo: _______________________________________\n\n"
        "Firma Trabajador: _________________  VoBo Supervisor: _________________  RH: _________________",
    ),
    (
        "DOC_RHF07_CONSTANCIA_LABORAL",
        "RH-F07 · Constancia Laboral",
        "ADMINISTRACION",
        "AMBAS",
        "TODOS",
        "CONSTANCIA LABORAL (RH-F07)\n\n"
        "A QUIEN CORRESPONDA:\n\n"
        "Por medio de la presente hacemos constar que {{nombre_completo}}, con CURP {{curp}}, "
        "labora en {{empresa_razon_social}} (RFC: {{empresa_rfc}}), desempeñando el puesto de {{puesto}} "
        "en el área de {{area}}, desde el {{fecha_inicio}}.\n\n"
        "Se extiende la presente a solicitud del interesado para los fines legales que convengan.\n\n"
        "Atentamente, Recursos Humanos — {{empresa_razon_social}}",
    ),
    (
        "DOC_F15_SOLICITUD_PRESTAMO",
        "F15 · Solicitud y Autorización de Préstamo Personal",
        "ADMINISTRACION",
        "AMBAS",
        "TODOS",
        "SOLICITUD Y AUTORIZACIÓN DE PRÉSTAMO PERSONAL (F15)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | CURP: {{curp}}\n"
        "Monto solicitado: $______________ MXN | Plazo: _____ semanas | Descuento semanal autorizado: $_________\n"
        "Autorizo el descuento pactado conforme al Art. 110 LFT y su liquidación en caso de baja.\n\n"
        "Firma Trabajador: _______________________   Autoriza RH / Admin: _______________________",
    ),
    (
        "DOC_F17_ACTA_GENERAL",
        "F17 · Acta Administrativa General",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA GENERAL (F17)\n\n"
        "En Actopan, Hidalgo, a {{fecha_inicio}}, reunidos en {{empresa_razon_social}} con {{nombre_completo}} "
        "(CURP: {{curp}}, Puesto: {{puesto}}), se levanta la presente acta administrativa por los siguientes hechos:\n"
        "Hechos: _______________________________________________________________________________\n"
        "Manifestación del trabajador: ___________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F18_ACTA_EMBRIAGUEZ",
        "F18 · Acta por Embriaguez o Influencia de Sustancias",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR EMBRIAGUEZ O INFLUENCIA DE SUSTANCIAS (F18 · Art. 47 Fracc. XIII LFT)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Se hace constar que el trabajador se presentó a laborar en estado de embriaguez o bajo la influencia de sustancias, "
        "poniendo en riesgo su seguridad, la del equipo y la inocuidad del cultivo.\n"
        "Detalle observado: _____________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F19_ACTA_RINA_VIOLENCIA",
        "F19 · Acta por Riña, Violencia o Malos Tratos",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR RIÑA, VIOLENCIA O MALOS TRATOS (F19 · Art. 47 Fracc. II/III LFT)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Hechos detallados de agresión, amenazas o malos tratos dentro del centro de trabajo o Villas:\n"
        "_______________________________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F20_ACTA_NEGATIVA_LABORAR",
        "F20 · Acta por Negativa a Laborar o Bajo Desempeño Observado",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR NEGATIVA A LABORAR / BAJO DESEMPEÑO (F20)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Se documenta negativa a realizar la labor asignada o incumplimiento reiterado de estándares de calidad/productividad.\n"
        "Detalle y compromisos: _________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F21_ACTA_DESOBEDIENCIA",
        "F21 · Acta por Desobediencia a Instrucciones de Trabajo",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR DESOBEDIENCIA (F21 · Art. 47 Fracc. XI LFT)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Se hace constar la desobediencia sin causa justificada a instrucciones relacionadas con el trabajo contratado:\n"
        "_______________________________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F22_ACTA_REGLAMENTO",
        "F22 · Acta por Faltas al Reglamento Interior o Inocuidad",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR FALTAS AL REGLAMENTO / INOCUIDAD (F22)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Incumplimiento observado al reglamento interno, medidas de seguridad o protocolo PrimusGFS:\n"
        "_______________________________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F23_ACTA_FALTAS_ABANDONO",
        "F23 · Acta por Faltas, Retardos o Abandono de Puesto",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR FALTAS, RETARDOS O ABANDONO DE PUESTO (F23 · Art. 47 Fracc. X LFT)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Fechas de inasistencias injustificadas / retardos / abandono de puesto sin aviso:\n"
        "_______________________________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F24_ACTA_DANO_SUSTRACCION",
        "F24 · Acta por Uso Indebido, Daño o Sustracción de Bienes",
        "ACTA_ADMINISTRATIVA",
        "AMBAS",
        "TODOS",
        "ACTA ADMINISTRATIVA POR DAÑO, USO INDEBIDO O SUSTRACCIÓN DE BIENES (F24)\n\n"
        "Fecha: {{fecha_inicio}} | Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} ({{puesto}})\n"
        "Descripción del equipo, herramienta, fruta o bien afectado y evidencia:\n"
        "_______________________________________________________________________________________\n\n"
        "Trabajador: _________________  RH: _________________  Testigo 1: _________________  Testigo 2: _________________",
    ),
    (
        "DOC_F26_RENUNCIA_VOLUNTARIA",
        "F26 · Carta de Renuncia Voluntaria (Solo al momento real de la baja)",
        "BAJA_FINIQUITO",
        "AMBAS",
        "TODOS",
        "CARTA DE RENUNCIA VOLUNTARIA (F26)\n\n"
        "Actopan, Hidalgo, a {{fecha_inicio}}.\n"
        "{{empresa_razon_social}} (RFC: {{empresa_rfc}})\n\n"
        "Por medio de la presente manifiesto que por así convenir a mis intereses personales, presento mi renuncia "
        "voluntaria e irrevocable al puesto de {{puesto}} con efectos a partir de esta fecha, haciendo constar que "
        "durante el tiempo laborado recibí puntualmente mis salarios y prestaciones de ley.\n\n"
        "Atentamente: {{nombre_completo}} (CURP: {{curp}})\n"
        "Firma y huella: _______________________",
    ),
    (
        "DOC_F29_RECIBO_FINIQUITO",
        "F29 · Recibo de Finiquito / Liquidación / Pago Final",
        "BAJA_FINIQUITO",
        "AMBAS",
        "TODOS",
        "RECIBO DE FINIQUITO Y PAGO FINAL (F29)\n\n"
        "Empresa: {{empresa_razon_social}} (RFC: {{empresa_rfc}})\n"
        "Trabajador: {{nombre_completo}} | CURP: {{curp}} | Puesto: {{puesto}} | Esquema: {{esquema_pago}}\n"
        "Fecha de baja: {{fecha_inicio}}\n\n"
        "Recibo a mi entera satisfacción el pago total de mi finiquito conforme a la Ley Federal del Trabajo "
        "(salarios devengados, aguinaldo proporcional, vacaciones proporcionales y prima vacacional 25%):\n"
        "Monto neto recibido: {{salario_o_tarifa}}\n\n"
        "Firma Trabajador: _______________________   RH / Pagador: _______________________",
    ),
    (
        "DOC_F30_NO_ADEUDO",
        "F30 · Cierre de Expediente y Carta de No Adeudo (Villas, EPP, Herramienta y Préstamos)",
        "BAJA_FINIQUITO",
        "AMBAS",
        "TODOS",
        "CIERRE DE EXPEDIENTE Y CARTA DE NO ADEUDO (F30)\n\n"
        "Empresa: {{empresa_razon_social}} | Trabajador: {{nombre_completo}} | CURP: {{curp}} | Fecha: {{fecha_inicio}}\n\n"
        "Validación de devolución antes de liberar pago final:\n"
        "[ ] Villas (cama, colchón, cobija, llave) — VoBo: _________________\n"
        "[ ] EPP, uniforme y herramienta ({{equipo_entregado}}) — VoBo: _________________\n"
        "[ ] Equipos (tablet, radio, gafete QR) — VoBo: _________________\n"
        "[ ] Préstamos / caja chica sin saldo pendiente — VoBo Admin: _________________\n\n"
        "Firma Trabajador: _______________________   Cierre RH: _______________________",
    ),
]


def upgrade() -> None:
    op.execute(
        "ALTER TABLE plantillas_documentos_rh DROP CONSTRAINT IF EXISTS plantillas_documentos_rh_categoria_check"
    )
    op.execute(
        """
        ALTER TABLE plantillas_documentos_rh
        ADD CONSTRAINT plantillas_documentos_rh_categoria_check
        CHECK (categoria IN (
            'CONTRATO', 'ADENDUM', 'CARTA_COMPROMISO', 'RESPONSIVA', 'CONVENIO',
            'PRIVACIDAD', 'CONDICIONES', 'ADMINISTRACION', 'ACTA_ADMINISTRATIVA',
            'BAJA_FINIQUITO', 'REQUISICION'
        ))
        """
    )

    op.execute(
        """
        ALTER TABLE documentos_emitidos_rh
            ADD COLUMN IF NOT EXISTS estatus_firma VARCHAR(30) NOT NULL DEFAULT 'GENERADO'
        """
    )
    op.execute(
        """
        ALTER TABLE documentos_emitidos_rh
            ADD COLUMN IF NOT EXISTS fecha_firma DATE
        """
    )
    op.execute(
        """
        ALTER TABLE documentos_emitidos_rh
            ADD COLUMN IF NOT EXISTS observaciones_seguimiento TEXT
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS rh_requisiciones_personal (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            folio VARCHAR(40) NOT NULL UNIQUE,
            empresa_clave VARCHAR(10) NOT NULL DEFAULT 'NFA',
            area_funcional VARCHAR(40) NOT NULL,
            puesto_nombre VARCHAR(140) NOT NULL,
            cantidad_vacantes INT NOT NULL DEFAULT 1,
            circuito_pago VARCHAR(30) NOT NULL DEFAULT 'IMSS_MERQRY'
                CHECK (circuito_pago IN ('IMSS_MERQRY', 'ESPECIAL_CONTABILIDAD')),
            esquema_pago VARCHAR(30) NOT NULL DEFAULT 'DESTAJO',
            justificacion TEXT,
            solicitante_nombre VARCHAR(120) NOT NULL,
            estatus VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE_AUTORIZACION'
                CHECK (estatus IN ('PENDIENTE_AUTORIZACION', 'AUTORIZADA', 'EN_RECLUTAMIENTO', 'CUBIERTA', 'RECHAZADA')),
            autorizado_por_nombre VARCHAR(120),
            autorizado_en TIMESTAMPTZ,
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS rh_prestamos_personal (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            folio VARCHAR(40) NOT NULL UNIQUE,
            relacion_laboral_id UUID REFERENCES relaciones_laborales(id),
            trabajador_nombre VARCHAR(160) NOT NULL,
            circuito_pago VARCHAR(30) NOT NULL DEFAULT 'IMSS_MERQRY'
                CHECK (circuito_pago IN ('IMSS_MERQRY', 'ESPECIAL_CONTABILIDAD')),
            monto_solicitado_mxn NUMERIC(12, 2) NOT NULL,
            plazo_semanas INT NOT NULL DEFAULT 4,
            descuento_semanal_mxn NUMERIC(12, 2) NOT NULL,
            saldo_pendiente_mxn NUMERIC(12, 2) NOT NULL,
            motivo TEXT,
            estatus VARCHAR(30) NOT NULL DEFAULT 'SOLICITADO'
                CHECK (estatus IN ('SOLICITADO', 'APROBADO', 'ACTIVO_DESCONTANDO', 'LIQUIDADO', 'RECHAZADO')),
            autorizado_por_nombre VARCHAR(120),
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )

    for cod, nom, cat, emp, esq, body in TEMPLATES_SEED:
        safe_nom = nom.replace("'", "''")
        safe_body = body.replace("'", "''")
        op.execute(
            f"""
            INSERT INTO plantillas_documentos_rh (
                codigo_plantilla, nombre, categoria, empresa_aplicable, esquema_aplicable,
                contenido_texto, marcadores_usados, version_num, vigente_desde, activo,
                motivo_cambio, fuente_documento
            )
            SELECT
                '{cod}', '{safe_nom}', '{cat}', '{emp}', '{esq}',
                '{safe_body}', '[]'::jsonb, 1, CURRENT_DATE, TRUE,
                'Carga catalogo maestro ciclo laboral BIO/NFA v0.2', 'Paquete Formatos Ciclo Laboral v0.2'
            WHERE NOT EXISTS (
                SELECT 1 FROM plantillas_documentos_rh WHERE codigo_plantilla = '{cod}'
            )
            """
        )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_prestamos_personal")
    op.execute("DROP TABLE IF EXISTS rh_requisiciones_personal")
    op.execute("ALTER TABLE documentos_emitidos_rh DROP COLUMN IF EXISTS observaciones_seguimiento")
    op.execute("ALTER TABLE documentos_emitidos_rh DROP COLUMN IF EXISTS fecha_firma")
    op.execute("ALTER TABLE documentos_emitidos_rh DROP COLUMN IF EXISTS estatus_firma")
