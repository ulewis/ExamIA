'use strict';
const { createGoogleFixture } = require('./google-fixture.cjs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
require('../roster.js');
const { context, setupOwner, outbox } = createGoogleFixture();
const call = (action, payload, token) => {
  const r = context.rpc({ action, payload, token });
  assert.ok(r.ok, r.error);
  return r.data;
};
const login = call('requestCode', { email: setupOwner });
const { token } = call('verifyCode', {
  email: setupOwner,
  challengeId: login.challengeId,
  code: outbox.shift().body.match(/\b[0-9]{8}\b/)[0],
});
const addresses = Array.from({ length: 300 }, (_, i) => 'pruebas.' + i + '@upch.pe');
const list = addresses
  .map((email, i) => 'Alumno ' + i + ' <' + email + '>' + [' ', ';', ',', '\t', '\r\n', '|', '/'][i % 7])
  .join('');
const roster = parseRoster(list + addresses[0].toUpperCase());
assert.equal(roster.duplicates.length, 1);
assert.deepEqual(roster.emails, addresses);
const exam = call(
  'saveExam',
  {
    exam: {
      id: randomUUID(),
      title: 'Prueba de grupo',
      course: 'Curso',
      published: true,
      minutes: 20,
      students: roster.emails,
      questions: [{ id: randomUUID(), type: 'text', text: 'Pregunta', points: 20 }],
    },
  },
  token,
);
for (let i = 0; i < 300; i += 6)
  call('sendInvites', { examId: exam.id, emails: addresses.slice(i, i + 6) }, token);
const current = call('invitations', { examId: exam.id }, token);
assert.equal(current.items.filter((x) => x.status === 'sent').length, 300);
assert.equal(outbox.length, 300);
assert.equal(new Set(outbox.map((m) => m.body.match(/#invitacion=([a-f\d.-]+)/)[1])).size, 300);
assert.deepEqual(
  outbox.map((m) => m.to),
  addresses,
);
assert.ok(outbox.every((m) => !m.cc && !m.bcc && !(m.htmlBody + m.body).includes('@upch.pe')));
assert.ok(!JSON.stringify(current).includes('#invitacion'));
call('sendInvites', { examId: exam.id, emails: addresses.slice(0, 6) }, token);
assert.equal(outbox.length, 300);
console.log(
  'PASS 300 destinatarios de prueba, 50 lotes, 300 enlaces distintos y cero duplicados. Sin correo externo.',
);
