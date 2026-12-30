/* ExamIA 1.2 · shared exam workspace. Camera inference stays on this device. */
'use strict';
(() => {
  const $ = (id) => document.getElementById(id),
    esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const id = () => crypto.randomUUID(),
    time = (t) => new Date(t).toLocaleString('es-PE', { timeZone: 'America/Lima' });
  const duration = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const settings = {
    camera: false,
    images: false,
    screen: false,
    ai: false,
    tabs: true,
    clipboard: true,
    blockPaste: false,
    fullscreen: false,
    interval: 30,
  };
  const S = {
    user: null,
    exams: [],
    exam: null,
    a: null,
    active: false,
    finishing: false,
    events: [],
    images: [],
    sentEvents: {},
    seq: 0,
    timers: [],
    urls: [],
    camera: null,
    screen: null,
    detector: null,
    aiReady: false,
    aiLoading: false,
    faceSince: 0,
    faceKind: null,
    faceLogged: false,
    aiLastFrame: 0,
    lastVideo: -1,
    away: null,
    job: null,
    db: null,
    review: null,
  };
  let api,
    aborter,
    localSaveTimer,
    clock = { now: 0, mono: 0 },
    toastTimer;
  function say(s) {
    $('toast').textContent = s;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('toast').hidden = true), 7000);
  }
  function fail(e) {
    const device = {
      NotAllowedError:
        'No se obtuvo permiso. Comprueba los permisos de cámara y pantalla y vuelve a intentarlo.',
      NotFoundError: 'No se encontró el dispositivo solicitado.',
      NotReadableError:
        'El dispositivo no está disponible. Cierra otras aplicaciones que puedan estar usándolo.',
    };
    say(device[e.name] || e.message || String(e));
  }
  function clockSet(now) {
    clock = { now, mono: performance.now() };
  }
  function now() {
    return clock.now + (performance.now() - clock.mono);
  }
  function view(html) {
    $('media-home').append($('media-dock'));
    $('media-dock').hidden = true;
    S.urls.forEach(URL.revokeObjectURL);
    S.urls = [];
    $('view').innerHTML = html;
    window.scrollTo(0, 0);
  }
  function mediaAt(host) {
    $(host).append($('media-dock'));
    const c = S.exam.settings;
    $('media-dock').hidden = !c.camera && !c.screen;
    for (const k of ['camera', 'screen']) $(k + '-video').parentElement.hidden = !c[k];
  }
  function btn(action, label, value = '', cls = 'secondary') {
    return `<button class="${cls}" data-cloud="${action}" data-id="${esc(value)}">${label}</button>`;
  }
  const teacher = () => S.user && S.user.role !== 'estudiante';
  function openDB() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('examia-cloud-queue-v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  function local(mode, fn) {
    if (nativePanel && !S.db)
      return Promise.resolve(
        fn({
          getAll: () => ({ result: [] }),
          get: () => ({ result: null }),
          put: () => ({}),
          delete: () => ({}),
        }).result,
      );
    return new Promise((resolve, reject) => {
      const t = S.db.transaction('queue', mode),
        r = fn(t.objectStore('queue'));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
    });
  }
  async function keep() {
    if (!S.a || !S.user) return;
    const data = {
      id: S.a.id,
      student: S.user.email,
      apiUrl: api.url,
      attempt: S.a,
      events: S.events,
      images: S.images,
      sentEvents: S.sentEvents,
      seq: S.seq,
      updatedAt: Date.now(),
    };
    await local('readwrite', (o) => o.put(structuredClone(data)));
  }
  function saveLocal() {
    clearTimeout(localSaveTimer);
    localSaveTimer = setTimeout(() => keep().catch(fail), 400);
  }
  function stop(clear = true) {
    if (clear) clearGuard();
    clearTimeout(localSaveTimer);
    S.active = false;
    aborter?.abort();
    S.timers.forEach(clearTimeout);
    S.timers = [];
    for (const k of ['camera', 'screen']) {
      S[k]?.getTracks().forEach((t) => t.stop());
      S[k] = null;
      $(k + '-video').srcObject = null;
    }
    S.detector?.close();
    S.detector = null;
    S.aiReady = false;
    S.aiLoading = false;
  }

  const practice = document.body.dataset.practice === 'true';
  const nativePanel = !practice && window.EXAMIA_CONFIG?.transport === 'native';
  const googleBridge = !practice && window.EXAMIA_CONFIG?.transport === 'bridge';
  const configured = Boolean(window.EXAMIA_CONFIG?.apiUrl);
  const keyPrefix = practice ? 'examia:practice:' : 'examia:access:';
  const dateLabel = (t) =>
    new Date(t).toLocaleString('es-PE', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Lima',
    });
  const manages = (e) =>
    S.user.role === 'administrador' || (S.user.role === 'docente' && e.owner === S.user.email);
  const sum = (e) => e.totalPoints ?? Number(e.questions.reduce((v, q) => v + q.points, 0).toFixed(2));
  const fmt = (v) => Number(v.toFixed(2));
  const vigesimal = (s) => (s?.max && !s.pending ? fmt((s.total * 20) / s.max) : '—');
  const statusLabel = (s) =>
    ({ running: 'En curso', submitted: 'Entregado', expired: 'Tiempo agotado' })[s] || 'Sin iniciar';
  let resending,
    inviteState,
    activeFilter = '',
    waiting = false;
  const inputInvite = !nativePanel && new URLSearchParams(location.hash.slice(1)).get('invitacion');
  if (inputInvite) {
    history.replaceState(null, '', location.pathname + location.search);
    if (/^[a-f0-9-]{36}\.[a-f0-9]{64}$/i.test(inputInvite))
      sessionStorage.setItem(keyPrefix + 'pending', inputInvite);
    else say('El enlace recibido está incompleto. Ábrelo de nuevo desde tu correo.');
  }
  function changePage(section) {
    document
      .querySelectorAll('#nav button[data-cloud]')
      .forEach((b) => b.classList.toggle('current', b.dataset.cloud === section));
  }
  function nav(section = 'home') {
    $('nav').hidden = false;
    $('nav').innerHTML =
      btn('home', 'Exámenes') +
      btn('attempts', teacher() ? 'Entregas y notas' : 'Mis resultados') +
      (S.user.role === 'administrador'
        ? btn('users', 'Usuarios') + (practice ? '' : btn('maintenance', 'Mantenimiento'))
        : '') +
      `<div class="identity"><b>${esc(S.user.role)}</b><span>${esc(S.user.email)}</span></div>` +
      btn('logout', 'Salir', '', 'secondary small');
    changePage(section);
  }
  function help(privacy) {
    $('info').innerHTML =
      `<div class="row between"><h2 id="info-title">${privacy ? 'Privacidad y supervisión' : 'Ayuda de ExamIA'}</h2><form method="dialog"><button class="secondary small">Cerrar</button></form></div>` +
      (privacy
        ? `<p>Antes de iniciar verás las condiciones de tu evaluación. Solo se solicitan los dispositivos indicados por el docente.</p>
  <h3>Durante el examen</h3><p>Para rendir se verifica la cantidad de pantallas lógicas que informa el navegador. El análisis de presencia se ejecuta en tu dispositivo. No identifica personas ni graba audio. Pueden registrarse cambios de foco, acciones de copiado y capturas de la cámara o del monitor autorizado. Cierra documentos privados y notificaciones antes de compartir pantalla.</p>
  <h3>Acceso y conservación</h3><p>${practice ? 'La práctica guarda todo en este navegador. Reiníciala al terminar.' : 'La instalación guarda las respuestas y los eventos en una hoja privada. Las imágenes vencen a los siete días y se mueven a la papelera en la siguiente limpieza. Solo los docentes responsables y administradores pueden revisarlas.'} Este navegador puede guardar una copia temporal de recuperación.</p>
  <p>Ninguna señal implica una sanción automática. Comunica los incidentes técnicos a tu docente.</p>`
        : `<h3>Para rendir</h3><p>Abre el enlace personal del correo más reciente. Ingresa con la misma dirección @upch.pe. Confirma tu sesión de Google y escribe el código de ocho dígitos en diez minutos. Al iniciar se desactiva el enlace. Para continuar un intento, ingresa a Mis exámenes con tu correo y elige Reanudar examen. El plazo se mantiene.</p>
  <p>Revisa los permisos antes de empezar. Si se corta la conexión, conserva la pestaña y comprueba la última hora de guardado. El tiempo sigue corriendo. Guarda el comprobante de entrega.</p>
  <h3>Para docentes</h3><p>Crea el examen, pega tu lista y publícalo. Abre Invitaciones, revisa los destinatarios y confirma los envíos. Luego revisa las entregas, corrige las preguntas abiertas y publica las notas.</p>
  <h3>Práctica</h3><p>Usa perfiles ficticios para recorrer la aplicación. Los cambios quedan en el navegador y no se envían mensajes.</p>`);
    $('info').showModal();
  }
  async function init() {
    $('mode').hidden = !practice;
    try {
      try {
        S.db = await openDB();
      } catch (error) {
        if (!nativePanel) throw error;
      }
      for (const q of await local('readonly', (o) => o.getAll()))
        if (q.updatedAt < Date.now() - 7 * 86400000) await local('readwrite', (o) => o.delete(q.id));
      if (!practice && !configured) return login();
      api = practice ? new ExamIADemoClient() : new ExamIAClient(window.EXAMIA_CONFIG);
      if (api.token) await enter(await api.call('me'));
      else login();
    } catch (e) {
      if (/^AUTH:/.test(e.message)) api?.forget();
      login(e.message);
    }
  }
  function login(error = '') {
    stop();
    clearInterval(resending);
    $('nav').hidden = true;
    document.body.classList.add('welcome');
    const pending = !nativePanel && sessionStorage.getItem(keyPrefix + 'pending');
    const choices = [
      ['estudiante', 'Estudiante', 'Responde un examen y consulta tu nota.'],
      ['docente', 'Docente', 'Crea evaluaciones y revisa las entregas.'],
      ['administrador', 'Administrador', 'Gestiona cuentas, permisos y exámenes.'],
    ];
    view(`<div class="welcome-layout"><section class="welcome-copy">
  <p class="eyebrow">${practice ? 'Espacio de práctica' : nativePanel ? 'Panel docente' : 'Plataforma de evaluación'}</p>
  <h1>${practice ? 'Explora los tres perfiles.' : nativePanel ? 'Tus exámenes, desde donde estés.' : pending ? 'Tu invitación está aquí.' : 'Tus evaluaciones, en un solo lugar.'}</h1>
  <p>${practice ? 'Prueba el recorrido completo con datos de ejemplo. Al salir puedes cambiar de perfil y continuar en este navegador.' : nativePanel ? 'Prepara evaluaciones, envía invitaciones personales y publica las notas desde el celular o la computadora.' : pending ? 'Verifica el correo al que llegó el enlace. Podrás revisar los requisitos antes de que empiece el tiempo.' : 'Crea evaluaciones, responde desde tu computadora y consulta la devolución de tu docente.'}</p>
  <img class="art" src="desk.svg" alt="" width="460" height="208"></section>
  <section class="card access">
  ${error ? `<div role="alert" class="notice error">${esc(error)}</div>` : ''}
  ${
    practice
      ? `<h2>Elige un perfil de prueba</h2><p class="muted">Los correos se simulan. Evita ingresar datos reales.</p>${choices.map(([role, title, note]) => btn('demo', `<span><b>${title}</b><small>${note}</small></span><span aria-hidden="true">→</span>`, role, 'profile secondary')).join('')}
  <div class="row between"><a href="./">Volver al ingreso</a>${btn('reset', 'Reiniciar práctica', '', 'link')}</div>`
      : configured && api
        ? `<div id="login-card"></div>${googleBridge ? '<p class="access-link">¿Eres docente? <a href="' + esc(api.url) + '" target="_blank" rel="noopener noreferrer">Abrir el panel directo</a></p>' : ''}${nativePanel ? '<p class="access-link">Para rendir, abre tu invitación desde una computadora con una sola pantalla.</p>' : '<p class="access-link">¿Quieres conocer la plataforma? <a href="demo.html">Probar ExamIA</a></p>'}`
        : `<div class="eyebrow">Acceso con correo UPCH</div><h2>${configured ? 'Revisa tu navegador' : 'Activación pendiente'}</h2>
  <p>${configured ? 'Permite el almacenamiento local y vuelve a cargar la página.' : 'El ingreso con código estará disponible cuando se conecte el servicio de correo. Mientras tanto, puedes recorrer los tres perfiles con datos de ejemplo.'}</p>
  <a class="btn wide" href="demo.html">Abrir la práctica <span>→</span></a>
  <p class="access-link"><a href="instalar.html" rel="noopener" target="_blank">Guía de activación para el administrador</a></p>`
  }
  </section></div>`);
    if ($('login-card')) {
      if (googleBridge && !api.peer) googleAccess();
      else accessForm();
    }
  }
  function googleAccess() {
    const target = $('login-card');
    target.innerHTML = `<p class="eyebrow">Paso 1 de 2</p><h2>Confirma tu sesión de Google</h2>
      <p>Usa una cuenta de Google en este navegador. Después te enviaremos un código al correo UPCH.</p>
      <a class="btn wide" href="${esc(api.url)}?mode=sesion" target="_blank" rel="noopener noreferrer">Iniciar sesión en Google <span>↗</span></a>
      <p class="muted">Si ya iniciaste sesión, vuelve a esta pestaña y compruébala aquí.</p>
      <button type="button" id="check-google" class="wide secondary">Comprobar sesión</button><p id="google-note" role="status"></p>`;
    const check = $('check-google'),
      note = $('google-note');
    check.onclick = async () => {
      check.disabled = true;
      note.textContent = 'Comprobando la conexión con Google…';
      try {
        await api.connectGoogle();
        if (target !== $('login-card')) return;
        if (api.token) await enter(await api.call('me'));
        else accessForm();
      } catch (err) {
        check.disabled = false;
        if (/^AUTH:/.test(err.message)) {
          api.forget();
          accessForm();
          return;
        }
        note.textContent = err.message;
      }
    };
  }
  function accessForm(email = '', challenge) {
    clearInterval(resending);
    $('login-card').innerHTML = `<h2>${challenge ? 'Revisa tu correo' : 'Ingresar a ExamIA'}</h2>
  <p class="muted">${challenge ? 'Escribe el código de ocho dígitos enviado a <b>' + esc(email) + '</b>. Vence en 10 minutos.' : (nativePanel || googleBridge ? 'Sesión de Google confirmada. ' : '') + 'Te enviaremos un código a tu correo @upch.pe.'}</p>
  <form id="login-form"><label>${challenge ? 'Código de verificación' : 'Correo UPCH'}
  ${
    challenge
      ? '<input class="otp" name="code" autocomplete="one-time-code" inputmode="numeric" placeholder="00000000" minlength="8" maxlength="8" pattern="[0-9]{8}" required>'
      : `<input name="mail" maxlength="72" autocomplete="email" inputmode="email" type="email" placeholder="nombre@upch.pe" value="${esc(email)}" required>`
  }</label>
  <div id="login-error" class="notice error" role="alert" hidden></div>
  <button class="wide" type="submit">${challenge ? 'Verificar e ingresar' : 'Recibir código'} <span>→</span></button></form>
  ${challenge ? '<div class="row between"><button id="change" class="link">Cambiar correo</button><button id="resend" class="link" disabled>Reenviar en 60 s</button></div>' : '<small>El código es de un solo uso. No necesitas tu contraseña de la universidad.</small>'}`;
    const form = $('login-form');
    const error = (e) => {
      if ($('login-error')) {
        $('login-error').textContent = e.message;
        $('login-error').hidden = false;
      }
    };
    async function request(mail) {
      if (!/^[a-z0-9][a-z0-9._+-]{0,63}@upch\.pe$/.test(mail) || mail.includes('..') || mail.includes('.@'))
        throw Error('Usa tu dirección completa, terminada en @upch.pe.');
      const c = await api.call('requestCode', { email: mail });
      accessForm(mail, c);
    }
    if (challenge) {
      form.elements.code.focus();
      $('change').onclick = () => accessForm(email);
      const next = Date.now() + 60000;
      resending = setInterval(() => {
        const left = Math.ceil((next - Date.now()) / 1000);
        if (!$('resend') || left <= 0) clearInterval(resending);
        if ($('resend')) {
          $('resend').disabled = left > 0;
          $('resend').textContent = left > 0 ? 'Reenviar en ' + left + ' s' : 'Reenviar código';
        }
      }, 1000);
      $('resend').onclick = async (ev) => {
        ev.target.disabled = true;
        try {
          await request(email);
        } catch (e) {
          error(e);
          ev.target.disabled = false;
        }
      };
    }
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      if (waiting) return;
      waiting = true;
      const b = form.querySelector('button'),
        label = b.innerHTML;
      b.disabled = true;
      b.textContent = challenge ? 'Verificando…' : 'Enviando código…';
      try {
        if (!challenge) await request(form.elements.mail.value.trim().toLowerCase());
        else
          await enter(
            await api.verify({ email, challengeId: challenge.challengeId, code: form.elements.code.value }),
          );
      } catch (e) {
        error(e);
      } finally {
        waiting = false;
        b.disabled = false;
        b.innerHTML = label;
      }
    };
  }
  async function enter(data) {
    clearInterval(resending);
    S.user = data.user;
    clockSet(data.serverNow);
    document.body.classList.remove('welcome');
    nav();
    if (!teacher() && (nativePanel || !desktop())) {
      for (const el of $('nav').querySelectorAll('[data-cloud]:not([data-cloud="logout"])')) el.remove();
      return view(
        '<section class="card empty"><h1>Necesitas una computadora y tu invitación</h1><p>El perfil de estudiante solo está disponible en una computadora de escritorio o laptop. Usa Chrome o Edge y una sola pantalla. Abre el enlace personal desde tu correo en esa computadora.</p></section>',
      );
    }
    const inviteToken = !nativePanel && sessionStorage.getItem(keyPrefix + 'pending');
    let focus, reason;
    if (inviteToken) {
      try {
        focus = (await api.call('resolveInvite', { inviteToken })).examId;
        sessionStorage.setItem(keyPrefix + S.user.email + ':' + focus, inviteToken);
        sessionStorage.removeItem(keyPrefix + 'pending');
      } catch (e) {
        reason = e.message;
        if (/ya (fue|se)|utiliza|consumid/i.test(reason)) sessionStorage.removeItem(keyPrefix + 'pending');
      }
    }
    try {
      await home();
      if (focus) await prepare(focus);
      if (reason) say(reason);
    } catch (e) {
      if (!$('nav').hidden && !document.querySelector('.exam-catalog'))
        view(`<div class="notice error">${esc(e.message)}</div>${btn('home', 'Reintentar')}`);
      else say(e.message);
    }
  }
  function tokenFor(e) {
    if (S.items?.some((a) => !a.preview && a.examId === e.id && a.student === S.user.email)) {
      sessionStorage.removeItem(keyPrefix + S.user.email + ':' + e.id);
      return null;
    }
    return practice ? e.inviteToken : sessionStorage.getItem(keyPrefix + S.user.email + ':' + e.id);
  }
  async function leave() {
    if (S.active || S.finishing || S.uploading || S.mailing)
      throw Error('Termina la operación antes de salir.');
    try {
      await api.signOut();
    } finally {
      if (S.user && !nativePanel)
        for (const k of Object.keys(sessionStorage))
          if (k.startsWith(keyPrefix + S.user.email + ':')) sessionStorage.removeItem(k);
      S.user = null;
      S.review = null;
      S.exams = [];
      S.a = null;
      S.exam = null;
      S.rows = [];
      S.items = [];
      S.accounts = [];
      S.gradeExam = null;
      inviteState = null;
      S.images = [];
      S.events = [];
      login();
    }
  }

  function examState(e) {
    if (!e.published) return 'Borrador';
    if (e.closesAt != null && e.closesAt <= now()) return 'Cerrado';
    if (e.opensAt != null && e.opensAt > now()) return 'Programado';
    return 'Publicado';
  }
  function metrics(items) {
    return `<div class="metrics">${items.map(([val, name]) => `<div class="metric"><span>${esc(name)}</span><b>${esc(val)}</b></div>`).join('')}</div>`;
  }
  function filterRows(input, select, selector) {
    const search = () => {
      let n = 0;
      for (const el of document.querySelectorAll(selector)) {
        el.hidden = !(
          el.dataset.search.includes($(input).value.toLowerCase().trim()) &&
          (!select || !$(select).value || el.dataset.state === $(select).value)
        );
        if (!el.hidden) n++;
      }
      if ($('filtered-empty')) $('filtered-empty').hidden = !!n;
    };
    $(input).oninput = search;
    if (select) $(select).onchange = search;
  }
  function examCard(e) {
    const owned = manages(e),
      mine = S.items.find((a) => a.student === S.user.email && a.examId === e.id && !a.preview);
    const state = owned || !mine ? examState(e) : statusLabel(mine.status);
    const ready = owned || mine?.status === 'running' || (state === 'Publicado' && !!tokenFor(e));
    const delivered = mine && mine.status !== 'running';
    const submitted = S.items.filter((a) => !a.preview && a.examId === e.id && a.status !== 'running').length;
    return `<article class="card exam-card" data-search="${esc((e.title + ' ' + e.course).toLowerCase())}" data-state="${esc(state)}">
    <div class="row between"><span class="eyebrow">${esc(e.course || 'Evaluación')}</span><span class="tag ${['Publicado', 'Entregado'].includes(state) ? 'ok' : ''}">${state}</span></div>
    <h2>${esc(e.title)}</h2>
    <p class="facts">${e.minutes} min <i>·</i> ${e.questionCount ?? e.questions.length} preguntas <i>·</i> ${sum(e)} puntos</p>
    ${e.opensAt || e.closesAt ? `<p class="muted">${e.opensAt ? 'Desde ' + dateLabel(e.opensAt) + ' ' : ''}${e.closesAt ? 'Hasta ' + dateLabel(e.closesAt) : ''} (Lima)</p>` : ''}
    <p>${owned ? `${e.students.length} estudiantes · ${submitted} entregas · Notas ${e.resultsReleased ? 'publicadas' : 'ocultas'}` : delivered ? (mine.score ? 'Nota sobre 20 · ' + vigesimal(mine.score) : 'Consulta el estado en Mis resultados.') : (e.settings.camera ? 'Cámara obligatoria' : 'Sin cámara') + (e.settings.screen ? ' · Compartir pantalla' : '')}</p>
    <div class="row card-actions">${
      owned
        ? (e.published
            ? btn('invitations', 'Invitaciones', e.id, '')
            : btn('edit', 'Continuar edición', e.id, '')) +
          (e.published ? btn('edit', 'Editar', e.id) : '') +
          btn('grades', 'Notas', e.id) +
          btn('prepare', 'Probar', e.id, 'link') +
          btn('duplicate', 'Duplicar', e.id, 'link')
        : delivered
          ? btn('attempts', 'Ver entrega', e.id)
          : ready
            ? btn(
                'prepare',
                mine ? 'Reanudar examen' : practice ? 'Abrir invitación' : 'Rendir examen',
                e.id,
                '',
              )
            : `<small>${state === 'Programado' ? 'Podrás iniciar en la fecha indicada.' : state === 'Cerrado' ? 'Terminó el plazo.' : 'Abre tu enlace personal desde el correo de invitación.'}</small>`
    }</div></article>`;
  }
  async function home() {
    if (S.active || S.finishing || S.uploading || S.mailing)
      return say('Termina la operación antes de salir.');
    stop();
    nav();
    activeFilter = '';
    S.a = null;
    S.exam = null;
    S.review = null;
    S.images = [];
    S.events = [];
    const [exams, items, all] = await Promise.all([
      api.call('exams'),
      api.call('attempts'),
      local('readonly', (o) => o.getAll()),
    ]);
    S.exams = (nativePanel ? exams.filter(manages) : exams).sort((a, b) => b.updatedAt - a.updatedAt);
    S.items = items;
    if (api.serverNow) clockSet(api.serverNow);
    const queues = all.filter((q) => q.student === S.user.email && q.apiUrl === api.url);
    const real = items.filter((a) => !a.preview),
      states = [...new Set(exams.map(examState))];
    view(`<section class="exam-catalog">
    <div class="row between"><div><p class="eyebrow">${teacher() ? 'Panel docente' : 'Panel del estudiante'}</p><h1>Mis exámenes</h1></div>${teacher() ? btn('new', '+ Crear examen', '', '') : btn('home', 'Actualizar')}</div>
    ${practice ? '<div class="notice">Práctica local con perfiles ficticios. El botón Salir permite cambiar de perfil. No se envían correos reales.</div>' : ''}
    ${
      teacher()
        ? metrics([
            [exams.length, 'Exámenes'],
            [exams.filter((e) => e.published).length, 'Publicados'],
            [real.filter((a) => a.status !== 'running').length, 'Entregas'],
            [real.filter((a) => a.score?.pending).length, 'Por calificar'],
          ])
        : ''
    }
    ${queues
      .filter(
        (q) =>
          q.attempt.status === 'running' ||
          q.images.some((m) => !m.sent) ||
          q.events.some((e) => q.sentEvents[e.id] !== JSON.stringify(e)),
      )
      .map(
        (q) =>
          `<div class="notice warning"><b>${esc(q.attempt.title)}</b><p>Encontramos un intento o archivos pendientes en este dispositivo.</p>${btn('recover', 'Revisar pendiente', q.id)}</div>`,
      )
      .join('')}
    ${
      exams.length
        ? `<div class="toolbar searchbar"><input type="search" id="search" placeholder="Buscar por examen o curso" aria-label="Buscar por examen o curso"><select id="state" aria-label="Estado del examen"><option value="">Todos los estados</option>${[...new Set([...states, ...real.filter((a) => a.student === S.user.email).map((a) => statusLabel(a.status))])].map((s) => `<option>${s}</option>`).join('')}</select></div>
    <div class="grid">${exams.map(examCard).join('')}</div><p hidden id="filtered-empty" class="empty">Sin coincidencias. Prueba con otro curso o estado.</p>`
        : `<div class="card empty"><h2>${teacher() ? 'Prepara tu primera evaluación' : 'Aún no tienes evaluaciones'}</h2><p>${teacher() ? 'Crea las preguntas, define los plazos y envía una invitación a cada estudiante.' : 'Cuando te inviten, abre el enlace enviado a tu correo UPCH.'}</p></div>`
    }</section>`);
    if ($('search')) filterRows('search', 'state', '.exam-card');
  }
  function editor(examId, copy = false) {
    const e = structuredClone(
      S.exams.find((ex) => ex.id === examId) || {
        id: id(),
        revision: 0,
        title: '',
        course: '',
        minutes: 30,
        published: false,
        resultsReleased: false,
        students: [],
        settings: { ...settings },
        questions: [],
      },
    );
    if (copy)
      Object.assign(e, {
        id: id(),
        title: 'Copia de ' + e.title,
        revision: 0,
        students: [],
        published: false,
        resultsReleased: false,
        opensAt: null,
        closesAt: null,
        questions: e.questions.map((q) => ({ ...q, id: id() })),
      });
    window.openExamEditor({
      exam: e,
      local: practice,
      userEmail: S.user.email,
      view,
      notify: say,
      cancel: home,
      save: async (exam) => {
        const saved = await api.call('saveExam', { exam });
        S.exams = [saved, ...S.exams.filter((x) => x.id !== saved.id)];
        try {
          if (saved.published && examState(saved) !== 'Cerrado') await invitations(saved.id);
          else await home();
          say(
            saved.published ? 'Examen guardado. Revisa invitaciones antes de enviar.' : 'Borrador guardado.',
          );
        } catch (err) {
          view(
            `<div class="notice warning">Se guardó el examen. ${esc(err.message)}</div>${btn('home', 'Volver')}`,
          );
        }
      },
    });
  }
  const inviteStatus = {
    pending: 'Pendiente',
    sent: 'Enviado',
    used: 'Utilizado',
    failed: 'Fallido',
    sending: 'En proceso',
    unknown: 'Sin confirmar',
  };
  async function invitations(examId) {
    const e = S.exams.find((x) => x.id === examId);
    const state = await api.call('invitations', { examId });
    inviteState = { ...state, e };
    nav();
    renderInvites();
  }
  function renderInvites() {
    const { items, e, remaining } = inviteState,
      done = items.filter((x) => ['sent', 'used'].includes(x.status)).length;
    const pending = items.filter((x) => ['failed', 'pending'].includes(x.status));
    const can = examState(e) !== 'Cerrado' && e.published && remaining > 0;
    view(`<div class="row between"><div><p class="eyebrow">Invitaciones personales</p><h1>${esc(e.title)}</h1></div>${btn('home', 'Volver a exámenes')}</div>
    <p>Cada estudiante recibe un enlace personal de un solo uso y debe verificar el mismo correo. Solo puedes reenviarlo antes de que inicie. El nuevo enlace reemplaza al anterior.</p>
    ${practice ? '<div class="notice warning">Práctica local. Se simula el envío a cada correo. Para responder, entra después como estudiante.</div>' : ''}
    ${metrics([
      [items.length, 'Destinatarios'],
      [done, practice ? 'Envíos simulados' : 'Enviados'],
      [pending.length, 'Pendientes o fallidos'],
      [practice ? '—' : remaining, 'Cuota de correo restante'],
    ])}
    <div class="row between toolbar"><div class="row">${can && pending.length ? btn('batch', (practice ? 'Simular envío a ' : 'Enviar a ') + pending.length + ' pendientes', '', '') : ''}${btn('edit', 'Editar lista', e.id)}${btn('invitations', 'Actualizar', e.id)}</div>${btn('invite-report', 'Descargar CSV')}</div>
    ${!can ? '<div class="notice warning">Revisa el plazo, la publicación y la cuota de correo antes de enviar.</div>' : ''}
    ${!practice && remaining < pending.length * 2 ? '<div class="notice warning">La cuota disponible puede ser insuficiente. Reserva capacidad para los códigos de acceso de cada estudiante.</div>' : ''}
    <div id="mail-status" role="status"></div>
    <div class="toolbar searchbar"><input type="search" id="search" placeholder="Buscar por correo" aria-label="Buscar por correo"><select id="state" aria-label="Estado de invitación"><option value="">Todos los estados</option>${Object.entries(
      inviteStatus,
    )
      .map(([v, k]) => `<option value="${v}">${k}</option>`)
      .join('')}</select></div>
    <div class="table-wrap"><table><thead><tr><th>Correo UPCH</th><th>Estado</th><th>Último envío · Lima</th><th>Acción</th></tr></thead>
    <tbody>${items.map((x) => `<tr data-state="${esc(x.status)}" data-search="${esc(x.email)}"><td>${esc(x.email)}</td><td><span class="tag ${['sent', 'used'].includes(x.status) ? 'ok' : ''}">${inviteStatus[x.status]}</span>${x.reason ? '<small>' + esc(x.reason) + '</small>' : ''}</td><td>${x.sentAt ? dateLabel(x.sentAt) : '—'}</td><td>${can && !['sending', 'used'].includes(x.status) ? btn('invite-one', ['sent', 'unknown'].includes(x.status) ? 'Reenviar' : 'Enviar', x.email, 'secondary small') : '—'}</td></tr>`).join('')}</tbody></table></div><p hidden id="filtered-empty" class="empty">No se encontraron destinatarios.</p>
    <p class="muted">El estado «Enviado» confirma la aceptación del mensaje por el servicio de correo. La recepción en la bandeja de entrada puede demorar. Si el estado queda sin confirmar, verifica con el destinatario antes de reenviar.</p>`);
    filterRows('search', 'state', 'tr[data-search]');
  }
  async function sendInvites(one) {
    const { items, e, remaining } = inviteState;
    const list = items.filter(
      (x) => x.status !== 'used' && (one ? x.email === one : ['failed', 'pending'].includes(x.status)),
    );
    if (!list.length || !remaining || S.mailing) return;
    const resend = ['sent', 'unknown'].includes(list[0].status);
    const emails = list.slice(0, remaining).map((x) => x.email);
    if (
      !confirm(
        `${practice ? 'Simular' : 'Confirmar'} ${resend ? 'reenvío' : 'envío'} de «${e.title}» a ${one || emails.length + ' destinatarios en mensajes separados'}. ${resend ? 'Se sustituirá el enlace anterior. ' : ''}${practice ? 'No saldrán mensajes.' : 'Confirma que has revisado la lista.'}`,
      )
    )
      return;
    const warn = (ev) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    S.mailing = true;
    S.pause = false;
    const banner = $('mail-status');
    banner.innerHTML = `<div class="notice row between"><span></span>${btn('pause-mail', 'Pausar después del lote', '', 'secondary small')}</div>`;
    let processed = 0,
      reason = '';
    try {
      for (let n = 0; n < emails.length && !S.pause; n += 6) {
        banner.querySelector('span').textContent =
          `Procesando ${n + 1}–${Math.min(n + 6, emails.length)} de ${emails.length}. Mantén abierta esta pestaña.`;
        const batch = emails.slice(n, n + 6);
        const out = await api.call('sendInvites', { examId: e.id, emails: batch, resend });
        inviteState.remaining = out.remaining;
        for (const x of out.items) {
          const current = items.find((a) => a.email === x.email);
          if (current) Object.assign(current, x);
        }
        processed += batch.length;
        if (!out.remaining) break;
      }
    } catch (err) {
      reason = err.message;
    } finally {
      S.mailing = false;
      window.removeEventListener('beforeunload', warn);
    }
    try {
      await invitations(e.id);
    } catch {
      renderInvites();
      reason = reason || 'Actualiza la lista para confirmar el estado.';
    }
    const result = $('mail-status');
    result.className = 'notice' + (reason || S.pause ? ' warning' : '');
    result.textContent = reason
      ? 'Lote interrumpido. Actualiza antes de reintentar. ' + reason
      : `${S.pause ? 'En pausa. ' : ''}${processed} de ${list.length} destinatarios procesados. Revisa la columna Estado antes de realizar otro envío.`;
  }
  function csv(name, rows) {
    const field = (v) =>
      '"' +
      String(v ?? '')
        .replace(/^(\s*[=+@\-\t\r])/, "'$1")
        .replaceAll('"', '""') +
      '"';
    download(
      'ExamIA-' + name + '.csv',
      '\ufeff' + rows.map((r) => r.map(field).join(',')).join('\r\n'),
      'text/csv;charset=utf-8',
    );
  }
  function inviteReport() {
    csv('invitaciones', [
      ['Destinatario', 'Estado', 'Envío (Lima)', 'Uso (Lima)', 'Observación'],
      ...inviteState.items.map((x) => [
        x.email,
        inviteStatus[x.status],
        x.sentAt ? dateLabel(x.sentAt) : '',
        x.usedAt ? dateLabel(x.usedAt) : '',
        x.reason,
      ]),
    ]);
  }

  function desktop() {
    const ua = navigator.userAgent;
    if (
      navigator.userAgentData?.mobile ||
      /Android|Mobile|iPhone|iPad|iPod|Tablet|Silk|IEMobile|Kindle|PlayBook|webOS/i.test(ua)
    )
      return false;
    if (
      navigator.maxTouchPoints > 1 &&
      (/Mac/.test(navigator.platform) || !matchMedia('(any-pointer: fine)').matches)
    )
      return false;
    return /Windows|Macintosh|CrOS|Linux|X11|FreeBSD/i.test(ua);
  }
  let guard;
  function oneScreen() {
    if (!guard) return false;
    if (guard.exempt) return true;
    return (
      desktop() &&
      guard.details?.screens?.length === 1 &&
      window.screen.isExtended !== true &&
      (!guard.permission || guard.permission.state === 'granted')
    );
  }
  function displayIssue() {
    if (oneScreen()) return '';
    if (!desktop())
      return 'Usa una computadora de escritorio o laptop. El examen no admite celulares ni tablets.';
    if (guard?.details?.screens?.length > 1 || screen.isExtended === true)
      return 'Desconecta la pantalla adicional. Debes tener una sola pantalla para continuar.';
    if (typeof window.getScreenDetails !== 'function')
      return 'Este navegador no puede comprobar las pantallas. Abre el enlace en Chrome o Edge actualizado en una computadora.';
    if (guard?.denied || (guard?.permission && guard.permission.state !== 'granted'))
      return 'Permite la gestión de ventanas para verificar que haya una sola pantalla y vuelve a comprobar.';
    return 'Comprueba que tu computadora tenga una sola pantalla antes de iniciar.';
  }
  function displayChanged() {
    if (!guard || guard.exempt) return;
    const ok = oneScreen(),
      issue = displayIssue();
    if (guard.ok !== ok && S.active) {
      record(
        ok ? 'display_restored' : 'display_blocked',
        ok ? 'Pantalla única restablecida' : 'Verificación de pantalla interrumpida',
        ok ? 'info' : 'attention',
        issue,
        false,
      );
      if (!ok) keep().catch(fail);
    }
    guard.ok = ok;
    if ($('display-status')) {
      $('display-status').className = 'notice ' + (ok ? '' : 'warning');
      $('display-status').textContent = ok ? 'Computadora verificada · Una pantalla detectada' : issue;
    }
    for (const b of document.querySelectorAll('[data-cloud="displays"]'))
      b.hidden = ok || !desktop() || !window.getScreenDetails;
    if ($('answer-area')) $('answer-area').hidden = !ok;
    gate();
  }
  function clearGuard() {
    if (!guard) return;
    guard.controller.abort();
    clearInterval(guard.timer);
    guard = null;
  }
  function setupGuard(exempt) {
    clearGuard();
    guard = { exempt, controller: new AbortController() };
    if (!exempt) {
      const opt = { signal: guard.controller.signal };
      window.screen.addEventListener('change', displayChanged, opt);
      window.addEventListener('focus', displayChanged, opt);
      document.addEventListener('visibilitychange', displayChanged, opt);
      guard.timer = setInterval(displayChanged, 1000);
      displayChanged();
    }
  }
  async function verifyDisplays() {
    if (!desktop() || !window.getScreenDetails || !guard) return displayChanged();
    const g = guard,
      opt = { signal: g.controller.signal };
    try {
      const details = await window.getScreenDetails();
      if (g !== guard) return;
      if (g.details !== details) details.addEventListener('screenschange', displayChanged, opt);
      g.details = details;
      g.denied = false;
      try {
        const perm = await navigator.permissions.query({ name: 'window-management' });
        if (g !== guard) return;
        if (g.permission !== perm) perm.addEventListener('change', displayChanged, opt);
        g.permission = perm;
      } catch {
        /* Some browsers expose the live screen list without Permissions.query support. */
      }
    } catch {
      g.details = null;
      g.denied = true;
    }
    displayChanged();
  }
  async function prepare(examId) {
    stop();
    S.a = null;
    S.finishing = false;
    S.faceKind = null;
    S.faceSince = 0;
    S.faceLogged = false;
    const target = S.exams.find((e) => e.id === examId);
    if (!target) throw Error('No encontramos el examen. Actualiza la lista.');
    const owner = manages(target);
    if (!owner && (nativePanel || !desktop())) {
      nav();
      return view(
        `<section class="card empty"><h1>Necesitas una computadora</h1><p>Abre el enlace personal en una PC de escritorio o laptop con una sola pantalla. No se admiten celulares ni tablets para rendir.</p><p>Tu intento no se ha iniciado desde este dispositivo.</p>${btn('home', 'Volver a exámenes')}</section>`,
      );
    }
    S.token = owner ? null : tokenFor(target);
    const result = await api.call('prepare', { examId, inviteToken: S.token });
    S.exam = result.exam;
    if (owner && nativePanel)
      Object.assign(S.exam.settings, {
        camera: false,
        screen: false,
        fullscreen: false,
        images: false,
        ai: false,
      });
    if (result.priorStatus && result.priorStatus !== 'running') return attempts(examId);
    const c = S.exam.settings;
    view(`<p class="eyebrow">${esc(S.exam.course || 'Evaluación')}</p><h1>${esc(S.exam.title)}</h1>
  <div class="grid"><section class="card"><h2>Antes de comenzar</h2>
  <p>${S.exam.minutes} min · ${S.exam.questionCount ?? target.questionCount} preguntas · Un intento</p>
  ${S.exam.closesAt ? `<p class="notice warning">Cierre ${dateLabel(S.exam.closesAt)} (Lima). Tu tiempo disponible no puede superar ese límite.</p>` : ''}
  ${S.exam.instructions ? `<p class="answer">${esc(S.exam.instructions)}</p>` : ''}
  ${owner ? '' : '<p class="notice">Al iniciar, tu enlace queda utilizado. Si pierdes la conexión, vuelve a Mis exámenes y elige Reanudar examen. El tiempo seguirá corriendo.</p>'}
  <h3>Aviso de supervisión</h3>
  <p>Se guardan tus respuestas y eventos técnicos. ${c.tabs ? 'Se registran los cambios de foco y visibilidad. ' : ''}${c.clipboard || c.blockPaste ? 'Se registra el uso del portapapeles y la longitud del texto. ' : ''}${c.blockPaste ? 'El pegado está bloqueado. ' : ''}${c.camera ? 'La cámara detecta localmente ausencia o múltiples rostros. ' : ''}${c.images && c.camera ? 'Se guardan fotografías de cámara. ' : ''}${c.screen ? 'Se capturan imágenes del monitor autorizado. Cierra documentos privados y notificaciones. ' : ''}${c.fullscreen ? 'El examen se abrirá en pantalla completa. ' : ''}</p>
  <p>${practice ? 'En esta práctica los datos quedan en tu navegador.' : 'Las respuestas se guardan en una hoja privada y las imágenes en Drive durante siete días. Hay una copia de recuperación en el navegador.'} No se graba audio. Tu docente revisa las incidencias sin sanción automática.</p>
  <label class="option"><input type="checkbox" id="consent">He leído el aviso y acepto las condiciones de la evaluación.</label></section>
  <section class="card"><h2>Comprobación de dispositivos</h2>
  ${
    owner
      ? '<p>Vista previa docente. Esta prueba queda separada de las notas del curso.' +
        (nativePanel
          ? ' La vista previa del panel directo no activa la supervisión por cámara ni pantalla.'
          : '') +
        '</p>'
      : `<p>Solo se permite una computadora de escritorio o laptop. El navegador solicitará permiso para gestionar ventanas y comprobar si hay una sola pantalla. La verificación seguirá activa durante la evaluación.</p><div id="display-status" role="status"></div>${btn('displays', 'Comprobar pantalla')}`
  }
  <div class="toolbar">${c.camera ? btn('camera', 'Autorizar cámara') : ''}${c.screen ? btn('screen', 'Compartir pantalla') : ''}</div>
  <div id="prep-media"></div><p id="monitor-state" role="status"></p>
  <p class="muted">${result.priorStatus ? 'El tiempo sigue corriendo. Reanudar no reinicia el plazo.' : 'El tiempo empieza al iniciar el examen.'}</p>
  <div class="row">${btn('begin', result.priorStatus ? 'Reanudar examen' : 'Iniciar examen', '', '')}${btn('home', 'Cancelar')}</div>
  </section></div>`);
    setupGuard(owner);
    mediaAt('prep-media');
    gate();
  }
  function renderExam() {
    $('nav').hidden = true;
    const a = S.a;
    view(`<div class="row between"><h1>${esc(a.title)}</h1><span class="tag">${esc(a.id.slice(0, 8))}</span></div>
  <div class="exam-layout"><section><div id="exam-gate" class="notice error" role="alert" hidden></div>
  ${!guard.exempt ? btn('displays', 'Comprobar pantalla') : ''}
  <fieldset id="answer-area" hidden>${a.exam.questions
    .map(
      (q, i) => `<article class="card question" id="question-${q.id}" data-question="${q.id}">
  <span class="tag">Pregunta ${i + 1} · ${q.points} puntos</span><h2 id="question-text-${q.id}">${esc(q.text)}</h2>
  ${
    q.type === 'text'
      ? `<textarea aria-labelledby="question-text-${q.id}" maxlength="8000" data-answer="${q.id}" placeholder="Escribe tu respuesta">${esc(a.answers[q.id] || '')}</textarea>`
      : q.options
          .map(
            (o, j) =>
              `<label class="option"><input type="radio" name="a-${q.id}" data-answer="${q.id}" value="${j}" ${a.answers[q.id] === j ? 'checked' : ''}>${esc(o)}</label>`,
          )
          .join('')
  }</article>`,
    )
    .join('')}</fieldset>
  ${btn('finish', 'Entregar examen', '', '')}</section>
  <aside class="sidebar card"><div class="eyebrow">Tiempo restante</div><div id="clock" class="clock"></div>
  <div id="count"></div><progress id="progress" aria-label="Preguntas respondidas" max="${a.exam.questions.length}" value="0"></progress>
  <div class="jump">${a.exam.questions.map((q, i) => `<button class="secondary small" data-jump="${q.id}">${i + 1}</button>`).join('')}</div>
  <p id="sync-state" role="status">Guardado pendiente de confirmar.</p><div id="exam-media"></div><p id="monitor-state"></p>
  <div class="toolbar">${a.exam.settings.camera ? btn('camera', 'Reconectar cámara', '', 'small secondary') : ''}${a.exam.settings.screen ? btn('screen', 'Reconectar pantalla', '', 'small secondary') : ''}${btn('sync', 'Guardar ahora', '', 'small secondary')}</div></aside></div>`);
    mediaAt('exam-media');
    gate();
    displayChanged();
    progress();
  }

  const live = (k) => S[k]?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
  function gate() {
    if (!S.exam) return;
    const c = S.exam.settings,
      missing = [];
    if (guard && !oneScreen()) missing.push('pantalla única');
    if (c.camera && !live('camera')) missing.push('cámara');
    if (c.screen && !live('screen')) missing.push('pantalla compartida');
    if (c.camera && !S.aiReady) missing.push('supervisión automática');
    if ($('monitor-state'))
      $('monitor-state').textContent = missing.length
        ? 'Pendiente: ' + missing.join(', ') + '. La supervisión se prepara automáticamente.'
        : 'Supervisión lista.';
    if ($('begin-btn')) $('begin-btn').disabled = !!missing.length || !$('consent')?.checked;
    const start = document.querySelector('[data-cloud="begin"]');
    if (start) start.disabled = !!missing.length || !$('consent')?.checked;
    if ($('answer-area')) {
      const submit = document.querySelector('[data-cloud="finish"]');
      if (submit) submit.disabled = !!missing.length || S.finishing;
      $('answer-area').disabled = !!missing.length || S.finishing;
      $('answer-area').hidden = !!missing.length || S.finishing;
    }
    if ($('exam-gate')) {
      $('exam-gate').hidden = !missing.length;
      $('exam-gate').textContent =
        (guard && !oneScreen()
          ? displayIssue()
          : 'Supervisión interrumpida. Reconecta ' + missing.join(', ') + '.') +
        ' Tus respuestas se conservan y el tiempo continúa.';
    }
  }
  async function enableMedia(kind) {
    if (!S.active && !$('consent')?.checked) return say('Lee y acepta primero el aviso.');
    const sessionGuard = guard;
    const stream =
      kind === 'camera'
        ? await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          })
        : await navigator.mediaDevices.getDisplayMedia({
            video: { displaySurface: 'monitor', frameRate: { max: 5 } },
            audio: false,
          });
    if (guard !== sessionGuard || (!S.active && !$('consent')?.checked)) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (kind === 'screen' && stream.getVideoTracks()[0].getSettings().displaySurface !== 'monitor') {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Selecciona una pantalla completa, no una ventana o pestaña.');
    }
    S[kind]?.getTracks().forEach((t) => t.stop());
    S[kind] = stream;
    $(kind + '-video').srcObject = stream;
    await $(kind + '-video').play();
    $(kind + '-state').textContent = kind === 'camera' ? 'Cámara activa · sin audio' : 'Monitor autorizado';
    for (const event of ['ended', 'mute', 'unmute'])
      stream.getVideoTracks()[0].addEventListener(event, () => {
        if (S[kind] !== stream) return;
        record(kind + '_' + event, 'Señal de ' + kind + ': ' + event, 'attention');
        if (kind === 'camera') {
          S.aiLastFrame = 0;
          S.lastVideo = -1;
          S.faceKind = null;
        }
        gate();
      });
    if (kind === 'camera') await loadAI();
    gate();
  }
  async function loadAI() {
    if (!live('camera') || S.aiLoading || S.detector) return;
    S.aiLoading = true;
    S.aiReady = false;
    gate();
    const stream = S.camera;
    let candidate, timeout;
    const job = (async () => {
      const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
      const { FaceDetector, FilesetResolver } = await import(base + '/vision_bundle.mjs');
      return FaceDetector.createFromOptions(await FilesetResolver.forVisionTasks(base + '/wasm'), {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.65,
      });
    })();
    let expired = false;
    try {
      candidate = await Promise.race([
        job,
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            expired = true;
            reject(new Error('El modelo no pudo cargar. Se reintentará automáticamente.'));
          }, 30000);
        }),
      ]);
      if (S.camera !== stream) {
        candidate.close();
        return;
      }
      const out = candidate.detectForVideo($('camera-video'), performance.now());
      if (!Array.isArray(out?.detections)) throw new Error('Modelo sin resultado válido.');
      S.detector = candidate;
      candidate = null;
      S.aiReady = true;
      S.aiLastFrame = performance.now();
      S.lastVideo = $('camera-video').currentTime;
    } catch (e) {
      candidate?.close();
      say(e.message);
      const timer = setTimeout(() => {
        if (S.camera === stream) loadAI();
      }, 8000);
      S.timers.push(timer);
    } finally {
      clearTimeout(timeout);
      S.aiLoading = false;
      gate();
      if (expired) job.then((d) => d.close()).catch(() => {});
    }
  }
  async function begin() {
    const c = S.exam.settings;
    if (
      !$('consent')?.checked ||
      (c.camera && (!live('camera') || !S.aiReady)) ||
      (c.screen && !live('screen'))
    )
      throw new Error('Completa los requisitos de supervisión.');
    if (!oneScreen()) throw Error(displayIssue());
    if (!guard.exempt && !c.fullscreen) await verifyDisplays();
    if (c.fullscreen && !document.fullscreenElement) {
      if (!document.documentElement.requestFullscreen)
        throw Error('Este navegador no admite pantalla completa.');
      await document.documentElement.requestFullscreen();
      if (!guard.exempt) await verifyDisplays();
    }
    if (!oneScreen()) throw Error(displayIssue());
    const a = await api.call('start', {
      examId: S.exam.id,
      revision: S.exam.revision,
      consent: true,
      inviteToken: S.token,
      deviceClass: guard.exempt ? 'preview' : 'desktop',
      displayCount: guard.details?.screens?.length,
    });
    if (!a.preview) {
      sessionStorage.removeItem(keyPrefix + S.user.email + ':' + S.exam.id);
      S.token = null;
    }
    clockSet(a.serverNow);
    if (a.status !== 'running') {
      stop();
      S.a = a;
      S.events = [];
      S.images = [];
      S.sentEvents = {};
      return receipt(a);
    }
    S.a = a;
    S.exam = a.exam;
    if (nativePanel && a.preview)
      Object.assign(S.exam.settings, {
        camera: false,
        screen: false,
        fullscreen: false,
        images: false,
        ai: false,
      });
    S.seq = (a.lastSeq || 0) + 1;
    S.events = [];
    S.images = [];
    S.sentEvents = {};
    const queued = await local('readonly', (o) => o.get(a.id));
    if (queued && queued.student === S.user.email && queued.apiUrl === api.url) {
      if (queued.seq >= a.lastSeq) S.a.answers = queued.attempt.answers;
      S.events = queued.events || [];
      S.images = queued.images || [];
      S.sentEvents = queued.sentEvents || {};
      S.seq = Math.max(S.seq, queued.seq || 0);
    }
    S.active = true;
    S.finishing = false;
    S.preDeadline = false;
    S.limitNoted = false;
    S.away = null;
    renderExam();
    attach();
    record('start', 'Intento iniciado o reanudado', 'info', 'La hora límite fue asignada por el servidor.');
    if (c.camera) record('ai_started', 'Supervisión automática iniciada');
    S.timers.push(setInterval(tick, 1000), setInterval(faceTick, 1000));
    if (c.screen || (c.camera && c.images))
      S.timers.push(
        setInterval(
          () =>
            capture(
              record('snapshot', 'Captura periódica', 'info', 'Muestreo, no grabación continua.', false),
            ),
          c.interval * 1000,
        ),
      );
    scheduleSync();
    await keep();
    tick();
  }
  function record(type, label, level = 'info', detail = '', photo = true) {
    if (!S.active || S.events.length >= 2500) return null;
    const e = { id: id(), type, label, level, detail, at: Date.now(), question: S.currentQ || null };
    S.events.push(e);
    saveLocal();
    if (photo) capture(e);
    return e;
  }
  function attach() {
    aborter = new AbortController();
    const opt = { signal: aborter.signal },
      area = $('answer-area');
    area.addEventListener(
      'focusin',
      (e) => {
        const q = e.target.closest('[data-question]')?.dataset.question;
        S.currentQ = S.exam.questions.findIndex((x) => x.id === q) + 1 || null;
      },
      opt,
    );
    if (S.exam.settings.tabs) {
      const focus = () => {
        const away = document.hidden || !document.hasFocus();
        if (away && !S.away) {
          const e = record(
            'outside',
            'Examen fuera de foco',
            'attention',
            'No se conoce la URL ni la aplicación de destino.',
          );
          S.away = { e, at: performance.now() };
        } else if (!away && S.away) {
          if (S.away.e) S.away.e.durationMs = Math.round(performance.now() - S.away.at);
          S.away = null;
          record('returned', 'Regreso al examen');
        }
      };
      document.addEventListener('visibilitychange', focus, opt);
      window.addEventListener('blur', focus, opt);
      window.addEventListener('focus', focus, opt);
    }
    for (const action of ['copy', 'cut', 'paste'])
      area.addEventListener(
        action,
        (e) => {
          const c = S.exam.settings;
          if (!c.clipboard && !(c.blockPaste && action === 'paste')) return;
          if (action === 'paste' && c.blockPaste) e.preventDefault();
          const ev = record(
            action,
            {
              copy: 'Acción copiar',
              cut: 'Acción cortar',
              paste: c.blockPaste ? 'Pegado bloqueado' : 'Acción pegar',
            }[action],
            'attention',
            'Evento dentro del examen; no se conoce el origen o destino del texto.',
          );
          if (ev)
            ev.characters =
              action === 'paste'
                ? (e.clipboardData?.getData('text/plain') || '').length
                : typeof e.target.selectionStart === 'number'
                  ? Math.abs(e.target.selectionEnd - e.target.selectionStart)
                  : (window.getSelection()?.toString() || '').length;
        },
        opt,
      );
    area.addEventListener(
      'drop',
      (e) => {
        if (!S.exam.settings.clipboard && !S.exam.settings.blockPaste) return;
        if (S.exam.settings.blockPaste) e.preventDefault();
        record('drop', 'Contenido arrastrado', 'attention');
      },
      opt,
    );
    document.addEventListener(
      'fullscreenchange',
      () =>
        record(
          document.fullscreenElement ? 'fullscreen_in' : 'fullscreen_out',
          document.fullscreenElement ? 'Pantalla completa activada' : 'Salida de pantalla completa',
          'attention',
        ),
      opt,
    );
    for (const name of ['online', 'offline'])
      window.addEventListener(
        name,
        () =>
          record(
            name,
            name === 'online' ? 'Conexión recuperada' : 'Sin conexión a Internet',
            name === 'online' ? 'info' : 'attention',
          ),
        opt,
      );
    window.addEventListener(
      'beforeunload',
      (e) => {
        if (S.active) {
          keep().catch(() => {});
          e.preventDefault();
          e.returnValue = '';
        }
      },
      opt,
    );
  }
  async function jpeg(video, width) {
    if (video.readyState < 2 || !video.videoWidth) throw new Error('No hay fotograma.');
    const canvas = document.createElement('canvas');
    for (let i = 0; i < 3; i++) {
      const scale = Math.min(1, width / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.65));
      if (blob && blob.size <= 184320) return blob;
      width = Math.round(width * 0.7);
    }
    throw new Error('Captura demasiado grande.');
  }
  async function capture(event) {
    if (!event || !S.active || S.capturing) return;
    if (S.images.length >= 120) {
      if (!S.limitNoted) {
        S.limitNoted = true;
        record(
          'capture_limit',
          'Límite de imágenes alcanzado',
          'attention',
          'No se capturarán más fotos en este intento.',
          false,
        );
        say('Se alcanzó el límite de imágenes; las respuestas y los eventos continúan.');
      }
      return;
    }
    S.capturing = true;
    try {
      for (const kind of ['camera', 'screen']) {
        const c = S.exam.settings;
        if (
          (kind === 'camera' && !(c.camera && c.images)) ||
          (kind === 'screen' && !c.screen) ||
          S.images.length >= 120
        )
          continue;
        try {
          const blob = await jpeg($(kind + '-video'), kind === 'camera' ? 640 : 1280);
          S.images.push({ id: id(), eventId: event.id, kind, at: Date.now(), blob, sent: false });
        } catch (e) {
          event.detail = (event.detail + ' Sin imagen de ' + kind + ': ' + e.message).slice(0, 600);
        }
      }
      await keep();
    } finally {
      S.capturing = false;
    }
  }
  function faceTick() {
    if (!S.active || !S.exam.settings.camera) return;
    if (!live('camera')) {
      gate();
      return;
    }
    if (!S.detector) {
      loadAI();
      gate();
      return;
    }
    try {
      const v = $('camera-video');
      if (v.currentTime === S.lastVideo) {
        if (S.aiLastFrame && performance.now() - S.aiLastFrame > 6000) {
          S.aiReady = false;
          gate();
        }
        return;
      }
      S.lastVideo = v.currentTime;
      const out = S.detector.detectForVideo(v, performance.now());
      if (!Array.isArray(out?.detections)) throw new Error('Resultado de detección inválido.');
      S.aiLastFrame = performance.now();
      S.aiReady = true;
      gate();
      const count = out.detections.length,
        kind = count === 0 ? 'no_face' : count > 1 ? 'multiple_faces' : 'ok';
      if (kind !== S.faceKind) {
        S.faceKind = kind;
        S.faceSince = performance.now();
        S.faceLogged = false;
      }
      if (kind !== 'ok' && !S.faceLogged && performance.now() - S.faceSince > 5000) {
        S.faceLogged = true;
        record(
          kind,
          kind === 'no_face' ? 'Rostro no detectado de forma persistente' : 'Múltiples rostros detectados',
          'attention',
          'Señal automática para revisión humana; no es prueba de fraude.',
        );
      }
    } catch (e) {
      S.detector?.close();
      S.detector = null;
      S.aiReady = false;
      record('ai_error', 'Supervisión automática interrumpida', 'attention', 'Incidencia técnica.');
      gate();
      loadAI();
    }
  }
  function scheduleSync() {
    S.timers.push(
      setTimeout(
        async () => {
          if (!S.active) return;
          try {
            await sync();
          } catch (e) {
            if ($('sync-state'))
              $('sync-state').textContent =
                'Sin confirmación de guardado. Reintentaremos automáticamente. Mantén abierta la pestaña.';
          }
          scheduleSync();
        },
        12000 + Math.random() * 6000,
      ),
    );
  }
  async function imageData(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  async function pushImage(m) {
    await api.call('upload', {
      attemptId: S.a.id,
      id: m.id,
      eventId: m.eventId,
      kind: m.kind,
      at: m.at,
      data: await imageData(m.blob),
    });
    m.sent = true;
  }
  function packet() {
    const pending = S.events.filter((e) => S.sentEvents[e.id] !== JSON.stringify(e)).slice(0, 30);
    return {
      payload: {
        attemptId: S.a.id,
        seq: ++S.seq,
        answers: structuredClone(S.a.answers),
        events: structuredClone(pending),
      },
      pending,
    };
  }
  async function sync(withImages = true) {
    if (!S.a) return;
    if (S.job) return S.job;
    S.job = (async () => {
      const { payload } = packet();
      const result = await api.call('sync', payload);
      clockSet(result.serverNow);
      if (result.stale && S.active && result.status === 'running') {
        stop();
        view(
          '<div class="notice warning">Hay otra copia del examen con respuestas más recientes. Reanuda el intento para continuar.</div>' +
            btn('home', 'Volver a exámenes'),
        );
        nav();
        return result;
      }
      for (const e of payload.events) S.sentEvents[e.id] = JSON.stringify(e);
      if ($('sync-state'))
        $('sync-state').textContent = result.lateAnswersRejected
          ? 'Plazo vencido: solo cuentan las respuestas que llegaron a tiempo.'
          : JSON.stringify(payload.answers) === JSON.stringify(S.a.answers)
            ? (practice ? 'Guardado local · ' : 'Guardado · ') + time(result.lastSavedAt || result.serverNow)
            : 'Hay cambios pendientes de confirmar.';
      if (withImages) {
        const m = S.images.find((m) => !m.sent);
        if (m) await pushImage(m);
      }
      await keep();
      return result;
    })();
    try {
      return await S.job;
    } finally {
      S.job = null;
    }
  }
  function tick() {
    if (!S.active) return;
    const remaining = S.a.deadlineAt - now();
    if ($('clock')) $('clock').textContent = duration(remaining);
    if (remaining < 7000 && remaining > 0 && !S.preDeadline) {
      S.preDeadline = true;
      sync(false).catch(() => {});
    }
    if (remaining <= 0 && !S.finishing) finish(true).catch(fail);
  }
  async function finish(auto = false) {
    if (S.finishing) return;
    if (!auto) {
      const n = progress();
      if (
        !confirm(
          (n ? 'Quedan ' + n + ' preguntas sin responder. ' : '') +
            '¿Entregar el examen? No podrás cambiar tus respuestas.',
        )
      )
        return;
    }
    S.finishing = true;
    record(
      'submit',
      'Solicitud de entrega',
      'info',
      'La entrega se confirma únicamente con el comprobante del servidor.',
    );
    // Stop further interaction and camera immediately; captured data remain in the local queue.
    stop();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if ($('answer-area')) $('answer-area').disabled = true;
    await keep().catch(fail);
    try {
      if (S.job) await S.job.catch(() => {});
      const { payload } = packet();
      const result = await api.call('submit', payload);
      for (const e of payload.events) S.sentEvents[e.id] = JSON.stringify(e);
      S.a = { ...S.a, ...result };
      await keep().catch(fail);
      S.finishing = false;
      await receipt(result);
      try {
        await sendPending();
      } catch (e) {
        say('Entrega confirmada; quedan evidencias pendientes: ' + e.message);
      }
    } catch (e) {
      S.finishing = false;
      view(
        `<section class="card"><h1>Entrega sin confirmar</h1><div class="notice error">${esc(e.message)}</div><p>No cierres esta pestaña. La copia local está conservada; al reconectar el servidor aplicará el plazo original. Una copia local no equivale a una entrega recibida.</p>${btn('retry-submit', 'Reintentar entrega', '', '')}</section>`,
      );
      throw e;
    }
  }
  async function receipt(a) {
    nav();
    view(
      `<section class="card"><span class="tag ok">${practice ? 'Práctica local' : a.receipt ? 'Recepción confirmada' : 'Intento cerrado'}</span><h1>${esc(a.title)}</h1><p>Estado: ${esc(a.status === 'expired' ? 'Plazo vencido' : a.status === 'submitted' ? 'Entregado' : a.status)}</p><p>Comprobante: <b>${esc(a.receipt || 'No disponible')}</b></p>${a.status === 'expired' ? '<div class="notice warning">Solo se califican respuestas recibidas por el servidor antes del vencimiento.</div>' : ''}${a.score ? `<p>Puntaje: ${a.score.total}/${a.score.max} · ${a.score.pending} preguntas pendientes de revisión.</p>` : '<p>El docente aún no ha publicado la nota.</p>'}<p id="pending-state"></p>${a.receipt ? btn('proof', 'Descargar comprobante', a.id, '') : ''}${btn('send-pending', 'Enviar evidencias pendientes')}${btn('home', 'Volver a exámenes')}${btn('clear-local', 'Borrar copia local')}</section>`,
    );
    pendingState();
  }
  function pendingState() {
    const pending =
      S.images.some((m) => !m.sent) || S.events.some((e) => S.sentEvents[e.id] !== JSON.stringify(e));
    const send = document.querySelector('[data-cloud="send-pending"]');
    if (send) send.hidden = !pending;
    if ($('pending-state') && !pending) {
      $('pending-state').textContent = practice
        ? 'Guardado en este navegador.'
        : 'No quedan archivos por enviar.';
      return;
    }
    if ($('pending-state'))
      $('pending-state').textContent =
        `Imágenes pendientes en este equipo: ${S.images.filter((m) => !m.sent).length}. Se admiten hasta 10 minutos después del plazo. No cierres la página con imágenes pendientes.`;
  }
  async function sendPending() {
    if (!S.a || S.uploading) return;
    S.uploading = true;
    try {
      for (let i = 0; i < 85; i++) {
        const dirty = S.events.some((e) => S.sentEvents[e.id] !== JSON.stringify(e));
        if (!dirty) break;
        await sync(false);
      }
      for (const m of S.images.filter((m) => !m.sent)) {
        await pushImage(m);
        await keep();
        pendingState();
      }
      pendingState();
    } finally {
      S.uploading = false;
    }
  }
  async function recover(queueId) {
    const q = await local('readonly', (o) => o.get(queueId));
    if (!q || q.student !== S.user.email || q.apiUrl !== api.url)
      throw new Error('No hay copia para esta cuenta.');
    S.a = q.attempt;
    S.events = q.events || [];
    S.images = q.images || [];
    S.sentEvents = q.sentEvents || {};
    S.seq = q.seq || 0;
    const attempts = await api.call('attempts'),
      server = attempts.find((a) => a.id === queueId);
    if (server?.status === 'running') return prepare(q.attempt.examId);
    if (server) S.a = { ...S.a, ...server };
    return receipt(S.a);
  }

  function gradeRows(e, items) {
    const submitted = items.filter((a) => a.examId === e.id && !a.preview);
    return [...new Set([...e.students, ...submitted.map((a) => a.student)])].sort().map(
      (email) =>
        submitted.find((a) => a.student === email) || {
          student: email,
          title: e.title,
          examId: e.id,
          status: 'missing',
        },
    );
  }
  function exportGrades() {
    csv('notas', [
      [
        'Curso',
        'Examen',
        'Estudiante',
        'Estado',
        'Puntos',
        'Máximo',
        'Nota sobre 20',
        'Abiertas pendientes',
        'Entrega (Lima)',
        'Comprobante',
      ],
      ...S.rows.map((a) => [
        S.gradeExam?.course || '',
        a.title,
        a.student,
        statusLabel(a.status),
        a.score?.total ?? '',
        a.score?.max ?? '',
        a.score && !a.score.pending ? vigesimal(a.score) : '',
        a.score?.pending ?? '',
        a.submittedAt ? time(a.submittedAt) : '',
        a.receipt || '',
      ]),
    ]);
  }
  async function toggleGrades(examId) {
    const e = S.exams.find((x) => x.id === examId);
    if (
      !confirm(
        e.resultsReleased
          ? '¿Ocultar los resultados de este examen?'
          : '¿Publicar las notas completas y la devolución para cada estudiante? Las correcciones pendientes seguirán ocultas.',
      )
    )
      return;
    const saved = await api.call('saveExam', { exam: { ...e, resultsReleased: !e.resultsReleased } });
    S.exams = S.exams.map((x) => (x.id === examId ? saved : x));
    await attempts(examId);
    say(
      saved.resultsReleased ? 'Notas definitivas visibles para sus titulares.' : 'Las notas se han ocultado.',
    );
  }
  async function attempts(examId = '') {
    if (S.active) return;
    stop();
    nav('attempts');
    activeFilter = examId;
    const items = (await api.call('attempts')).sort((a, b) => b.startedAt - a.startedAt);
    S.items = items;
    const e = S.exams.find((x) => x.id === examId && manages(x));
    const rows = e ? gradeRows(e, items) : items.filter((x) => !examId || examId === x.examId);
    S.rows = rows;
    S.gradeExam = e;
    const real = rows.filter((a) => !a.preview),
      graded = real.filter((a) => a.score && !a.score.pending);
    view(`<div class="row between"><div><div class="eyebrow">${esc(e?.course || 'Evaluaciones')}</div><h1>${esc(e?.title || (teacher() ? 'Entregas y notas' : 'Mis resultados'))}</h1></div>
  <div class="row">${teacher() ? btn('grades-csv', 'Exportar notas CSV') : ''}${e ? btn('release', e.resultsReleased ? 'Ocultar notas' : 'Publicar notas', e.id, '') : ''}</div></div>
  ${
    teacher()
      ? metrics([
          [real.filter((a) => a.receipt).length, 'Entregas'],
          [real.filter((a) => a.status === 'running').length, 'En curso'],
          [real.filter((a) => a.score?.pending).length, 'Por corregir'],
          [
            graded.length ? fmt(graded.reduce((n, a) => n + vigesimal(a.score), 0) / graded.length) : '—',
            'Promedio sobre 20',
          ],
        ])
      : ''
  }
  ${e ? `<p class="notice">${e.resultsReleased ? 'Las notas completas y la devolución están visibles.' : 'Las notas están ocultas.'} Los ejercicios de prueba del docente se excluyen del registro de clase.</p>` : ''}
  <div class="toolbar searchbar"><input type="search" id="search" aria-label="Buscar entrega" placeholder="Buscar por examen o correo">
  ${
    teacher()
      ? `<select id="grade-course" aria-label="Examen"><option value="">Todos los exámenes</option>${S.exams
          .filter(manages)
          .map((x) => `<option value="${x.id}" ${x.id === examId ? 'selected' : ''}>${esc(x.title)}</option>`)
          .join('')}</select>`
      : ''
  }
  <select id="state" aria-label="Estado"><option value="">Todos los estados</option><option value="missing">Sin iniciar</option><option value="running">En curso</option><option value="submitted">Entregado</option><option value="expired">Tiempo agotado</option></select></div>
  ${rows
    .map(
      (
        a,
      ) => `<article class="card result-row" data-state="${esc(a.status)}" data-search="${esc((a.title + ' ' + a.student).toLowerCase())}">
    <div class="row between"><div><span class="tag ${a.receipt ? 'ok' : ''}">${statusLabel(a.status)}</span>${a.preview ? '<span class="tag attention">Prueba docente</span>' : ''}
    <h2>${esc(e ? a.student : a.title)}</h2>${teacher() && !e ? esc(a.student) : ''}</div>
    <div class="row">${a.score ? `<strong>${a.score.pending ? esc(a.score.pending) + ' por corregir' : vigesimal(a.score) + ' / 20'}</strong>` : ''}
    ${a.reviewState ? btn('review', 'Revisar', a.id, '') : a.status === 'running' ? btn('prepare', 'Reanudar examen', a.examId, '') : ''}</div></div>
    ${a.submittedAt ? `<p>${time(a.submittedAt)} · Lima</p>` : ''}
    ${a.score ? `<p>Puntaje ${a.score.total} / ${a.score.max}${a.score.pending ? ' (parcial)' : ''}</p>` : a.receipt ? '<p>Nota pendiente de publicación.</p>' : ''}
    ${a.reviewState ? `<small>${esc(a.reviewState)} · ${a.eventCount || 0} eventos · ${a.imageCount || 0} imágenes registradas</small>` : ''}
    ${a.feedback ? `<p class="answer"><b>Devolución del docente</b><br>${esc(a.feedback)}</p>` : ''}
    ${a.receipt ? `<div class="row between"><small>Comprobante · ${esc(a.receipt)}</small>${btn('proof', 'Descargar comprobante', a.id, 'link')}</div>` : ''}
  </article>`,
    )
    .join(
      '',
    )}<p id="filtered-empty" class="card empty" ${rows.length ? 'hidden' : ''}>No hay entregas para mostrar.</p>`);
    filterRows('search', 'state', '.result-row');
    if ($('grade-course')) $('grade-course').onchange = (evt) => attempts(evt.target.value).catch(fail);
  }
  function proof(a) {
    if (!a?.receipt) throw Error('No se encontró el comprobante.');
    download(
      'ExamIA-' + a.id + '-comprobante.txt',
      [
        practice ? 'ExamIA · Práctica local sin validez académica' : 'ExamIA UPCH · Comprobante de entrega',
        a.title,
        a.student,
        statusLabel(a.status),
        a.submittedAt ? time(a.submittedAt) + ' (Lima)' : '',
        a.receipt,
      ].join('\n'),
      'text/plain;charset=utf-8',
    );
  }
  async function maintenance() {
    if (practice || S.user.role !== 'administrador') return;
    stop();
    nav('maintenance');
    const report = await api.call('maintenanceStatus');
    const status = {
      never: 'Primera revisión pendiente',
      ok: 'Sin incidencias',
      warning: 'Requiere atención',
      error: 'Revisión incompleta',
    }[report.status];
    const result = report.lastRunAt
      ? `
      <p>Última ejecución el ${esc(time(report.lastRunAt))} (Lima) · ${Math.ceil(report.durationMs / 1000)} s</p>
      ${metrics([
        [report.tablesOk + ' / ' + report.tablesTotal, 'Tablas verificadas'],
        [report.quota ?? '—', 'Cuota de correo al revisar'],
        [report.expired, 'Intentos cerrados por plazo'],
        [report.trashed, 'Imágenes movidas a la papelera'],
      ])}
      <p>Quedan ${report.pendingAttempts ?? '—'} intentos vencidos por cerrar y ${report.pending ?? '—'} imágenes vencidas por retirar. Se registraron ${report.failed} fallos al retirar imágenes.</p>
    `
      : '<p>Los resultados aparecerán después de la primera ejecución.</p>';
    view(`<div class="row between"><div><p class="eyebrow">Administración</p><h1>Mantenimiento</h1></div>${btn('maintenance', 'Actualizar informe')}</div>
      <section class="card"><div class="row between"><h2>${esc(status)}</h2>
      <span class="tag ${report.triggerActive ? 'ok' : ''}">${report.triggerActive ? 'Programación activa' : 'Sin programación confirmada'}</span></div>
      ${result}
      ${report.issues.map((x) => '<p class="notice warning">' + esc(x) + '</p>').join('')}
      </section>
      <section class="card"><h2>Revisión diaria</h2>
      <p>Entre las 3 y las 4 a. m. de Lima se revisan las tablas y la cuota de correo, se cierran intentos vencidos con las respuestas guardadas y se mueven a la papelera las imágenes de más de siete días.</p>
      <p>Se conservan las notas, entregas y huellas que impiden repetir los códigos. Si hay pendientes, la siguiente ejecución vuelve a revisarlos.</p>
      <a href="https://github.com/ulewis/ExamIA/blob/main/docs/MANTENIMIENTO.md" target="_blank" rel="noopener noreferrer">Consultar el plan de mantenimiento</a></section>`);
  }
  async function users() {
    stop();
    nav('users');
    const items = await api.call('users');
    view(`<div class="eyebrow">Administración</div><h1>Usuarios y permisos</h1>
  <section class="card"><h2>Autorizar o actualizar una cuenta</h2>
  <div class="grid"><label>Correo UPCH<input id="user-email" type="email" placeholder="usuario@upch.pe" autocomplete="off"></label>
  <label>Rol<select id="user-role"><option value="estudiante">Estudiante</option><option value="docente">Docente</option><option value="administrador">Administrador</option></select></label></div>
  <div class="row between"><label><input id="user-active" type="checkbox" checked>Cuenta habilitada</label>${btn('set-user', 'Guardar permiso', '', '')}</div>
  <small>Las cuentas nuevas ingresan como estudiante. Los cambios de permisos cierran las sesiones anteriores.</small></section>
  <div class="toolbar searchbar"><input id="search" type="search" aria-label="Buscar usuario" placeholder="Buscar por correo o rol"></div>
  <div class="table-wrap"><table><thead><tr><th>Correo</th><th>Rol</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${items.map((u, i) => `<tr data-search="${esc(u.email + ' ' + u.role)}"><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${u.active ? 'Habilitada' : 'Deshabilitada'}</td><td>${btn('select-user', 'Editar', String(i), 'secondary small')}</td></tr>`).join('')}</tbody></table></div><p id="filtered-empty" hidden>Sin coincidencias.</p>`);
    S.accounts = items;
    filterRows('search', null, 'tr[data-search]');
  }
  async function updateUser() {
    const email = $('user-email').value.trim().toLowerCase(),
      role = $('user-role').value,
      active = $('user-active').checked;
    if (parseRoster(email).emails[0] !== email) throw Error('Escribe una dirección @upch.pe válida.');
    if (!confirm(`¿${active ? 'Habilitar' : 'Deshabilitar'} a ${email} con el rol de ${role}?`)) return;
    await api.call('setUser', { email, role, active });
    await users();
    say('Permisos guardados.');
  }
  function progress() {
    const buttons = document.querySelectorAll('[data-jump]');
    let count = 0;
    for (const b of buttons) {
      const val = S.a.answers[b.dataset.jump],
        done = val != null && String(val).trim() !== '';
      b.classList.toggle('answered', done);
      b.setAttribute('aria-label', `Pregunta ${b.textContent} · ${done ? 'respondida' : 'sin responder'}`);
      if (done) count++;
    }
    if ($('progress')) {
      $('progress').value = count;
      $('count').textContent = `${count} de ${buttons.length} respondidas`;
    }
    return buttons.length - count;
  }
  document.addEventListener('input', (evt) => {
    const t = evt.target;
    if (t.dataset.answer && S.active) {
      const key = t.dataset.answer,
        last = S.a.answers[key];
      S.a.answers[key] = t.type === 'radio' ? Number(t.value) : t.value;
      if (JSON.stringify(S.a.answers).length > 28000) {
        if (last === undefined) delete S.a.answers[key];
        else S.a.answers[key] = last;
        if (t.type === 'radio') {
          t.checked = false;
          const other = document.querySelector('input[data-answer="' + key + '"][value="' + last + '"]');
          if (other) other.checked = true;
        } else t.value = last ?? '';
        return say('Llegaste al límite de texto del examen. Reduce una respuesta antes de continuar.');
      }
      if ($('sync-state')) $('sync-state').textContent = 'Cambios pendientes de guardar…';
      progress();
      saveLocal();
    }
  });

  async function review(attemptId) {
    S.review = await api.call('review', { attemptId });
    const a = S.review;
    view(`<div class="row between"><h1>Revisión del intento</h1>${btn('attempts', 'Volver', activeFilter)}</div><section class="card"><h2>${esc(a.title)}</h2><p>${esc(a.student)} · ${time(a.startedAt)}</p><p>Estado: ${statusLabel(a.status)} · Comprobante: ${esc(a.receipt || 'Pendiente')}</p><div class="metrics"><div class="metric"><b>${a.events.length}</b><span>Eventos recibidos</span></div><div class="metric"><b>${a.media.length}</b><span>Imágenes disponibles</span></div><div class="metric"><b>${a.score?.total ?? '—'}</b><span>Puntos</span></div><div class="metric"><b>${a.score?.pending ?? '—'}</b><span>Abiertas pendientes</span></div></div><div class="notice">Las horas de los eventos son reportadas por el dispositivo; «recibido» es la hora del servidor. Las imágenes y los eventos no demuestran por sí solos fraude.</div><div class="toolbar">${btn('export-html', 'Informe HTML con fotos')}${btn('export-csv', 'Incidencias CSV')}${btn('export-json', 'Informe JSON (sin fotos)')}</div></section>
  <h2>Respuestas y calificación</h2>${a.exam.questions.map((q, i) => `<section class="card"><h3>${i + 1}. ${esc(q.text)}</h3><div class="answer">${esc(q.type === 'text' ? (a.answers[q.id] ?? 'Sin respuesta') : (q.options[a.answers[q.id]] ?? 'Sin respuesta'))}</div>${q.type === 'text' ? `<label>Puntos (0–${q.points})<input type="number" min="0" max="${q.points}" step="0.1" data-mark="${q.id}" value="${a.manual?.[q.id] ?? ''}"></label>` : `<p>Respuesta correcta: ${esc(q.options[q.correct])} · ${a.answers[q.id] === q.correct ? q.points : 0}/${q.points}</p>`}</section>`).join('')}
  <section class="card"><label>Estado de revisión<select id="review-state">${['Pendiente', 'Justificada', 'Requiere revisión'].map((x) => `<option ${a.review?.state === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label>Devolución al estudiante<textarea id="feedback" maxlength="4000">${esc(a.feedback || '')}</textarea></label><label>Observaciones privadas del docente<textarea maxlength="4000" id="review-note">${esc(a.review?.note || '')}</textarea></label>${a.status === 'running' ? '<p>El estudiante todavía no ha entregado.</p>' : btn('grade', 'Guardar revisión', '', '')}</section><div class="row between"><h2>Historial de incidencias</h2><select id="event-filter" style="width:auto"><option value="all">Todos</option><option value="attention">Por revisar</option><option value="clipboard">Copiar / pegar</option><option value="images">Con imágenes</option><option value="ai">IA</option></select></div>
  <div class="timeline">${a.events
    .map(
      (e) =>
        `<article class="event ${e.level === 'attention' ? 'attention' : ''}" data-event="${e.id}" data-type="${esc(e.type)}" data-level="${e.level}"><b>${esc(e.label)}</b><p><time>${time(e.at)} · Recibido: ${time(e.receivedAt)}</time>${e.question ? ' · Pregunta ' + e.question : ''}</p><p>${esc(e.detail)}${e.characters !== undefined ? ' · ' + e.characters + ' caracteres' : ''}${e.durationMs !== undefined ? ' · Duración ' + duration(e.durationMs) : ''}</p><div class="thumbs">${a.media
          .filter((m) => m.eventId === e.id)
          .map((m) =>
            btn(
              'image',
              (m.kind === 'camera' ? 'Cámara' : 'Pantalla') + ' · ' + time(m.at),
              m.id,
              'secondary small',
            ),
          )
          .join('')}</div></article>`,
    )
    .join('')}</div>`);
  }
  async function grade() {
    const manual = {};
    for (const input of document.querySelectorAll('[data-mark]')) {
      if (!input.reportValidity()) return;
      if (input.value.trim()) manual[input.dataset.mark] = Number(input.value);
    }
    await api.call('grade', {
      attemptId: S.review.id,
      manual,
      feedback: $('feedback').value,
      state: $('review-state').value,
      note: $('review-note').value,
    });
    say('Calificación y revisión guardadas.');
    await review(S.review.id);
  }
  async function showImage(imageId) {
    const m = await api.call('image', { attemptId: S.review.id, id: imageId });
    const bytes = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    S.urls.push(url);
    $('large-image').src = url;
    $('image-download').href = url;
    $('image-download').download = 'ExamIA-' + imageId + '.jpg';
    $('image-title').textContent = m.kind === 'camera' ? 'Evidencia de cámara' : 'Monitor autorizado';
    $('image-dialog').showModal();
  }
  function download(name, body, type) {
    const url = URL.createObjectURL(new Blob([body], { type })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function exportHTML() {
    const a = structuredClone(S.review),
      photos = new Map();
    let missing = 0;
    for (const m of a.media) {
      try {
        const image = await api.call('image', { attemptId: a.id, id: m.id });
        photos.set(m.id, 'data:image/jpeg;base64,' + image.data);
      } catch {
        missing++;
      }
    }
    const blocks = a.events
      .map(
        (e) =>
          `<article><h3>${esc(e.label)}</h3><p>${esc(time(e.at))} · Recibido: ${esc(time(e.receivedAt))}</p><p>${esc(e.detail)}</p>${a.media
            .filter((m) => m.eventId === e.id)
            .map((m) =>
              photos.has(m.id)
                ? `<figure><img src="${photos.get(m.id)}" alt="${esc(m.kind)}"><figcaption>${esc(m.kind)} · ${esc(time(m.at))}</figcaption></figure>`
                : '<p>Imagen no disponible.</p>',
            )
            .join('')}</article>`,
      )
      .join('');
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>ExamIA · Informe</title><style>body{font:16px/1.6 system-ui;max-width:1050px;margin:30px auto;padding:20px}article,section{border:1px solid #ccd5df;padding:20px;margin:18px 0;break-inside:avoid}figure{display:inline-block;max-width:43%;vertical-align:top}img{width:100%}pre{white-space:pre-wrap}</style><h1>ExamIA · Informe de evaluación</h1><p>${esc(a.title)} · ${esc(a.student)}</p><p>Comprobante: ${esc(a.receipt || 'Sin entrega')} · Estado: ${esc(a.status)}</p><p>Datos confidenciales: no publicar. Las señales no prueban fraude. Los eventos son reportados por el dispositivo; la hora de recepción y la calificación provienen del servidor. ${missing} imagen(es) no disponibles.</p><h2>Respuestas</h2>${a.exam.questions.map((q, i) => `<section><b>${i + 1}. ${esc(q.text)}</b><pre>${esc(q.type === 'text' ? (a.answers[q.id] ?? 'Sin respuesta') : (q.options[a.answers[q.id]] ?? 'Sin respuesta'))}</pre></section>`).join('')}<h2>Revisión</h2><p>${esc(a.review?.state)} · ${esc(a.review?.note)}</p><p>Devolución: ${esc(a.feedback)}</p><p>Puntos: ${a.score?.total ?? '—'}/${a.score?.max ?? '—'}</p><h2>Historial e imágenes</h2>${blocks}</html>`;
    download('ExamIA-' + a.id + '-informe.html', html, 'text/html;charset=utf-8');
  }
  function exportReview(format) {
    const a = S.review;
    if (format === 'json')
      return download('ExamIA-' + a.id + '.json', JSON.stringify(a, null, 2), 'application/json');
    const cell = (v) =>
      '"' +
      String(v ?? '')
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const rows = [
      ['Evento', 'Hora dispositivo', 'Recibido servidor', 'Pregunta', 'Duración ms', 'Caracteres', 'Detalle'],
      ...a.events.map((e) => [
        e.label,
        time(e.at),
        time(e.receivedAt),
        e.question,
        e.durationMs,
        e.characters,
        e.detail,
      ]),
    ];
    download(
      'ExamIA-' + a.id + '.csv',
      '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'),
      'text/csv;charset=utf-8',
    );
  }

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'consent') {
      if (!t.checked) {
        stop(false);
        mediaAt('prep-media');
      }
      gate();
    }
    if (t.id === 'event-filter')
      for (const el of document.querySelectorAll('[data-event]')) {
        const type = el.dataset.type,
          v = t.value;
        el.hidden = !(
          v === 'all' ||
          (v === 'attention' && el.dataset.level === 'attention') ||
          (v === 'clipboard' && ['copy', 'cut', 'paste', 'drop'].includes(type)) ||
          (v === 'images' && !!el.querySelector('[data-cloud="image"]')) ||
          (v === 'ai' && ['ai_started', 'ai_error', 'no_face', 'multiple_faces'].includes(type))
        );
      }
  });
  document.addEventListener('click', async (event) => {
    if (event.target.closest('[data-act="close-image"]')) return $('image-dialog').close();
    const jump = event.target.closest('[data-jump]');
    if (jump && S.active && oneScreen())
      return $('question-' + jump.dataset.jump).scrollIntoView({ behavior: 'smooth' });
    const b = event.target.closest('[data-cloud]');
    if (!b || b.disabled) return;
    const action = b.dataset.cloud,
      value = b.dataset.id;
    if (action === 'pause-mail') {
      S.pause = true;
      b.textContent = 'Pausando…';
      return;
    }
    if (['privacy', 'help'].includes(action)) return help(action === 'privacy');
    if (S.mailing) return say('Espera el final del lote o pausa los envíos.');
    if (S.uploading || S.finishing) return say('Guardando la entrega. Mantén abierta la página.');
    if (S.active && !['camera', 'screen', 'sync', 'finish', 'displays'].includes(action)) return;
    if (S.busy && !['camera', 'screen', 'displays'].includes(action)) return;
    const exclusive = !['camera', 'screen', 'displays'].includes(action);
    if (exclusive) S.busy = true;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    try {
      if (action === 'demo' && practice) await enter(await api.signIn(value));
      else if (action === 'reset' && practice) {
        if (!confirm('¿Eliminar los exámenes, borradores y entregas de práctica de este navegador?')) return;
        await api.resetDemo();
        window.clearExamDemoDrafts?.();
        for (const q of await local('readonly', (o) => o.getAll()))
          if (q.apiUrl === api.url) await local('readwrite', (o) => o.delete(q.id));
        login();
        say('Práctica reiniciada.');
      } else if (action === 'home') await home();
      else if (action === 'logout') await leave();
      else if (['new', 'edit', 'duplicate'].includes(action)) {
        stop();
        editor(value, action === 'duplicate');
      } else if (action === 'invitations') await invitations(value);
      else if (action === 'batch' || action === 'invite-one') await sendInvites(value);
      else if (action === 'invite-report') inviteReport();
      else if (action === 'prepare') await prepare(value);
      else if (action === 'camera' || action === 'screen') await enableMedia(action);
      else if (action === 'displays') await verifyDisplays();
      else if (action === 'begin') await begin();
      else if (action === 'sync') await sync();
      else if (action === 'finish' || action === 'retry-submit') await finish(action === 'retry-submit');
      else if (action === 'attempts' || action === 'grades') await attempts(value);
      else if (action === 'release') await toggleGrades(value);
      else if (action === 'grades-csv') exportGrades();
      else if (action === 'proof') proof(value === S.a?.id ? S.a : S.rows.find((a) => a.id === value));
      else if (action === 'review') await review(value);
      else if (action === 'grade') await grade();
      else if (action === 'image') await showImage(value);
      else if (action === 'export-csv' || action === 'export-json') exportReview(action.slice(7));
      else if (action === 'export-html') await exportHTML();
      else if (action === 'recover') await recover(value);
      else if (action === 'send-pending') await sendPending();
      else if (action === 'clear-local') {
        if (S.images.some((m) => !m.sent) || S.events.some((e) => S.sentEvents[e.id] !== JSON.stringify(e)))
          throw Error('Hay evidencias o eventos pendientes. Envíalos antes de borrar.');
        if (confirm('¿Borrar la copia de recuperación de este equipo? La entrega se conserva.')) {
          await local('readwrite', (o) => o.delete(S.a.id));
          await home();
        }
      } else if (action === 'maintenance') await maintenance();
      else if (action === 'users') await users();
      else if (action === 'select-user') {
        const u = S.accounts[Number(value)];
        $('user-email').value = u.email;
        $('user-role').value = u.role;
        $('user-active').checked = u.active;
        $('user-email').focus();
      } else if (action === 'set-user') await updateUser();
    } catch (e) {
      if (/^AUTH:/.test(e.message) && !S.active) {
        api.forget();
        login(e.message);
      } else fail(e);
    } finally {
      if (exclusive) S.busy = false;
      b.disabled = false;
      b.removeAttribute('aria-busy');
      gate();
    }
  });
  init();
})();
