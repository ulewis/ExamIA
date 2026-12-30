# Instalación de ExamIA UPCH 1.2

**El servicio exige iniciar sesión en Google antes de solicitar el código de ExamIA.** Se admite cualquier cuenta de Google, incluida una personal. El buzón `@upch.pe` que recibe el código de ocho dígitos identifica al usuario y determina su rol. Solo el propietario de la instalación autoriza el uso de su Drive, hojas, correo y activadores.

Los docentes y administradores pueden abrir el panel de Apps Script desde la dirección `/exec`, incluso en el celular. Los estudiantes abren la invitación personal en GitHub Pages desde una computadora. Ambos usan el mismo servicio y verifican su correo UPCH.

**Para una prueba sin correos**, abre la [práctica local](https://ulewis.github.io/ExamIA/demo.html). Usa perfiles ficticios y conserva los datos en ese navegador. La práctica y la instalación conectada tienen bases independientes.

## 1. Crear el servicio

Abre el [asistente de instalación](https://ulewis.github.io/ExamIA/instalar.html). Con la cuenta `@upch.pe` que será propietaria de los datos y remitente de los mensajes, crea un proyecto independiente llamado **ExamIA UPCH** en [Apps Script](https://script.google.com/). Copia los tres componentes del asistente.

1. Reemplaza el contenido de `Code.gs` por el servidor completo. Este bloque agrupa los tres archivos de secuencias y el canal `Bridge.html`.
2. Añade un archivo de tipo HTML con el nombre `Staff`. Pega el panel docente completo en `Staff.html`.
3. En **Configuración del proyecto**, activa la opción para mostrar el manifiesto. Reemplaza `appsscript.json` por el manifiesto del asistente. Guarda y continúa en el paso 2.

### Instalación por archivos separados

Como alternativa al asistente, crea el mismo proyecto y copia los seis archivos de una misma versión del repositorio. Elige una sola modalidad de instalación para evitar funciones duplicadas.

| Archivo | Acción en Apps Script |
| --- | --- |
| [Code.gs](../apps-script/Code.gs) | Reemplaza el contenido de `Code.gs`. |
| [Invitations.gs](../apps-script/Invitations.gs) | Añade un archivo de secuencia de comandos llamado `Invitations`. |
| [Maintenance.gs](../apps-script/Maintenance.gs) | Añade una secuencia de comandos llamada `Maintenance`. |
| [Bridge.html](../apps-script/Bridge.html) | Añade un archivo HTML llamado `Bridge`. Conecta la página de los alumnos con Apps Script. |
| [Staff.html](../apps-script/Staff.html) | Añade un archivo HTML llamado `Staff`. Contiene el panel de docentes y administradores. |
| [appsscript.json](../apps-script/appsscript.json) | En **Configuración del proyecto**, activa la opción para mostrar el manifiesto. Reemplaza su contenido y guarda los cambios. |

El panel `Staff.html` ya está generado en el repositorio. Si modificas las fuentes web, ejecuta `node tests/build-staff.cjs` en la raíz y verifica el resultado con `node tests/build-staff.cjs --check` antes de copiarlo.

## 2. Inicializar la instalación

Apps Script oculta las funciones cuyo nombre termina en guion bajo. Con el proyecto todavía privado, añade temporalmente esta línea al principio de `Code.gs` y guarda.

```javascript
function instalarExamIA() { setupExamIA_(); runMaintenance_(); }
```

Selecciona **instalarExamIA** y pulsa **Ejecutar**. Revisa la cuenta que figura en el diálogo de permisos. Google solicita permisos amplios de administración de Drive y Hojas de cálculo, envío de correo y ejecución sin conexión del propietario. El código de ExamIA usa la hoja y carpeta de la instalación. Mantén el proyecto bajo control exclusivo del propietario. Los demás usuarios solo necesitan iniciar sesión en Google y verificar su buzón UPCH en ExamIA.

**Después de la ejecución, elimina la línea temporal y guarda antes de publicar.** En el selector de funciones deben quedar únicamente `doGet`, `doPost` y `rpc`. Comprueba lo siguiente en la cuenta propietaria.

- En Drive existe **ExamIA UPCH · Base de datos**, con las pestañas `Users`, `Exams`, `Versions`, `Attempts`, `Answers`, `Events`, `Evidence`, `Audit`, `Invitations` y `CodeHistory`.
- En `Users`, el propietario figura como administrador activo de la instalación nueva.
- La carpeta **ExamIA UPCH · Evidencias privadas** y la hoja tienen acceso restringido. Mantén también el proyecto de Apps Script bajo control del administrador.
- En **Activadores** aparece `runMaintenance_` con frecuencia diaria. El manifiesto usa la zona horaria de Lima.
- En **Configuración del proyecto → Propiedades del script** existen `DB_ID`, `EVIDENCE_FOLDER_ID`, `SESSION_SECRET`, `CODE_HISTORY_KEY` y `APP_URL`. La dirección de retorno predeterminada es `https://ulewis.github.io/ExamIA/`. Para otro sitio, indica su dirección HTTPS exacta, con barra final, sin parámetros ni fragmentos.

Conserva estas propiedades dentro de Apps Script. Después del primer uso conserva también `CODE_HISTORY_STARTED`, `INVITE_SERIAL` e `INVITE_SERIAL_STARTED`. No reinicies las secuencias ni borres el historial de huellas. Consulta el [plan de mantenimiento](MANTENIMIENTO.md). La configuración pública de la interfaz incluye la dirección del servicio y el transporte. Mantén las claves en Apps Script.

## 3. Publicar la aplicación web

1. Selecciona **Implementar → Nueva implementación → Aplicación web**.
2. En **Ejecutar como**, elige **Yo**, la cuenta propietaria del proyecto.
3. En **Quién tiene acceso**, elige **Cualquier usuario con una cuenta de Google** (*Anyone with Google account*). La opción **Cualquier usuario** permitiría acceso anónimo. Una opción limitada al dominio excluiría cuentas personales.
4. Implementa y copia la dirección terminada en `/exec`. Esta es la dirección del panel de docentes y administradores. Guarda la URL completa, sin parámetros. La URL del editor y la terminada en `/dev` quedan fuera de la configuración del sitio.
5. Abre `/exec` en un perfil del navegador sin sesión de Google. Verifica que Google solicite iniciar sesión antes de mostrar el panel. Entra con una cuenta de Google personal de prueba. Debe aparecer el acceso de ExamIA por correo UPCH sin solicitar permisos de Drive.
6. Comprueba que `/exec?mode=sesion` también exija iniciar sesión en un perfil sin cuenta activa. Al completar el ingreso debe indicar que vuelvas a ExamIA. Esta es la dirección que usa el enlace de acceso desde Pages.

Si la política de Workspace impide publicar con la opción indicada, consulta al administrador de la organización. Evita habilitar el acceso anónimo para resolver un error de conexión. Conserva la hoja, la carpeta de evidencias y el proyecto con acceso restringido al propietario.

## 4. Conectar el sitio

En [config.js](../config.js), escribe la dirección completa de la implementación y conserva `bridge` como transporte.

```javascript
window.EXAMIA_CONFIG = Object.freeze({
  apiUrl: "https://script.google.com/macros/s/ID_DE_LA_IMPLEMENTACION/exec",
  transport: "bridge"
});
```

Publica el cambio en la rama que sirve GitHub Pages. Comprueba que `APP_URL` en las propiedades de Apps Script coincida con la dirección HTTPS de la aplicación en Pages, incluida la barra final. Los enlaces personales se generan con esta dirección. Si `apiUrl` está vacío, Pages solo ofrece la [práctica local](https://ulewis.github.io/ExamIA/demo.html) como entorno funcional.

### Ingreso desde Pages

1. Abre [ExamIA](https://ulewis.github.io/ExamIA/) en el navegador. Para empezar una evaluación abre la invitación personal más reciente desde el navegador de una computadora.
2. Permite las cookies de terceros de Google para ese sitio. Pages carga `Bridge.html` en un marco de Apps Script que necesita acceder a la sesión de Google. Limita la excepción al sitio de ExamIA.
3. Si hace falta, pulsa **Iniciar sesión en Google** en el mismo navegador y perfil. Vuelve a la pestaña original y pulsa **Comprobar sesión**. Solicita el código para el correo UPCH correcto y escríbelo en esa misma pestaña.

El personal puede elegir **Abrir el panel directo** en la portada. El panel en `/exec` usa `google.script.run` directamente y evita el marco de conexión de Pages. Es la ruta recomendada en celulares o si se bloquean las cookies de terceros en Pages. Para rendir un examen como estudiante, incluso con perfil docente, usa la invitación en una computadora compatible. El transporte `fetch` se reserva para pruebas locales.

## 5. Hacer una prueba controlada

Usa una instalación de prueba, contenido ficticio y dos buzones autorizados para recibir mensajes. Abre el perfil del administrador y el del estudiante en navegadores o perfiles separados. Comienza con la cámara y la captura de pantalla desactivadas. El requisito de una sola pantalla se mantiene incluso sin capturas.

Para rendir el examen como estudiante, usa una **computadora de escritorio o laptop con una sola pantalla activa**. Desconecta los monitores adicionales y los proyectores. Usa un navegador que permita consultar las pantallas mediante `getScreenDetails()` y autoriza esa consulta cuando se te solicite. El permiso para contar las pantallas es independiente del permiso para compartir imágenes del monitor. La vista previa del propietario o administrador no requiere esta comprobación.

1. **Acceso del administrador.** Abre `/exec`, inicia sesión en Google y solicita un código para el correo UPCH propietario. Después introduce los ocho dígitos y confirma que puedes administrar usuarios. El código dura diez minutos y admite cinco intentos. Para solicitar otro, espera por lo menos un minuto. Un código nuevo reemplaza al anterior.
2. **Examen.** Crea una evaluación breve con una pregunta objetiva y una de desarrollo. Ajusta la hora de apertura y cierre en Lima. Pega el correo del segundo buzón o importa un archivo CSV o TSV. Revisa los destinatarios, marca la publicación y guarda. Guardar no envía mensajes.
3. **Invitación.** En **Invitaciones**, confirma el envío solo al buzón de prueba. Verifica que llegue un mensaje individual con el enlace personal. El estado de envío indica que el proveedor aceptó el mensaje. Comprueba la llegada en el buzón.
4. **Acceso del estudiante.** Abre el enlace en el segundo perfil de la computadora. Inicia sesión en Google, vuelve a la invitación y pulsa **Comprobar sesión**. Verifica el mismo correo invitado con su código. Confirma que puedes leer las instrucciones, autoriza la verificación del equipo y comprueba que las preguntas aparezcan recién al iniciar el intento. Una cuenta nueva entra como estudiante. El administrador puede asignar el rol de docente.
5. **Guardado y entrega.** Responde, espera la confirmación de guardado y verifica que el estado de invitación pasó a Utilizado y que el enlace dejó de funcionar. Recarga y elige Reanudar examen desde Mis exámenes para comprobar la recuperación con el mismo plazo. Entrega y anota el comprobante. Verifica desde el primer perfil que llegó la misma entrega.
6. **Calificación.** Revisa la respuesta de desarrollo. Guarda una observación privada y un comentario para el estudiante. Verifica que la nota siga oculta hasta publicar los resultados y completar la corrección. En el perfil del estudiante comprueba que se vea solo el comentario dirigido a él.
7. **Equipo y pantallas.** Intenta iniciar o reanudar como estudiante desde un celular y desde una computadora con una segunda pantalla extendida. Verifica el bloqueo. En una computadora con un solo monitor, comprueba que puedas iniciar o reanudar. Durante la prueba, conecta una segunda pantalla y vuelve a desconectarla. Verifica el bloqueo de respuestas y la recuperación tras la nueva comprobación. El tiempo debe seguir corriendo.
8. **Supervisión.** Si se usará, realiza una prueba aparte con participantes informados, una pantalla sin datos personales y dispositivos representativos. Comprueba los permisos, las interrupciones, la recuperación y la visibilidad restringida de las imágenes.

La comprobación usa la información del navegador sobre el equipo y las pantallas lógicas. Puede no distinguir la duplicación de imagen en modo espejo ni detectar otros equipos. Una incidencia técnica no demuestra fraude.

Antes de convocar a un grupo, revisa [validación](VALIDACION.md) y [privacidad y retención](SEGURIDAD.md). Comprueba en una prueba de carga la concurrencia prevista. Considera en la cuota de correo tanto las invitaciones como los códigos y reenvíos.

## 6. Actualizar una instalación anterior

Haz una copia privada de respaldo y programa el cambio fuera de una evaluación en curso. Conserva el proyecto, la hoja, la carpeta y las propiedades existentes. Actualiza todos los componentes de la sección 1, incluido `Staff.html`, y repite el paso 2 con la misma cuenta. Antes de actualizar la implementación vuelve a retirar la función temporal. El instalador reutiliza los recursos identificados y crea las pestañas faltantes, incluidas `Invitations` y `CodeHistory`.

En **Implementar → Gestionar implementaciones → Editar**, selecciona una nueva versión, confirma la ejecución como propietario y exige **Cualquier usuario con una cuenta de Google**. Publica en la misma implementación para conservar la URL. Revisa si quedan otras implementaciones que admitan solicitudes anónimas a la misma base y retíralas cuando hayas confirmado la migración.

Actualiza también el sitio, cambia el transporte de `config.js` a `bridge`, comprueba el bloqueo sin sesión de Google y repite la prueba controlada. Los exámenes migrados necesitan invitaciones individuales para nuevos intentos. Los usuarios que practicaron en un navegador no obtienen entregas en el servidor por actualizar el sitio.

## Solución de problemas

| Síntoma | Qué revisar |
| --- | --- |
| Se muestra la aplicación de datos sin iniciar sesión en Google | Comprueba la URL de la implementación y la opción de acceso del paso 3 en un perfil sin sesión activa. La portada de Pages por sí sola es pública. |
| No se confirma la sesión de Google en Pages | Accede mediante el enlace de Google en el mismo perfil y vuelve a pulsar **Comprobar sesión**. Revisa la excepción de cookies para el sitio, `APP_URL`, `Bridge.html` y la URL `/exec`. El personal puede entrar directamente por `/exec`. |
| El panel muestra una versión anterior | Regenera o copia `Staff.html`, guarda el proyecto y publica una nueva versión de la misma implementación. |
| Google pide permisos de Drive a un estudiante o docente | Detén el ingreso. Comprueba que la ejecución sea como propietario y que se esté abriendo el enlace correcto. |
| No llega el código | Verifica el correo exacto, spam o cuarentena, cuota del remitente, permisos de envío y estado de la cuenta. Usa el último código solicitado en ese navegador. |
| El enlace no permite iniciar | Comprueba el correo verificado, el padrón vigente, la publicación y la hora de Lima. Usa la invitación más reciente. |
| Sesión vencida o revocada | Comprueba tu sesión de Google y vuelve a verificar tu correo UPCH. El plazo de un intento en curso continúa. |
| Servicio ocupado o guardado sin confirmar | Mantén la pestaña abierta, revisa la conexión y el último guardado recibido. Si no hay comprobante, verifica el estado antes de repetir la entrega. |
| No se confirma el equipo o la pantalla única | Prueba en una computadora de escritorio o laptop, permite la consulta de pantallas y deja solo una activa. Si el navegador no admite la consulta o la organización bloquea el permiso, coordina con el docente antes del examen. |
| El examen pide cámara o pantalla | Usa un equipo compatible, revisa los permisos y comprueba la carga de MediaPipe. Si se exige compartir el monitor, elige la pantalla completa. |
| La nota no aparece | Confirma que todas las respuestas de desarrollo tengan puntaje y que el docente haya publicado los resultados. |
