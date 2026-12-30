/* ExamIA · Editor compartido de evaluaciones */
(() => {
  'use strict';
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  const newId = () => crypto.randomUUID();
  const types = { choice: 'Opción múltiple', boolean: 'Verdadero o falso', text: 'Desarrollo' };
  window.clearExamDemoDrafts = () => {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('examia-editor-v1:local:')) localStorage.removeItem(key);
    }
  };
  const pts = (n) => Number(n).toLocaleString('es-PE', { maximumFractionDigits: 1 });
  const sum = (qs) => pts(qs.reduce((n, q) => n + (Number(q.points) || 0), 0));
  const lima = (t) => (Number.isFinite(t) ? new Date(t - 18000000).toISOString().slice(0, 16) : '');
  const timestamp = (x) => (x ? Date.parse(x + '-05:00') : null);
  const checked = (x) => (x ? 'checked' : '');
  const button = (action, label, cls = 'secondary small', attrs = '') =>
    `<button type="button" class="${cls}" data-ed-action="${action}" ${attrs}>${label}</button>`;
  const steps = [
    ['general', 'Datos', 'Datos'],
    ['questions', 'Preguntas', 'Preguntas'],
    ['students', 'Estudiantes', 'Lista'],
    ['supervision', 'Supervisión', 'Control'],
    ['summary', 'Resumen', 'Resumen'],
  ];
  const glyphs = {
    general: 'M5 2h10l4 4v16H5zM14 2v6h5M9 12h6M9 16h4',
    questions: 'M9 5h12M9 12h12M9 19h12M2 5l1 1 2-2M2 12l1 1 2-2M2 19l1 1 2-2',
    students:
      'M3 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M9.5 10a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7M16 3a3.5 3.5 0 0 1 0 7M18 13a5 5 0 0 1 3.5 5v2',
    supervision: 'M12 2 3 5v6q0 7 9 11 9-4 9-11V5zM8 12l3 3 5-6',
    summary: 'M4 21V11h4v10zm6 0V3h4v18zm6 0V7h4v14z',
    eye: 'M1.5 12q10.5-16 21 0-10.5 16-21 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    lock: 'M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
    save: 'M4 3h13l4 4v14H3V3ZM8 3v6h8V3M7 21v-8h10v8',

    up: 'M5 12l7-7 7 7M12 5v14',
    down: 'M5 12l7 7 7-7M12 19V5',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    trash: 'M4 6h16M10 10v6m4-6v6M6 6l1 14h10l1-14M9 6V3h6v3',
    cross: 'M6 6l12 12M6 18L18 6',
    plus: 'M5 12h14M12 5v14',
    download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    upload: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  };
  const icon = (name) =>
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[name]}"/></svg>`;
  const tool = (action, name, label, attrs = '') =>
    button(action, icon(name), 'secondary ed-icon', `title="${label}" aria-label="${label}" ${attrs}`);
  const title = (n, label) => `<h2><span class="ed-num">${n}</span>${label}</h2>`;
  const options = (type, current) =>
    Object.entries(type)
      .map(([v, label]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${label}</option>`)
      .join('');
  const fresh = (type = 'choice') => ({
    id: newId(),
    type,
    text: '',
    points: 1,
    options: type === 'text' ? [] : type === 'boolean' ? ['Verdadero', 'Falso'] : ['', '', '', ''],
    correct: null,
  });
  function validateQuestion(q, i) {
    const err = (text, selector) => {
      const ex = new Error(`Pregunta ${i + 1}. ${text}`);
      ex.selector = `[data-ed-question="${i}"] ${selector}`;
      throw ex;
    };
    if (!q || typeof q.type !== 'string' || !Object.hasOwn(types, q.type))
      err('Selecciona un tipo válido.', '[data-ed-item="type"]');
    if (typeof q.text !== 'string' || !q.text.trim() || q.text.length > 3000)
      err('Escribe un enunciado de hasta 3000 caracteres.', '[data-ed-item="text"]');
    if (!Number.isInteger(q.points * 10) || q.points < 0.1 || q.points > 100)
      err('Usa de 0,1 a 100 puntos con un decimal como máximo.', '[data-ed-item="points"]');
    if (q.type === 'text') return;
    if (
      !Array.isArray(q.options) ||
      q.options.length < 2 ||
      q.options.length > (q.type === 'boolean' ? 2 : 8)
    )
      err('Revisa la cantidad de alternativas.', '[data-ed-item="type"]');
    const seen = new Set();
    for (const [k, v] of q.options.entries()) {
      if (typeof v !== 'string' || !v.trim() || v.length > 1000)
        err(`Completa la alternativa ${k + 1} o elimínala.`, `[data-ed-option="${k}"]`);
      if (seen.has(v.trim().toLowerCase())) err('No repitas alternativas.', `[data-ed-option="${k}"]`);
      seen.add(v.trim().toLowerCase());
    }
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length)
      err('Marca la respuesta correcta.', '[data-ed-key="0"]');
  }
  function cleanQuestion(q) {
    const result = { id: q.id, type: q.type, text: q.text.trim(), points: q.points, options: [] };
    if (q.type !== 'text') {
      result.options = q.options.map((s) => s.trim());
      result.correct = q.correct;
    }
    return result;
  }
  function parseBank(s) {
    let parsed;
    try {
      parsed = JSON.parse(s.replace(/^\uFEFF/, ''));
    } catch {
      throw Error('El archivo no es un JSON válido. Revisa la plantilla.');
    }
    const items = Array.isArray(parsed) ? parsed : parsed?.questions;
    if (!Array.isArray(items) || !items.length || items.length > 50)
      throw Error('Selecciona un banco JSON con 1 a 50 preguntas.');
    return items.map((q, i) => {
      if (typeof q?.type !== 'string' || typeof q?.points !== 'number')
        throw Error(`Pregunta ${i + 1}. Revisa el tipo y los puntos del banco.`);
      try {
        validateQuestion(q, i);
      } catch (err) {
        throw Error('Banco JSON · ' + err.message);
      }
      return cleanQuestion({ ...q, id: newId() });
    });
  }
  function downloadBank(items, name) {
    const questions = items.map(({ id, ...q }) => q);
    const a = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ questions }, null, 2)], { type: 'application/json' }),
    );
    a.href = url;
    a.download = name + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function questionHTML(q, i, all) {
    const n = i + 1;
    return `<article class="ed-question" data-ed-question="${i}" aria-label="Pregunta ${n}">
      <div class="ed-flex"><strong>Pregunta ${n}</strong><div class="ed-actions">
        ${tool('up', 'up', 'Subir pregunta ' + n, i === 0 ? 'disabled' : '')}
        ${tool('down', 'down', 'Bajar pregunta ' + n, n === all.length ? 'disabled' : '')}
        ${tool('duplicate', 'copy', 'Duplicar pregunta ' + n, all.length >= 50 ? 'disabled' : '')}
        ${tool('remove', 'trash', 'Eliminar pregunta ' + n)}
      </div></div>
      <label>Enunciado<textarea data-ed-item="text" maxlength="3000" rows="2" placeholder="Escribe la pregunta…">${esc(q.text)}</textarea></label>
      <div class="ed-two ed-uneven"><label>Tipo de pregunta<select data-ed-item="type">${options(types, q.type)}</select></label>
      <label>Puntos<input data-ed-item="points" type="number" inputmode="decimal" min="0.1" max="100" step="0.1" value="${esc(q.points)}"></label></div>
      ${
        q.type === 'text'
          ? '<p class="ed-help">El estudiante escribirá su respuesta y el docente asignará el puntaje.</p>'
          : `<fieldset class="ed-options"><legend>Marca la respuesta correcta</legend>
        ${q.options
          .map(
            (o, k) => `<div class="ed-option">
          <input type="radio" id="ed-key-${i}-${k}" aria-label="Marcar alternativa ${k + 1} como correcta" name="ed-answer-${i}" data-ed-key="${k}" ${checked(q.correct === k)}>
          <label for="ed-key-${i}-${k}">${String.fromCharCode(65 + k)}</label>
          ${
            q.type === 'boolean'
              ? `<label for="ed-key-${i}-${k}">${esc(o)}</label>`
              : `<textarea rows="1" aria-label="Alternativa ${k + 1}" placeholder="Alternativa ${k + 1}" maxlength="1000" data-ed-option="${k}">${esc(o)}</textarea>
          ${tool('remove-option', 'cross', 'Quitar alternativa ' + (k + 1), `data-ed-pos="${k}" ${q.options.length <= 2 ? 'disabled' : ''}`)}`
          }
        </div>`,
          )
          .join('')}
        ${q.type === 'choice' && q.options.length < 8 ? button('add-option', icon('plus') + 'Añadir alternativa', 'secondary small ed-inline') : ''}
        </fieldset>`
      }
    </article>`;
  }
  function previewHTML(e) {
    return `<div class="ed-flex"><strong>Vista del estudiante</strong>${button('close', 'Cerrar')}</div>
      <p class="ed-help">Puedes probar la presentación sin iniciar un intento. Tus respuestas aquí no se guardan.</p>
      <h2>${esc(e.title || 'Examen sin título')}</h2>
      <p>${e.course ? esc(e.course) + ' · ' : ''}${esc(e.minutes)} min · ${sum(e.questions)} puntos</p>
      <p class="ed-wrap">${esc(e.instructions)}</p>
      ${
        e.questions
          .map(
            (
              q,
              i,
            ) => `<section class="ed-preview-item"><small>Pregunta ${i + 1} · ${pts(q.points)} puntos</small>
        <h3 class="ed-wrap">${esc(q.text || 'Sin enunciado')}</h3>
        ${
          q.type === 'text'
            ? `<textarea aria-label="Respuesta ${i + 1}" placeholder="Escribe tu respuesta"></textarea>`
            : q.options
                .map(
                  (s, k) =>
                    `<label class="option"><input type="radio" name="ed-preview-${i}">${esc(s || 'Alternativa ' + (k + 1))}</label>`,
                )
                .join('')
        }
      </section>`,
          )
          .join('') || '<p>Añade preguntas para previsualizar el examen.</p>'
      }`;
  }

  window.openExamEditor = ({ exam, local, userEmail, view, save, cancel, notify }) => {
    const initial = structuredClone(exam);
    const owner = (userEmail || '').trim().toLowerCase();
    const key = [
      'examia-editor-v1',
      local ? 'local' : window.EXAMIA_CONFIG?.apiUrl || 'online',
      owner,
      initial.revision ? initial.id : 'nuevo',
    ].join(':');
    let e = structuredClone(exam),
      dirty = false,
      busy = false,
      draftTimer,
      raw = (e.students || []).join('\n');
    const getStore = () => (local ? localStorage : sessionStorage);
    const removeCopy = () => {
      try {
        getStore().removeItem(key);
      } catch {}
    };
    const controller = new AbortController();
    const signal = controller.signal;
    view('<div id="exam-editor" class="ed-root"></div>');
    const root = document.getElementById('exam-editor');
    const find = (s) => root.querySelector(s);
    const focus = (selector) => {
      const target = find(selector);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    };
    function error(err) {
      const msg = err.message || String(err);
      const node = find('#ed-error');
      node.textContent = msg;
      node.hidden = false;
      if (err.selector) {
        find(err.selector)?.setAttribute('aria-invalid', 'true');
        focus(err.selector);
      } else focus('#ed-error');
      notify(msg);
    }
    function mark() {
      dirty = true;
      find('#ed-error').hidden = true;
      find('#ed-copy').textContent = 'Cambios sin guardar';
      clearTimeout(draftTimer);
      draftTimer = setTimeout(persist, 450);
      refresh();
    }
    function persist() {
      clearTimeout(draftTimer);
      if (!dirty || !owner) return;
      try {
        getStore().setItem(key, JSON.stringify({ at: Date.now(), raw, exam: e }));
        find('#ed-copy').textContent = local ? 'Copia en este navegador' : 'Borrador en esta pestaña';
      } catch {
        find('#ed-copy').textContent = 'Cambios sin guardar';
      }
    }
    let previous;
    try {
      previous = owner && JSON.parse(getStore().getItem(key));
      if (
        previous &&
        (previous.at < Date.now() - 7 * 86400000 || previous.exam.revision !== initial.revision)
      ) {
        removeCopy();
        previous = null;
      }
    } catch {
      previous = null;
    }
    if (previous) {
      const when = new Date(previous.at).toLocaleString('es-PE', { timeZone: 'America/Lima' });
      if (
        confirm(
          `Hay una copia sin guardar del ${when} (Lima). ¿Recuperarla? Si cancelas, se abrirá la versión original.`,
        )
      ) {
        e = previous.exam;
        raw = previous.raw;
        dirty = true;
      }
    }
    let parsed, lastRaw;
    function refreshRoster() {
      if (lastRaw === raw) return;
      parsed = window.parseRoster(raw);
      lastRaw = raw;
      const { emails, invalid, duplicates } = parsed;
      const count = find('#ed-roster-count');
      find('#ed-people').textContent = emails.length;
      count.textContent = `${emails.length} de 300 únicos · ${duplicates.length} repetidos · ${invalid.length} inválidos`;
      count.classList.toggle('ed-invalid', !!invalid.length || emails.length > 300);
      const group = (name, values, warning = false) =>
        values.length
          ? `<details class="ed-group ${warning ? 'ed-invalid' : ''}" ${warning ? 'open' : ''}>
          <summary>${name} (${values.length})</summary>
          <div>${values
            .slice(0, 300)
            .map((t) => `<span>${esc(t)}</span>`)
            .join('')}</div>
          ${values.length > 300 ? '<small>Mostrando los primeros 300.</small>' : ''}</details>`
          : '';
      find('#ed-addresses').innerHTML =
        group('Corrige los datos inválidos o externos', invalid, true) +
        group('Repetidos que se omitirán', duplicates) +
        group('Ver estudiantes autorizados', emails);
    }
    function refresh() {
      refreshRoster();
      find('#ed-count').textContent = e.questions.length;
      find('#ed-points').textContent = sum(e.questions);
      find('#ed-min').textContent = e.minutes || '–';
      find('[data-ed-action="save"] span').textContent =
        e.published && !initial.published ? 'Guardar y publicar' : 'Guardar examen';
      find('[data-ed-action="add"]').disabled = e.questions.length >= 50;
      const images = find('[data-ed-setting="images"]');
      images.disabled = !e.settings.camera;
      images.checked = e.settings.camera && e.settings.images;
      find('#ed-every').hidden = !(images.checked || e.settings.screen);
      find('#ed-ai').hidden = !e.settings.camera;
      find('#ed-status').textContent = e.published
        ? initial.published
          ? 'Publicado'
          : 'Por publicar'
        : 'Borrador';
      find('#ed-share').textContent = e.published
        ? 'Al guardar, podrás enviar los enlaces en Invitaciones.'
        : 'Solo visible para el equipo docente.';
    }
    function layout() {
      lastRaw = undefined;
      const toggle = (field, label, help = '') =>
        `<label class="ed-check"><input data-ed-setting="${field}" type="checkbox" ${checked(e.settings[field])}><span>${label}${help ? `<small>${help}</small>` : ''}</span></label>`;
      root.innerHTML = `<div class="ed-flex ed-heading"><h1>${initial.revision ? 'Editar examen' : 'Nuevo examen'}</h1>
        <div class="ed-actions">${button('cancel', 'Cancelar', 'secondary')}${button('preview', icon('eye') + 'Vista previa', 'secondary')}</div></div>
        <div id="ed-error" class="notice error" role="alert" tabindex="-1" hidden></div>
        <div class="ed-path" role="group" aria-label="Secciones del examen">
          ${steps.map(([id, name, short]) => button('jump', icon(id) + '<span>' + name + '</span><span aria-hidden="true">' + short + '</span>', 'secondary', `data-ed-to="${id}" aria-label="${name}"`)).join('')}
        </div>
        <div class="ed-layout">
        <div class="ed-stack">
          <section class="ed-card" id="ed-general">
            ${title('01', 'Datos del examen')}
            <label>Título del examen<input maxlength="200" data-ed-field="title" value="${esc(e.title)}" placeholder="Ej. Evaluación parcial"></label>
            <div class="ed-two ed-uneven"><label>Curso<input maxlength="200" data-ed-field="course" value="${esc(e.course)}" placeholder="Ej. Proyecto Integrador"></label>
              <label>Duración (min)<input type="number" min="1" max="360" inputmode="numeric" data-ed-field="minutes" value="${esc(e.minutes)}"></label></div>
            <label>Instrucciones <small class="ed-optional">Opcional</small><textarea rows="2" maxlength="3000" data-ed-field="instructions" placeholder="Explica el formato y los materiales permitidos.">${esc(e.instructions)}</textarea></label>
            <div class="ed-two">
              <label>Apertura<input type="datetime-local" min="1970-01-01T00:00" max="9999-12-31T23:59" data-ed-field="opensAt" value="${esc(lima(e.opensAt))}"></label>
              <label>Cierre<input type="datetime-local" min="1970-01-01T00:00" max="9999-12-31T23:59" data-ed-field="closesAt" value="${esc(lima(e.closesAt))}"></label>
            </div>
            <p class="ed-help">Fechas opcionales en hora de Lima. El examen termina al cierre, aunque queden minutos.</p>
          </section>
          <section class="ed-card" id="ed-questions">
            <div class="ed-flex">${title('02', 'Preguntas')}
              <div class="ed-actions">${button('import-bank', icon('upload') + 'Importar JSON')}${button('export-bank', icon('download') + 'Exportar JSON')}</div></div>
            <input type="file" hidden id="ed-json" accept="application/json,.json">
            <p class="ed-help">El banco incluye las claves. Guarda el archivo en privado. ${button('template', 'Descargar plantilla', 'secondary small ed-inline')}</p>
            <div class="ed-quick" hidden>
              <select id="ed-jump" aria-label="Ir a una pregunta"></select>
            </div>
            <div id="ed-items"></div>
            ${button('add', icon('plus') + 'Añadir pregunta', 'secondary ed-add')}
          </section>
          <section class="ed-card" id="ed-students">
            <div class="ed-flex">${title('03', 'Estudiantes')}${button('import-roster', icon('upload') + 'Importar CSV o TSV')}</div>
            <input type="file" hidden id="ed-csv" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain">
            <label>Correos autorizados<textarea id="roster" rows="4" autocapitalize="none" autocorrect="off" placeholder="Pega aquí tu lista de correos @upch.pe" spellcheck="false">${esc(raw)}</textarea></label>
            <div class="ed-flex"><small id="ed-roster-count" role="status"></small>${local ? button('sample', 'Agregar alumno@upch.pe', 'secondary small ed-inline') : ''}</div>
            <div id="ed-addresses"></div>
            <p class="ed-help">Puedes pegar desde Gmail o Excel y combinar distintos separadores. Cada estudiante tendrá un intento. El envío se confirma en Invitaciones.</p>
          </section>
          <section class="ed-card" id="ed-supervision">
            ${title('04', 'Supervisión')}
            <div class="ed-fixed">${icon('lock')}<span>Siempre activo · Computadora con una sola pantalla</span></div>
            ${toggle('camera', 'Exigir cámara')}
            <p class="ed-help" id="ed-ai">Al exigir cámara, la IA del dispositivo detectará ausencias o varios rostros. No reconoce identidades ni aplica sanciones.</p>
            ${toggle('images', 'Guardar fotografías de cámara')}
            ${toggle('screen', 'Pedir compartir el monitor completo y guardar capturas')}
            <label id="ed-every">Intervalo de captura (segundos)<input data-ed-setting="interval" type="number" inputmode="numeric" min="15" max="120" value="${esc(e.settings.interval || 30)}"><small>De 15 a 120 segundos. Hasta 120 imágenes por intento.</small></label>
            ${toggle('fullscreen', 'Solicitar pantalla completa al inicio')}
            ${toggle('tabs', 'Registrar los cambios de pestaña y de foco')}
            ${toggle('clipboard', 'Registrar acciones de copiar, cortar y pegar')}
            ${toggle('blockPaste', 'Bloquear el pegado en las respuestas')}
            <p class="ed-help">Los estudiantes verán el aviso antes de empezar. No se graba audio. ${local ? 'Usa solo datos de prueba en este dispositivo.' : ''}</p>
          </section>
        </div>
        <aside class="ed-card ed-summary" id="ed-summary">
          <div class="ed-stats"><h2>${icon('summary')}Resumen<span id="ed-status"></span></h2>
          <dl><div><dt>Preguntas</dt><dd id="ed-count"></dd></div><div><dt>Puntos</dt><dd id="ed-points"></dd></div><div><dt>Minutos</dt><dd id="ed-min"></dd></div><div><dt>Estudiantes</dt><dd id="ed-people"></dd></div></dl></div>
          <label class="ed-check"><input type="checkbox" data-ed-field="published" ${checked(e.published)}><span>Publicar examen<small id="ed-share"></small></span></label>
          <label class="ed-check"><input type="checkbox" data-ed-field="resultsReleased" ${checked(e.resultsReleased)}><span>Publicar notas<small>Se mostrarán al completar la calificación.</small></span></label>
          ${button('save', icon('save') + '<span>Guardar examen</span>', 'ed-save')}
          <small id="ed-copy">${dirty ? 'Copia recuperada · guarda los cambios' : local ? 'Demostración en este navegador' : 'Los cambios se aplican al guardar.'}</small>
        </aside></div>
        <dialog aria-label="Vista previa del examen" class="ed-preview"></dialog>`;
      renderItems();
    }
    function renderItems(selector) {
      find('.ed-quick').hidden = e.questions.length < 3;
      find('#ed-jump').innerHTML =
        '<option value="">Ir a una pregunta…</option>' +
        e.questions
          .map(
            (q, i) =>
              `<option value="${i}">${i + 1}. ${esc(q.text.trim().slice(0, 65) || types[q.type])}</option>`,
          )
          .join('');
      find('#ed-items').innerHTML =
        e.questions.map(questionHTML).join('') ||
        `<div class="ed-empty">${icon('questions')}Empieza con una pregunta o importa tu banco.</div>`;
      refresh();
      if (selector) focus(selector);
    }
    function validated() {
      const require = (condition, message, selector) => {
        if (!condition) throw Object.assign(Error(message), { selector });
      };
      const field = (name) => `[data-ed-field="${name}"]`;
      require(e.title.trim() && e.title.length <= 200, 'Escribe un título de hasta 200 caracteres.', field(
        'title',
      ));
      require((e.course || '').length <= 200, 'Revisa el nombre del curso.', field('course'));
      require((e.instructions || '').length <= 3000, 'Reduce las instrucciones a 3000 caracteres.', field(
        'instructions',
      ));
      require(Number.isInteger(e.minutes) &&
        e.minutes >= 1 &&
        e.minutes <= 360, 'Elige una duración de 1 a 360 minutos enteros.', field('minutes'));
      for (const k of ['opensAt', 'closesAt']) {
        require(find(field(k)).validity.valid &&
          (e[k] == null ||
            (Number.isSafeInteger(e[k]) &&
              e[k] >= 0)), 'Completa la fecha y la hora o deja el campo vacío.', field(k));
      }
      if (e.opensAt != null && e.closesAt != null) {
        require(e.opensAt < e.closesAt, 'El cierre debe ser posterior a la apertura.', field('closesAt'));
      }
      require(e.questions.length &&
        e.questions.length <= 50, 'Incluye de 1 a 50 preguntas.', '[data-ed-action="add"]');
      e.questions.forEach(validateQuestion);
      require(!parsed.invalid
        .length, 'Corrige o retira los correos inválidos o externos antes de guardar.', '#roster');
      require(!raw.trim() ||
        parsed.emails.length, 'No se encontraron correos @upch.pe en la lista.', '#roster');
      require(!e.published || parsed.emails.length, 'Agrega estudiantes antes de publicar.', '#roster');
      require(parsed.emails.length <= 300, 'Se admiten hasta 300 correos distintos.', '#roster');
      const s = { ...e.settings };
      s.ai = !!s.camera;
      s.images = s.camera && !!s.images;
      if (!(s.images || s.screen)) s.interval = 30;
      require(Number.isInteger(s.interval) &&
        s.interval >= 15 &&
        s.interval <=
          120, 'Elige un intervalo de 15 a 120 segundos enteros.', '[data-ed-setting="interval"]');
      const data = {
        ...e,
        title: e.title.trim(),
        course: (e.course || '').trim(),
        instructions: e.instructions || '',
        opensAt: e.opensAt ?? null,
        closesAt: e.closesAt ?? null,
        students: parsed.emails,
        settings: s,
        questions: e.questions.map(cleanQuestion),
      };
      require(JSON.stringify(data).length <=
        30000, 'El examen supera los 30 000 caracteres. Acorta los textos o divide el banco en dos exámenes.');
      return data;
    }
    function changeKind(q, type) {
      if (q.type === type) return;
      if (
        q.type === 'choice' &&
        q.options.some((x) => x.trim()) &&
        !confirm('Al cambiar el tipo se quitarán las alternativas. ¿Continuar?')
      )
        return;
      Object.assign(q, { type, options: fresh(type).options, correct: null });
    }
    root.addEventListener('input', (ev) => {
      const t = ev.target,
        d = t.dataset;
      if (t.closest('dialog') || busy || t.type === 'file') return;
      t.removeAttribute('aria-invalid');
      const value =
        t.type === 'checkbox'
          ? t.checked
          : t.type === 'number'
            ? t.valueAsNumber
            : t.type === 'datetime-local'
              ? timestamp(t.value)
              : t.value;
      if (d.edField) e[d.edField] = value;
      else if (d.edSetting) {
        e.settings[d.edSetting] = value;
        e.settings.ai = !!e.settings.camera;
        if (!e.settings.camera) e.settings.images = false;
      } else if (t.id === 'roster') raw = t.value;
      else {
        const i = t.closest('[data-ed-question]')?.dataset.edQuestion;
        if (i == null) return;
        const q = e.questions[i];
        if (d.edItem === 'type') {
          changeKind(q, t.value);
          renderItems(`[data-ed-question="${i}"] [data-ed-item="type"]`);
        } else if (d.edItem) {
          q[d.edItem] = value;
          if (d.edItem === 'text')
            find('#ed-jump').options[Number(i) + 1].textContent =
              Number(i) + 1 + '. ' + (q.text.trim().slice(0, 65) || types[q.type]);
        } else if (d.edOption != null) q.options[+d.edOption] = value;
        else if (d.edKey != null && t.checked) q.correct = +d.edKey;
      }
      mark();
    });
    const setBusy = (v) => {
      busy = v;
      root.inert = v;
      root.setAttribute('aria-busy', String(v));
      if (v) find('#ed-copy').textContent = 'Procesando…';
      else find('#ed-copy').textContent = dirty ? 'Cambios sin guardar' : '';
    };
    root.addEventListener('change', async (ev) => {
      const input = ev.target;
      if (input.id === 'ed-jump' && input.value !== '') {
        focus(`[data-ed-question="${Number(input.value)}"] textarea`);
        input.value = '';
        return;
      }
      if (input.type !== 'file' || busy || !input.files?.length) return;
      const file = input.files[0];
      input.value = '';
      setBusy(true);
      try {
        if (file.size > 512000) throw Error('Selecciona un archivo de hasta 500 KB.');
        const text = await file.text();
        if (input.id === 'ed-json') {
          const items = parseBank(text);
          if (items.length + e.questions.length > 50)
            throw Error('La importación superaría el máximo de 50 preguntas.');
          const index = e.questions.length;
          e.questions.push(...items);
          setBusy(false);
          renderItems(`[data-ed-question="${index}"] textarea`);
          notify(`Preguntas añadidas al final del examen: ${items.length}.`);
        } else {
          if (!text.trim() || !text.includes('@'))
            throw Error('El archivo no incluye direcciones de correo.');
          raw = [raw.trim(), text.replace(/^\uFEFF/, '').trim()].filter(Boolean).join('\n');
          find('#roster').value = raw;
          setBusy(false);
          focus('#roster');
          notify('Lista cargada. Revisa los correos detectados antes de guardar.');
        }
        mark();
      } catch (err) {
        setBusy(false);
        error(err);
      }
    });
    async function commit() {
      const data = validated();
      const removed = (initial.students || []).filter((x) => !data.students.includes(x));
      if (
        initial.published &&
        removed.length &&
        !confirm(
          `Se retirarán ${removed.length} estudiantes de la lista y se anularán sus invitaciones. ¿Guardar el cambio?`,
        )
      )
        return;
      if (
        data.resultsReleased &&
        !initial.resultsReleased &&
        !confirm(
          'Quienes hayan completado el examen podrán ver sus notas cuando estén calificadas. ¿Publicar las notas?',
        )
      )
        return;
      persist();
      setBusy(true);
      try {
        await save(data);
        dirty = false;
        removeCopy();
      } finally {
        setBusy(false);
      }
    }
    function questionAction(action, b) {
      const list = e.questions;
      let i = Number(b.closest('[data-ed-question]')?.dataset.edQuestion);
      const q = list[i];
      let select = '[data-ed-item="text"]';
      switch (action) {
        case 'add':
          if (list.length >= 50) return;
          list.push(fresh());
          i = list.length - 1;
          break;
        case 'duplicate':
          if (list.length >= 50) return;
          i++;
          list.splice(i, 0, { ...structuredClone(q), id: newId() });
          break;
        case 'up':
        case 'down': {
          const to = i + (action === 'up' ? -1 : 1);
          if (!list[to]) return;
          [list[i], list[to]] = [list[to], q];
          i = to;
          break;
        }
        case 'remove':
          if ((q.text || q.options.some((t) => t)) && !confirm(`¿Eliminar la pregunta ${i + 1}?`)) return;
          list.splice(i, 1);
          i = Math.min(i, list.length - 1);
          break;
        case 'add-option':
          if (q.options.length >= 8) return;
          q.options.push('');
          select = `[data-ed-option="${q.options.length - 1}"]`;
          break;
        case 'remove-option': {
          if (q.options.length <= 2) return;
          const pos = +b.dataset.edPos;
          if (q.options[pos] && !confirm('¿Quitar esta alternativa?')) return;
          q.options.splice(pos, 1);
          if (q.correct === pos) q.correct = null;
          else if (q.correct > pos) q.correct--;
          select = `[data-ed-option="${Math.min(pos, q.options.length - 1)}"]`;
          break;
        }
        default:
          return;
      }
      renderItems(i === -1 ? '[data-ed-action="add"]' : `[data-ed-question="${i}"] ${select}`);
      mark();
    }
    root.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-ed-action]');
      if (!b || b.disabled || busy) return;
      const action = b.dataset.edAction;
      try {
        switch (action) {
          case 'jump': {
            const card = find('#ed-' + b.dataset.edTo);
            const target = card.querySelector('h2');
            target.tabIndex = -1;
            target.focus({ preventScroll: true });
            card.scrollIntoView({ block: 'start' });
            trackSection();
            break;
          }
          case 'sample':
            raw = [raw.trim(), 'alumno@upch.pe'].filter(Boolean).join('\n');
            find('#roster').value = raw;
            mark();
            break;
          case 'cancel':
            if (dirty && !confirm('¿Descartar los cambios y borrar la copia del borrador?')) return;
            if (dirty) removeCopy();
            dirty = false;
            clearTimeout(draftTimer);
            await cancel();
            break;
          case 'save':
            await commit();
            break;
          case 'preview': {
            const dialog = find('dialog');
            dialog.innerHTML = previewHTML(e);
            dialog.showModal();
            dialog.scrollTop = 0;
            break;
          }
          case 'close':
            find('dialog').close();
            break;
          case 'import-roster':
            find('#ed-csv').click();
            break;
          case 'import-bank':
            find('#ed-json').click();
            break;
          case 'template':
            downloadBank(
              [
                {
                  type: 'choice',
                  text: '¿Cuál es la unidad de resistencia eléctrica?',
                  options: ['Voltio', 'Ohmio', 'Amperio'],
                  correct: 1,
                  points: 2,
                },
                {
                  type: 'boolean',
                  text: 'En un circuito en serie la corriente es la misma en todos los componentes.',
                  options: ['Verdadero', 'Falso'],
                  correct: 0,
                  points: 2,
                },
                {
                  type: 'text',
                  text: 'Explica cómo medirías la resistencia de un sensor.',
                  options: [],
                  points: 4,
                },
              ],
              'Plantilla-ExamIA',
            );
            break;
          case 'export-bank':
            if (!e.questions.length) throw Error('Primero añade preguntas para exportar.');
            e.questions.forEach(validateQuestion);
            downloadBank(e.questions.map(cleanQuestion), 'Banco-ExamIA');
            break;
          default:
            questionAction(action, b);
        }
      } catch (err) {
        error(err);
      }
    });
    // An external navigation can replace #view. Keep an isolated recovery copy on exit.
    document.addEventListener(
      'click',
      (ev) => {
        if (!root.isConnected || root.contains(ev.target) || !ev.target.closest('#nav button, #nav a[href]'))
          return;
        if (busy || (dirty && !confirm('Hay cambios sin guardar. ¿Salir del editor?'))) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        } else persist();
      },
      { capture: true, signal },
    );
    window.addEventListener(
      'beforeunload',
      (ev) => {
        if (!dirty || !root.isConnected) return;
        persist();
        ev.preventDefault();
        ev.returnValue = '';
      },
      { signal },
    );
    const observer = new MutationObserver(() => {
      if (root.isConnected) return;
      controller.abort();
      clearTimeout(draftTimer);
      observer.disconnect();
    });
    observer.observe(root.parentNode, { childList: true });
    layout();
    const navItems = [...root.querySelectorAll('.ed-path button')];
    const sections = navItems.map((b) => find('#ed-' + b.dataset.edTo));
    let current;
    function trackSection() {
      if (!root.isConnected) return;
      let active = 0;
      const mobile = matchMedia('(max-width:920px), (max-height:439px)').matches;
      const edge = find('.ed-path').getBoundingClientRect().bottom + 34;
      for (let i = 1; i < (mobile ? 5 : 4); i++) {
        if (sections[i].getBoundingClientRect().top <= edge) active = i;
      }
      const last = mobile ? 4 : 3;
      if (sections[last].getBoundingClientRect().bottom <= innerHeight + 3) active = last;
      if (current === active) return;
      navItems[current]?.removeAttribute('aria-current');
      navItems[active].setAttribute('aria-current', 'step');
      current = active;
    }
    window.addEventListener('scroll', trackSection, { passive: true, signal });
    window.addEventListener('resize', trackSection, { signal });
    trackSection();
  };
})();
