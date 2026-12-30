# Instalación de ExamIA UPCH 1.1

Esta guía está dirigida a la persona que administrará ExamIA. GitHub Pages sirve la interfaz. Una aplicación web de Google Apps Script gestiona las cuentas, envía correos y guarda las evaluaciones en el Drive del propietario.

**Para una prueba sin correos**, abre la [práctica local](https://ulewis.github.io/ExamIA/demo.html). Usa perfiles ficticios y conserva los datos en ese navegador. La práctica y la instalación conectada tienen bases independientes.

## 1. Crear el servicio

Puedes abrir el [asistente de instalación](https://ulewis.github.io/ExamIA/instalar.html) para copiar el servidor completo y el manifiesto. El primer botón agrupa los tres archivos de secuencias y el canal HTML en un único Code.gs. Si usas esa opción, omite la copia manual de los cinco archivos y continúa en el paso 2.

### Instalación por archivos separados

Ingresa a [Apps Script](https://script.google.com/) con la cuenta `@upch.pe` que será propietaria de los datos y remitente de los mensajes. Crea un proyecto independiente llamado **ExamIA UPCH**. Copia los cinco archivos de la misma versión del repositorio.

| Archivo | Acción en Apps Script |
| --- | --- |
| [Code.gs](../apps-script/Code.gs) | Reemplaza el contenido de `Code.gs`. |
| [Invitations.gs](../apps-script/Invitations.gs) | Añade un archivo de secuencia de comandos llamado `Invitations`. |
| [Maintenance.gs](../apps-script/Maintenance.gs) | Añade una secuencia de comandos llamada `Maintenance`. |
| [Bridge.html](../apps-script/Bridge.html) | Añade un archivo HTML llamado `Bridge`. Sirve como canal alternativo. |
| [appsscript.json](../apps-script/appsscript.json) | En **Configuración del proyecto**, activa la opción para mostrar el manifiesto. Reemplaza su contenido y guarda los cambios. |

La interfaz, la cámara y el editor se ejecutan en el navegador desde Pages. Estos archivos del servidor no necesitan una copia del sitio.

## 2. Inicializar la instalación

Apps Script oculta las funciones cuyo nombre termina en guion bajo. Con el proyecto todavía privado, añade temporalmente esta línea al principio de `Code.gs` y guarda.

```javascript
function instalarExamIA() { setupExamIA_(); runMaintenance_(); }
```

Selecciona **instalarExamIA** y pulsa **Ejecutar**. Revisa la cuenta que figura en el diálogo de permisos. Google solicita permisos amplios de administración de Drive y Hojas de cálculo, envío de correo y ejecución sin conexión del propietario. El código de ExamIA usa la hoja y carpeta de la instalación. Mantén el proyecto bajo control exclusivo del propietario. Los usuarios de la plataforma verifican su correo mediante un código de ocho dígitos.

**Después de la ejecución, elimina la línea temporal y guarda antes de publicar.** En el selector de funciones deben quedar únicamente `doGet`, `doPost` y `rpc`. Comprueba lo siguiente en la cuenta propietaria.

- En Drive existe **ExamIA UPCH · Base de datos**, con las pestañas `Users`, `Exams`, `Versions`, `Attempts`, `Answers`, `Events`, `Evidence`, `Audit`, `Invitations` y `CodeHistory`.
- En `Users`, el propietario figura como administrador activo de la instalación nueva.
- La carpeta **ExamIA UPCH · Evidencias privadas** y la hoja tienen acceso restringido. Mantén también el proyecto de Apps Script bajo control del administrador.
- En **Activadores** aparece `runMaintenance_` con frecuencia diaria. El manifiesto usa la zona horaria de Lima.
- En **Configuración del proyecto → Propiedades del script** existen `DB_ID`, `EVIDENCE_FOLDER_ID`, `SESSION_SECRET`, `CODE_HISTORY_KEY` y `APP_URL`. La dirección de retorno predeterminada es `https://ulewis.github.io/ExamIA/`. Para otro sitio, indica su dirección HTTPS exacta, con barra final, sin parámetros ni fragmentos.

Conserva estas propiedades dentro de Apps Script. Después del primer uso conserva también `CODE_HISTORY_STARTED`, `INVITE_SERIAL` e `INVITE_SERIAL_STARTED`. No reinicies las secuencias ni borres el historial de huellas. Consulta el [plan de mantenimiento](MANTENIMIENTO.md). El código público de la interfaz solo necesita la dirección del servicio.

## 3. Publicar la aplicación web

1. Selecciona **Implementar → Nueva implementación → Aplicación web**.
2. En **Ejecutar como**, elige la cuenta propietaria. En **Quién tiene acceso**, elige **Cualquier usuario**. El navegador necesita poder solicitar el código antes de iniciar una sesión de ExamIA.
3. Implementa y copia la dirección que termina en `/exec`. La dirección del editor y la terminada en `/dev` corresponden a otros usos.
4. Abre la dirección `/exec` en una ventana privada. Debe mostrar la versión del servicio y un enlace a ExamIA. Esta comprobación confirma la página de entrada. La prueba del siguiente apartado comprueba las operaciones de datos.

La opción **Cualquier usuario** expone el servicio web. La API verifica la sesión, el rol y los permisos para los datos. Si la política de Workspace impide este tipo de implementación, consulta al administrador de la organización. Mantén restringidos la hoja, la carpeta y el proyecto.

## 4. Conectar el sitio

En [config.js](../config.js), sustituye la URL de ejemplo por la URL pública real de la aplicación web.

```javascript
window.EXAMIA_CONFIG = Object.freeze({
  apiUrl: "https://script.google.com/macros/s/ID_DE_LA_IMPLEMENTACION/exec",
  transport: "fetch"
});
```

Publica el cambio en la rama que sirve GitHub Pages. Abre [ExamIA](https://ulewis.github.io/ExamIA/) tras finalizar el despliegue. Si `apiUrl` está vacío, la interfaz carece de conexión al servicio. El entorno de práctica sigue disponible en [demo.html](https://ulewis.github.io/ExamIA/demo.html).

El canal `fetch` usa POST de texto y espera un resultado JSON legible. Si el navegador no puede leer la respuesta entre orígenes, comprueba primero la publicación, los permisos y la URL. Como alternativa, cambia únicamente `transport` a `"bridge"`, vuelve a publicar y repite la prueba. Ese canal requiere `Bridge.html`, el origen correcto en `APP_URL` y que el navegador permita cargar el marco de Apps Script. Ante un envío sin confirmación, revisa su estado antes de volver a enviarlo.

## 5. Hacer una prueba controlada

Usa una instalación de prueba, contenido ficticio y dos buzones autorizados para recibir mensajes. Abre el perfil del administrador y el del estudiante en navegadores o perfiles separados. Comienza con la cámara y la captura de pantalla desactivadas. El requisito de una sola pantalla se mantiene incluso sin capturas.

Para rendir el examen como estudiante, usa una **computadora de escritorio o laptop con una sola pantalla activa**. Desconecta los monitores adicionales y los proyectores. Usa un navegador que permita consultar las pantallas mediante `getScreenDetails()` y autoriza esa consulta cuando se te solicite. El permiso para contar las pantallas es independiente del permiso para compartir imágenes del monitor. La vista previa del propietario o administrador no requiere esta comprobación.

1. **Acceso del administrador.** Solicita un código para el correo propietario, introduce los ocho dígitos y confirma que puedes administrar usuarios. El código dura diez minutos y admite cinco intentos. Para solicitar otro, espera por lo menos un minuto. Un código nuevo reemplaza al anterior.
2. **Examen.** Crea una evaluación breve con una pregunta objetiva y una de desarrollo. Ajusta la hora de apertura y cierre en Lima. Pega el correo del segundo buzón o importa un archivo CSV o TSV. Revisa los destinatarios, marca la publicación y guarda. Guardar no envía mensajes.
3. **Invitación.** En **Invitaciones**, confirma el envío solo al buzón de prueba. Verifica que llegue un mensaje individual con el enlace personal. El estado de envío indica que el proveedor aceptó el mensaje. Comprueba la llegada en el buzón.
4. **Acceso del estudiante.** Abre el enlace en el segundo perfil. Verifica el mismo correo invitado con su código. Confirma que puedes leer las instrucciones, autoriza la verificación del equipo y comprueba que las preguntas aparezcan recién al iniciar el intento. Una cuenta nueva entra como estudiante. El administrador puede asignar el rol de docente.
5. **Guardado y entrega.** Responde, espera la confirmación de guardado y verifica que el estado de invitación pasó a Utilizado y que el enlace dejó de funcionar. Recarga y elige Reanudar examen desde Mis exámenes para comprobar la recuperación con el mismo plazo. Entrega y anota el comprobante. Verifica desde el primer perfil que llegó la misma entrega.
6. **Calificación.** Revisa la respuesta de desarrollo. Guarda una observación privada y un comentario para el estudiante. Verifica que la nota siga oculta hasta publicar los resultados y completar la corrección. En el perfil del estudiante comprueba que se vea solo el comentario dirigido a él.
7. **Equipo y pantallas.** Intenta iniciar o reanudar como estudiante desde un celular y desde una computadora con una segunda pantalla extendida. Verifica el bloqueo. En una computadora con un solo monitor, comprueba que puedas iniciar o reanudar. Durante la prueba, conecta una segunda pantalla y vuelve a desconectarla. Verifica el bloqueo de respuestas y la recuperación tras la nueva comprobación. El tiempo debe seguir corriendo.
8. **Supervisión.** Si se usará, realiza una prueba aparte con participantes informados, una pantalla sin datos personales y dispositivos representativos. Comprueba los permisos, las interrupciones, la recuperación y la visibilidad restringida de las imágenes.

La comprobación usa la información del navegador sobre el equipo y las pantallas lógicas. Puede no distinguir la duplicación de imagen en modo espejo ni detectar otros equipos. Una incidencia técnica no demuestra fraude.

Antes de convocar a un grupo, revisa [validación](VALIDACION.md) y [privacidad y retención](SEGURIDAD.md). Comprueba en una prueba de carga la concurrencia prevista. Considera en la cuota de correo tanto las invitaciones como los códigos y reenvíos.

## 6. Actualizar una instalación anterior

Haz una copia privada de respaldo y programa el cambio fuera de una evaluación en curso. Conserva el proyecto, la hoja, la carpeta y las propiedades existentes. Reemplaza los cinco archivos de la sección 1 y repite el paso 2 con la misma cuenta. Antes de actualizar la implementación vuelve a retirar la función temporal. El instalador reutiliza los recursos identificados y crea las pestañas faltantes, incluidas `Invitations` y `CodeHistory`.

En **Implementar → Gestionar implementaciones → Editar**, publica una nueva versión de la misma implementación para conservar la URL. Actualiza también el sitio y repite la prueba controlada. Los exámenes migrados necesitan invitaciones individuales para nuevos intentos. Los usuarios que practicaron en un navegador no obtienen entregas en el servidor por actualizar el sitio.

## Solución de problemas

| Síntoma | Qué revisar |
| --- | --- |
| No llega el código | Verifica el correo exacto, spam o cuarentena, cuota del remitente, permisos de envío y estado de la cuenta. Usa el último código solicitado en ese navegador. |
| El enlace no permite iniciar | Comprueba el correo verificado, el padrón vigente, la publicación y la hora de Lima. Usa la invitación más reciente. |
| Sesión vencida o revocada | Vuelve a verificar tu correo. El plazo de un intento en curso continúa. |
| Servicio ocupado o guardado sin confirmar | Mantén la pestaña abierta, revisa la conexión y el último guardado recibido. Si no hay comprobante, verifica el estado antes de repetir la entrega. |
| No se confirma el equipo o la pantalla única | Prueba en una computadora de escritorio o laptop, permite la consulta de pantallas y deja solo una activa. Si el navegador no admite la consulta o la organización bloquea el permiso, coordina con el docente antes del examen. |
| El examen pide cámara o pantalla | Usa un equipo compatible, revisa los permisos y comprueba la carga de MediaPipe. Si se exige compartir el monitor, elige la pantalla completa. |
| La nota no aparece | Confirma que todas las respuestas de desarrollo tengan puntaje y que el docente haya publicado los resultados. |
