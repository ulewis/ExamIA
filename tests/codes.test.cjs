'use strict';
const assert = require('node:assert/strict');
const { createGoogleFixture } = require('./google-fixture.cjs');
let clock = Date.now();
const { context: api, props, tables, cache, outbox, mail } = createGoogleFixture({ now: () => clock });
const email = 'alumno.prueba@upch.pe';
function issue(who) {
  const res = api.rpc({ action: 'requestCode', payload: { email: who } });
  assert.equal(res.ok, true, res.error);
  const code = outbox.at(-1).body.match(/\b\d{8}\b/)[0];
  return { email: who, code, challengeId: res.data.challengeId };
}
function verify(payload) {
  return api.rpc({ action: 'verifyCode', payload }).ok;
}
const original = api.Utilities.computeHmacSha256Signature;
let block = 0;
api.Utilities.computeHmacSha256Signature = (msg, key) =>
  msg.startsWith('generate:') ? [0, 0, 0, block] : original(msg, key);
const first = issue(email);
assert.equal(first.code, '00000000');
assert.ok(verify(first));
assert.ok(!verify(first));
const ledger = tables.get('CodeHistory');
assert.equal(ledger.getLastRow(), 2);
assert.ok(!JSON.stringify(ledger.rows).includes(email));
assert.ok(!JSON.stringify(ledger.rows).includes(first.code));
clock += 366 * 86400000;
cache.clear();
api.setupExamIA_();
assert.ok(!verify(first));
assert.equal(api.rpc({ action: 'requestCode', payload: { email: 'otro@upch.pe' } }).ok, false);
assert.equal(outbox.length, 1);
assert.equal(ledger.getLastRow(), 2);
console.log(
  'PASS · Una colisión forzada después de 366 días y de reinicializar el servicio no reemite un código.',
);
block++;
mail.error = true;
assert.equal(api.rpc({ action: 'requestCode', payload: { email } }).ok, false);
assert.equal(ledger.getLastRow(), 3);
mail.error = false;
clock += 61000;
assert.equal(api.rpc({ action: 'requestCode', payload: { email } }).ok, false);
assert.equal(outbox.length, 1);
block++;
clock += 61000;
const second = issue(email);
assert.notEqual(second.code, first.code);
assert.equal(verify({ ...second, code: first.code }), false);
assert.ok(verify(second));
console.log('PASS · Una emisión fallida también queda reservada. El acceso se consume una sola vez.');
api.Utilities.computeHmacSha256Signature = original;
const unique = new Set();
for (let i = 0; i < 300; i++) {
  if (i % 100 === 0) clock += 610000;
  const c = issue('ensayo' + i + '@upch.pe');
  assert.ok(verify(c));
  assert.ok(!verify(c));
  unique.add(c.code);
}
assert.equal(unique.size, 300);
assert.equal(ledger.getLastRow(), 304);
console.log('PASS · 300 códigos de acceso diferentes, 300 verificaciones y 300 reutilizaciones rechazadas.');
delete props.CODE_HISTORY_KEY;
assert.throws(() => api.setupExamIA_(), /historial/);
assert.equal(api.rpc({ action: 'requestCode', payload: { email } }).ok, false);
assert.equal(outbox.length, 302);
assert.ok(!props.CODE_HISTORY_KEY);
console.log('PASS · Un historial sin su clave interrumpe la emisión y no se reinicia solo.');
