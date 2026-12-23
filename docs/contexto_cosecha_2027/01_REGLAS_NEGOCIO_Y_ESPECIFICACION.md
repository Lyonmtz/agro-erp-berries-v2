# Especificación Funcional y Reglas de Negocio — Agro-ERP Berries (Temporada 2026-2027)

## 1. Contexto Operativo
- **Cultivos y volumen proyectado (29 semanas, S52 2026 a S27 2027):**
  - **Frambuesa:** 135,648 cajas (75.1% del volumen; pico de 22,506 cajas y 208 cosechadores en S12).
  - **Arándano:** 31,826 cajas (17.6%; captura en campo por **kilo**, factor **2.16 kg/caja**; pico 2,644 cajas en S14).
  - **Fresa:** 13,220 cajas (7.3%; pico 1,430 cajas en S2; personal transferible a frambuesa a partir de S8–S13).
  - **Total proyectado:** 180,694 cajas (+69.8% en frambuesa vs. las 79,868 cajas reales de 2025-2026).
- **Reto de escala:** Incorporar +215 personas netas entre S7 (54) y S11 (269). Con el multiplicador histórico de rotación (1.45x: 146 únicos para sostener 101 en pico), se proyecta reclutar **~301 personas únicas** solo para frambuesa.

---

## 2. Módulo 1: Reclutamiento, Padrón Único y Recontratación VIP
**Problema que resuelve:** En 2025-2026 hubo nombres duplicados, apellidos invertidos o incompletos desde el levantamiento inicial, falta de trazabilidad de quién reclutó y rotación de 33.6% en las primeras 2 semanas.

### Reglas funcionales
1. **Identidad única obligatoria:** Cada trabajador se registra una sola vez con `nombre`, `apellido_paterno`, `apellido_materno` normalizados en mayúsculas sin dobles espacios, más `curp`, `nss`, `telefono` y `origen` (`LOCAL` / `FORANEO`). Bloquear duplicados por CURP o similitud de nombre.
2. **Clasificación histórica precargada:** Importar los 146 cosechadores de 2025-2026 etiquetando automáticamente a los **67 Recontratables VIP** (39 Nivel A Élite + 28 Nivel B Sólidos que levantaron el 83.5% de la cosecha) y un campo `estatus_confirmacion` (`POR_CONTACTAR`, `CONFIRMADO_ESCRITO`, `DESCARTADO`, `NO_LOCALIZADO`).
3. **Trazabilidad de canal:** Guardar `fuente_captacion` (`VIP_REINGRESO`, `REFERIDO`, `META_ADS_FB`, `WHATSAPP`, `EX_TOMATE`, `COMUNIDAD_FORANEA`) y `referido_por_id` para pagar bono de referido solo cuando el recomendado cumpla 3 semanas completas.
4. **Control de periodo de prueba (Día 12):** El sistema calcula automáticamente el promedio diario de cajas de todo `NUEVO` al cumplir 12 días laborados y muestra semáforo:
   - Verde: >= 16 cajas/día
   - Amarillo: 14.0 a 15.9 cajas/día
   - Rojo: < 14.0 cajas/día (candidato a no renovación o retiro de cama en villa).

---

## 3. Módulo 2: Registro de Cosecha en Tablet con Firma NIP (Pesaje)
**Problema que resuelve:** Disputas semanales de cosechadores alegando más cajas de las registradas en papel, confusiones de renglón por supervisores y retrasos de cierre administrativo.

### Reglas funcionales
1. **Asignación de NIP:** Al darse de alta, el trabajador recibe un **NIP numérico personal de 4 dígitos** (almacenado con hash `bcrypt`/SHA-256 + salt, nunca en texto plano; arquitectura compatible con escaneo QR/gafete como segundo factor o alternativa).
2. **Flujo de entrega en mesa / recolección:**
   - Pesadora selecciona módulo, cultivo y trabajador.
   - Ingresa cantidad entregada (`cajas` en frambuesa/fresa; `kilos` en arándano con conversión automática `/ 2.16` a cajas) y `clamshells_rechazados` (merma/calidad).
   - El cosechador digita su **NIP en la tablet** para confirmar el registro.
   - Al validar el NIP, el registro queda con estado `FIRMADO_INMUTABLE` y timestamp exacto.
3. **Política de aclaraciones:** Ninguna pesadora ni supervisora puede borrar o modificar un registro `FIRMADO_INMUTABLE`. Cualquier corrección requiere crear una solicitud de `ajuste_cosecha` con motivo obligatorio aprobada por `JEFE_MODULO` o `DIRECCION` (quedando en bitácora de auditoría).
4. **Captura de asistencias explícitas:** Todo cosechador activo del día que no registre cajas debe quedar marcado con `estatus_dia` (`DESCANSO`, `FALTA`, `PERMISO`, `INCAPACIDAD`, `BAJA`, `STAFF_APOYO`) para evitar ambigüedad en nómina y descansos.

---

## 4. Módulo 3: Control Antifraude y Conciliación de Sobrantes
**Problema que resuelve:** Evidencia en 2025-2026 de cajas sobrantes de módulo acreditadas a cosechadores específicos (correlación diaria `r = 0.9869` y diferencia media de 1.05 cajas/día en 41 días entre dos cosechadores, con 45.1% de jornadas >=40 cajas frente a 2.4% del resto del rancho).

### Reglas funcionales
1. **Cuenta obligatoria de sobrantes:** Toda caja armada con clamshells sueltos o sobrantes de línea se registra bajo la cuenta del sistema `SOBRANTE_MODULO` (nunca a nombre de un trabajador).
2. **Conciliación diaria obligatoria por módulo:** Al cierre de cada día, el `JEFE_MODULO` (ej. Vite) captura `cajas_embarcadas_fisicas` por módulo. El sistema valida:
   - `delta_conciliacion = cajas_embarcadas_fisicas - (SUM(cajas_cosechadores) + cajas_apoyo + cajas_sobrante_modulo)`
   - Si `ABS(delta_conciliacion) > 2` cajas o si `cajas_sobrante_modulo == 0` durante 3 días consecutivos en un módulo con >500 cajas/día, dispara **Alerta de Auditoría**.
3. **Motor automático de alertas estadísticas (cron nocturno):**
   - **Alerta Outlier Diario:** Cualquier trabajador con >=40 cajas/día (amarilla) o >=45 cajas/día (roja).
   - **Alerta Correlación Espejo:** Detecta pares de trabajadores en el mismo módulo cuya serie diaria de los últimos 7 días tenga `Pearson r >= 0.95` y promedio >30 cajas/día.
   - **Alerta Concentración por Pesadora:** Detecta si un trabajador rinde >25% más cuando lo pesa una pesadora específica vs. otras pesadoras.

---

## 5. Módulo 4: Prenómina 2027, Descansos Escalonados y Finiquitos
**Problema que resuelve:** Entrada en vigor el 1 de enero de 2027 del nuevo salario mínimo profesional de jornalero agrícola (**$393.56/día = $2,754.92/sem**), eliminación de pagos ilegales debajo del mínimo y eliminación de jornadas de 7 días sin descanso (que ocurrieron en 46.7%–78.0% de los cosechadores en S9–S15 de 2025-2026).

### Reglas de cálculo semanal (Corte lunes–domingo, pago lunes)
1. **Tarifa de destajo (Frambuesa, configurable por temporada):**
   - Modo `RETROACTIVO` (recomendado): si `cajas_semana < 120`, `pago_destajo = cajas_semana * 28`; si `cajas_semana >= 120`, `pago_destajo = cajas_semana * 30`.
   - Modo `ESCALONADO`: `MIN(cajas, 119) * 28 + MAX(cajas - 119, 0) * 30`.
   - Modo `PLANO`: `cajas_semana * tarifa_plana`.
2. **Garantía de piso legal proporcional:**
   - `piso_proporcional = (dias_asistidos / 6.0) * 2754.92` (topado a `$2,754.92` por semana completa de 6 días trabajados + 7o día).
   - `salario_bruto_semana = MAX(pago_destajo, piso_proporcional)`.
   - Guardar en columna separada `subsidio_piso_mxn = MAX(0, piso_proporcional - pago_destajo)` para medir cuánto cuesta la curva de aprendizaje de cada nuevo ingreso.
3. **Candado de calidad:** Si `% rechazo_calidad > 3.0%` en la semana, el trabajador mantiene su tarifa base ($28) y piso legal, pero **pierde el acceso a la tarifa retroactiva de $30** y al bono semanal.
4. **Control de descansos escalonados (LFT):**
   - Cada trabajador tiene asignado un `dia_descanso_fijo` (rotado 1/7 por día para mantener cosecha los 7 días).
   - Alerta roja en tablero si un trabajador llega a **6 días trabajados consecutivos** sin descanso programado.
5. **Bono de permanencia / lealtad:** Acumula una fracción fija por cada semana completa asistida (sin faltas injustificadas) entre **S8 y S15**, liquidable en un solo pago al concluir S15/S16.
6. **Carga social y provisión de finiquito:** El reporte gerencial calcula automáticamente por semana:
   - Nómina nominal
   - Provisión de carga social (38.47% configurable: IMSS, INFONAVIT, ISN Hidalgo 3%, aguinaldo, vacaciones y prima vacacional)
   - Fondo acumulado de finiquitos para las bajas programadas de S13 a S16.

---

## 6. Módulo 5: Control de Villas, Inventario de Camas y Comedor
**Problema que resuelve:** Capacidad tope de **160 camas** frente a picos de 208–235 cosechadores en S12, y subsidio oculto en semanas de baja ocupación (hoy 3 personas cuestan $10,193/mes c/u en renta+vigilancia+gas).

### Reglas funcionales
1. **Mapa de camas (1 a 160):** Asignación nominal de cama/cuarto a cada foráneo con fecha de `check_in`, `check_out`, entrega de kit (`colchon`, `cobija`, `reglamento_firmado`) y estado del cuarto.
2. **Cálculo automático de costo fijo diluido:**
   - Captura mensual de gastos fijos de villas (base cuantificada: renta $10,000 + vigilancia $20,000 + gas ~$580 + servicios variables: agua, luz, papel, café, internet).
   - KPI en tiempo real: `costo_villa_por_ocupante_sem = gasto_fijo_sem / ocupantes_activos`.
   - Alerta de punto de equilibrio cuando `ocupantes_activos < 21` (sugerencia automática de reubicar vigilantes o usar cuartos externos temporales).
3. **Comedor ($600/semana/foráneo):** Registro de comensales activos vinculados al estatus `FORANEO` en villa.
4. **Regla de eficiencia de cama:** Bandera automática `REVISAR_CAMA_VILLA` para cualquier ocupante que, superada su Semana 2, promedie `< 15 cajas/día` (liberar espacio para un cosechador productivo ante el déficit de 24–75 camas en S12).

---

## 7. Módulo 6: Tablero Ejecutivo y Control de Costo Unitario por Caja
- **Real vs. Proyectado 2026-2027:** Curva semanal de cajas, headcount por rol y productividad (`cajas / cosechador / día`).
- **Costo Unitario Integral en vivo (`$/caja`):** Suma de Cosecha + Pesado/Supervisión + Carga Social + Comedor + Villas + Transporte + Reclutamiento dividido entre `cajas_embarcadas_reales`, comparado en % contra precio de venta bruto ($380 MXN) y neto ($266 MXN).
- **Cálculo de bono de Jefes de Módulo (ej. Vite):** Fórmula transparente ligada a `cajas_embarcadas_modulo` y cumplimiento de `merma < 3%` y `conciliacion_sobrantes == OK`.
