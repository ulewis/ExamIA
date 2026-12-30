# Comprobación de ExamIA UPCH 1.1

## Pruebas reproducibles

Ejecuta los comandos del [README](../README.md) desde la raíz del repositorio. Para indicar el ejecutable de Chromium usa la variable de entorno `CHROMIUM_PATH`. El test de interfaz crea un servidor temporal en la dirección local 127.0.0.1 y sustituye la dirección de despliegue solo dentro de la sesión de prueba. El navegador no envía invitaciones a Internet.

| Prueba | Qué comprueba |
| --- | --- |
| [Backend](../tests/backend.test.cjs) | Inicialización, verificación de código, caducidad, revocaciones, permisos, invitaciones, plazos, versiones, calificación y retención. |
| [Códigos](../tests/codes.test.cjs) | 300 códigos, rechazo de repeticiones, colisión después de 366 días, envíos fallidos y pérdida de la clave. |
| [Mantenimiento](../tests/maintenance.test.cjs) | Control de permisos, revisión de tablas, intentos vencidos y retiro de imágenes. |
| [Padrón](../tests/roster.test.cjs) | Separadores mixtos, nombres con direcciones entre signos angulares, mayúsculas, repetidos y dominios externos. |
| [Grupos](../tests/bulk.test.cjs) | 300 destinatarios, 50 lotes, mensajes separados, enlaces únicos y repetición de un lote sin duplicar mensajes. |
| [Práctica](../tests/demo.test.cjs) | Los tres perfiles, datos de ejemplo, corrección, imágenes y reinicio. Añade `--browser` si cuentas con Playwright para Node y Chromium. |
| [Interfaz](../tests/ui_smoke.py) | Recorrido desde el ingreso del propietario hasta la consulta de la nota en Chromium, docente con pantalla de 390 × 844, tres invitaciones, móvil de estudiante bloqueado, monitor adicional, reanudación y comprobante. |

El correo, los documentos y el reloj de las pruebas unitarias se simulan. La prueba del navegador usa IndexedDB real e inyecta cambios del número de pantallas. Puedes indicar otra cuenta de propietario ficticia mediante `EXAMIA_TEST_ADMIN`. El proceso no guarda la dirección en el repositorio.

## Antes de una evaluación real

- Comprueba en una cuenta de prueba autorizada que el código se recibe, vence y solo funciona una vez. Verifica que la dirección configurada en la instalación sea la que aparece en las invitaciones.
- Envía una invitación a un destinatario de prueba autorizado. Verifica la apertura en otro navegador, el rechazo con una cuenta diferente y el reemplazo de la invitación al reenviar.
- Verifica en una computadora real la solicitud del permiso de gestión de ventanas, la conexión y desconexión de un segundo monitor durante un intento y el rechazo de navegadores sin esta capacidad. La aplicación solo conoce las pantallas que el navegador informa.
- Si habilitas cámara o pantalla, comprueba permisos, carga del detector, captura, interrupción, reanudación y consulta privada en los modelos de computadora del curso.
- Prueba pérdida temporal de red, recuperación tras recargar, cierre por tiempo y conservación del último guardado confirmado. Compara la nota y el CSV con un cálculo independiente.
- Comprueba la visibilidad de las notas y la separación de comentarios privados. Revisa el permiso de los archivos de Drive y que se ejecute la limpieza diaria.
- Realiza un ensayo de carga con un grupo representativo y revisa las cuotas de correo, ejecución y espacio antes de ampliar el grupo. El tamaño de la lista de correo no representa el número de intentos simultáneos que puede sostener Google.
