/* Node 20+: node tests/demo.test.cjs. Add --browser for Playwright Chromium.
 * Only fictitious users are used. External requests never leave the browser.
 */
'use strict';
const path = require('node:path');
const source = path.join(__dirname, '../demo-client.js');

// Minimal deterministic storage harness. Each transaction sees the state left
// by the last committed transaction, including on concurrent calls to start().
function storageHarness() {
  let stores = new Map(), queue = Promise.resolve();
  const db = {
    createObjectStore(key) { stores.set(key, new Map()); },
    transaction() {
      const reads = [];
      let working, aborted = false;
      const tx = {
        abort() { aborted = true; },
        objectStore(name) {
          return {
            put(v, k) { working.get(name).set(JSON.stringify(k), structuredClone(v)); },
            delete(k) { working.get(name).delete(JSON.stringify(k)); },
            clear() { working.get(name).clear(); },
            get(k) {
              const req = {};
              reads.push(() => {
                req.result = structuredClone(working.get(name).get(JSON.stringify(k)));
                req.onsuccess({ target: req });
              });
              return req;
            }
          };
        }
      };
      queue = queue.then(() => {
        working = structuredClone(stores);
        while (reads.length && !aborted) reads.shift()();
        if (aborted) tx.onabort();
        else { stores = working; tx.oncomplete(); }
      });
      return tx;
    }
  };
  global.indexedDB = { open() {
    const req = {result: db};
    queueMicrotask(() => {
      if (!stores.size) req.onupgradeneeded();
      req.onsuccess();
    });
    return req;
  }};
  const session = new Map();
  global.sessionStorage = { getItem: k => session.get(k),
    setItem: (k, v) => session.set(k, v), removeItem: k => session.delete(k) };
  global.window = global;
}

async function checkDemo() {
  let assertions = 0;
  const check = (ok, name) => {
    if (!ok) throw Error('Falló: ' + name);
    assertions++;
  };
  const rejects = async (task, pattern) => {
    try { await task; } catch (err) {
      check(pattern.test(err.message), 'Mensaje inesperado: ' + err.message);
      return;
    }
    throw Error('Se esperaba un rechazo: ' + pattern);
  };
  const db = new ExamIADemoClient();
  const call = (action, payload) => db.call(action, payload);
  const id = () => crypto.randomUUID();
  const as = role => db.signIn(role);
  const admin = 'administrador', teacher = 'docente', student = 'estudiante';
  await rejects(call('me'), /AUTH/);
  await as(student);
  check((await new ExamIADemoClient().call('me')).user.email === 'alumno@upch.pe', 'Sesión en la misma pestaña');
  await rejects(call('users'), /administrador/);
  const [catalog] = await call('exams');
  check(catalog.questionCount === 3 && catalog.totalPoints === 20 && !catalog.questions.length &&
    !catalog.students && !catalog.settings.camera, 'Catálogo sin enunciados ni lista');
  const { inviteToken, id: examId, revision } = catalog;
  const desktop = { displayCount: 1, deviceClass: 'desktop' };
  const start = { examId, revision, inviteToken, consent: true, ...desktop };
  check((await call('resolveInvite', { inviteToken })).examId === examId, 'Enlace del estudiante de ejemplo');
  await rejects(call('prepare', { examId }), /enlace/);
  await rejects(call('start', { ...start, inviteToken: 'otro' }), /enlace/);
  await rejects(call('start', { ...start, displayCount: undefined }), /pantalla/);
  await rejects(call('start', { ...start, displayCount: 2 }), /pantalla/);
  await rejects(call('start', { ...start, deviceClass: 'mobile' }), /computadora/);
  await rejects(call('start', { ...start, deviceClass: undefined }), /computadora/);
  await rejects(call('start', { ...start, consent: false }), /aviso/);
  await rejects(call('start', { ...start, revision: 0 }), /cambió/);
  check(!(await call('prepare', start)).exam.questions.length, 'Sin enunciados al preparar');
  check((await call('resolveInvite', { inviteToken })).examId === examId,
    'Los errores y la preparación no consumen la invitación');
  const starts = await Promise.allSettled([call('start', start), call('start', start)]);
  const a = starts.find(x => x.status === 'fulfilled')?.value;
  check(a && starts.filter(x => x.status === 'rejected' && /utilizó/.test(x.reason.message)).length === 1,
    'Solo un inicio concurrente puede usar el enlace');
  check(a.displayCountAtStart === 1 && a.deviceClassAtStart === 'desktop' && a.displayReportedAt >= a.startedAt,
    'Registro de la comprobación del dispositivo');
  await rejects(call('resolveInvite', { inviteToken }), /utilizó/);
  await rejects(call('resolveInvite', {}), /enlace/);
  await rejects(call('prepare', start), /utilizó/);
  await rejects(call('start', start), /utilizó/);
  check(!('inviteToken' in (await call('exams'))[0]), 'La invitación usada desaparece del catálogo');
  check((await call('prepare', { examId })).priorStatus === 'running', 'Preparar desde el panel de la cuenta');
  const resumed = await call('start', { examId, ...desktop });
  check(a.id === resumed.id && a.deadlineAt === resumed.deadlineAt, 'Reanudar conserva el intento y su plazo');
  await as(teacher);
  const resendUsed = {examId, emails:['alumno@upch.pe'], resend:true};
  const used = (await call('invitations', {examId})).items[0];
  check(used.status === 'used' && used.usedAt === a.startedAt && used.sentAt && !('token' in used),
    'El docente ve la fecha de uso sin enlace');
  check((await call('sendInvites', resendUsed)).items[0].status === 'used', 'Sin reenvío al iniciar');
  await as(student);
  check(a.exam.questions.every(q => !('correct' in q)) && !a.exam.students, 'Sin claves al rendir');
  const [q1, q2, q3] = a.exam.questions.map(q => q.id);
  const answers = { [q1]: 1, [q2]: 0, [q3]: 'Observar los tiempos de atención.' };
  const ev = { id: id(), at: Date.now(), type:'focus', label:'Foco' };
  const packet = { attemptId: a.id, answers, events: [ev], seq: 2 };
  check(!(await call('sync', packet)).stale, 'Guardado nuevo');
  check((await call('sync', { ...packet, seq: 1, answers: {} })).stale, 'Guardado antiguo');
  await rejects(call('submit', { ...packet, answers: {} }), /recientes/);
  await rejects(call('sync', { ...packet, seq: 3, answers: { [q1]: 12 } }), /Respuesta/);
  await rejects(call('upload', { attemptId: a.id, kind: 'camera' }), /fuente/);
  await rejects(call('start', { examId, ...desktop, displayCount: 2 }), /pantalla/);
  check((await call('start', { examId, ...desktop })).answers[q1] === 1, 'Reanuda sin perder respuestas');
  const delivery = await call('submit', packet);
  check(delivery.receipt && delivery.receipt === (await call('submit', packet)).receipt, 'Comprobante único');
  await rejects(call('resolveInvite', { inviteToken }), /utilizó/);
  await rejects(call('start', start), /utilizó/);
  check((await call('start', {examId})).receipt === delivery.receipt, 'Un comprobante no exige otra verificación de pantalla');
  check(!delivery.score && !delivery.review && !delivery.manual && delivery.eventCount === 1, 'Entrega privada y sin duplicados');
  await rejects(call('review', packet), /revisar/);
  await as(teacher);
  await rejects(call('resolveInvite', { inviteToken }), /enlace/);
  check((await call('sendInvites', {...resendUsed, resend:false})).items[0].status === 'used',
    'Sin otro enlace después de entregar');
  const review = await call('review', packet);
  check(review.score.total === 10 && review.score.pending === 1, 'Corrección automática');
  const [exam] = await call('exams');
  const publish = await call('saveExam', { exam: { ...exam, resultsReleased: true } });
  await rejects(call('saveExam', { exam }), /cambió/);
  const grade = { attemptId: a.id, state: 'Justificada', note: 'Privado', feedback: 'Buen trabajo' };
  await rejects(call('grade', { ...grade, manual: { [q3]: 11 } }), /rango/);
  await as(student);
  check(!('score' in (await call('attempts'))[0]), 'No publicar puntajes parciales');
  await as(teacher);
  const result = await call('grade', { ...grade, manual: { [q3]: 9.5 } });
  check(result.total === 19.5 && result.pending === 0, 'Puntaje completo');
  await as(student);
  const [published] = await call('attempts');
  check(published.score.total === 19.5 && published.feedback === grade.feedback &&
    !published.reviewState && !JSON.stringify(published).includes(grade.note), 'Visibilidad de nota y comentario público');
  await as(admin);
  const removed = await call('saveExam', {exam:{...publish, students:['otra@upch.pe']}});
  await call('saveExam', {exam:{...removed, students:['alumno@upch.pe','otra@upch.pe']}});
  const mixed = (await call('sendInvites', {...resendUsed, emails:['alumno@upch.pe','otra@upch.pe']})).items;
  check(mixed[0].status === 'used' && mixed[0].usedAt === a.startedAt && !mixed[0].token &&
    mixed[1].status === 'sent', 'Reingresar a la lista no reactiva el enlace ni afecta a otros estudiantes');
  await as(student);
  await rejects(call('resolveInvite', {inviteToken:mixed[1].token}), /enlace/);
  await rejects(call('resolveInvite', {inviteToken}), /utilizó/);
  check(!('inviteToken' in (await call('exams'))[0]), 'Sin acceso nuevo al reincorporarse');
  await as(admin);
  check((await call('users')).length === 3, 'Perfiles ficticios');
  await rejects(call('setUser', { email: 'admin@upch.pe', role: teacher, active: true }), /propio/);
  await rejects(call('setUser', { email: 'otro@example.org', role: student, active: true }), /upch/);
  await call('setUser', { email: 'alumno@upch.pe', role: student, active: false });
  await rejects(as(student), /deshabilitado/);
  await call('setUser', { email: 'alumno@upch.pe', role: student, active: true });
  const t0 = Date.now();
  let now = t0;
  Date.now = () => now;
  const scheduled = { ...publish, id: id(), revision: 0, title: 'Evaluación programada',
    opensAt: t0 + 5000, closesAt: t0 + 30000, settings: { ...publish.settings, screen: true } };
  const other = await call('saveExam', { exam: scheduled });
  const req = { examId: other.id, emails:['alumno@upch.pe'] };
  check((await call('invitations', req)).items[0].status === 'pending', 'Invitación pendiente');
  const old = (await call('sendInvites', req)).items[0];
  const preview = await call('start', {examId:other.id, revision:other.revision, consent:true});
  check(preview.preview && (await call('invitations', req)).items[0].status === 'sent',
    'Una vista previa no consume el enlace de un estudiante');
  check((await call('sendInvites', req)).items[0].token === old.token, 'Sin reenvío involuntario');
  const current = (await call('sendInvites', { ...req, resend: true })).items[0];
  check(current.status === 'sent' && current.token !== old.token, 'Reenvío simulado');
  check(current.token.startsWith(other.id + '.') && /^[a-f0-9]{64}$/.test(current.token.slice(37)) &&
    current.token.slice(37, 53) !== old.token.slice(37, 53), 'Cada enlace nuevo cuenta con su propio número de emisión');
  const next = { ...req, ...desktop, revision: other.revision, consent: true, inviteToken: current.token };
  await as(student);
  await rejects(call('resolveInvite', { inviteToken: old.token }), /enlace/);
  await rejects(call('start', next), /abierto/);
  now += 5000;
  await rejects(call('start', { ...next, inviteToken }), /enlace/);
  const attempt = await call('start', next);
  check(attempt.deadlineAt === scheduled.closesAt, 'El horario recorta la duración');
  const p = { ...packet, attemptId: attempt.id };
  await call('sync', p);
  const img = { attemptId: attempt.id, id: id(), eventId: ev.id, kind: 'screen', at: now, data: '/9j/AA==' };
  await call('upload', img);
  await call('upload', img);
  await rejects(call('image', img), /revisar/);
  await as(admin);
  check((await call('image', img)).data === img.data, 'Recuperar imagen');
  await call('saveExam', { exam: { ...other, published: false, title: 'Revisión nueva' } });
  await as(student);
  check((await call('exams')).some(e => e.title === scheduled.title), 'Conservar la versión original en curso');
  now = scheduled.closesAt;
  const late = await call('submit', { ...p, seq: 3, answers: {} });
  check(late.status === 'expired' && late.answers[q1] === 1, 'No se reciben respuestas en el cierre');
  await as(admin);
  check((await call('review', p)).media.length === 1, 'Imagen sin duplicados');
  now += 8 * 86400000;
  await rejects(call('image', img), /caducada/);
  check(!(await call('review', p)).media.length, 'Borrado de imágenes vencidas');
  await db.resetDemo();
  check(!db.token && !new ExamIADemoClient().token, 'Cierre de la sesión de práctica');
  await as(student);
  check((await call('exams')).length === 1 && !(await call('attempts')).length, 'Reinicio completo');
  return assertions;
}

async function main() {
  if (!process.argv.includes('--browser')) {
    storageHarness();
    require(source);
    console.log('Demo de ExamIA · ' + await checkDemo() + ' comprobaciones correctas con almacenamiento simulado.');
    return;
  }
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>ExamIA demo</title>'
    }));
    await page.goto('https://examia.test/');
    await page.addScriptTag({ path: source });
    console.log('Demo de ExamIA · ' + await page.evaluate(checkDemo) + ' comprobaciones correctas en Chromium.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
