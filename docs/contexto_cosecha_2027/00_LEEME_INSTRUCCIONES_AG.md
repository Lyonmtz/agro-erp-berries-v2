# Paquete de Contexto y Datos para Desarrollo — Agro-ERP Berries (Antigravity)

Este paquete contiene la especificación funcional, el modelo relacional SQL (PostgreSQL/Supabase), los parámetros configurables 2027 y los **datos reales limpios** de la temporada 2025-2026 + proyecciones 2026-2027 para desarrollar y probar el sistema **en staging (`laboratorio`) con datos reales** antes de pasar a producción.

## Contenido del ZIP

| Archivo | Propósito para el desarrollo |
| :--- | :--- |
| `00_LEEME_INSTRUCCIONES_AG.md` | Guía maestra de contexto e instrucciones iniciales para el agente de desarrollo. |
| `01_REGLAS_NEGOCIO_Y_ESPECIFICACION.md` | Reglas de negocio detalladas de los 6 módulos (RH, Tablet/NIP, Antifraude, Prenómina 2027, Villas/Comedor y Tablero Ejecutivo). |
| `02_MODELO_DATOS_SQL.sql` | Esquema DDL listo para Supabase/PostgreSQL (tablas, llaves, constraints y 4 vistas clave de negocio y auditoría). |
| `03_PARAMETROS_NEGOCIO_2027.json` | Archivo de configuración con todas las tarifas, mínimos legales 2027, costos de villas, factores de conversión y umbrales de alerta (evitar hardcoding). |
| `04_RESUMEN_EJECUTIVO_DIRECCION.md` | Resumen financiero reconciliado (costos unitarios por caja, déficit de villas, esquemas de destajo y acuerdos del equipo). |
| `datos_seed/catalogo_cosechadores_2025_2026.csv` | 146 cosechadores únicos históricos clasificados (`VIP_A_ELITE`, `VIP_B_SOLIDO`, `REGULAR_EVALUAR`, `ROTACION_TEMPRANA_1_2_SEM`). |
| `datos_seed/registro_semanal_2025_2026.csv` | 720 registros reales cosechador-semana (S4–S16) con cajas y salario pagado para pruebas de prenómina y comparativos. |
| `datos_seed/registro_diario_2025_2026.csv` | Bitácora diaria real (S4–S15) con asistencias, descansos, faltas, bajas y cajas por día para probar motor antifraude y alertas de 7 días sin descanso. |
| `datos_seed/proyeccion_2026_2027_semanal.csv` | Proyección oficial de 29 semanas (S52 a S27) para Frambuesa (135,648 cajas), Arándano (31,826 cajas) y Fresa (13,220 cajas). |
| `datos_seed/auditoria_anomalias_2025_2026.csv` | Conciliación semanal de cajas pagadas vs. reportadas, % de jornadas de 7 días y conteo de outliers >=45 cajas/día. |

## Prioridad sugerida de implementación (MVP de cosecha antes de Semana 8)

1. **Fase 1 — Base de Datos + Seed Real + Captura en Tablet con NIP (`S1–S3`):**
   - Desplegar `02_MODELO_DATOS_SQL.sql` en el entorno de `laboratorio` (Supabase).
   - Importar los CSV de `datos_seed/` para validar consultas, vistas y pruebas de carga sin inventar datos.
   - Terminar y probar la vista móvil/tablet de pesaje con **firma electrónica por NIP individual de 4 dígitos** (cierre inmutable al confirmar) y cuenta separada `SOBRANTE_MODULO`.
2. **Fase 2 — Prenómina Automática 2027 + Alertas Antifraude (`S4–S5`):**
   - Motor de cálculo parametrizable leyendo `03_PARAMETROS_NEGOCIO_2027.json` (piso legal $393.56/día, destajo $28/$30 retroactivo al llegar a 120 cajas, complemento automático al mínimo, bono de permanencia).
   - Exportable listo antes de las **8:00 AM del lunes** tras corte dominical.
   - Panel de alertas diarias para Jefatura de Mano de Obra (outliers >=40/45 cajas, correlación espejo entre cosechadores, 0 sobrantes en módulo, trabajadores con 6+ días sin descanso).
3. **Fase 3 — Reclutamiento, Villas/Comedor y Tablero Ejecutivo (`S6–S7`):**
   - Formulario único de alta (validación de CURP/NSS/nombre normalizado sin duplicados, origen `LOCAL`/`FORANEO`, asignación de cama en villas 1–160).
   - Monitor de ocupación de villas vs. punto de equilibrio (21 personas) y bandera de bajo rendimiento en villa (<15 cajas/día).
   - Tablero Real vs. Proyectado 2026-2027 y Costo Unitario Integral por caja vs. ingreso ($380 MXN bruto / $266 MXN neto).

## Reglas técnicas clave para el agente de código
- **Cero valores quemados (hardcoded):** Todas las tarifas ($28, $30, 120 cajas), piso CONASAMI ($393.56), carga social (38.47%), comida ($600/sem), factor arándano (2.16 kg/caja) y capacidad de villas (160) deben vivir en tabla `parametros_temporada` (cargada desde `03_PARAMETROS_NEGOCIO_2027.json`).
- **Offline-first o tolerancia a baja señal en campo:** La interfaz de tablet de pesadoras debe encolar registros en `localStorage`/`IndexedDB` y sincronizar al recuperar señal sin perder firmas NIP.
- **Control de acceso por rol (RBAC):** Separar estrictamente permisos de `DIRECCION`, `ADMIN_NOMINA`, `JEFE_MODULO` (ej. Vite), `RH_RECLUTAMIENTO`, `PESADORA` y `SUPERVISORA`. Ninguna pesadora o supervisora puede editar cajas ya firmadas con NIP ni reasignar sobrantes.
