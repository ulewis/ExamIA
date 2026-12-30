# ExamIA UPCH

[Ingresar](https://ulewis.github.io/ExamIA/) · [Probar con perfiles ficticios](https://ulewis.github.io/ExamIA/demo.html) · [Instalación](docs/INSTALACION.md) · [Privacidad](docs/SEGURIDAD.md) · [Mantenimiento](docs/MANTENIMIENTO.md) · [Pruebas](docs/VALIDACION.md)

ExamIA permite preparar exámenes, invitar a cada estudiante por correo, recoger respuestas y devolver una calificación sobre 20. La interfaz se publica en GitHub Pages. El servicio de Google Apps Script maneja los permisos, el correo, las horas de inicio y cierre y las notas. La instalación nueva requiere que su propietario lo active una vez.

## Cómo usarlo

1. **Administrador.** Inicializa la instalación con tu correo UPCH. En Usuarios, habilita al docente para que gestione los exámenes que crea. Los alumnos nuevos se registran automáticamente al validar su correo.
2. **Docente.** Desde el celular o una computadora crea una evaluación, agrega preguntas de opción múltiple, verdadero o falso y desarrollo, y asigna puntos. Puedes programarla en hora de Lima, configurar la supervisión, importar un banco de preguntas o duplicar un examen.
3. **Invitaciones.** Pega la lista completa en el editor o importa un CSV o TSV. Revisa qué correos se aceptaron, activa la publicación y guarda. En Invitaciones confirma el envío a los pendientes. Cada destinatario recibe un mensaje separado con un enlace personal. La pantalla permite pausar al terminar el lote, consultar el estado, reenviar y exportar el registro. Mantén esa pestaña abierta durante el envío.
4. **Estudiante.** Abre la invitación más reciente en una computadora y verifica la dirección de destino con el código de ocho dígitos. Autoriza la comprobación de pantalla única, lee las instrucciones y acepta las condiciones. Cuando comienzas, el enlace se consume y el reloj empieza a correr. Si pierdes la conexión, vuelve a Mis exámenes y elige Reanudar examen. Al terminar, descarga tu comprobante.
5. **Corrección.** En Notas revisa las respuestas de desarrollo y la evidencia. Distingue el comentario privado de la devolución al estudiante. Publica las notas completas y descarga el consolidado CSV. Las pruebas del docente no cuentan en el registro de clase.

El administrador puede ver el resultado de la revisión diaria en **Mantenimiento**. El servidor reserva cada código incluso si falla su envío. No se reciclan códigos ni enlaces mientras se conserve el historial de la instalación.

## Alcance

- El ingreso de ExamIA requiere acceso al buzón `@upch.pe`. La aplicación no solicita la contraseña de la universidad ni exige que cada usuario autorice Google Drive.
- Los perfiles docentes y administrativos funcionan en móviles. Para rendir se exige una computadora de escritorio o laptop, un navegador compatible con la comprobación de pantallas y una sola pantalla lógica. Si se detecta otra, se ocultan las preguntas hasta restablecer la condición. El plazo sigue corriendo.
- La supervisión por cámara, análisis de presencia, imágenes, foco y portapapeles es configurable. Las señales deben interpretarse con revisión humana. No se reconoce la identidad ni se graba audio.
- Se admiten hasta 300 direcciones únicas y 50 preguntas por examen, sujetos al tamaño del contenido y a las cuotas de la instalación. La capacidad simultánea requiere pruebas en la cuenta de destino.
- La práctica en `demo.html` usa el mismo editor y flujo de revisión con datos locales separados. No envía correos ni tiene validez académica. Desde Salir se cambia el perfil y desde Reiniciar práctica se eliminan sus datos en el navegador.

## Desarrollo

Los clientes del navegador se cargan sin compilación. `cloud-app.js` controla la interfaz común, `editor.js` la creación de exámenes y `roster.js` la lista de destinatarios. El cliente conectado usa `config.js` y `cloud-client.js`. La práctica utiliza exclusivamente `demo-client.js`. El servicio y el manifiesto están en [apps-script](apps-script/).

Con Node.js y Python con Playwright y Chromium disponibles, ejecuta desde la raíz del repositorio.

```sh
node tests/backend.test.cjs
node tests/codes.test.cjs
node tests/maintenance.test.cjs
node tests/roster.test.cjs
node tests/bulk.test.cjs
node tests/demo.test.cjs
python tests/ui_smoke.py
```

Los datos de examen, documentos privados y credenciales quedan fuera del repositorio. Las pruebas automáticas utilizan servicios de Google simulados en memoria. Consulta la [guía de validación](docs/VALIDACION.md) antes de utilizar el servicio con una clase.

Responsable del proyecto · Lewis De La Cruz, Ingeniería Biomédica.
