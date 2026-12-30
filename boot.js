'use strict';
const app = document.createElement('script');
app.src = 'cloud-app.js?v=1.2.0';
app.onerror = () => {
  document.getElementById('view').textContent =
    'No se pudo cargar ExamIA. Comprueba tu conexión y vuelve a cargar la página.';
};
document.head.append(app);
