# Acceso, supervisión y privacidad en ExamIA UPCH 1.3.0

El servicio conectado utiliza una aplicación web de Apps Script y almacenamiento en la cuenta propietaria. El repositorio de GitHub contiene el código que se publica. **Nunca subas al repositorio listas de estudiantes, preguntas con sus claves, invitaciones, códigos de acceso, respuestas ni informes de supervisión.**

La práctica local usa perfiles ficticios y datos del propio navegador. En ese entorno se puede cambiar de perfil para probar los flujos. Reserva la práctica para datos ficticios.

## Sesión de Google, correo UPCH e invitación personal

1. **Acceso al servicio.** La implementación de Apps Script debe ejecutarse como propietario y exigir **Cualquier usuario con una cuenta de Google**. Google exige iniciar sesión antes de que se pueda solicitar el código. Una cuenta personal sirve para este paso. Solo el propietario autoriza los permisos de Drive, hojas, correo y activadores.
2. **Acceso al buzón UPCH.** Cada usuario solicita un código de ocho dígitos para su dirección `@upch.pe`. Ese correo determina el rol y los permisos de ExamIA, aunque sea distinto de la cuenta de Google abierta en el navegador. Presentar el código acredita acceso al buzón en ese momento. Los buzones compartidos, delegados o con reenvío reducen la certeza sobre quién está usando la cuenta.
3. **Invitación individual.** Para un intento nuevo, el servidor exige una sesión válida, un examen publicado, el correo en la lista autorizada y el enlace personal correspondiente a ese examen y correo. Comprueba también la apertura, el cierre, la versión y la aceptación del aviso. La invitación y el código llegan al mismo buzón, por lo que no constituyen dos factores independientes.

El código vence a los diez minutos, admite hasta cinco intentos y se consume al verificarlo. Se exige un minuto de espera para volver a solicitarlo. La caché limita las solicitudes a cinco por buzón en una hora y 150 por instalación en diez minutos. El servicio conserva temporalmente una firma del código ligada al correo y al identificador de la solicitud. Si el servicio libera espacio en la caché, puede invalidar un código antes del vencimiento o reiniciar un contador. La cuota de envío del propietario también puede impedir el envío.

Antes de cada envío, el servidor reserva una huella HMAC del número en `CodeHistory`, bajo un bloqueo compartido. Esta tabla no contiene el código, correo, identificador del alumno ni fecha. Si el número ya figura allí, se descarta incluso si pasó más de un año o si falló el envío. Las huellas se mantienen durante toda la vida de esta instalación. Si se pierde la clave del historial, se suspende la emisión. Conserva la hoja y las propiedades privadas al migrar.

El servidor envía una invitación por destinatario y procesa lotes de hasta seis direcciones por solicitud. La tabla de invitaciones guarda una huella del enlace y el estado del envío. El identificador combina una secuencia privada de emisión y un componente aleatorio firmado para ese examen y destinatario. Un reenvío confirmado reemplaza el enlace anterior. Cuando comienza el intento, se retira la huella, se registra la hora de uso y se impide el reenvío. La lectura automática del mensaje y la verificación del equipo no consumen el enlace. Quitar al estudiante de la lista revoca su invitación, aun si luego se le vuelve a agregar. Un intento iniciado conserva la versión y el plazo que aceptó. Para reanudarlo desde Mis exámenes, el servidor comprueba la identidad del titular y el equipo. El enlace utilizado queda rechazado. Retirar la publicación o cambiar la lista no interrumpe un intento que ya comenzó.

**Protege el enlace y el código.** No los reenvíes a otras personas ni los incluyas en capturas o solicitudes de soporte. Si un correo parece inesperado, consulta con el docente mediante un canal conocido.

## Sesiones y roles

La portada de GitHub Pages es pública. El acceso al servicio conectado está restringido por la configuración de Google. Comprueba cada implementación activa, incluidas las versiones antiguas que pudieran seguir conectadas a la misma hoja.

Los tres perfiles usan [ExamIA en GitHub Pages](https://ulewis.github.io/ExamIA/). La interfaz intenta establecer una conexión con el servicio a través de un marco oculto. El formulario de correo aparece desde el inicio. La comprobación en segundo plano solo intenta establecer la conexión o recuperar la sesión. **Recibir código con Google** abre la selección de cuenta. Solo para esta opción se consulta la dirección del usuario activo de Google. Si es una dirección UPCH, se solicita un código, que debe verificarse antes de acceder. En el envío manual se conserva la dirección escrita. La identidad del propietario del servicio no sustituye a la cuenta seleccionada. Tras la selección de cuenta, ExamIA intenta establecer un canal independiente antes de cerrar la ventana de Google. La pestaña original conserva la invitación.

Si el navegador móvil impide esa conexión, el formulario y el panel se cargan desde GitHub Pages dentro de la ventana de Google. La página original verifica el origen y la relación entre las ventanas antes de entregar un puerto de comunicación al formulario. La pestaña original transmite las solicitudes al servicio mientras está abierta. El enlace del examen, el correo, el código de acceso y la sesión de ExamIA no se incluyen en la dirección enviada al selector de cuentas. El servicio comprueba el rol de ExamIA en cada operación protegida.

- **Estudiantes.** Abren su invitación personal en una computadora de escritorio o laptop.
- **Docentes y administradores.** Pueden gestionar evaluaciones desde un celular o una computadora.

La sesión de ExamIA usa una firma HMAC-SHA256 y dura hasta ocho horas. Su clave de firma permanece en las propiedades del proyecto. La página principal conserva la sesión en `sessionStorage`. En el acceso móvil dentro de la ventana de Google, la sesión se conserva solo en memoria. Al cerrar sesión correctamente en el servidor, cambiar un rol o deshabilitar una cuenta, se invalidan las sesiones anteriores de esa cuenta. Si la desconexión impide confirmar el cierre, la sesión del servidor podría seguir vigente hasta su vencimiento o revocación.

En un equipo compartido, cierra la sesión de ExamIA y la de Google por separado. No compartas el perfil del navegador, los enlaces de invitación ni los códigos.

| Perfil | Alcance |
| --- | --- |
| Estudiante | Ve los datos generales de sus evaluaciones asignadas. Recibe las preguntas al iniciar, sin claves ni padrón. Puede consultar sus comprobantes, puntajes completos y comentarios publicados. |
| Docente | Administra sus exámenes, invita a estudiantes y revisa las entregas y evidencias de esos exámenes. Para rendir un examen ajeno como estudiante necesita su propio enlace. |
| Administrador | Puede gestionar las cuentas, ver los exámenes y revisar las entregas de la instalación. El instalador asigna este rol inicialmente a la cuenta propietaria. |

Cada cuenta nueva verificada recibe el rol de estudiante. La vista previa del docente o administrador se identifica por separado y no consume el intento del estudiante. Las observaciones internas y el estado de revisión se reservan para la persona que administra o corrige la evaluación. El estudiante recibe la retroalimentación destinada a él cuando el docente publica los resultados y termina la calificación de las preguntas de desarrollo.

## Computadora y pantalla única

Para iniciar o reanudar un intento activo, el estudiante necesita una computadora de escritorio o laptop y una sola pantalla lógica activa. La interfaz consulta las pantallas mediante `getScreenDetails()` y vuelve a evaluar las condiciones durante el examen. Si se pierde la verificación, se bloquea la edición de respuestas mientras el reloj continúa. El docente que rinde como estudiante está sujeto al mismo requisito. La vista previa del propietario o del administrador queda exenta.

El servidor exige que el navegador declare `deviceClass` como `desktop` y `displayCount` como el número `1` al iniciar o reanudar. Registra el tipo de equipo y la cantidad declarados al inicio, además de la hora del último reporte aceptado de inicio o reanudación. La sincronización, la entrega y la consulta de comprobantes cerrados no dependen de una nueva lectura de estos datos.

**Alcance de la comprobación.** El servidor no inspecciona el hardware. La información del navegador puede ser incompleta, incorrecta o alterada. Dos pantallas físicas en modo espejo pueden aparecer como una sola pantalla lógica. El navegador tampoco detecta otros equipos independientes. Una alerta o un permiso denegado no demuestran fraude. Consultar la cantidad de pantallas no autoriza capturas del contenido.

## Datos de supervisión

El docente elige las opciones por examen. Antes de iniciar, el estudiante debe poder leer el aviso y conocer el procedimiento para reportar dificultades.

| Opción | Qué se registra y cómo interpretarlo |
| --- | --- |
| Cámara | Si se exige cámara, MediaPipe analiza la señal en el dispositivo. Puede registrar ausencias persistentes o varios rostros. La iluminación, el encuadre y las oclusiones afectan los resultados. No identifica personas. |
| Fotografías | Al habilitarlas se guardan imágenes JPEG de la cámara. La detección local puede funcionar sin guardar fotografías. |
| Pantalla | Si se exige compartir el monitor, se capturan imágenes de la pantalla autorizada. Conviene cerrar ventanas privadas y silenciar notificaciones antes de compartirla. |
| Navegador | Según la configuración, registra cambios de foco, visibilidad y acciones de copiar, cortar o pegar. Puede registrar cantidades de caracteres y bloquear el pegado. El registro de estas acciones no guarda el contenido íntegro del portapapeles. |
| Seguimiento técnico | Registra eventos del intento, interrupciones, sincronización y horas de recepción. Los eventos del equipo y la hora del servidor son fuentes distintas. |

No se graba audio ni video continuo. El navegador descarga las dependencias de MediaPipe desde jsDelivr y Google, lo que genera solicitudes de red a esos proveedores. Las imágenes configuradas se envían al almacenamiento de la instalación mediante Apps Script.

**Una alerta requiere revisión humana.** El navegador no conoce la URL de otra pestaña, no observa otros dispositivos y no garantiza la autenticidad de una cámara. La pérdida de foco puede tener causas ajenas al estudiante. Las señales declaradas por el dispositivo pueden faltar o ser manipuladas. La aplicación no descuenta puntos ni impone sanciones a partir de ellas.

## Plazos e integridad de la entrega

El intento vence cuando se agota el tiempo asignado o llega la hora de cierre, lo que ocurra primero. Por ejemplo, si el examen dura 30 minutos y cierra a las 11 a. m., quien empiece a las 10:50 a. m. tendrá 10 minutos para responder. Si no hay hora de cierre, rige la duración. El examen conserva su versión aunque el docente modifique las preguntas después. Cada guardado lleva una secuencia que permite descartar actualizaciones antiguas.

El servidor admite las respuestas recibidas antes del vencimiento. Cuando el plazo termina, califica la última versión recibida a tiempo. Una copia local puede ayudar a recuperar texto tras una interrupción, pero el alumno debe comprobar la recepción en el servidor. Los eventos y las imágenes pendientes tienen un margen de hasta diez minutos después del vencimiento. Ese margen no amplía el tiempo para responder.

## Conservación de datos

| Ubicación | Tratamiento |
| --- | --- |
| Google Sheets | Conserva usuarios, versiones, invitaciones, intentos, respuestas, calificaciones, observaciones, eventos, metadatos de evidencia y auditoría. No hay eliminación automática general de estos registros. |
| Google Drive | Las imágenes dejan de estar disponibles por la API al cumplir siete días desde su registro. El activador diario mueve hasta 200 imágenes vencidas por ejecución a la papelera. Si hay más o si falla el activador, pueden quedar pendientes en Drive. El traslado a la papelera no supone eliminación definitiva. |
| Navegador del estudiante | La copia de recuperación del modo conectado usa IndexedDB. Al abrir la aplicación se retiran copias con más de siete días desde la última actualización. Si el navegador no vuelve a abrirse, la limpieza puede quedar pendiente. El cierre de sesión no borra por sí solo toda la información local. |
| Correo, copias y descargas | Los mensajes, exportaciones, informes HTML con fotografías y respaldos privados tienen su propia conservación. El activador de Drive no elimina esas copias. Los bancos JSON exportados incluyen las claves. |

Usa perfiles separados en equipos compartidos. La copia local no añade cifrado propio y otros sitios alojados en el mismo origen web pueden compartir acceso al almacenamiento del navegador. Para una instalación sensible, evalúa un dominio dedicado. Restringe la edición del proyecto, del repositorio, de la hoja y de la carpeta a las personas responsables.

## Antes de una evaluación con estudiantes

- Define quién atiende las incidencias, quién revisa las alertas y cuándo se eliminarán los registros y las copias descargadas.
- Informa qué datos se recogerán, con qué finalidad y a quién recurrir. Prevé ajustes de accesibilidad y una alternativa cuando el estudiante no pueda usar los dispositivos solicitados.
- Verifica privacidad, permisos, capacidad, cuotas, conectividad, recuperación y limpieza en la instalación real. La cuota diaria de correo se comparte entre códigos e invitaciones.
- Revisa las [pruebas de aceptación](VALIDACION.md) y la [guía de instalación](INSTALACION.md). Las pruebas automatizadas con datos ficticios no acreditan autorización de la universidad, auditoría externa ni capacidad para un curso específico.
