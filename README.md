# ExamIA UPCH

[Panel docente](https://script.google.com/macros/s/AKfycby-kquS1-HNEEqnIf0-jxZtFaWy4jbqAnHhY4SkIuPGrsIK6GctGVEHSZMbI-786xon8A/exec) · [Ingresar](https://ulewis.github.io/ExamIA/) · [Probar con perfiles ficticios](https://ulewis.github.io/ExamIA/demo.html) · [Instalación](docs/INSTALACION.md) · [Privacidad](docs/SEGURIDAD.md) · [Mantenimiento](docs/MANTENIMIENTO.md) · [Pruebas](docs/VALIDACION.md)

ExamIA permite preparar exámenes, invitar a cada estudiante por correo, recoger respuestas y devolver una calificación sobre 20. El propietario activa el servicio de Google Apps Script siguiendo la [guía de instalación](docs/INSTALACION.md).

**El ingreso tiene dos pasos.** Primero inicia sesión en Google con cualquier cuenta, incluso una personal. Luego verifica en ExamIA tu correo `@upch.pe` con el código de ocho dígitos que recibirás en ese buzón. Tu correo UPCH determina tus exámenes y permisos. Solo el propietario de la instalación autoriza el acceso a Drive.

| Para qué entras | Qué debes abrir |
| --- | --- |
| Administrar, preparar o corregir exámenes | Elige **Abrir el panel directo** en la portada o abre la dirección `/exec` de la instalación en el celular o la computadora. El panel se conecta directamente a Apps Script. |
| Rendir un examen | Abre el enlace personal más reciente desde el navegador de una computadora. Permite las cookies de terceros de Google para el sitio de ExamIA en Pages. Tras iniciar sesión en Google, vuelve a la pestaña de la invitación y pulsa **Comprobar sesión** antes de solicitar el código. |
| Practicar | Usa [demo.html](https://ulewis.github.io/ExamIA/demo.html) con perfiles ficticios. Funciona en tu navegador sin iniciar sesión ni enviar correos. |

## Cómo usarlo

1. **Administrador.** Inicializa la instalación con tu correo UPCH. En Usuarios, habilita al docente para que gestione los exámenes que crea. Los alumnos nuevos se registran automáticamente al validar su correo.
2. **Docente.** Desde el celular o una computadora crea una evaluación, agrega preguntas de opción múltiple, verdadero o falso y desarrollo, y asigna puntos. Puedes programarla en hora de Lima, configurar la supervisión, importar un banco de preguntas o duplicar un examen.
3. **Invitaciones.** Pega la lista completa en el editor o importa un CSV o TSV. Revisa qué correos se aceptaron, activa la publicación y guarda. En Invitaciones confirma el envío a los pendientes. Cada destinatario recibe un mensaje separado con un enlace personal. La pantalla permite pausar al terminar el lote, consultar el estado, reenviar y exportar el registro. Mantén esa pestaña abierta durante el envío.
4. **Estudiante.** Verifica el correo al que llegó tu invitación. Autoriza la comprobación de pantalla única, lee las instrucciones y acepta las condiciones. Al comenzar, el enlace se consume y el reloj empieza a correr. Si pierdes la conexión, vuelve a [ExamIA en Pages](https://ulewis.github.io/ExamIA/), abre **Mis exámenes** y elige **Reanudar examen**. Al terminar, descarga tu comprobante.
5. **Corrección.** En Notas revisa las respuestas de desarrollo y la evidencia. Distingue el comentario privado de la devolución al estudiante. Publica las notas completas y descarga el consolidado CSV. Las pruebas del docente no cuentan en el registro de clase.

El administrador puede ver el resultado de la revisión diaria en **Mantenimiento**. El servidor reserva cada código incluso si falla su envío. No se reciclan códigos ni enlaces mientras se conserve el historial de la instalación.

## Alcance

- La implementación exige una sesión de Google antes de solicitar el código. La página de entrada en GitHub Pages es pública. El servicio de datos exige acceso autenticado.
- Los perfiles docentes y administrativos funcionan en móviles. Para rendir se exige una computadora de escritorio o laptop, un navegador compatible con la comprobación de pantallas y una sola pantalla lógica. Si se detecta otra, se ocultan las preguntas hasta restablecer la condición. El plazo sigue corriendo.
- La supervisión por cámara, análisis de presencia, imágenes, foco y portapapeles es configurable. Las señales deben interpretarse con revisión humana. No se reconoce la identidad ni se graba audio.
- Se admiten hasta 300 direcciones únicas y 50 preguntas por examen, sujetos al tamaño del contenido y a las cuotas de la instalación. La capacidad simultánea requiere pruebas en la cuenta de destino.
- La práctica en `demo.html` usa el mismo editor y flujo de revisión con datos locales separados. No envía correos ni tiene validez académica. Desde Salir se cambia el perfil y desde Reiniciar práctica se eliminan sus datos en el navegador.

## Desarrollo

GitHub Pages carga directamente `cloud-app.js`, `editor.js` y `roster.js`. Para conectar Pages a Apps Script, `config.js` debe indicar la URL `/exec` y `transport: 'bridge'`. El transporte `fetch` se reserva para las pruebas locales. La práctica utiliza `demo-client.js`. El servicio, el panel generado [Staff.html](apps-script/Staff.html) y el manifiesto están en [apps-script](apps-script/).

Tras cambiar las fuentes compartidas de la interfaz, ejecuta `node tests/build-staff.cjs` y actualiza el archivo `Staff.html` de Apps Script antes de publicar la nueva versión. Edita las fuentes originales para que los cambios se conserven al regenerar el panel.

Con Node.js y Python con Playwright y Chromium disponibles, ejecuta desde la raíz del repositorio.

```sh
node tests/build-staff.cjs --check
node tests/backend.test.cjs
node tests/codes.test.cjs
node tests/maintenance.test.cjs
node tests/roster.test.cjs
node tests/bulk.test.cjs
node tests/demo.test.cjs
python tests/ui_smoke.py
EXAMIA_TEST_BRIDGE=1 python tests/ui_smoke.py
```

Los datos de examen, documentos privados y credenciales quedan fuera del repositorio. Las pruebas automáticas utilizan servicios de Google simulados en memoria. Consulta la [guía de validación](docs/VALIDACION.md) antes de utilizar el servicio con una clase.

Responsable del proyecto · Lewis De La Cruz, Ingeniería Biomédica.
