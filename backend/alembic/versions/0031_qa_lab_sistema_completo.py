"""Extender QA Lab Checklist a todas las áreas del sistema (Finanzas, Agronomía, Almacén/Mant., Config/Seguridad).

Revision ID: 0031_qa_lab_sistema_completo
Revises: 0030_qa_lab_y_dato_real
Create Date: 2026-11-29
"""

from alembic import op

revision = "0031_qa_lab_sistema_completo"
down_revision = "0030_qa_lab_y_dato_real"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        INSERT INTO qa_lab_checklist_items
            (codigo, area_orden, area_codigo, area_nombre, orden, titulo, criterio_prueba, prueba_auto_ok)
        VALUES
            -- ÁREA 8: DIRECCIÓN, FINANZAS, COSTOS 17 CAPÍTULOS & LIQUIDACIONES
            ('FIN_01', 8, 'FINANZAS', '8. Dirección, Finanzas, Costos 17 Cap. y Liquidaciones', 1,
             'Tablero Ejecutivo + Alertas y Reporte Diario PDF',
             'Abrir Dirección y Finanzas, verificar KPIs separados NFA/BIO, campana de alertas y descarga de Reporte Diario PDF.', TRUE),
            ('FIN_02', 8, 'FINANZAS', '8. Dirección, Finanzas, Costos 17 Cap. y Liquidaciones', 2,
             'Presupuesto y 17 Capítulos de Costo por Ciclo',
             'Revisar costos por capítulo, semáforo de sobregiro y auto-costeo de Empaque/Cámara Fría desde facturación.', TRUE),
            ('FIN_03', 8, 'FINANZAS', '8. Dirección, Finanzas, Costos 17 Cap. y Liquidaciones', 3,
             'Liquidaciones comerciales (Mastronardi / Hortifrut / Nacional)',
             'Cargar/revisar liquidación, cruce contra embarques, discrepancias, retención $1 MXN/caja y exportación CSV.', TRUE),
            ('FIN_04', 8, 'FINANZAS', '8. Dirección, Finanzas, Costos 17 Cap. y Liquidaciones', 4,
             'Conciliación operativa multi-etapa y detección de tampering',
             'Verificar conciliación Campo -> Empaque -> Embarque -> Liquidación y trazabilidad inmutable.', TRUE),

            -- ÁREA 9: AGRONOMÍA, FERTIRRIGACIÓN PRIVA & SANIDAD PHI/REI
            ('AGRO_01', 9, 'AGRONOMIA', '9. Agronomía, Fertirrigación Priva y Sanidad PHI/REI', 1,
             'Monitoreo de fertirrigación Priva (CE / pH / drenaje)',
             'Registrar lectura de CE/pH y confirmar alertas automáticas cuando se sale de rango.', TRUE),
            ('AGRO_02', 9, 'AGRONOMIA', '9. Agronomía, Fertirrigación Priva y Sanidad PHI/REI', 2,
             'Aplicación fitosanitaria y bloqueo automático PHI/REI',
             'Registrar aplicación con intervalo PHI y confirmar que el lote queda bloqueado para corte en Tablet.', TRUE),
            ('AGRO_03', 9, 'AGRONOMIA', '9. Agronomía, Fertirrigación Priva y Sanidad PHI/REI', 3,
             'Catálogo de contenedores y sustratos (Boli 18L / Bolsa 35L)',
             'Verificar contenedores, sustratos (coco nuevo/usado) y densidades por módulo.', TRUE),

            -- ÁREA 10: ALMACÉN AGRÍCOLA, MANTENIMIENTO LOTO & BITÁCORA 3.5T
            ('ALM_01', 10, 'ALMACEN_MANT', '10. Almacén Agrícola, Mantenimiento LOTO y Flotilla 3.5t', 1,
             'Entradas/salidas de Almacén y alertas de stock bajo',
             'Registrar movimiento de insumo/empaque y comprobar actualización de inventario y alerta de mínimo.', TRUE),
            ('ALM_02', 10, 'ALMACEN_MANT', '10. Almacén Agrícola, Mantenimiento LOTO y Flotilla 3.5t', 2,
             'Orden de trabajo de mantenimiento con protocolo LOTO',
             'Crear orden de trabajo, verificar checklist LOTO y cierre con evidencias.', TRUE),
            ('ALM_03', 10, 'ALMACEN_MANT', '10. Almacén Agrícola, Mantenimiento LOTO y Flotilla 3.5t', 3,
             'Bitácora pre-viaje unidad 3.5t y kardex consignado',
             'Registrar inspección pre-viaje de camioneta 3.5t y revisar saldo de tarimas/cartón/clams consignados.', TRUE),

            -- ÁREA 11: CONFIGURACIÓN MAESTRA, RBAC, MERQRY READ-ONLY & RESPALDOS
            ('CFG_01', 11, 'CONFIG_SEG', '11. Configuración Maestra, RBAC, MerQry y Respaldos', 1,
             'Usuarios reales del rancho y matriz RBAC por alcance',
             'Confirmar acceso por rol (Grower, Ydania, Supervisores, Empaque, Nómina) sin permisos excedentes.', TRUE),
            ('CFG_02', 11, 'CONFIG_SEG', '11. Configuración Maestra, RBAC, MerQry y Respaldos', 2,
             'Verificación MerQry Solo Lectura y merqry_writer APAGADO',
             'Confirmar firewall activo: IMSS_MERQRY aislado de ESPECIAL_CONTABILIDAD y writer fail-closed.', TRUE),
            ('CFG_03', 11, 'CONFIG_SEG', '11. Configuración Maestra, RBAC, MerQry y Respaldos', 3,
             'Respaldo diario Postgres (.sql.gz) y prueba de restauración',
             'Validar tarea programada diaria en Windows y existencia del respaldo comprimido vigente.', TRUE),
            ('CFG_04', 11, 'CONFIG_SEG', '11. Configuración Maestra, RBAC, MerQry y Respaldos', 4,
             'Exportación limpia Laboratorio -> Producción (catálogos + reales)',
             'Ejecutar exportar_catalogos_produccion.py y confirmar 0 sintéticos y curvas con reales en 0.', TRUE)
        ON CONFLICT (codigo) DO NOTHING;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM qa_lab_checklist_items
        WHERE area_codigo IN ('FINANZAS', 'AGRONOMIA', 'ALMACEN_MANT', 'CONFIG_SEG');
        """
    )
