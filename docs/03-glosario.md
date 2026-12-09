# Glosario

| Término | Significado | En código |
| --- | --- | --- |
| Docente | Usuario que crea grupos, captura y publica. Dueño de sus datos. | `Docente` |
| Tutor | Madre, padre o responsable de un alumno. Accede por enlace personal. | `Tutor` |
| Alumno | Estudiante de un grupo. No tiene cuenta. | `Alumno` |
| Grupo | Conjunto de hasta 50 alumnos de un docente en un ciclo (en secundaria, un grupo por materia). Unidad de cobro. | `Grupo` |
| Ciclo escolar | Año escolar del docente, por ejemplo 2026-2027, con fecha de inicio y de fin que él define. | `CicloEscolar` |
| Unidad | Tramo del ciclo con nombre y fechas (trimestre, bimestre, mes o personalizado). Se configura una vez por ciclo y la heredan todos sus grupos. Es el término que ve el docente. | `Unidad` |
| Periodo | La unidad vista desde un grupo: ahí viven los rubros, el cierre y las boletas. Estados: abierto, en cierre, cerrado. En la interfaz se dice "unidad". | `Periodo` |
| Rubro | Criterio de evaluación con peso porcentual dentro de un periodo (tareas, proyecto, examen). Tipo: actividades (promedia sus actividades) o asistencia. | `Rubro` |
| Tipo de rubro | Entrada del catálogo que gestiona el administrador (por ejemplo Participaciones). Define el comportamiento y los nombres sugeridos. | `TipoRubro` |
| Comportamiento | Forma de calcular y capturar un rubro, implementada en código: `actividades` o `asistencia` en el MVP. | `ComportamientoRubro` |
| Panel de administración | Área `/admin` del equipo de Aulísima para operar el producto. | — |
| Forma de calificar | Cómo se captura un rubro o criterio: con número (de la mínima a 10) o por cumplimiento (✅ vale 10, ❌ vale la mínima). | `FormaCalificar` |
| Calificación mínima del rubro | Lo menos que un alumno puede obtener en un rubro o criterio; también es lo que vale "No entregó". | `CalificacionMinima` |
| Criterio | Subrubro con peso dentro de un rubro (por ejemplo Información 40% en Exposición). | `Criterio` |
| Equipo | Grupo de alumnos dentro de un grupo para calificar una actividad en conjunto. | `Equipo` |
| Actividad | Evaluación concreta dentro de un rubro (tarea del 12/09). | `Actividad` |
| Calificación | Valor de 0 a 10 de un alumno en una actividad, o marca "No entregó" o "Exento". | `Calificacion` |
| Calificación del periodo | Promedio ponderado de los rubros (RN-033). | `CalificacionPeriodo` |
| Toma de asistencia | La lista de un grupo en una fecha, con el estado de cada alumno (presente, retardo, falta, justificada). | `TomaAsistencia` |
| Participación | Punto extra que el docente da a un alumno en clase. Cada grupo decide cuánto vale (0.01 a 1.00) y se suma encima de la calificación del periodo sin pasar de 10. No es un rubro. | `Participacion` |
| Llamada de atención | Participación negativa: exige una observación, que queda en la ficha del alumno como nota de conducta, y resta lo que vale una participación de su calificación de la unidad, sin bajar de la mínima del grupo. | `Participacion` con `Negativa` |
| Nota | Apunte privado del docente sobre un alumno. Nunca lo ve el tutor. | `Nota` |
| Observación | Texto por alumno y periodo para la boleta; la IA propone y el docente aprueba. | `Observacion` |
| Borrador | Observación generada o editada sin aprobar. | estado `borrador` |
| Cierre | Proceso de revisar observaciones y publicar boletas de un periodo. | `Cierre` |
| Boleta | PDF con calificaciones y observación de un alumno en un periodo. Tiene versiones. | `Boleta` |
| Publicar | Hacer visible una boleta en el portal de tutores y notificarlos. | `Publicar` |
| Aviso | Mensaje del docente a tutores. Puede ser urgente. | `Aviso` |
| Enlace de tutor | URL personal con token para entrar al portal. | `EnlaceTutor` |
| Seudónimo | Identificador aleatorio del alumno usado ante la IA. | `Seudonimo` |
| Trato | Concordancia gramatical para redactar (neutro, él, ella). | `Trato` |
| Plan Gratis / Pro | Nivel de servicio por grupo. | `Plan` |
| Prueba Pro | Pro gratuito en 1 grupo, elegido por el docente, durante su primer cierre. | `PruebaPro` |
| Prepago OXXO | Pago único en OXXO que cubre 3 o 6 meses de Pro; vence en `pagado_hasta`. | `PrepagoOxxo` |
| Redondeo final | Decimales (0, 1 o 2) y sentido (arriba, abajo, cercano) con que el grupo muestra la calificación final. | `ReglaRedondeo` |
| CCT | Clave de Centro de Trabajo de la escuela (SEP). Opcional. | `EscuelaCct` |
| NEM | Nueva Escuela Mexicana, marco educativo vigente de la SEP. | — |
| LFPDPPP | Ley Federal de Protección de Datos Personales en Posesión de los Particulares. | — |
| ARCO | Derechos de acceso, rectificación, cancelación y oposición sobre datos personales. | — |
