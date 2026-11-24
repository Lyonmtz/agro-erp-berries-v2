"""
Catálogo de 6 Exámenes Psicométricos Libres (Dominio Público / Diseño Propio Agro-ERP)
100% libres de derechos comerciales, basados en constructos científicos abiertos:
  1. PSI_INTEGRIDAD        — Integridad, Honestidad y Apego a Normas (10 reactivos)
  2. PSI_ATENCION          — Atención al Detalle, Calidad y Seguimiento de Instrucciones (10 reactivos)
  3. PSI_PERSONALIDAD_IPIP — Perfil Conductual y Estabilidad Laboral (Base Big Five / IPIP) (10 reactivos)
  4. PSI_SEGURIDAD         — Conciencia de Seguridad Industrial, Inocuidad y Riesgos (10 reactivos)
  5. PSI_LIDERAZGO         — Liderazgo Situacional, Supervisión y Manejo de Conflictos (10 reactivos)
  6. PSI_LOGICO_NUM        — Razonamiento Lógico-Numérico y Análisis Operativo (10 reactivos)

Cada examen tiene exactamente 10 reactivos (0–10 puntos c/u => 0–100 puntos totales).
"""

from typing import Any, Dict, List


CATALOGO_EXAMENES_LIBRES: List[Dict[str, Any]] = [
    {
        "codigo": "PSI_INTEGRIDAD",
        "nombre": "Integridad, Honestidad y Apego a Normas",
        "categoria": "INTEGRIDAD",
        "licencia_nota": "Instrumento libre de diseño propio (uso ilimitado sin licencia comercial).",
        "descripcion": "Evalúa honestidad en manejo de fruta, herramienta, inventarios y cumplimiento de normas sin supervisión directa.",
        "duracion_minutos": 10,
        "puntaje_minimo_aprobatorio": 75.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Honestidad",
                "pregunta": "Al terminar la jornada encuentras una herramienta nueva olvidada en un túnel y nadie te vio recogerla. ¿Qué haces?",
                "opciones": [
                    {"texto": "La entrego de inmediato en almacén o con el supervisor para su resguardo.", "puntos": 10},
                    {"texto": "La dejo ahí donde estaba para no meterme en problemas.", "puntos": 5},
                    {"texto": "Me la llevo a casa y la devuelvo si alguien pregunta por ella.", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Integridad Operativa",
                "pregunta": "Un compañero te pide que le registres 3 cajas de cosecha adicionales a su código QR para alcanzar el bono. ¿Cómo respondes?",
                "opciones": [
                    {"texto": "Me niego con respeto y le explico que cada quien registra solo lo que cosecha.", "puntos": 10},
                    {"texto": "Le digo que lo consulte con el supervisor, pero no participo.", "puntos": 7},
                    {"texto": "Lo apoyo esta vez porque somos del mismo equipo.", "puntos": 0},
                ],
            },
            {
                "id": 3,
                "dimension": "Transparencia",
                "pregunta": "Cometes un error que daña una charola de fruta o un insumo y nadie se dio cuenta. ¿Qué haces?",
                "opciones": [
                    {"texto": "Aviso de inmediato al encargado para corregir y evitar que pase a empaque.", "puntos": 10},
                    {"texto": "Intento arreglarlo solo sin avisar para que no me llamen la atención.", "puntos": 4},
                    {"texto": "La mezclo con el resto del lote esperando que no se note.", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Apego a Normas",
                "pregunta": "Hay mucha prisa por terminar un pedido y un compañero sugiere saltarse el lavado de manos al regresar del sanitario. ¿Qué haces?",
                "opciones": [
                    {"texto": "Cumplo el lavado completo de manos y le recuerdo que la inocuidad es obligatoria.", "puntos": 10},
                    {"texto": "Yo sí me lavo las manos pero no le digo nada a él.", "puntos": 6},
                    {"texto": "Nos saltamos el paso solo esta vez para sacar el pedido a tiempo.", "puntos": 0},
                ],
            },
            {
                "id": 5,
                "dimension": "Honestidad",
                "pregunta": "Notas que en tu pago semanal depositaron un monto mayor al que realmente trabajaste. ¿Qué haces?",
                "opciones": [
                    {"texto": "Reporto la diferencia a RH o nómina de inmediato para aclararlo.", "puntos": 10},
                    {"texto": "Espero una semana para ver si la empresa se da cuenta.", "puntos": 3},
                    {"texto": "No digo nada; si fue error de ellos, me lo quedo.", "puntos": 0},
                ],
            },
            {
                "id": 6,
                "dimension": "Confidencialidad",
                "pregunta": "Un conocido de otra agrícola te pregunta precios, sueldos internos o datos de clientes de la empresa. ¿Qué respondes?",
                "opciones": [
                    {"texto": "Le indico que esa información es confidencial y no puedo compartirla.", "puntos": 10},
                    {"texto": "Le doy solo datos aproximados para quedar bien.", "puntos": 3},
                    {"texto": "Le comparto los detalles si me promete no decir quién le contó.", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Apego a Normas",
                "pregunta": "Respecto a la puntualidad y registro de asistencia (checador/QR):",
                "opciones": [
                    {"texto": "Cada persona debe registrar únicamente su propia entrada y salida a tiempo.", "puntos": 10},
                    {"texto": "Es aceptable pedirle a alguien que cheque por ti si vas 5 minutos tarde.", "puntos": 0},
                    {"texto": "Solo importa llegar antes de que pase el supervisor.", "puntos": 2},
                ],
            },
            {
                "id": 8,
                "dimension": "Integridad Operativa",
                "pregunta": "Observas que un proveedor o chofer entrega menos cajas/insumos de lo que dice la remisión y te ofrece 'arreglarlo entre los dos'. ¿Qué haces?",
                "opciones": [
                    {"texto": "Rechazo cualquier arreglo, anoto el faltante real y reporto de inmediato a gerencia.", "puntos": 10},
                    {"texto": "No firmo la remisión y dejo que otro compañero la reciba.", "puntos": 5},
                    {"texto": "Firmo completo si promete reponerlo mañana.", "puntos": 0},
                ],
            },
            {
                "id": 9,
                "dimension": "Transparencia",
                "pregunta": "Si ves una situación insegura o un robo hormiga en tu área de trabajo:",
                "opciones": [
                    {"texto": "Lo reporto por los canales formales de la empresa porque afecta a todos.", "puntos": 10},
                    {"texto": "Solo lo comento si me afecta directamente a mí.", "puntos": 4},
                    {"texto": "Prefiero ignorarlo completamente.", "puntos": 1},
                ],
            },
            {
                "id": 10,
                "dimension": "Honestidad",
                "pregunta": "¿Qué tan importante consideras cumplir las reglas cuando el jefe NO está mirando?",
                "opciones": [
                    {"texto": "Igual de importante que cuando sí está; habla de mi palabra y profesionalismo.", "puntos": 10},
                    {"texto": "Se pueden relajar un poco si el trabajo sale rápido.", "puntos": 3},
                    {"texto": "Las reglas solo aplican cuando hay auditoría o supervisión.", "puntos": 0},
                ],
            },
        ],
    },
    {
        "codigo": "PSI_ATENCION",
        "nombre": "Atención al Detalle, Calidad y Seguimiento de Instrucciones",
        "categoria": "COGNITIVA_OPERATIVA",
        "licencia_nota": "Instrumento libre de diseño propio basado en pruebas abiertas de verificación perceptual.",
        "descripcion": "Mide precisión en lectura de códigos, detección de defectos, seguimiento exacto de instrucciones y control de calidad.",
        "duracion_minutos": 10,
        "puntaje_minimo_aprobatorio": 70.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Precisión Visual",
                "pregunta": "¿Cuál de los siguientes códigos es IDÉNTICO a: FRM-M11-2604B?",
                "opciones": [
                    {"texto": "FRM-M11-2604B", "puntos": 10},
                    {"texto": "FRM-M11-2640B", "puntos": 0},
                    {"texto": "FRM-M1I-2604B", "puntos": 0},
                    {"texto": "FRN-M11-2604B", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Seguimiento de Reglas",
                "pregunta": "La regla indica: 'En arándano exportación el peso mínimo es 2.04 kg; toda caja menor a 2.04 kg se regresa a ajuste'. Pesas una caja en 2.01 kg. ¿Qué haces?",
                "opciones": [
                    {"texto": "La regreso inmediatamente a ajuste para completar el peso.", "puntos": 10},
                    {"texto": "La dejo pasar porque solo le faltan 30 gramos.", "puntos": 0},
                    {"texto": "La pongo al fondo de la tarima.", "puntos": 0},
                ],
            },
            {
                "id": 3,
                "dimension": "Precisión Visual",
                "pregunta": "¿Cuántas veces aparece el número '7' en la serie: 74178297107472?",
                "opciones": [
                    {"texto": "4 veces", "puntos": 0},
                    {"texto": "5 veces", "puntos": 10},
                    {"texto": "6 veces", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Control de Calidad",
                "pregunta": "En una bandeja de 12 clamshells de frambuesa detectas 1 clamshell con 2 frutos blandos/desgranados. ¿Cuál es la acción correcta?",
                "opciones": [
                    {"texto": "Retiro ese clamshell para selección/reempaque antes de cerrar la caja.", "puntos": 10},
                    {"texto": "Lo dejo porque los otros 11 están perfectos.", "puntos": 0},
                    {"texto": "Solo volteo la etiqueta para que no se vea.", "puntos": 0},
                ],
            },
            {
                "id": 5,
                "dimension": "Seguimiento de Reglas",
                "pregunta": "Te piden etiquetar: Línea 1 = fecha MMDDAA, Línea 2 = número de semana. Hoy es 23 de noviembre de 2026 (semana 48). ¿Cuál es correcta?",
                "opciones": [
                    {"texto": "112326 / 48", "puntos": 10},
                    {"texto": "231126 / 48", "puntos": 0},
                    {"texto": "202611 / S48", "puntos": 0},
                ],
            },
            {
                "id": 6,
                "dimension": "Precisión Visual",
                "pregunta": "Identifica el par que NO es idéntico:",
                "opciones": [
                    {"texto": "NFA-2026-0841  vs  NFA-2026-0841", "puntos": 0},
                    {"texto": "BIO-2026-0912  vs  BIO-2026-0921", "puntos": 10},
                    {"texto": "QR-EMP-0054    vs  QR-EMP-0054", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Verificación de Datos",
                "pregunta": "Si una tarima completa lleva 240 cajas y llevas 15 camas de 15 cajas cada una, ¿cuántas cajas te faltan para completarla?",
                "opciones": [
                    {"texto": "15 cajas", "puntos": 10},
                    {"texto": "25 cajas", "puntos": 0},
                    {"texto": "Ya está completa", "puntos": 0},
                ],
            },
            {
                "id": 8,
                "dimension": "Control de Calidad",
                "pregunta": "Al recibir una instrucción nueva que no te quedó 100% clara:",
                "opciones": [
                    {"texto": "Pregunto y confirmo antes de empezar para evitar retrabajo o merma.", "puntos": 10},
                    {"texto": "Empiezo como yo creo que es y luego veo si me corrigen.", "puntos": 2},
                    {"texto": "Copio lo que hace el compañero de al lado sin preguntar.", "puntos": 4},
                ],
            },
            {
                "id": 9,
                "dimension": "Seguimiento de Reglas",
                "pregunta": "La orden dice: 'Ordenar los lotes primero por cultivo (ARAND, FRESA, FRAMB) y luego por fecha más antigua'. ¿Cuál va primero?",
                "opciones": [
                    {"texto": "ARAND del 18 de noviembre", "puntos": 10},
                    {"texto": "FRAMB del 17 de noviembre", "puntos": 0},
                    {"texto": "ARAND del 20 de noviembre", "puntos": 0},
                ],
            },
            {
                "id": 10,
                "dimension": "Verificación de Datos",
                "pregunta": "Un formato de salida de almacén requiere: fecha, código de insumo, cantidad y firma. Te lo entregan sin firma. ¿Qué haces?",
                "opciones": [
                    {"texto": "Solicito la firma correspondiente antes de liberar o archivar el formato.", "puntos": 10},
                    {"texto": "Lo archivo así y anoto el nombre yo mismo.", "puntos": 0},
                    {"texto": "Lo dejo pendiente en el escritorio sin avisar.", "puntos": 2},
                ],
            },
        ],
    },
    {
        "codigo": "PSI_PERSONALIDAD_IPIP",
        "nombre": "Perfil Conductual y Estabilidad Laboral (Base Big Five / IPIP)",
        "categoria": "PERSONALIDAD",
        "licencia_nota": "Basado en el marco científico abierto Big Five / IPIP (dominio público).",
        "descripcion": "Evalúa 4 factores clave de adaptación laboral: Responsabilidad, Trabajo en Equipo, Estabilidad bajo Presión y Adaptabilidad.",
        "duracion_minutos": 10,
        "puntaje_minimo_aprobatorio": 70.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Responsabilidad",
                "pregunta": "Cuando me comprometo a terminar una tarea antes del cierre de turno:",
                "opciones": [
                    {"texto": "Me organizo desde temprano y la cumplo en tiempo y forma.", "puntos": 10},
                    {"texto": "Hago lo posible, aunque a veces dejo detalles para el día siguiente.", "puntos": 5},
                    {"texto": "Solo termino si alguien me está recordando.", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Trabajo en Equipo",
                "pregunta": "Si un compañero nuevo tarda en agarrar el ritmo en la cuadrilla o área:",
                "opciones": [
                    {"texto": "Le muestro consejos prácticos para que mejore y el equipo avance mejor.", "puntos": 10},
                    {"texto": "Hago solo mi parte sin meterme con los demás.", "puntos": 5},
                    {"texto": "Me molesto y pido que lo cambien de lugar de inmediato.", "puntos": 1},
                ],
            },
            {
                "id": 3,
                "dimension": "Estabilidad Emocional",
                "pregunta": "En semanas de pico de cosecha o auditoría con mucha presión de tiempo:",
                "opciones": [
                    {"texto": "Mantengo la calma, priorizo y me enfoco en sacar bien el trabajo.", "puntos": 10},
                    {"texto": "Me estreso un poco pero logro continuar.", "puntos": 6},
                    {"texto": "Me bloqueo o discuto fácilmente con los demás.", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Adaptabilidad",
                "pregunta": "Te informan que hoy trabajarás en arándano por la mañana y en frambuesa por la tarde por necesidad de operación:",
                "opciones": [
                    {"texto": "Me adapto sin problema y sigo las especificaciones de cada cultivo.", "puntos": 10},
                    {"texto": "Acepto aunque prefiero quedarme siempre en una sola tarea.", "puntos": 6},
                    {"texto": "Me incomoda mucho cambiar de actividad el mismo día.", "puntos": 1},
                ],
            },
            {
                "id": 5,
                "dimension": "Responsabilidad",
                "pregunta": "Ante una retroalimentación o corrección de tu supervisor:",
                "opciones": [
                    {"texto": "La escucho con apertura y corrijo de inmediato para mejorar.", "puntos": 10},
                    {"texto": "La acepto en silencio aunque me cueste reconocer el error.", "puntos": 6},
                    {"texto": "Me pongo a la defensiva y busco excusas.", "puntos": 0},
                ],
            },
            {
                "id": 6,
                "dimension": "Trabajo en Equipo",
                "pregunta": "Cuando hay una diferencia de opinión con un compañero de área:",
                "opciones": [
                    {"texto": "Hablo directo y con respeto buscando una solución práctica.", "puntos": 10},
                    {"texto": "Evito hablarle el resto del día.", "puntos": 2},
                    {"texto": "Lo comento con otros compañeros en lugar de resolverlo.", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Estabilidad Emocional",
                "pregunta": "Si surge un imprevisto (falla de equipo, lluvia, cambio de programa de embarque):",
                "opciones": [
                    {"texto": "Pregunto cuál es el nuevo plan y ajusto mi trabajo rápido.", "puntos": 10},
                    {"texto": "Me frustra pero sigo instrucciones.", "puntos": 6},
                    {"texto": "Pierdo la motivación el resto de la jornada.", "puntos": 1},
                ],
            },
            {
                "id": 8,
                "dimension": "Adaptabilidad",
                "pregunta": "Frente a aprender una herramienta nueva (tablet de captura, código QR o nuevo formato):",
                "opciones": [
                    {"texto": "Me interesa aprenderlo y practico hasta dominarlo.", "puntos": 10},
                    {"texto": "Lo uso solo si me explican paso a paso varias veces.", "puntos": 6},
                    {"texto": "Prefiero seguir haciéndolo todo en papel como antes.", "puntos": 2},
                ],
            },
            {
                "id": 9,
                "dimension": "Responsabilidad",
                "pregunta": "Respecto al orden y limpieza de tu estación, túnel o vehículo al terminar el día:",
                "opciones": [
                    {"texto": "Siempre dejo todo limpio, ordenado y reportado antes de retirarme.", "puntos": 10},
                    {"texto": "Lo acomodo si me sobra tiempo antes de la salida.", "puntos": 4},
                    {"texto": "Lo dejo para el siguiente turno.", "puntos": 0},
                ],
            },
            {
                "id": 10,
                "dimension": "Trabajo en Equipo",
                "pregunta": "¿Qué valoras más en un ambiente de trabajo?",
                "opciones": [
                    {"texto": "Respeto, reglas claras, comunicación y apoyo mutuo para cumplir metas.", "puntos": 10},
                    {"texto": "Trabajar totalmente aislado sin coordinarme con nadie.", "puntos": 4},
                    {"texto": "Que no haya controles ni metas medibles.", "puntos": 0},
                ],
            },
        ],
    },
    {
        "codigo": "PSI_SEGURIDAD",
        "nombre": "Conciencia de Seguridad Industrial, Inocuidad y Prevención de Riesgos",
        "categoria": "SEGURIDAD_RIESGOS",
        "licencia_nota": "Instrumento libre de diseño propio alineado a normas STPS / PrimusGFS / LOTO.",
        "descripcion": "Evalúa actitud preventiva frente a riesgos eléctricos, altura, maquinaria, aplicaciones fitosanitarias (PHI) e inocuidad.",
        "duracion_minutos": 10,
        "puntaje_minimo_aprobatorio": 80.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Prevención de Riesgos",
                "pregunta": "Ves un letrero rojo de 'RESTRICCIÓN DE REENTRADA (PHI ACTIVO)' en un módulo, pero olvidaste tu mochila adentro. ¿Qué haces?",
                "opciones": [
                    {"texto": "No entro por ningún motivo; aviso al encargado de sanidad/supervisor.", "puntos": 10},
                    {"texto": "Entro corriendo 10 segundos aguantando la respiración.", "puntos": 0},
                    {"texto": "Entro si veo que el olor ya bajó.", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Protocolo LOTO",
                "pregunta": "Antes de reparar una bomba de riego o tablero eléctrico:",
                "opciones": [
                    {"texto": "Desenergizo, coloco candado y tarjeta LOTO y verifico energía cero.", "puntos": 10},
                    {"texto": "Solo bajo la pastilla y le aviso de voz a un compañero.", "puntos": 3},
                    {"texto": "Trabajo con energía activa con cuidado para no retrasar el riego.", "puntos": 0},
                ],
            },
            {
                "id": 3,
                "dimension": "Uso de EPP",
                "pregunta": "Para trabajos en altura (más de 1.80 m en estructura de invernadero/canaleta):",
                "opciones": [
                    {"texto": "Es obligatorio usar arnés certificado, línea de vida y casco con barbiquejo.", "puntos": 10},
                    {"texto": "Solo si el trabajo dura más de 30 minutos.", "puntos": 0},
                    {"texto": "Si tengo experiencia, con escalera bien apoyada basta.", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Inocuidad BPM",
                "pregunta": "Si un fruto cae al suelo del macrotúnel durante la cosecha:",
                "opciones": [
                    {"texto": "Se descarta inmediatamente; jamás se coloca en caja de exportación ni nacional.", "puntos": 10},
                    {"texto": "Se sacude y se mete si se ve limpio.", "puntos": 0},
                    {"texto": "Se lava con agua del riego y se empaca.", "puntos": 0},
                ],
            },
            {
                "id": 5,
                "dimension": "Salud e Inocuidad",
                "pregunta": "Amaneces con una cortada abierta en la mano o síntomas gastrointestinales antes de entrar a cosecha/empaque:",
                "opciones": [
                    {"texto": "Lo reporto de inmediato a mi supervisor/RH antes de tocar cualquier fruta.", "puntos": 10},
                    {"texto": "Me pongo una curita sin avisar para no perder el día.", "puntos": 2},
                    {"texto": "Trabajo normal y trato de no usar esa mano.", "puntos": 0},
                ],
            },
            {
                "id": 6,
                "dimension": "Seguridad Vehicular",
                "pregunta": "Al detectar una falla en frenos o llantas durante la inspección pre-viaje de una camioneta 3.5 ton:",
                "opciones": [
                    {"texto": "Detengo la salida, registro la falla y reporto a mantenimiento.", "puntos": 10},
                    {"texto": "Hago el viaje despacio y lo reporto al regresar.", "puntos": 0},
                    {"texto": "Sigo si la carga es urgente.", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Manejo Químicos",
                "pregunta": "Al manipular ácidos o fertilizantes concentrados en cabezal de fertirrigación:",
                "opciones": [
                    {"texto": "Uso lentes herméticos, guantes resistentes a químicos, mandil y reviso hoja de seguridad.", "puntos": 10},
                    {"texto": "Solo guantes de tela porque son más cómodos.", "puntos": 0},
                    {"texto": "Con tener cuidado de no salpicar es suficiente.", "puntos": 0},
                ],
            },
            {
                "id": 8,
                "dimension": "Prevención de Riesgos",
                "pregunta": "Encuentras un cable pelado o fuga de agua cerca de un contacto eléctrico en pasillo:",
                "opciones": [
                    {"texto": "Acordono/señalizo la zona y reporto de inmediato a mantenimiento.", "puntos": 10},
                    {"texto": "Paso rodeándolo para no mojarme.", "puntos": 2},
                    {"texto": "Lo ignoro porque no es mi área.", "puntos": 0},
                ],
            },
            {
                "id": 9,
                "dimension": "Inocuidad BPM",
                "pregunta": "¿Cuál de estos objetos está ESTRICTAMENTE PROHIBIDO portar dentro de áreas de cosecha y empaque?",
                "opciones": [
                    {"texto": "Anillos, pulseras, aretes, uñas pintadas, vidrio y alimentos personales.", "puntos": 10},
                    {"texto": "Gafete QR oficial de la empresa.", "puntos": 0},
                    {"texto": "Ropa limpia y gorra/cofia reglamentaria.", "puntos": 0},
                ],
            },
            {
                "id": 10,
                "dimension": "Prevención de Riesgos",
                "pregunta": "En caso de un accidente laboral de un compañero en campo, lo primero es:",
                "opciones": [
                    {"texto": "Asegurar la escena, pedir auxilio/botiquín y contactar al supervisor y teléfono de emergencia.", "puntos": 10},
                    {"texto": "Moverlo rápido sin revisar si tiene fractura.", "puntos": 0},
                    {"texto": "Tomar video y esperar a ver si se levanta solo.", "puntos": 0},
                ],
            },
        ],
    },
    {
        "codigo": "PSI_LIDERAZGO",
        "nombre": "Liderazgo Situacional, Supervisión y Manejo de Conflictos",
        "categoria": "LIDERAZGO",
        "licencia_nota": "Instrumento libre de diseño propio basado en juicio situacional de supervisión.",
        "descripcion": "Evalúa toma de decisiones con cuadrillas, comunicación asertiva, disciplina justa, delegación y orientación a resultados.",
        "duracion_minutos": 12,
        "puntaje_minimo_aprobatorio": 75.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Manejo de Conflictos",
                "pregunta": "Dos trabajadores de tu cuadrilla discuten fuerte en medio del surco deteniendo el avance. ¿Qué haces primero?",
                "opciones": [
                    {"texto": "Los separo con calma en privado, escucho ambas partes y restablezco orden y reglas.", "puntos": 10},
                    {"texto": "Les grito frente a todos para imponer autoridad.", "puntos": 1},
                    {"texto": "Dejo que se arreglen solos para no involucrarme.", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Comunicación Asertiva",
                "pregunta": "Un trabajador con buena actitud baja su rendimiento esta semana. ¿Cómo lo abordas?",
                "opciones": [
                    {"texto": "Converso 1 a 1 para entender la causa, le muestro el estándar y acordamos mejora.", "puntos": 10},
                    {"texto": "Le levanto acta administrativa de inmediato sin hablar con él.", "puntos": 2},
                    {"texto": "No le digo nada y espero que mejore solo.", "puntos": 1},
                ],
            },
            {
                "id": 3,
                "dimension": "Planeación y Delegación",
                "pregunta": "Hoy faltaron 4 personas y tienes que cumplir cosecha de exportación antes de las 2:00 PM. ¿Qué haces?",
                "opciones": [
                    {"texto": "Reasigno prioridades por madurez de lote, redistribuyo surcos y aviso temprano a gerencia.", "puntos": 10},
                    {"texto": "Me pongo a cosechar yo solo dejando sin supervisar al resto.", "puntos": 3},
                    {"texto": "Trabajo igual que siempre y al final aviso que no se alcanzó.", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Disciplina Justa",
                "pregunta": "Un trabajador reincide por tercera vez en violar una norma de inocuidad pese a capacitaciones previas:",
                "opciones": [
                    {"texto": "Documento el hecho objetivamente y gestiono acta administrativa con RH conforme al reglamento.", "puntos": 10},
                    {"texto": "Lo dejo pasar porque es muy rápido cosechando.", "puntos": 0},
                    {"texto": "Le descuento dinero de su pago por mi cuenta sin avisar a RH.", "puntos": 0},
                ],
            },
            {
                "id": 5,
                "dimension": "Orientación a Resultados",
                "pregunta": "Empaque reporta 6% de fruta blanda proveniente de tu módulo. ¿Cuál es tu reacción?",
                "opciones": [
                    {"texto": "Reviso de inmediato la técnica de corte en campo, retroalimento a la cuadrilla y verifico muestra.", "puntos": 10},
                    {"texto": "Culpo a empaque diciendo que la fruta salió bien de campo.", "puntos": 0},
                    {"texto": "Espero al reporte de la próxima semana para ver si se repite.", "puntos": 2},
                ],
            },
            {
                "id": 6,
                "dimension": "Desarrollo de Equipo",
                "pregunta": "Al ingresar personal nuevo a tu equipo:",
                "opciones": [
                    {"texto": "Dedico minutos iniciales a explicar metas, calidad, seguridad y lo acompaño las primeras horas.", "puntos": 10},
                    {"texto": "Le doy una caja y le digo que vea cómo lo hacen los demás.", "puntos": 2},
                    {"texto": "Lo pongo en el surco más difícil para ver si aguanta.", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Toma de Decisiones",
                "pregunta": "Debes decidir entre sacar 50 cajas extra bajando la calidad de exportación o cumplir el estándar exacto:",
                "opciones": [
                    {"texto": "Cumplo el estándar de exportación y separo la fruta de segunda/nacional para evitar rechazos.", "puntos": 10},
                    {"texto": "Mezclo todo para subir mi indicador de volumen diario.", "puntos": 0},
                    {"texto": "No decido y detengo a toda la cuadrilla 2 horas.", "puntos": 2},
                ],
            },
            {
                "id": 8,
                "dimension": "Comunicación Asertiva",
                "pregunta": "Recibes una instrucción de dirección con la que tienes una duda técnica importante:",
                "opciones": [
                    {"texto": "Expongo mi punto con datos en privado, aclaramos y ejecuto el acuerdo final con lealtad.", "puntos": 10},
                    {"texto": "La critico frente a mi equipo para que sepan que no fue idea mía.", "puntos": 0},
                    {"texto": "Digo que sí pero hago otra cosa en campo.", "puntos": 0},
                ],
            },
            {
                "id": 9,
                "dimension": "Planeación y Delegación",
                "pregunta": "Al terminar la jornada, ¿cuál es el mejor hábito de un buen supervisor?",
                "opciones": [
                    {"texto": "Cerrar reportes/cajas, verificar equipo y dejar planeada la asignación del día siguiente.", "puntos": 10},
                    {"texto": "Retirarme primero y revisar pendientes mañana al llegar.", "puntos": 2},
                    {"texto": "Llevar todo en la mente sin registrar en el sistema.", "puntos": 0},
                ],
            },
            {
                "id": 10,
                "dimension": "Disciplina Justa",
                "pregunta": "Un familiar o amigo cercano trabaja en tu misma área y comete una falta:",
                "opciones": [
                    {"texto": "Aplico exactamente las mismas reglas que a cualquier otro colaborador y transparento con RH.", "puntos": 10},
                    {"texto": "Le doy trato preferencial para evitar problemas familiares.", "puntos": 0},
                    {"texto": "Pido a otro compañero que lo cubra.", "puntos": 0},
                ],
            },
        ],
    },
    {
        "codigo": "PSI_LOGICO_NUM",
        "nombre": "Razonamiento Lógico-Numérico y Análisis Operativo",
        "categoria": "COGNITIVA_ANALITICA",
        "licencia_nota": "Instrumento libre de diseño propio para razonamiento cuantitativo y lógico.",
        "descripcion": "Evalúa cálculo de porcentajes, mermas, rendimientos, reglas de tres, costos y deducción lógica aplicada a operación.",
        "duracion_minutos": 12,
        "puntaje_minimo_aprobatorio": 70.0,
        "reactivos": [
            {
                "id": 1,
                "dimension": "Cálculo Operativo",
                "pregunta": "Si un cosechador corta 22 cajas al día a $28 MXN por caja, ¿cuánto genera en 5 días?",
                "opciones": [
                    {"texto": "$3,080 MXN", "puntos": 10},
                    {"texto": "$2,860 MXN", "puntos": 0},
                    {"texto": "$3,180 MXN", "puntos": 0},
                ],
            },
            {
                "id": 2,
                "dimension": "Porcentajes y Mermas",
                "pregunta": "De 500 kg cosechados en un módulo, 25 kg fueron merma. ¿Qué porcentaje de merma representa?",
                "opciones": [
                    {"texto": "5%", "puntos": 10},
                    {"texto": "2.5%", "puntos": 0},
                    {"texto": "10%", "puntos": 0},
                ],
            },
            {
                "id": 3,
                "dimension": "Regla de Tres",
                "pregunta": "Si 12 trabajadores cosechan 360 cajas en una jornada, al mismo ritmo ¿cuántos trabajadores necesitas para 600 cajas?",
                "opciones": [
                    {"texto": "20 trabajadores", "puntos": 10},
                    {"texto": "18 trabajadores", "puntos": 0},
                    {"texto": "24 trabajadores", "puntos": 0},
                ],
            },
            {
                "id": 4,
                "dimension": "Cálculo Operativo",
                "pregunta": "Una caja de exportación pesa 2.04 kg (incluyendo +3% sobrepeso). ¿Cuánto pesan 100 cajas?",
                "opciones": [
                    {"texto": "204 kg", "puntos": 10},
                    {"texto": "20.4 kg", "puntos": 0},
                    {"texto": "240 kg", "puntos": 0},
                ],
            },
            {
                "id": 5,
                "dimension": "Lógica Deductiva",
                "pregunta": "Regla: 'Ningún lote con PHI activo puede cosecharse'. El Módulo 04 tiene PHI activo hasta el viernes. Hoy es jueves. Entonces:",
                "opciones": [
                    {"texto": "El Módulo 04 NO puede cosecharse hoy.", "puntos": 10},
                    {"texto": "Puede cosecharse solo en la tarde.", "puntos": 0},
                    {"texto": "Depende de si hay pedido urgente.", "puntos": 0},
                ],
            },
            {
                "id": 6,
                "dimension": "Análisis de Costos",
                "pregunta": "El presupuesto semanal de mano de obra es $120,000 MXN y se gastaron $132,000 MXN. ¿Cuál fue la variación?",
                "opciones": [
                    {"texto": "+10% de sobregiro ($12,000 arriba)", "puntos": 10},
                    {"texto": "+12% de sobregiro", "puntos": 0},
                    {"texto": "-10% de ahorro", "puntos": 0},
                ],
            },
            {
                "id": 7,
                "dimension": "Series Lógicas",
                "pregunta": "¿Qué número sigue en la secuencia: 15, 30, 45, 60, ...?",
                "opciones": [
                    {"texto": "75", "puntos": 10},
                    {"texto": "70", "puntos": 0},
                    {"texto": "90", "puntos": 0},
                ],
            },
            {
                "id": 8,
                "dimension": "Cálculo Operativo",
                "pregunta": "Un embarque facturó 240 cajas a $19 USD por caja. ¿Cuál es el total en USD?",
                "opciones": [
                    {"texto": "$4,560 USD", "puntos": 10},
                    {"texto": "$4,360 USD", "puntos": 0},
                    {"texto": "$4,760 USD", "puntos": 0},
                ],
            },
            {
                "id": 9,
                "dimension": "Lógica Deductiva",
                "pregunta": "Todos los empleados en circuito IMSS van a Merqry; los de circuito Especial van solo a Contabilidad. Pedro está en circuito Especial. ¿A dónde va su pago?",
                "opciones": [
                    {"texto": "Exclusivamente a Contabilidad (nunca a Merqry).", "puntos": 10},
                    {"texto": "A ambos sistemas para respaldo.", "puntos": 0},
                    {"texto": "A Merqry si trabaja horas extra.", "puntos": 0},
                ],
            },
            {
                "id": 10,
                "dimension": "Porcentajes y Mermas",
                "pregunta": "Si un trabajador gana $350 MXN diarios y recibe un aumento del 10%, ¿cuál es su nuevo salario diario?",
                "opciones": [
                    {"texto": "$385 MXN", "puntos": 10},
                    {"texto": "$360 MXN", "puntos": 0},
                    {"texto": "$390 MXN", "puntos": 0},
                ],
            },
        ],
    },
]


PUESTOS_ADICIONALES_SEED: List[Dict[str, Any]] = [
    {
        "codigo": "ADM-AUX-CONT",
        "nombre": "Auxiliar Contable",
        "area_funcional": "ADMINISTRATIVO",
        "empresa_aplicable": "AMBAS",
        "esquema_pago_base": "SUELDO_FIJO",
        "responsabilidades": "Registro de pólizas contables, conciliaciones bancarias, control de cuentas por pagar/cobrar, facturación, validación de CFDI y apoyo en cierres mensuales NFA/BIO.",
        "requisitos": "Licenciatura en Contaduría (trunca o titulada), manejo de Excel intermedio-avanzado, COI/CONTPAQi o ERP, alta precisión numérica y confidencialidad.",
    },
    {
        "codigo": "COS-EMP-OP",
        "nombre": "Operativo de Empaque y Etiquetado",
        "area_funcional": "COSECHA",
        "empresa_aplicable": "AMBAS",
        "esquema_pago_base": "JORNAL",
        "responsabilidades": "Armado de cajas y clamshells, verificación de peso neto y sobrepeso +3%, etiquetado de trazabilidad MMDDAA+SS, estiba en tarimas (240/100/108) y cumplimiento estricto de BPM PrimusGFS.",
        "requisitos": "Atención al detalle, rapidez manual, disciplina en higiene e inocuidad, disponibilidad en temporada pico de cosecha.",
    },
    {
        "codigo": "ADM-EMP-LOG",
        "nombre": "Administrativo de Empaque, Logística y Exportación",
        "area_funcional": "ADMINISTRATIVO",
        "empresa_aplicable": "AMBAS",
        "esquema_pago_base": "SUELDO_FIJO",
        "responsabilidades": "Programación de embarques de exportación y mercado nacional, emisión de Packing List / Manifiestos, control de tarimas y preenfrío (<=3 días), coordinación con comercializadoras (Hortifrut/Mastronardi) y transportistas.",
        "requisitos": "Experiencia en logística agroindustrial o exportación de perecederos, Excel avanzado, control documental, liderazgo operativo y manejo de tiempos críticos.",
    },
    {
        "codigo": "MNT-CHO-LOC",
        "nombre": "Chofer Repartidor / Logística Local y Personal",
        "area_funcional": "MANTENIMIENTO",
        "empresa_aplicable": "AMBAS",
        "esquema_pago_base": "SUELDO_FIJO",
        "responsabilidades": "Traslado seguro de personal, fruta, insumos y refacciones en rutas locales y regionales, bitácora de combustible, inspección pre-viaje diaria y cuidado de unidad asignada.",
        "requisitos": "Licencia de conducir vigente tipo chofer/estatal, historial limpio de manejo, puntualidad, honestidad y conocimiento de rutas locales.",
    },
]


def sugerir_examenes_para_puesto(
    nombre_puesto: str,
    area_funcional: str,
    responsabilidades: str = "",
    requisitos: str = "",
) -> List[Dict[str, Any]]:
    """
    Analiza nombre, área, responsabilidades y requisitos de un perfil para
    recomendar la batería psicométrica ideal con justificación clara.
    """
    texto = f"{nombre_puesto or ''} {responsabilidades or ''} {requisitos or ''}".lower()
    area = (area_funcional or "").upper()

    razones: Dict[str, str] = {
        "PSI_INTEGRIDAD": "Base obligatoria para todo el personal: valida honestidad, confiabilidad y apego a normas.",
        "PSI_PERSONALIDAD_IPIP": "Base conductual (Big Five / IPIP): evalúa responsabilidad, trabajo en equipo, estabilidad y adaptabilidad.",
    }

    if any(
        k in texto
        for k in [
            "gerente", "director", "jefe", "supervisor", "encargado", "coordinador",
            "lider", "líder", "cuadrilla", "personal a cargo",
        ]
    ):
        razones["PSI_LIDERAZGO"] = "Recomendado por manejo de cuadrillas, coordinación operativa o liderazgo de personal."
        razones["PSI_LOGICO_NUM"] = "Recomendado para toma de decisiones, metas, rendimientos y control operativo."

    if area == "ADMINISTRATIVO" or any(
        k in texto
        for k in [
            "contab", "póliza", "poliza", "cfdi", "factur", "nomin", "nómina",
            "almacen", "almacén", "exportaci", "logística", "logistica", "packing",
            "manifiesto", "excel", "costo", "presupuesto", "riego", "priva", "fitosan", "agronom",
        ]
    ):
        razones["PSI_LOGICO_NUM"] = "Recomendado por cálculo numérico, conciliaciones, logística/exportación, costos o control técnico."

    if area in {"ADMINISTRATIVO", "COSECHA"} or any(
        k in texto
        for k in [
            "empaque", "empacador", "etiqueta", "calidad", "inocuidad", "contab",
            "factur", "captur", "almacen", "almacén", "cosecha", "exportaci", "logística", "folio", "peso",
        ]
    ):
        razones["PSI_ATENCION"] = "Recomendado por verificación de calidad, etiquetado, pesaje, folios, contabilidad o captura precisa."

    if area in {"MANTENIMIENTO", "COSECHA", "PRODUCCION"} or any(
        k in texto
        for k in [
            "chofer", "vehículo", "vehiculo", "camioneta", "3.5", "loto", "eléctric",
            "altura", "químic", "quimic", "fitosan", "inocuidad", "bpm", "primus", "empaque", "campo", "invernadero",
        ]
    ):
        razones["PSI_SEGURIDAD"] = "Recomendado por seguridad vial/industrial (LOTO/EPP), inocuidad BPM/PrimusGFS o trabajo en campo/empaque."

    orden = [
        "PSI_INTEGRIDAD",
        "PSI_ATENCION",
        "PSI_PERSONALIDAD_IPIP",
        "PSI_SEGURIDAD",
        "PSI_LIDERAZGO",
        "PSI_LOGICO_NUM",
    ]
    return [
        {"codigo": cod, "obligatorio": True, "justificacion": razones[cod]}
        for cod in orden
        if cod in razones
    ]
