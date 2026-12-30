#!/usr/bin/env node
/* Generate with node tests/build-staff.cjs after editing the public client.
 * --check compares files without writing. --browser tests the in-memory bundle
 * in Chromium with an isolated, fake google.script.run and no external traffic.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
const STAFF = 'apps-script/Staff.html';
const PUBLIC = 'https://ulewis.github.io/ExamIA/';
const config = "window.EXAMIA_CONFIG = Object.freeze({apiUrl:'google-script:examia',transport:'native'});";
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n?/g, '\n');

function embedAssets(source) {
  return source
    .replace(
      /\b(src|href)="(?:\.\/)?(mark|desk)\.svg(?:\?[^"]*)?"/g,
      (_, attr, base) =>
        attr + '="data:image/svg+xml;base64,' + Buffer.from(read(base + '.svg')).toString('base64') + '"',
    )
    .replace(/<a\b[^>]*\bhref="(?:\.\/)?(?:demo\.html|instalar\.html|\.\/)"[^>]*>/gi, (tag) => {
      // HtmlService runs inside a sandbox. Help pages open outside that frame.
      const link = tag.replace(/\s+(?:rel|target)="[^"]*"/gi, '');
      return link.replace(
        /href="([^"]+)"/i,
        (_, value) => 'href="' + new URL(value, PUBLIC).href + '" target="_blank" rel="noopener noreferrer"',
      );
    });
}

function bundle() {
  const names = [];
  const scripts = {
    'config.js': config,
    'cloud-client.js': read('cloud-client.js'),
    'roster.js': read('roster.js'),
    'editor.js': read('editor.js'),
    'boot.js': embedAssets(read('cloud-app.js')),
  };
  // Inline scripts execute immediately. Move the ordered deferred dependencies
  // after the entire DOM. Replace boot.js itself to avoid a second client load.
  let html = embedAssets(read('index.html'))
    .replace(/<link\s+rel="stylesheet"\s+href="(styles|editor)\.css(?:\?[^"]*)?"\s*\/?\s*>/g, (_, base) => {
      const css = read(base + '.css');
      assert.doesNotMatch(css, /<\/style|@import\b|\burl\(/i, 'Hay recursos CSS sin integrar.');
      return '<style>\n' + css + '</style>';
    })
    .replace(
      /^[ \t]*<script\s+defer\s+src="([\w-]+\.js)(?:\?[^"]*)?"\s*><\/script>[ \t]*\n?/gm,
      (_, file) => {
        names.push(file);
        return '';
      },
    );
  assert.deepEqual(names, Object.keys(scripts), 'Revisa los scripts declarados en index.html.');
  assert.equal((html.match(/<style>/g) || []).length, 2, 'Faltan estilos del panel docente.');
  assert.doesNotMatch(
    html,
    /<script\b|<link\s+rel="stylesheet"|\b(?:src|href)="(?!data:|#|https:\/\/)/i,
    'Quedan dependencias relativas en index.html.',
  );
  const blocks = names.map((name) => {
    const js = scripts[name];
    assert.doesNotMatch(js, /<\/script\b/i, 'Cierre de script ambiguo en ' + name);
    new Script(js, { filename: name === 'boot.js' ? 'cloud-app.js' : name });
    return '<script>\n' + js.trimEnd() + '\n</script>';
  });
  assert.equal((html.match(/<\/body>/g) || []).length, 1);
  html = html.replace(
    '<head>',
    '<head>\n    <!-- Generado con node tests/build-staff.cjs. Edita las fuentes y regenera este archivo. -->',
  );
  // A replacer callback preserves dollar signs in the embedded source.
  return html.replace('</body>', () => blocks.join('\n') + '\n  </body>');
}
module.exports = { bundle };

async function smoke(html) {
  const { chromium } = require('playwright');
  const { createGoogleFixture } = require('./google-fixture.cjs');
  const { context, outbox, setupOwner } = createGoogleFixture({
    logger: { log() {}, warn() {}, error() {} },
  });
  const teacher = setupOwner === 'prueba@upch.pe' ? 'ensayo@upch.pe' : 'prueba@upch.pe';
  context.setUser_(
    { email: setupOwner, role: 'administrador' },
    { email: teacher, role: 'docente', active: true },
  );
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
    });
    page.setDefaultTimeout(4500);
    const errors = [],
      calls = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (dialog) => dialog.accept());
    const shell = 'https://owner.test/',
      panel = 'https://staff.example/';
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === shell)
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:none;width:100vw;height:100vh}</style>' +
            '<iframe name="panel" sandbox="allow-same-origin allow-scripts allow-forms allow-modals" src="' +
            panel +
            '"></iframe>',
        });
      if (url === panel) return route.fulfill({ contentType: 'text/html', body: html });
      errors.push('Dependencia externa: ' + url);
      return route.abort();
    });
    // No credentials, Google account or live service is involved. Run the real
    // Apps Script entry point with the test fixture's in-memory Sheets and mail.
    await page.exposeFunction('testRpc', (request) => {
      calls.push(request.action);
      return context.rpc(request);
    });
    await page.addInitScript(() => {
      const blocked = () => {
        throw new DOMException('Almacenamiento bloqueado', 'SecurityError');
      };
      for (const key of ['localStorage', 'sessionStorage', 'indexedDB'])
        Object.defineProperty(window, key, { get: blocked });
      Object.defineProperty(document, 'cookie', { get: blocked, set: blocked });
      Object.defineProperty(navigator, 'mediaDevices', { get: blocked });
      window.google = {
        script: {
          get run() {
            let success, failure;
            return {
              withSuccessHandler(fn) {
                success = fn;
                return this;
              },
              withFailureHandler(fn) {
                failure = fn;
                return this;
              },
              rpc(request) {
                window.testRpc(request).then(success, failure);
              },
            };
          },
        },
      };
    });
    await page.goto(shell);
    const frame = page.frame({ name: 'panel' });
    const field = (s) => frame.locator(s);
    const click = (name) => field('[data-cloud="' + name + '"]').click();
    const fit = async () =>
      assert.ok(
        await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'Desborde horizontal.',
      );
    try {
      await field('[name=mail]').fill(teacher);
      await fit();
      await field('#login-form [type=submit]').click();
      await field('[name=code]').waitFor();
      assert.equal(outbox.length, 1);
      assert.equal(outbox[0].to, teacher);
      await field('[name=code]').fill(outbox[0].body.match(/\b\d{8}\b/)[0]);
      await field('#login-form [type=submit]').click();
      await click('new');
      await field('[data-ed-field=title]').fill('Prueba desde el móvil');
      await field('[data-ed-setting=camera]').check();
      await field('[data-ed-setting=screen]').check();
      await field('[data-ed-action=add]').click();
      await field('[data-ed-item=text]').fill('¿Qué observaste?');
      await field('[data-ed-item=type]').selectOption('text');
      await fit();
      await field('[data-ed-action=save]').click();
      await click('prepare');
      await field('#consent').check();
      await click('begin');
      await field('textarea[data-answer]').fill('Respuesta de prueba');
      await click('finish');
      await field('#nav [data-cloud=logout]').waitFor();
      await click('logout');
      await field('[name=mail]').waitFor();
      for (const action of ['requestCode', 'verifyCode', 'saveExam', 'prepare', 'start', 'submit', 'logout'])
        assert.ok(calls.includes(action), 'Faltó la acción ' + action);
      assert.equal(outbox.length, 1);
      // The administrator has four tabs. A compact row must not absorb the first tab
      // into the row with the account and the sign-out button.
      await field('[name=mail]').fill(setupOwner);
      await field('#login-form [type=submit]').click();
      await field('[name=code]').waitFor();
      assert.equal(outbox.length, 2);
      assert.equal(outbox[1].to, setupOwner);
      await field('[name=code]').fill(outbox[1].body.match(/\b\d{8}\b/)[0]);
      await field('#login-form [type=submit]').click();
      await field('#nav [data-cloud=maintenance]').waitFor();
      for (const width of [320, 360, 375, 390, 768, 1024, 1320]) {
        await page.setViewportSize({ width, height: 844 });
        await frame.waitForFunction((w) => innerWidth === w, width);
        await fit();
        if (width <= 820)
          assert.ok(
            await frame.evaluate(() => {
              const rect = (q) => document.querySelector('#nav ' + q).getBoundingClientRect();
              return (
                rect('[data-cloud=home]').top >= rect('.identity').bottom &&
                rect('[data-cloud=home]').width > 55
              );
            }),
            'Navegación móvil superpuesta.',
          );
      }
      await click('logout');
      await field('[name=mail]').waitFor();
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error({
        calls,
        errors,
        notice: await field('[role=alert]:visible,#toast:visible').allTextContents(),
      });
      throw error;
    }
  } finally {
    await browser.close();
  }
  console.log(
    'Panel docente · inicio, edición, prueba y entrega correctos en Chromium móvil sin almacenamiento ni red.',
  );
}

async function main(args) {
  assert.ok(
    args.every((x) => x === '--check' || x === '--browser'),
    'Opciones válidas: --check y --browser',
  );
  const html = bundle();
  if (args.includes('--check')) {
    assert.ok(
      fs.existsSync(path.join(ROOT, STAFF)) && read(STAFF) === html,
      'Staff.html pendiente de actualización. Ejecuta node tests/build-staff.cjs',
    );
    console.log('Panel docente actualizado.');
  }
  if (args.includes('--browser')) await smoke(html);
  if (!args.length) {
    fs.writeFileSync(path.join(ROOT, STAFF), html);
    console.log(STAFF + ' · ' + Buffer.byteLength(html) + ' bytes.');
  }
}
if (require.main === module)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
