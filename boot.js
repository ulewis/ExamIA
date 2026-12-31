'use strict';
(() => {
  const view = document.getElementById('view');
  function load() {
    const app = document.createElement('script');
    app.src = 'cloud-app.js?v=1.3.3';
    app.onerror = () => {
      view.textContent = 'No se pudo cargar ExamIA. Comprueba tu conexión y vuelve a cargar la página.';
    };
    document.head.append(app);
  }
  if (location.hash !== '#movil' || window === window.top) return load();

  // No credentials or invitation travel in the URL. Only our own original
  // Pages window can issue the private, single-use mobile channel.
  const original = window.top.opener;
  function receive(event) {
    if (
      !original ||
      event.source !== original ||
      event.origin !== location.origin ||
      event.data?.type !== 'examia-port' ||
      event.ports.length !== 1
    )
      return;
    window.removeEventListener('message', receive);
    clearTimeout(timeout);
    window.examIAMobile = {
      port: event.ports[0],
      email: event.data.email,
      challenge: event.data.challenge,
      message: event.data.message,
    };
    load();
  }
  const timeout = setTimeout(() => {
    window.removeEventListener('message', receive);
    view.innerHTML =
      '<section class="card"><h1>Vuelve a ingresar</h1><p>La conexión se interrumpió.</p>' +
      '<a class="btn wide" href="./?v=1.3.3" target="_top">Abrir ExamIA</a></section>';
  }, 9500);
  window.addEventListener('message', receive);
  original?.postMessage({ type: 'examia-start-mobile' }, location.origin);
})();
