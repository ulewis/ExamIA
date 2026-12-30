# Comprobación de ExamIA UPCH 1.2

## Desarrollo

GitHub Pages carga directamente `cloud-app.js`, `editor.js` y `roster.js`. Para conectar Pages a Apps Script, [config.js](../config.js) debe indicar la URL `/exec` y `transport: 'bridge'`. El transporte `fetch` se reserva para pruebas locales. La práctica usa `demo-client.js`. El servicio, el panel generado [Staff.html](../apps-script/Staff.html) y el manifiesto están en [apps-script](../apps-script/).

Edita las fuentes originales de la interfaz. Tras modificarlas, ejecuta `node tests/build-staff.cjs` desde la raíz del repositorio y actualiza `Staff.html` en Apps Script antes de publicar la nueva versión. Consulta la [guía de instalación](INSTALACION.md) para actualizar el servicio. Mantén los datos de examen, documentos privados y credenciales fuera del repositorio.

## Pruebas reproducibles

Con Node.js, Python, Playwright y Chromium disponibles, ejecuta los siguientes comandos desde la raíz del repositorio. Para indicar el ejecutable de Chromium usa la variable de entorno `CHROMIUM_PATH`.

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

La prueba de interfaz crea un servidor temporal en 127.0.0.1 y sustituye la dirección de despliegue solo dentro de la sesión de prueba. La segunda ejecución de `ui_smoke.py` comprueba la comunicación entre marcos con una sesión de Google simulada. El navegador no envía invitaciones a Internet.

| Prueba | Qué comprueba |
| --- | --- |
| [Panel de Apps Script](../tests/build-staff.cjs) | Con `--check` comprueba que `Staff.html` esté actualizado. Usa `--browser` para probar el panel en un navegador local. |
| [Backend](../tests/backend.test.cjs) | Inicialización, verificación de código, caducidad, revocaciones, permisos, invitaciones, plazos, versiones, calificación y retención. |
| [Códigos](../tests/codes.test.cjs) | 300 códigos, rechazo de repeticiones, colisión después de 366 días, envíos fallidos y pérdida de la clave. |
| [Mantenimiento](../tests/maintenance.test.cjs) | Control de permisos, revisión de tablas, intentos vencidos y retiro de imágenes. |
| [Padrón](../tests/roster.test.cjs) | Separadores mixtos, nombres con direcciones entre signos angulares, mayúsculas, repetidos y dominios externos. |
| [Grupos](../tests/bulk.test.cjs) | 300 destinatarios, 50 lotes, mensajes separados, enlaces únicos y repetición de un lote sin duplicar mensajes. |
| [Práctica](../tests/demo.test.cjs) | Los tres perfiles, datos de ejemplo, corrección, imágenes y reinicio. Añade `--browser` si cuentas con Playwright para Node y Chromium. |
| [Interfaz](../tests/ui_smoke.py) | Recorrido desde el ingreso del propietario hasta la consulta de la nota en Chromium, docente con pantalla de 390 × 844, tres invitaciones, móvil de estudiante bloqueado, monitor adicional, reanudación y comprobante. |

El correo, los documentos y el reloj de las pruebas unitarias se simulan. La prueba del navegador usa IndexedDB real e inyecta cambios del número de pantallas. Puedes indicar otra cuenta de propietario ficticia mediante `EXAMIA_TEST_ADMIN`. El proceso no guarda la dirección en el repositorio. La sesión real de Google, los permisos de la implementación y las cookies del navegador se comprueban por separado en la instalación de destino.

## Comprobar el acceso en la instalación de destino

1. En un perfil sin sesión de Google, abre `/exec` y `/exec?mode=sesion`. Verifica en ambos casos que Google solicite iniciar sesión. En Pages comprueba que no se pueda solicitar un código sin completar ese paso. Revisa las demás implementaciones activas para descartar una ruta de acceso anónimo.
2. Inicia sesión con una cuenta personal de Google. Abre `/exec` desde el celular y comprueba que el panel permita verificar el buzón UPCH del administrador o docente. Confirma que un usuario distinto del propietario no deba otorgar permisos de Drive.
3. Desde una computadora, abre una invitación personal de prueba en Pages. Usa el enlace para iniciar sesión en Google desde el mismo perfil, vuelve a la pestaña original y pulsa **Comprobar sesión**. Verifica que solo se acepte el buzón `@upch.pe` invitado para iniciar esa evaluación.
4. Prueba el bloqueo de cookies de terceros en Pages y verifica el mensaje de ayuda si se impide la conexión. Permite las cookies de Google para el sitio y repite el acceso. Comprueba también que el personal pueda trabajar directamente en `/exec` sin depender del marco de Pages.

## Antes de una evaluación real

- Comprueba en una cuenta de prueba autorizada que el código se recibe, vence y solo funciona una vez. Verifica que la dirección configurada en la instalación sea la que aparece en las invitaciones.
- Envía una invitación a un destinatario de prueba autorizado. Verifica la apertura en otro navegador, el rechazo con una cuenta diferente y el reemplazo de la invitación al reenviar.
- Verifica en una computadora real la solicitud del permiso de gestión de ventanas, la conexión y desconexión de un segundo monitor durante un intento y el rechazo de navegadores sin esta capacidad. La aplicación solo conoce las pantallas que el navegador informa.
- Si habilitas cámara o pantalla, comprueba permisos, carga del detector, captura, interrupción, reanudación y consulta privada en los modelos de computadora del curso.
- Prueba pérdida temporal de red, recuperación tras recargar, cierre por tiempo y conservación del último guardado confirmado. Compara la nota y el CSV con un cálculo independiente.
- Comprueba la visibilidad de las notas y la separación de comentarios privados. Revisa el permiso de los archivos de Drive y que se ejecute la limpieza diaria.
- Realiza un ensayo de carga con un grupo representativo y revisa las cuotas de correo, ejecución y espacio antes de ampliar el grupo. El tamaño de la lista de correo no representa el número de intentos simultáneos que puede sostener Google.
