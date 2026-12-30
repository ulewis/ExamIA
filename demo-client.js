/* Entorno de práctica. Los perfiles son ficticios, no credenciales.
 * Esta base pertenece al navegador y nunca se sincroniza con la API.
 */
'use strict';
(() => {
  const accounts = {
    administrador: 'admin@upch.pe',
    docente: 'docente@upch.pe',
    estudiante: 'alumno@upch.pe',
  };
  const sessionKey = 'examia-demo-profile-v1';
  const uuid = () => crypto.randomUUID();
  const round = (n) => Math.round(n * 100) / 100;
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  function validId(id) {
    check(
      typeof id === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id),
      'Identificador inválido.',
    );
    return id;
  }
  function email(value) {
    const v = String(value || '')
      .trim()
      .toLowerCase();
    check(
      !v.includes('..') && !v.includes('.@') && /^[a-z0-9][a-z0-9._+-]{0,63}@upch\.pe$/.test(v),
      'Solo se admiten correos @upch.pe.',
    );
    return v;
  }
  function initialData() {
    const users = Object.entries(accounts).map(([role, email]) => ({
      role,
      email,
      active: true,
      name: role[0].toUpperCase() + role.slice(1) + ' de prueba',
    }));
    const example = {
      id: uuid(),
      revision: 1,
      updatedAt: Date.now(),
      owner: accounts.docente,
      title: 'Del problema al primer prototipo',
      course: 'Procesos de Innovación',
      instructions:
        'Un consultorio quiere reducir las esperas. Lee el caso, elige una respuesta en las dos primeras preguntas y justifica tu propuesta en la última.',
      minutes: 20,
      opensAt: null,
      closesAt: null,
      published: true,
      resultsReleased: false,
      students: [accounts.estudiante],
      settings: {
        camera: false,
        images: false,
        ai: false,
        screen: false,
        tabs: true,
        clipboard: true,
        blockPaste: false,
        fullscreen: false,
        interval: 30,
      },
      questions: [
        {
          id: uuid(),
          type: 'choice',
          points: 6,
          correct: 1,
          text: 'El equipo supone que necesita una app de turnos. ¿Qué harías primero para entender dónde se genera la espera?',
          options: [
            'Contratar el desarrollo de la app.',
            'Observar la atención y entrevistar a pacientes y personal.',
            'Diseñar el logotipo del servicio.',
            'Comprar un nuevo dispensador de turnos.',
          ],
        },
        {
          id: uuid(),
          type: 'boolean',
          points: 4,
          correct: 0,
          text: 'Un prototipo de papel permite probar si el paciente entiende el nuevo sistema de turnos antes de programarlo.',
          options: ['Verdadero', 'Falso'],
        },
        {
          id: uuid(),
          type: 'text',
          points: 10,
          options: [],
          text: 'Propón una prueba de bajo costo para reducir la espera. ¿Qué medirías y con qué resultado decidirías continuar?',
        },
      ],
    };
    const state = { users, exams: [example], attempts: [], invites: [], inviteSerial: 0 };
    state.invites.push(newInvite(state, example.id, accounts.estudiante, Date.now()));
    return state;
  }

  // Sharing the transaction between tabs prevents two simultaneous starts or
  // edits from overwriting one another. JPEG data never enter the state snapshot.
  function connect() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('examia-demo-local-v1', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('data');
        req.result.createObjectStore('images');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  }
  async function transact(connection, apply) {
    const db = await connection;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['data', 'images'], 'readwrite');
      const data = tx.objectStore('data'),
        images = tx.objectStore('images');
      const read = data.get('workspace');
      let result;
      tx.onabort = () => reject(tx.error || new Error('No se pudo guardar la práctica en este navegador.'));
      tx.oncomplete = () => resolve(result);
      read.onsuccess = () => {
        try {
          const state = read.result || initialData();
          const now = Date.now();
          for (const a of state.attempts) {
            if (a.status === 'running' && now >= a.deadlineAt) finalize(a, 'expired', now);
            a.media = a.media.filter((m) => {
              if (m.expiresAt > now) return true;
              images.delete([a.id, m.id]);
              return false;
            });
          }
          result = apply(state, images, now);
          data.put(state, 'workspace');
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    });
  }

  const manages = (u, e) => u.role === 'administrador' || (u.role === 'docente' && e.owner === u.email);
  const assigned = (u, e) => manages(u, e) || (e.published && e.students.includes(u.email));
  const prior = (s, u, e) =>
    s.attempts.find(
      (a) =>
        a.examId === e.id &&
        a.student === u.email &&
        a.preview === manages(u, e) &&
        (!a.preview || a.exam.revision === e.revision),
    );
  const totalPoints = (e) => round(e.questions.reduce((sum, q) => sum + q.points, 0));
  function publicExam(e, includeKeys, started = false) {
    const copy = { ...e, questionCount: e.questions.length, totalPoints: totalPoints(e) };
    if (!includeKeys) {
      delete copy.students;
      copy.questions = started ? e.questions.map(({ correct, ...q }) => q) : [];
    }
    return copy;
  }

  function saveExam(state, user, raw, now) {
    check(user.role !== 'estudiante', 'Solo el docente puede crear un examen.');
    const id = validId(raw.id || uuid());
    const old = state.exams.find((e) => e.id === id);
    if (old) {
      check(manages(user, old), 'No puedes editar este examen.');
      check(old.revision === raw.revision, 'El examen cambió. Recarga antes de editar.');
    }
    const students = [...new Set(raw.students.map(email))];
    check(
      students.length <= 300 && (!raw.published || students.length),
      'Revisa la lista de estudiantes antes de publicar.',
    );
    const opensAt = raw.opensAt ?? null,
      closesAt = raw.closesAt ?? null;
    check(
      [opensAt, closesAt].every((t) => t === null || (Number.isSafeInteger(t) && t > 0)) &&
        (!opensAt || !closesAt || opensAt < closesAt),
      'Revisa las fechas del examen.',
    );
    const s = raw.settings || {};
    const settings = { interval: s.interval ?? 30 };
    for (const key of ['camera', 'screen', 'tabs', 'clipboard', 'blockPaste', 'fullscreen'])
      settings[key] = s[key] === true;
    settings.ai = settings.camera;
    settings.images = settings.camera && s.images === true;
    check(
      Number.isInteger(settings.interval) && settings.interval >= 15 && settings.interval <= 120,
      'Intervalo de capturas inválido.',
    );
    check(Number.isInteger(raw.minutes) && raw.minutes >= 1 && raw.minutes <= 360, 'Duración inválida.');
    check(raw.questions.length > 0 && raw.questions.length <= 50, 'Usa entre 1 y 50 preguntas.');
    const seen = new Set();
    const questions = raw.questions.map(({ id, type, text, points, options, correct }) => {
      check(!seen.has(validId(id)), 'Preguntas duplicadas.');
      seen.add(id);
      check(
        ['text', 'choice', 'boolean'].includes(type) &&
          text.trim() &&
          text.length <= 3000 &&
          Number.isInteger(points * 10) &&
          points >= 0.1 &&
          points <= 100,
        'Verifica los enunciados y puntajes.',
      );
      if (type === 'text') return { id, type, text, points, options: [] };
      check(
        Array.isArray(options) &&
          options.length >= 2 &&
          options.length <= 8 &&
          options.every((o) => o.trim() && o.length <= 1000) &&
          Number.isInteger(correct) &&
          correct >= 0 &&
          correct < options.length &&
          (type !== 'boolean' || options.length === 2) &&
          new Set(options.map((o) => o.trim().toLowerCase())).size === options.length,
        'Revisa las alternativas y la respuesta correcta.',
      );
      return { id, type, text, points, options, correct };
    });
    const exam = {
      id,
      owner: old?.owner || user.email,
      title: raw.title.trim(),
      course: raw.course || '',
      instructions: raw.instructions || '',
      minutes: raw.minutes,
      published: raw.published === true,
      resultsReleased: raw.resultsReleased === true,
      revision: (old?.revision || 0) + 1,
      students,
      opensAt,
      closesAt,
      settings,
      questions,
      updatedAt: now,
    };
    check(
      exam.title &&
        exam.title.length <= 200 &&
        exam.course.length <= 200 &&
        exam.instructions.length <= 3000 &&
        JSON.stringify(exam).length <= 30000,
      'Revisa el título y la extensión del examen.',
    );
    if (old) state.exams[state.exams.indexOf(old)] = exam;
    else state.exams.unshift(exam);
    state.invites = state.invites.filter(
      (i) => i.examId !== id || i.status === 'used' || students.includes(i.email),
    );
    return publicExam(exam, true);
  }

  // Invitation tokens are intentionally local. They do not open a live exam.
  function newInvite(state, examId, email, sentAt) {
    const serial = (state.inviteSerial ?? 0) + 1;
    check(Number.isSafeInteger(serial) && serial > 0, 'No se pudo generar la invitación de práctica.');
    state.inviteSerial = serial;
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(24)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('');
    return {
      examId,
      email,
      sentAt,
      status: 'sent',
      token: examId + '.' + serial.toString(16).padStart(16, '0') + suffix,
    };
  }
  function consumeInvite(state, attempt, invitation) {
    const used = {
      examId: attempt.examId,
      email: attempt.student,
      status: 'used',
      sentAt: invitation?.sentAt ?? null,
      usedAt: attempt.startedAt,
    };
    if (invitation) state.invites[state.invites.indexOf(invitation)] = used;
    else state.invites.push(used);
    return used;
  }
  function invited(state, e, address) {
    const invitation = state.invites.find((i) => i.examId === e.id && i.email === address);
    if (invitation?.status === 'used') return invitation;
    // A practice workspace from an earlier version may have an attempt without a
    // consumed invitation, even after the student was removed and added again.
    const attempt = state.attempts.find(
      (a) => !a.preview && a.examId === e.id && a.student === address,
    );
    return attempt ? consumeInvite(state, attempt, invitation) : invitation;
  }
  const usedMessage = 'Este enlace ya se utilizó. Abre Mis exámenes para consultar tu intento.';
  function resolveInvite(state, user, token, now) {
    const message = 'Abre el enlace personal más reciente con el perfil de estudiante invitado.';
    check(typeof token === 'string' && token.length === 101 && /^[a-f0-9]{64}$/.test(token.slice(37)), message);
    const exam = state.exams.find((e) => token.startsWith(e.id + '.'));
    check(
      exam?.published &&
        (!exam.closesAt || now < exam.closesAt) &&
        exam.students.includes(user.email),
      message,
    );
    const invitation = invited(state, exam, user.email);
    check(invitation?.status !== 'used', usedMessage);
    check(invitation?.status === 'sent' && invitation.token === token, message);
    return { examId: exam.id };
  }
  function invitations(state, user, action, p, now) {
    const e = state.exams.find((e) => e.id === p.examId);
    check(e && manages(user, e), 'No puedes gestionar estas invitaciones.');
    let selected = e.students;
    if (action === 'sendInvites') {
      check(e.published, 'Publica el examen antes de invitar.');
      check(!e.closesAt || e.closesAt > now, 'El examen ya cerró.');
      check(Array.isArray(p.emails) && p.emails.length <= 6, 'Usa lotes de hasta seis destinatarios.');
      selected = [...new Set(p.emails.map(email))];
      check(
        selected.length && selected.every((key) => e.students.includes(key)),
        'Revisa los destinatarios de la invitación.',
      );
      for (const key of selected) {
        const existing = invited(state, e, key);
        if (!existing) state.invites.push(newInvite(state, e.id, key, now));
        else if (existing.status !== 'used' && p.resend === true)
          Object.assign(existing, newInvite(state, e.id, key, now));
      }
    }
    const items = selected.map(
      (key) =>
        invited(state, e, key) || {
          email: key,
          status: 'pending',
          sentAt: null,
          reason: '',
        },
    );
    return { items, remaining: 1000 };
  }
  function catalog(state, user) {
    const exams = [];
    for (const e of state.exams) {
      const active = prior(state, user, e);
      const running = active?.status === 'running';
      if (!assigned(user, e) && !running) continue;
      const item = publicExam(running ? active.exam : e, manages(user, e));
      const invite = invited(state, e, user.email);
      if (invite?.status === 'sent' && !manages(user, e)) item.inviteToken = invite.token;
      exams.push(item);
    }
    return exams;
  }

  function score(a) {
    let total = 0,
      pending = 0;
    for (const q of a.exam.questions) {
      if (q.type === 'text') {
        if (Object.hasOwn(a.manual, q.id)) total += a.manual[q.id];
        else pending++;
      } else if (a.answers[q.id] === q.correct) total += q.points;
    }
    a.score = { total: round(total), max: totalPoints(a.exam), pending };
    return a.score;
  }
  function finalize(a, status, now) {
    a.status = status;
    a.submittedAt = now;
    a.receipt = uuid();
    score(a);
  }
  function summary(state, user, a) {
    const {
      id,
      examId,
      title,
      student,
      status,
      startedAt,
      deadlineAt,
      submittedAt = null,
      preview,
      imageCount,
      eventCount,
      receipt = null,
    } = a;
    const item = {
      id,
      examId,
      title,
      student,
      status,
      startedAt,
      deadlineAt,
      submittedAt,
      preview,
      imageCount,
      eventCount,
      receipt,
    };
    const released = state.exams.find((e) => e.id === examId)?.resultsReleased;
    if (manages(user, a)) item.reviewState = a.review.state;
    if (manages(user, a) || (released && a.score?.pending === 0)) {
      item.score = a.score;
      item.feedback = a.feedback;
    }
    return item;
  }
  function ownAttempt(state, user, a, now) {
    const device = a.preview
      ? {}
      : {
          deviceClassAtStart: a.deviceClassAtStart,
          displayCountAtStart: a.displayCountAtStart,
          displayReportedAt: a.displayReportedAt,
        };
    return {
      ...summary(state, user, a),
      ...device,
      exam: publicExam(a.exam, false, true),
      answers: a.answers,
      lastSeq: a.lastSeq,
      lastSavedAt: a.lastSavedAt,
      serverNow: now,
    };
  }

  function prepareOrStart(state, user, action, p, now) {
    const e = state.exams.find((e) => e.id === p.examId);
    check(e, 'El examen no existe.');
    let a = prior(state, user, e);
    check(a || assigned(user, e), 'El examen no está asignado a tu cuenta.');
    const preview = manages(user, e);
    if (a && !preview) check(!p.inviteToken, usedMessage);
    if (!a && !preview) {
      check(!e.opensAt || now >= e.opensAt, 'El examen todavía no está abierto.');
      check(!e.closesAt || now < e.closesAt, 'El examen ya cerró.');
      check(
        resolveInvite(state, user, p.inviteToken, now).examId === e.id,
        'Usa el enlace personal de este examen.',
      );
    }
    if (action === 'prepare') {
      return { exam: publicExam(a?.exam || e, false), priorStatus: a?.status || null, serverNow: now };
    }
    if (!preview && (!a || a.status === 'running')) {
      check(p.deviceClass === 'desktop', 'Usa una computadora para rendir esta evaluación.');
      check(p.displayCount === 1, 'Debes tener solo una pantalla conectada.');
    }
    if (!a) {
      check(p.consent === true, 'Lee y acepta el aviso antes de iniciar.');
      check(p.revision === e.revision, 'El examen cambió. Vuelve a prepararlo.');
      const deadline = now + e.minutes * 60000;
      a = {
        id: uuid(),
        examId: e.id,
        versionKey: e.id + ':' + e.revision,
        title: e.title,
        owner: e.owner,
        student: user.email,
        startedAt: now,
        consentAt: now,
        consentVersion: '1.0.0',
        deadlineAt: preview || !e.closesAt ? deadline : Math.min(deadline, e.closesAt),
        status: 'running',
        preview,
        lastSeq: -1,
        eventCount: 0,
        imageCount: 0,
        exam: structuredClone(e),
        answers: {},
        events: [],
        media: [],
        manual: {},
        review: { state: 'Pendiente', note: '' },
        feedback: '',
      };
      if (!preview) {
        a.displayCountAtStart = p.displayCount;
        a.deviceClassAtStart = p.deviceClass;
      }
      // Commit consumption and attempt together, after device, consent and version checks.
      if (!preview) consumeInvite(state, a, invited(state, e, user.email));
      state.attempts.unshift(a);
    }
    if (!a.preview && a.status === 'running') a.displayReportedAt = now;
    return ownAttempt(state, user, a, now);
  }

  function sync(a, p, now) {
    check(Number.isSafeInteger(p.seq) && p.seq >= 0, 'Secuencia inválida.');
    const stale = p.seq <= a.lastSeq;
    if (a.status === 'running' && !stale) {
      const answers = {};
      for (const q of a.exam.questions) {
        const v = p.answers?.[q.id];
        if (v === undefined) continue;
        check(
          q.type === 'text'
            ? typeof v === 'string' && v.length <= 8000
            : Number.isInteger(v) && v >= 0 && v < q.options.length,
          'Respuesta inválida.',
        );
        answers[q.id] = v;
      }
      check(
        JSON.stringify(answers).length <= 28000,
        'Las respuestas exceden el límite de 28 000 caracteres.',
      );
      a.lastSeq = p.seq;
      a.answers = answers;
      a.lastSavedAt = now;
    }
    const events = p.events || [];
    check(Array.isArray(events) && events.length <= 30, 'Máximo 30 eventos por lote.');
    if (now <= a.deadlineAt + 600000) {
      for (const ev of events) {
        validId(ev.id);
        const index = a.events.findIndex((item) => item.id === ev.id);
        const next = { ...ev, clientReported: true, receivedAt: now };
        if (index >= 0) a.events[index] = next;
        else if (a.events.length < 2500) a.events.push(next);
      }
      a.eventCount = a.events.length;
    }
    return {
      status: a.status,
      stale,
      acceptedSeq: a.lastSeq,
      lastSavedAt: a.lastSavedAt || null,
      deadlineAt: a.deadlineAt,
      lateAnswersRejected: now >= a.deadlineAt,
      serverNow: now,
    };
  }

  function upload(a, images, p, now) {
    const s = a.exam.settings;
    check(now <= a.deadlineAt + 600000, 'El tiempo para guardar imágenes expiró.');
    check(
      (p.kind === 'camera' && s.camera && s.images) || (p.kind === 'screen' && s.screen),
      'Esta fuente de imágenes no está habilitada.',
    );
    const id = validId(p.id);
    const old = a.media.find((m) => m.id === id);
    if (old) return { id, stored: true, expiresAt: old.expiresAt };
    check(a.imageCount < 120, 'Se alcanzó el límite de imágenes.');
    check(
      typeof p.data === 'string' &&
        p.data.startsWith('/9j/') &&
        p.data.length <= 245760 &&
        atob(p.data).length > 3,
      'Solo se admiten imágenes JPEG de hasta 180 KiB.',
    );
    const expiresAt = now + 7 * 86400000;
    a.media.push({
      id,
      attemptId: a.id,
      eventId: validId(p.eventId),
      kind: p.kind,
      at: p.at,
      receivedAt: now,
      expiresAt,
      status: 'ready',
    });
    a.imageCount++;
    images.put(p.data, [a.id, id]);
    return { id, stored: true, expiresAt };
  }

  function dispatch(state, images, now, user, action, p) {
    switch (action) {
      case 'me':
        return { user, version: '1.0.0', serverNow: now };
      case 'users':
        check(user.role === 'administrador', 'Solo administradores.');
        return state.users;
      case 'setUser': {
        check(user.role === 'administrador', 'Solo administradores.');
        const key = email(p.email);
        check(Object.hasOwn(accounts, p.role) && typeof p.active === 'boolean', 'Rol o estado inválido.');
        check(
          key !== user.email || (p.active && p.role === 'administrador'),
          'Conserva tu propio acceso de administración.',
        );
        const current = state.users.find((u) => u.email === key);
        const update = { email: key, role: p.role, active: p.active };
        if (current) Object.assign(current, update);
        else state.users.push({ ...update, name: key });
        return update;
      }
      case 'exams':
        return catalog(state, user);
      case 'resolveInvite':
        return resolveInvite(state, user, p.inviteToken, now);
      case 'invitations':
      case 'sendInvites':
        return invitations(state, user, action, p, now);
      case 'saveExam':
        return saveExam(state, user, p.exam, now);
      case 'prepare':
      case 'start':
        return prepareOrStart(state, user, action, p, now);
      case 'attempts':
        return state.attempts
          .filter((a) => a.student === user.email || manages(user, a))
          .map((a) => summary(state, user, a));
    }
    const a = state.attempts.find((a) => a.id === p.attemptId);
    check(a, 'No se encontró este intento de práctica.');
    if (['sync', 'submit', 'upload'].includes(action)) {
      check(a.student === user.email, 'Solo el titular puede registrar respuestas y evidencias.');
      if (action === 'upload') return upload(a, images, p, now);
      if (action === 'sync') return sync(a, p, now);
      if (a.status === 'running') {
        check(
          p.seq > a.lastSeq ||
            (p.seq === a.lastSeq && a.exam.questions.every((q) => a.answers[q.id] === p.answers?.[q.id])),
          'Hay respuestas más recientes. Recarga para continuar.',
        );
        sync(a, p, now);
        finalize(a, 'submitted', now);
      }
      return ownAttempt(state, user, a, now);
    }
    check(manages(user, a), 'No puedes revisar este intento.');
    if (action === 'review')
      return { ...a, events: a.events.slice().sort((x, y) => x.at - y.at), serverNow: now };
    if (action === 'image') {
      const m = a.media.find((m) => m.id === p.id);
      check(m, 'Imagen no disponible o caducada.');
      const result = { id: m.id, kind: m.kind };
      images.get([a.id, m.id]).onsuccess = (event) => {
        result.data = event.target.result;
      };
      return result;
    }
    check(action === 'grade', 'Operación no disponible en la práctica.');
    check(a.status !== 'running', 'Espera la entrega antes de calificar.');
    check(
      ['Pendiente', 'Justificada', 'Requiere revisión'].includes(p.state),
      'Estado de revisión inválido.',
    );
    a.manual = {};
    for (const q of a.exam.questions) {
      const value = p.manual?.[q.id];
      if (q.type !== 'text' || value === undefined) continue;
      check(
        Number.isFinite(value) && value >= 0 && value <= q.points,
        'La calificación está fuera de rango.',
      );
      a.manual[q.id] = value;
    }
    check(
      (p.note || '').length <= 4000 && (p.feedback || '').length <= 4000,
      'Máximo 4000 caracteres por observación.',
    );
    a.review = { state: p.state, note: p.note || '', reviewer: user.email, at: now };
    if (p.feedback !== undefined) a.feedback = p.feedback;
    return score(a);
  }

  window.ExamIADemoClient = class {
    constructor() {
      this.url = 'demo-local-v1';
      this.token = sessionStorage.getItem(sessionKey) || '';
      this.serverNow = Date.now();
      this.db = connect();
    }
    async signIn(role) {
      check(Object.hasOwn(accounts, role), 'Elige un perfil de prueba.');
      const token = accounts[role];
      const me = await transact(this.db, (s, images, now) => {
        const user = s.users.find((u) => u.email === token);
        check(user?.active, 'El perfil de práctica está deshabilitado. Reactívalo desde Administración.');
        return dispatch(s, images, now, user, 'me', {});
      });
      sessionStorage.setItem(sessionKey, token);
      this.token = token;
      this.serverNow = me.serverNow;
      return { ...me, token };
    }
    forget() {
      sessionStorage.removeItem(sessionKey);
      this.token = '';
    }
    async signOut() {
      this.forget();
      return true;
    }
    async resetDemo() {
      await transact(this.db, (s, images) => {
        images.clear();
        Object.assign(s, initialData());
      });
      await this.signOut();
    }
    async call(action, payload = {}) {
      if (action === 'logout') return this.signOut();
      const token = this.token;
      return transact(this.db, (s, images, now) => {
        this.serverNow = now;
        const user = s.users.find((u) => u.email === token);
        check(user?.active, 'AUTH: vuelve a elegir un perfil de práctica.');
        return dispatch(s, images, now, user, action, payload);
      });
    }
  };
})();
