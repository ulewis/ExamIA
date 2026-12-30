# Mantenimiento automático de ExamIA UPCH

La instalación conectada ejecuta una revisión diaria entre las **3 y las 4 a. m. de Lima** con los permisos del propietario de Google Apps Script. Funciona con el sitio cerrado. La práctica local queda fuera de esta programación.

## Activación y primera comprobación

1. Sigue la [guía de instalación](INSTALACION.md) con la cuenta propietaria. Incluye [Maintenance.gs](../apps-script/Maintenance.gs) y conserva la zona horaria `America/Lima` del manifiesto.
2. Ejecuta la función temporal `instalarExamIA` del paso 2 de instalación y autoriza el proyecto. Elimina esa línea después de ejecutarla. En **Activadores**, comprueba que haya un solo activador diario para `runMaintenance_`. El instalador reutiliza el existente y retira el activador antiguo de `purgeEvidence_`.
3. La función temporal realiza una primera revisión al instalar. Para repetirla manualmente, usa el paso 2 de instalación fuera de una evaluación. La ejecución manual aplica las mismas operaciones a los datos de la instalación.
4. Abre [ExamIA en GitHub Pages](https://ulewis.github.io/ExamIA/), inicia sesión en Google y verifica el correo UPCH del administrador con su código. Abre **Mantenimiento** y comprueba la programación, la hora y las diez tablas. **Actualizar informe** consulta el último resultado sin ejecutar tareas.

## Revisión diaria

| Operación | Alcance |
| --- | --- |
| Estructura | Verifica que las diez pestañas sean accesibles y comiencen con las columnas `id` y `json`. Comprueba la presencia de la clave de `CodeHistory` y detecta un historial vacío si ya se emitieron códigos. Si una tabla falla, se omiten las operaciones que dependen de ella. |
| Correo | Consulta la cuota restante en destinatarios. Avisa si quedan menos de diez o falla la consulta. La cifra corresponde al momento de la revisión. El mantenimiento no envía mensajes ni reintenta invitaciones. |
| Intentos | Cierra hasta 50 intentos vencidos por ejecución. Revalida cada uno bajo bloqueo, utiliza la versión original del examen y las respuestas guardadas. Conserva como hora de cierre el vencimiento. Las preguntas de desarrollo siguen pendientes de corrección. |
| Evidencias | Mueve a la papelera de Drive hasta 200 imágenes disponibles que hayan cumplido siete días desde su recepción. Excluye cargas pendientes. Las imágenes vencidas dejan de estar disponibles en ExamIA aunque siga pendiente su retiro. Las copias descargadas quedan fuera del proceso. |
| Informe | Guarda en las propiedades del proyecto solo el último resumen con fecha, duración, contadores y avisos generales. La consulta en ExamIA requiere el rol de administrador. |

El proceso reserva hasta dos minutos para las comprobaciones iniciales y el cierre de intentos. Deja de iniciar trabajo al alcanzar cuatro minutos en total. Una operación en curso puede tardar más. El siguiente ciclo vuelve a revisar los pendientes. Los fallos de retiro ya están incluidos en el total de imágenes pendientes. Una raya indica que no se pudo obtener el dato.

## Qué hacer ante un aviso

- **Sin programación confirmada o más de 36 horas sin informe.** Revisa **Ejecuciones** y **Activadores** en Apps Script con la cuenta propietaria. Comprueba los permisos. Si falta el activador y la base está íntegra, repite el paso 2 de instalación y verifica la programación.
- **Intentos o imágenes pendientes.** Si persisten después del próximo ciclo, comprueba las versiones, respuestas y permisos de la carpeta privada. Tras corregir el problema, puedes repetir la revisión desde el editor como se indicó arriba. Las entregas cerradas conservan sus notas y comprobantes. Si una ejecución se interrumpió, espera seis minutos desde su inicio antes de reintentar.
- **Cuota baja.** Antes de convocar al grupo, comprueba que alcance para invitaciones, códigos y reenvíos. Pospón envíos masivos si hace falta.
- **Tablas o historial dañados.** Restringe los cambios y recupera los registros desde un respaldo privado verificado. Conserva todas las huellas de `CodeHistory`, su clave `CODE_HISTORY_KEY` y el indicador `CODE_HISTORY_STARTED`. Nunca vacíes el historial ni regeneres su clave para resolver una alerta.

Antes de actualizar el servicio, respalda de forma privada la hoja y las propiedades. El mantenimiento no crea copias de seguridad, publica calificaciones ni elimina entregas. Consulta también la [política de retención y privacidad](SEGURIDAD.md).
