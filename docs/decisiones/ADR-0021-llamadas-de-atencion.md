# ADR-0021: Participaciones como el pase de lista, con llamadas de atención y observaciones

**Estado:** Aceptada · **Fecha:** 09/12/2026 · Complementa ADR-0019

## Contexto

El dueño del producto pidió (09/12/2026) que las participaciones se capturen como el pase de lista, en cualquier momento; que en la configuración solo se diga cuánto vale una; y poder poner participaciones negativas, que piden una observación que se va acumulando en el alumno, además de observaciones sueltas. A las negativas se les llama **llamadas de atención** en la app.

## Decisión

- **Una llamada de atención es una participación con `negativa = true`** en la misma tabla `participacion` (columnas `negativa` y `nota_id`). Así hereda el id del cliente, la cola sin conexión, las reglas de captura (RN-125) y la asignación de unidad por fecha (RN-122) sin código nuevo.
- **Su observación es una nota de conducta.** El servidor crea la nota (etiqueta `conducta`) en la misma operación y la liga con `nota_id`. La ficha ya junta las notas por unidad y el cierre ya se las pasa a la IA seudonimizadas (RN-019, SPEC-04): la observación se acumula en el alumno sin otra lista. Quitar la llamada borra su nota.
- **Resta lo mismo que vale una, sin bajar de la mínima.** Lo eligió el dueño del producto (09/12/2026). Puntos = (participaciones − llamadas) × valor, que pueden ser negativos y bajar la calificación ordinaria; la calificación con extra queda entre la mínima del grupo y 10. Mismo cálculo en backend y frontend (RN-036, vectores compartidos).
- **La boleta muestra participaciones netas.** El tutor ve el renglón "Participaciones extra" con las netas (pueden ser negativas) y sus puntos con signo; nunca ve las llamadas sueltas ni sus textos, que son notas privadas del docente.
- **Observación suelta = nota.** Desde la pantalla de participaciones se escribe una nota del alumno sin etiqueta, por la cola de notas existente.
- **Pantalla como el pase de lista.** Toque en la fila suma; "−" y la nota abren la hoja del alumno; la hoja enseña lo de hoy con "Quitar". El valor solo se cambia en la configuración del grupo; el diálogo de valor sale de la pantalla.

## Alternativas

- **Tabla nueva de incidencias:** duplicaba la cola sin conexión, los endpoints y la asignación de unidad.
- **Guardar el texto en la participación:** la ficha y la IA tendrían que leer dos fuentes de observaciones.
- **Que solo resten de los puntos extra (nunca bajo 0):** protegía la ordinaria, pero el dueño del producto prefirió que la llamada pese lo mismo que una participación.
- **Que no resten nada:** solo quedaría el registro; se descartó.
- **Mostrar las llamadas en la boleta:** expone al tutor un registro de conducta que el docente no aprobó como texto (RN-042).

## Consecuencias

- Migración `AgregarParticipacionesNegativas`: `participacion.negativa` (falso para las existentes) y `participacion.nota_id` con llave a `nota` (se pone nula si la nota desaparece).
- `ParticipacionesAlumnoDto` gana `negativas`; `Calculo.Periodo` y `calcularPeriodo` reciben las negativas.
- La cola local de participaciones lleva `negativa` y `observacion`; lo que ya estaba en cola sigue siendo positivo.
