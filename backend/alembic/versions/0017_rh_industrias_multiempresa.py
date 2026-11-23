"""RH multi-empresa y tropicalizacion por tipo de industria.

Revision ID: 0017_rh_industrias_multiempresa
Revises: 0016_ciclo_vida_personal_rh
Create Date: 2026-11-22
"""

from pathlib import Path
from typing import Sequence, Union
from alembic import op

revision: str = "0017_rh_industrias_multiempresa"
down_revision: Union[str, None] = "0016_ciclo_vida_personal_rh"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


SQL_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS rh_perfiles_industria (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(40) UNIQUE NOT NULL,
        nombre VARCHAR(120) NOT NULL,
        norma_certificacion_clave VARCHAR(160) NOT NULL,
        etiqueta_unidad_operativa VARCHAR(80) NOT NULL DEFAULT 'Área / Unidad',
        esquemas_pago_habilitados JSONB NOT NULL DEFAULT '["FIJO_MENSUAL","JORNAL","MIXTO"]'::jsonb,
        etapas_induccion_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        documentos_expediente_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        checklist_baja_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        campos_solicitud_extra_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        descripcion TEXT,
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS rh_config_empresa (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        empresa_id INT NOT NULL UNIQUE REFERENCES empresas(id) ON DELETE CASCADE,
        industria_codigo VARCHAR(40) NOT NULL REFERENCES rh_perfiles_industria(codigo),
        pais_codigo VARCHAR(10) NOT NULL DEFAULT 'MX',
        moneda_codigo VARCHAR(10) NOT NULL DEFAULT 'MXN',
        norma_certificacion_personalizada VARCHAR(160),
        etiqueta_unidad_personalizada VARCHAR(80),
        etapas_induccion_override JSONB,
        documentos_expediente_override JSONB,
        checklist_baja_override JSONB,
        esquemas_pago_override JSONB,
        actualizado_por_usuario_id UUID REFERENCES usuarios(id),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    INSERT INTO rh_perfiles_industria (
        codigo, nombre, norma_certificacion_clave, etiqueta_unidad_operativa,
        esquemas_pago_habilitados, etapas_induccion_json, documentos_expediente_json,
        checklist_baja_json, campos_solicitud_extra_json, descripcion
    ) VALUES
    (
        'AGROINDUSTRIA_BERRIES',
        'Agroindustria y Berries (Campo / Empaque)',
        'PrimusGFS / GlobalG.A.P. / Inocuidad Agrícola',
        'Módulo / Invernadero / Cuadrilla',
        '["JORNAL","DESTAJO","MIXTO","FIJO_MENSUAL","ESPECIAL_EFECTIVO"]'::jsonb,
        '["Firma de Contrato Individual","Alta IMSS o Circuito Especial","Entrega de EPP, Tijeras y Gafete QR","Inducción Inocuidad PrimusGFS","Reglamento Interior","Cuenta Bancaria / Pago","Asignación Módulo/Cuadrilla","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","ACTA_NACIMIENTO","CERTIFICADO_MEDICO","CONTRATO_FIRMADO","INDUCCION_PRIMUSGFS","BENEFICIARIOS_ART501"]'::jsonb,
        '["Entrega de Herramienta, Tijeras y EPP","Entrega de Gafete QR","No Adeudo Almacén, Comedor y Villas","Baja IMSS o Cierre Circuito Especial","Entrevista de Salida","Firma Renuncia o Convenio"]'::jsonb,
        '["requiere_transporte","requiere_villas","experiencia_campo_berries","disponibilidad_temporada"]'::jsonb,
        'Perfil agrícola para producción bajo invernadero, cosecha a destajo/jornal, empaque y cadena de frío.'
    ),
    (
        'MANUFACTURA_INDUSTRIAL',
        'Manufactura y Planta Industrial',
        'ISO 9001 / STPS NOM-030 / Bloqueo LOTO',
        'Planta / Línea / Turno',
        '["FIJO_MENSUAL","JORNAL","MIXTO"]'::jsonb,
        '["Firma de Contrato","Alta IMSS","Entrega de EPP Industrial (Casco/Lentes/Botas)","Inducción Seguridad Industrial y LOTO","Constancia DC-3 STPS","Reglamento Interior","Asignación de Línea y Turno","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","ACTA_NACIMIENTO","CERTIFICADO_MEDICO","DC3_STPS","CONTRATO_FIRMADO","BENEFICIARIOS_ART501"]'::jsonb,
        '["Entrega de Herramienta / Tool-Crib","Entrega de Casillero y Credencial","Entrega de EPP Industrial","Baja IMSS","Entrevista de Salida","Firma Renuncia o Convenio"]'::jsonb,
        '["disponibilidad_rolar_turnos","certificaciones_dc3","experiencia_maquinaria_cnc"]'::jsonb,
        'Perfil industrial para plantas de transformación, líneas de ensamble, mantenimiento LOTO y turnos rotativos.'
    ),
    (
        'COMERCIO_RETAIL_SERVICIOS',
        'Comercio, Retail y Servicios',
        'Protocolo de Servicio / Arqueo de Caja / Inventarios',
        'Sucursal / Tienda / Departamento',
        '["FIJO_MENSUAL","MIXTO"]'::jsonb,
        '["Firma de Contrato","Alta IMSS","Entrega de Uniforme y Gafete","Inducción de Marca y Servicio al Cliente","Capacitación Punto de Venta (POS)","Reglamento Interior","Asignación de Sucursal","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","ACTA_NACIMIENTO","REFERENCIAS_LABORALES","RESPONSIVA_CAJA_UNIFORME","CONTRATO_FIRMADO","BENEFICIARIOS_ART501"]'::jsonb,
        '["Entrega de Uniforme y Gafete","Corte y Entrega de Caja / POS","No Adeudo de Inventario / Mercancía","Baja IMSS","Entrevista de Salida","Firma Renuncia o Convenio"]'::jsonb,
        '["experiencia_ventas_pos","disponibilidad_fines_semana","atencion_clientes"]'::jsonb,
        'Perfil comercial para tiendas, autoservicios, restaurantes y empresas de atención al público con comisiones.'
    ),
    (
        'LOGISTICA_TRANSPORTE',
        'Logística, Almacén y Transporte',
        'SCT / Carta Porte / Seguridad Vial y Pre-Viaje',
        'CEDIS / Ruta / Unidad Vehicular',
        '["FIJO_MENSUAL","DESTAJO","MIXTO"]'::jsonb,
        '["Firma de Contrato","Alta IMSS","Validación Licencia Vigente","Inducción Seguridad Vial y Pre-Viaje","Entrega de Equipo GPS / Hand-held","Responsiva de Unidad","Asignación de CEDIS/Ruta","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","LICENCIA_CONDUCIR","EXAMEN_PSICOFISICO","RESPONSIVA_UNIDAD","CONTRATO_FIRMADO","BENEFICIARIOS_ART501"]'::jsonb,
        '["Entrega de Llaves y Unidad Vehicular","Entrega de GPS / Hand-held / Combustible","Liquidación de Viáticos y Casetas","Baja IMSS","Entrevista de Salida","Firma Renuncia o Convenio"]'::jsonb,
        '["tipo_licencia_vigente","experiencia_unidades_carga","disponibilidad_viajar"]'::jsonb,
        'Perfil para centros de distribución, flotillas, operadores de carga y logística refrigerada o seca.'
    ),
    (
        'CONSTRUCCION_OBRA',
        'Construcción, Obra Civil e Infraestructura',
        'STPS NOM-031 / Alturas NOM-009 / SIROC IMSS',
        'Obra / Frente / Cuadrilla',
        '["JORNAL","DESTAJO","MIXTO","FIJO_MENSUAL"]'::jsonb,
        '["Firma de Contrato por Obra","Alta IMSS y Registro SIROC","Entrega de Casco, Arnés y Botas","Inducción Seguridad en Obra (NOM-031)","Capacitación Alturas (NOM-009)","Asignación de Frente","Reglamento de Obra","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","CERTIFICADO_MEDICO","DC3_ALTURAS","REGISTRO_SIROC","CONTRATO_FIRMADO","BENEFICIARIOS_ART501"]'::jsonb,
        '["Entrega de Herramienta y Arnés","No Adeudo Almacén de Obra","Baja IMSS / SIROC","Entrevista de Salida","Firma Renuncia o Término de Obra"]'::jsonb,
        '["oficio_especialidad","experiencia_trabajos_alturas","disponibilidad_foranea"]'::jsonb,
        'Perfil para constructoras y contratistas con contratos por obra determinada y control SIROC.'
    ),
    (
        'TECNOLOGIA_OFICINA',
        'Tecnología, Corporativo y Servicios Profesionales',
        'ISO 27001 / NDA Confidencialidad / NOM-037 Teletrabajo',
        'Área / Equipo / Modalidad',
        '["FIJO_MENSUAL","MIXTO"]'::jsonb,
        '["Firma de Contrato y NDA","Alta IMSS","Entrega de Laptop y Responsiva TI","Creación de Correo y Accesos","Inducción Corporativa y Seguridad Info","Anexo NOM-037 Teletrabajo","Asignación de Equipo","Beneficiarios Art. 501 LFT"]'::jsonb,
        '["INE","CURP","CSF_RFC","NSS_IMSS","COMPROBANTE_DOMICILIO","TITULO_O_CEDULA","NDA_CONFIDENCIALIDAD","RESPONSIVA_TI","CONTRATO_FIRMADO","BENEFICIARIOS_ART501"]'::jsonb,
        '["Devolución de Laptop y Periféricos","Revocación de Accesos y Correo TI","No Adeudo Administrativo","Baja IMSS","Entrevista de Salida","Firma Renuncia o Convenio"]'::jsonb,
        '["modalidad_trabajo","nivel_ingles","portafolio_o_herramientas"]'::jsonb,
        'Perfil corporativo y de oficina para empresas de software, despachos, consultoras y administración.'
    )
    ON CONFLICT (codigo) DO NOTHING
    """,
    """
    INSERT INTO rh_config_empresa (empresa_id, industria_codigo, pais_codigo, moneda_codigo)
    SELECT id, 'AGROINDUSTRIA_BERRIES', 'MX', 'MXN'
    FROM empresas
    ON CONFLICT (empresa_id) DO NOTHING
    """,
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in SQL_STATEMENTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS rh_config_empresa")
    op.execute("DROP TABLE IF EXISTS rh_perfiles_industria")
