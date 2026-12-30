'use strict';
const assert = require('node:assert/strict');
require('../roster.js');
const mixed = parseRoster(
  'Nombre;Correo\r\n"Ana, L." <ANA@upch.pe>; Carlos <carlos@upch.pe>\tana@upch.pe, D@upch.pe | e@upch.pe/f@upch.pe  g@upch.pe\ncorreo@otro.pe +abc@upch.pe rosa@@upch.pe a..b@upch.pe maria@upch.pe.ejemplo',
);
assert.deepEqual(mixed.emails, [
  'ana@upch.pe',
  'carlos@upch.pe',
  'd@upch.pe',
  'e@upch.pe',
  'f@upch.pe',
  'g@upch.pe',
]);
assert.deepEqual(mixed.duplicates, ['ana@upch.pe']);
assert.equal(mixed.invalid.length, 5);
assert.equal(
  parseRoster(Array.from({ length: 300 }, (_, i) => 'alumno' + i + '@upch.pe').join('\n')).emails.length,
  300,
);
assert.deepEqual(parseRoster('mailto:demo+uno@upch.pe、dos@upch.pe;vacío@upch.pe').emails, [
  'demo+uno@upch.pe',
  'dos@upch.pe',
]);
console.log(
  'PASS padrón de 300, CSV, tabulaciones, listas con nombres, separadores mixtos, duplicados y dominios',
);
assert.deepEqual(parseRoster('a@upch.pe—b@upch.pe:c@upch.pe').emails, [
  'a@upch.pe',
  'b@upch.pe',
  'c@upch.pe',
]);
