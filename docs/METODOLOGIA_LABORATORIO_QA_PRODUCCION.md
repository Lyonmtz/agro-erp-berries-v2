# Metodología Operativa: Laboratorio → Validación QA → Producción

Esta metodología aplica de forma obligatoria a **todos los módulos** de **AGRO-ERP Berries v2** (11 áreas completas).

## 1. Separación Visual Inequívoca de Ambientes
- **LABORATORIO (`ENVIRONMENT != PRODUCTION`):**
  - Muestra franja ámbar fija superior en Login, PC y Tablet: `⚠ AMBIENTE DE LABORATORIO / PRUEBAS`.
  - Título del navegador prefijado con `[LABORATORIO]`.
  - Habilita el **Cajón Flotante QA Lab** en la esquina inferior derecha (`QA Lab · X%`).
- **PRODUCCIÓN (`ENVIRONMENT=PRODUCTION`):**
  - Sin franja ámbar y sin cajón QA; badge verde `PRODUCCIÓN` en el menú lateral.

## 2. Cierre Paso a Paso al 100 % por Área
Cada una de las **11 áreas del sistema** tiene pasos verificables guardados en `qa_lab_checklist_items`:
1. Reclutamiento & Landing QR
2. RH: Altas, Expediente, Contratos y NIP
3. Catálogos, Módulos y Curvas
4. Labores Culturales (Grower · Ydania · Tablet)
5. Cosecha 3 Cultivos (Tablet + Offline + NIP)
6. Empaque (Pesaje 2.140 kg + Rotación Arándano)
7. Prenómina, Circuitos y Recibos PDF
8. Dirección, Finanzas, Costos 17 Capítulos y Liquidaciones
9. Agronomía, Fertirrigación Priva y Sanidad PHI/REI
10. Almacén Agrícola, Mantenimiento LOTO y Flotilla 3.5t
11. Configuración Maestra, RBAC, MerQry y Respaldos

Cada paso distingue:
- **`AUTO OK`**: prueba automatizada pasando en `pytest`.
- **`Validación Manual`**: palomita confirmada en operación real + nota de evidencia. El **% de avance** por área y global se calcula exclusivamente sobre las validaciones manuales cerradas.

## 3. Protección de Datos Reales vs. Sintéticos (`personas.es_sintetico`)
- Toda persona real dada de alta en Laboratorio (entrevista, expediente, contrato, NIP) nace con `es_sintetico = FALSE` (**CATÁLOGO REAL**) para **no recapturar nunca**.
- Cualquier registro de ensayo (`SIM-FRAMB-*` o pruebas ficticias) lleva `es_sintetico = TRUE` (**SINTÉTICO**) y puede eliminarse manualmente desde el Cajón QA Lab.
- El servidor bloquea con `409 PROTECCION_DATO_REAL` cualquier intento de borrar una persona marcada como `REAL`.

## 4. Documentos Reales Cifrados en Reposo
- Todo archivo digital de expediente subido en RH (`INE`, `CURP`, contratos, actas, etc.) se cifra automáticamente en disco con **AES/Fernet** (`app/core/doc_crypto.py`) y se descifra al vuelo al consultarlo con sesión autorizada.

## 5. Liberación Limpia a Producción
Al alcanzar el 100 % de las áreas a liberar:
1. Exportar con `backend/scripts/exportar_catalogos_produccion.py`: incluye catálogos maestros + **únicamente personas `REAL`** (con relaciones laborales, NIPs y expedientes) y curvas proyectadas con `cajas_reales = 0`. **Excluye 100 % de sintéticos y capturas de ensayo.**
2. Importar en el entorno `PRODUCTION` con `backend/scripts/importar_catalogos_produccion.py`.
3. Mantener respaldo diario automático de PostgreSQL (`scripts/backup_postgres.ps1` + `scripts/instalar_tarea_backup.ps1`).
