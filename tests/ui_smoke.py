"""Run with Python Playwright, Chromium and Node. No network outside loopback.

The real page, fetch client, IndexedDB and Apps Script source are exercised.
Google services, including the mailboxes, live only in the child process.
Set CHROMIUM_PATH for a custom browser or EXAMIA_TEST_ADMIN for the owner.
"""
import csv
import json
import io
import os
import re
import subprocess
from contextlib import contextmanager
from html import escape
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, unquote
from urllib.request import urlopen

from playwright.sync_api import Frame, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RPC = 'https://script.google.com/macros/s/TEST/exec'
CHOOSER = 'https://accounts.google.com/AccountChooser'
ADMIN = os.getenv('EXAMIA_TEST_ADMIN', 'admin@upch.pe').strip().lower()
# Never assign a target mailbox the same local part as the configured owner.
SYNTHETIC = [f'ensayo{i}@upch.pe' for i in range(8)
             if not ADMIN.startswith((f'ensayo{i}@', f'ensayo{i}+'))]
TEACHER, STUDENT, SECOND, MOBILE, POPUP_TEACHER, POPUP_STUDENT, PC = SYNTHETIC[:7]
TITLE = 'Evaluación de diseño modular'
ANSWER = 'Sustituir un módulo sin reconstruir el sistema.'
FEEDBACK = 'Buena explicación. Incluye un ejemplo en tu siguiente entrega.'
PRIVATE = 'Comentario exclusivo de revisión.'


# Synthetic monitor changes exercise the browser capability gate without
# requesting local screen permissions or recording a real desktop.
DISPLAYS = """
(() => {
  const screens = new EventTarget();
  screens.screens = [{}, {}];
  window.getScreenDetails = async () => screens;
  Object.defineProperty(window.screen, 'isExtended', {get:() => screens.screens.length > 1});
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = options => options.name === 'window-management'
    ? Promise.resolve(Object.assign(new EventTarget(), {state:'granted'}))
    : query(options);
  window.setMockDisplays = count => {
    screens.screens = Array.from({length:count}, () => ({}));
    screens.dispatchEvent(new Event('screenschange'));
    window.screen.dispatchEvent(new Event('change'));
  };
})();
"""


@contextmanager
def server():
    process = subprocess.Popen(
        ['node', 'tests/integration-server.cjs', '0'], cwd=ROOT,
        stdout=subprocess.PIPE, text=True, encoding='utf-8')
    try:
        line = process.stdout.readline()
        address = re.search(r'http://127\.0\.0\.1:\d+', line)
        if not address:
            raise RuntimeError('No se inició el servidor local de ExamIA.')
        yield address[0]
    finally:
        process.terminate()
        process.wait(timeout=5)
        process.stdout.close()


def action(page, name):
    return page.locator(f'[data-cloud="{name}"]')


def download(page, name):
    with page.expect_download() as info:
        action(page, name).click()
    return info.value.path().read_text(encoding='utf-8-sig')


def check_workflow(browser, base):
    app = base + '/ExamIA/'
    errors, unexpected = [], []
    confirmations = []

    bridge = os.environ.get("EXAMIA_TEST_BRIDGE") == "1"
    block_embedded = False
    code_requests = []
    channel = "https://mock-script.googleusercontent.com/channel"
    # Pages allows the Google window to display the public frontend. Only
    # these static assets may be framed, never the loopback API or mailbox.
    frame_assets = {
        'conexion.html', 'index.html', 'styles.css', 'editor.css', 'desk.svg',
        'mark.svg', 'boot.js', 'cloud-client.js', 'cloud-app.js', 'editor.js', 'roster.js',
    }

    def bridge_params(url):
        parts = urlsplit(url)
        assert url.startswith(RPC + '?') and not parts.fragment
        args = parse_qs(parts.query, keep_blank_values=True)
        assert set(args) <= {'mode', 'nonce', 'authuser', 'intent'}
        assert args['mode'] in (['popup'], ['bridge'])
        assert args.get('intent') in (None, ['code'])
        if args['mode'] == ['bridge']:
            assert 'intent' not in args
        assert len(args['nonce']) == 1 and re.fullmatch('[a-f0-9]{64}', args['nonce'][0])
        assert args.get('authuser') in (None, ['0'], ['1'])
        return args

    def intercept(route, selected):
        request = route.request
        if request.url == RPC and request.method == 'POST':
            # Exercise the actual transport and server's doPost, substituting
            # only the URL. The public script host is never contacted.
            response = route.fetch(url=base + '/test-rpc', max_redirects=0)
            route.fulfill(response=response)
        elif bridge and request.url.startswith(CHOOSER + '?'):
            # Both choices are synthetic. Redirect only to the intercepted test RPC.
            args = parse_qs(urlsplit(request.url).query, keep_blank_values=True)
            assert len(args['continue']) == 1
            target = args['continue'][0]
            params = bridge_params(target)
            assert params['mode'] == ['popup'] and 'authuser' not in params
            route.fulfill(content_type='text/html', body=(
                f'<a href="{escape(target)}&amp;authuser=0">Cuenta principal</a>'
                f'<a href="{escape(target)}&amp;authuser=1">Segunda cuenta</a>'))
        elif bridge and request.url.startswith(RPC + '?'):
            args = bridge_params(request.url)
            via_popup = args['mode'] == ['popup']
            if block_embedded and not via_popup:
                return route.fulfill(content_type='text/html',body='<html></html>')
            nonce = args['nonce'][0]
            share = via_popup and args.get('intent') == ['code']
            route.fulfill(content_type='text/html', body=(
                '<meta name="viewport" content="width=device-width, initial-scale=1">'
                '<iframe sandbox="allow-forms allow-same-origin allow-scripts allow-popups allow-downloads allow-modals allow-top-navigation-by-user-activation" '
                'style="position:fixed;inset:0;border:0;width:100vw;height:100vh" '
                f'src="{channel}?nonce={nonce}&popup={int(via_popup)}&share={int(share)}"></iframe>'))
        elif bridge and request.url.startswith(channel+'?nonce='):
            nonce = parse_qs(urlsplit(request.url).query)['nonce'][0]
            template = (ROOT/'apps-script'/'Bridge.html').read_text()
            content = template.replace('<?!= origin ?>',json.dumps(base)).replace('<?!= nonce ?>',json.dumps(nonce))
            via_popup = parse_qs(urlsplit(request.url).query)['popup']==['1']
            content = content.replace('<?!= popup ?>',json.dumps(via_popup)).replace('<?!= page ?>',json.dumps(app))
            # A subsequent silent connection must not replace the chosen account.
            share = parse_qs(urlsplit(request.url).query)['share'] == ['1']
            content = content.replace('<?!= selected ?>', json.dumps(selected if share else ''))
            stub = """<script>
              window.google={script:{run:{
                withSuccessHandler(ok){return {withFailureHandler(err){return {
                  rpc(request){window.mockRPC(request).then(ok,err)}
                }}}}
              }}}
            </script>"""
            route.fulfill(content_type='text/html',body=content.replace('<body>', '<body>'+stub))
        elif request.url.startswith(app) and urlsplit(request.url).path == '/ExamIA/config.js':
            route.fulfill(content_type='text/javascript', body=(
                f'window.EXAMIA_CONFIG={{apiUrl:"{RPC}",transport:"{"bridge" if bridge else "fetch"}"}};'))
        elif request.url.startswith(app):
            name = urlsplit(request.url).path.removeprefix('/ExamIA/') or 'index.html'
            if bridge and name in frame_assets and request.frame.parent_frame:
                route.fulfill(path=ROOT / name)
            else:
                route.continue_()
        else:
            unexpected.append(urlsplit(request.url).hostname)
            route.abort()

    def open_page(fragment='', mobile=False, displays=False, selected=''):
        context = browser.new_context(
            locale='es-PE', timezone_id='America/Lima', service_workers='block',
            is_mobile=mobile, has_touch=mobile,
            user_agent=('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
                        'Chrome/135.0.0.0 Mobile Safari/537.36' if mobile else
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                        'Chrome/135.0.0.0 Safari/537.36'),
            viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 860})
        if displays:
            context.add_init_script(script=DISPLAYS)
        context.set_default_timeout(7000)
        context.route('**/*', lambda route: intercept(route, selected))
        if bridge:
            def relay(data):
                if data['action'] == 'requestCode':
                    code_requests.append(data['payload']['email'])
                with urlopen(base + '/test-rpc', data=json.dumps(data).encode(), timeout=5) as res:
                    return json.load(res)
            context.expose_function('mockRPC', relay)
        context.on('page', lambda opened: opened.on(
            'pageerror', lambda err: (errors.append(err.name), print(err.message[:150]))))
        page = context.new_page()

        def handle_dialog(dialog):
            if dialog.type == 'confirm':
                confirmations.append(dialog.type)
            dialog.accept()

        page.on('dialog', handle_dialog)
        page.goto(app + fragment)
        return page

    def mailbox(page, email):
        if isinstance(page, Frame):
            page = page.page
        response = page.request.get(base + '/test-mail', params={'email': email}, max_redirects=0)
        assert response.ok
        return response.json()

    def login(page, email, role):
        if bridge and not block_embedded and not isinstance(page, Frame):
            expect(page.locator('#login-form[data-google="ready"]')).to_be_visible()
        page.locator('[name=mail]').fill(email)
        page.locator('#login-form button[type=submit]').click()
        redeem(page, email, role)

    def redeem(page, email, role):
        code_input = page.locator('[name=code]')
        expect(code_input).to_be_visible(timeout=12000)
        expect(page.locator('[name=mail]')).to_have_count(0)
        expect(page.locator('#resend')).to_be_disabled()
        codes = [m for m in mailbox(page, email) if m['subject'] == 'Código de acceso a ExamIA UPCH']
        assert len(codes) == 1, 'Se esperaba un solo correo de acceso.'
        code = re.search(r'\b[0-9]{8}\b', codes[0]['body'])
        assert code, 'No se generó un código en el buzón simulado.'
        code_input.fill(code[0])
        page.locator('#login-form button[type=submit]').click()
        expect(page.locator('#nav .identity b')).to_have_text(role)
        assert page.locator('#nav .identity span').inner_text() == email
        if bridge:
            # Mail rate limits could mask a second request from a duplicate handler.
            assert code_requests.count(email) == 1

    def confirmed(page, name):
        total = len(confirmations)
        action(page, name).click()
        assert len(confirmations) == total + 1, 'Falta la confirmación para ' + name

    def choose_google(page, selector, *, cancel=False):
        with page.expect_popup() as opened:
            page.locator(selector).click()
        popup = opened.value
        second = popup.get_by_role('link', name='Segunda cuenta')
        expect(second).to_be_visible()
        assert popup.url.startswith(CHOOSER + '?') and page.url == app
        target = parse_qs(urlsplit(popup.url).query)['continue'][0]
        assert ('intent' in bridge_params(target)) == (selector == '#switch-google')
        url = unquote(unquote(popup.url)).lower()
        assert not re.search(r'@|invitaci[oó]n|[?&](email|authuser|code|token|login_hint)=|\b\d{8}\b', url)
        assert all(link.split('=', 1)[1] not in url for link in links)
        if cancel:
            popup.close()
            return
        if not block_embedded:
            with popup.expect_event('close', timeout=12000):
                second.click()
            assert len(page.context.pages) == 1
            expect(page.locator('#reconnect')).to_have_count(0)
        else:
            second.click()
            expect(popup).to_have_url(re.compile(re.escape(RPC) + r'\?.*authuser=1'))
        assert bridge_params(popup.url)['authuser'] == ['1']
        return popup

    def mobile_form(popup, field='mail'):
        popup.set_viewport_size({'width': 390, 'height': 844})
        view = popup.frame_locator('iframe').frame_locator('iframe')
        expect(view.locator(f'#login-form [name={field}]')).to_be_visible(timeout=15000)
        frame = next(f for f in popup.frames if f.url.startswith(app) and f.locator('#login-form').count())
        assert frame.url == app + '?v=1.3.3#movil'
        assert frame.evaluate('document.documentElement.scrollWidth <= innerWidth && innerWidth <= 390')
        assert not popup.is_closed()
        assert 'Mantén abierta esta ventana' not in frame.locator('body').inner_text()
        return frame

    admin = open_page(mobile=True)
    expect(admin.locator('[name=mail]')).to_be_visible()
    expect(admin.locator('a[href*="script.google.com"]')).to_have_count(0)
    if bridge:
        expect(admin.locator('#switch-google')).to_be_visible()
        assert not code_requests
    admin.locator('[name=mail]').fill('externo@example.org')
    admin.locator('#login-form button[type=submit]').click()
    expect(admin.locator('#login-error')).to_contain_text('@upch.pe')
    assert mailbox(admin, 'externo@example.org') == []
    login(admin, ADMIN, 'administrador')
    for width in [320,360,375,390,768,1024,1320,390]:
        admin.set_viewport_size({'width':width,'height':844})
        assert admin.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if width<=820:
            assert admin.evaluate('''() => {
              const box=sel=>document.querySelector('#nav '+sel).getBoundingClientRect();
              return box('[data-cloud=home]').top>=box('.identity').bottom && box('[data-cloud=home]').width>55;
            }''')
    action(admin, "maintenance").click()
    expect(admin.locator("#view")).to_contain_text("Programación activa")
    action(admin, 'users').click()
    for account in ([TEACHER, POPUP_TEACHER] if bridge else [TEACHER]):
        admin.locator('#user-email').fill(account)
        admin.locator('#user-role').select_option('docente')
        confirmed(admin, 'set-user')
        expect(admin.locator('tbody tr').filter(has_text=account)).to_contain_text('docente')
    print('PASS · Acceso por código, dominio y asignación de docente.')

    assert admin.evaluate('document.documentElement.scrollWidth <= innerWidth')
    print('PASS · Administración y mantenimiento en versión móvil.')
    teacher = open_page(mobile=True)
    login(teacher, TEACHER, 'docente')
    expect(action(teacher, 'users')).to_have_count(0)
    expect(action(teacher, "maintenance")).to_have_count(0)
    action(teacher, 'new').click()
    teacher.locator('[data-ed-field=title]').fill(TITLE)
    teacher.locator('[data-ed-field=course]').fill('Proyecto Integrador')
    teacher.locator('[data-ed-setting=camera]').uncheck()
    teacher.locator('[data-ed-setting=clipboard]').check()
    teacher.locator('#roster').fill(f'Alumno <{STUDENT}>; {STUDENT.upper()}\n{SECOND} | {MOBILE}')
    expect(teacher.locator('#ed-people')).to_have_text('3')
    teacher.locator('[data-ed-action=add]').click()
    first = teacher.locator('[data-ed-question="0"]')
    first.locator('[data-ed-item=text]').fill('Identifica el protocolo de mensajería IoT.')
    first.locator('[data-ed-item=points]').fill('5')
    for n, option in enumerate(['MQTT', 'JPEG', 'PNG', 'MP4']):
        first.locator(f'[data-ed-option="{n}"]').fill(option)
    first.locator('[data-ed-key="0"]').check()
    teacher.locator('[data-ed-action=add]').click()
    second = teacher.locator('[data-ed-question="1"]')
    second.locator('[data-ed-item=type]').select_option('text')
    second.locator('[data-ed-item=text]').fill('Explica una ventaja del diseño modular.')
    second.locator('[data-ed-item=points]').fill('5')
    teacher.locator('[data-ed-field=published]').check()
    assert teacher.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Desborde del editor móvil'
    teacher.locator('[data-ed-action=save]').click()
    expect(teacher.locator('tr[data-state=pending]')).to_have_count(3)
    assert not mailbox(teacher, STUDENT) and not mailbox(teacher, SECOND)
    confirmed(teacher, 'batch')
    expect(teacher.locator('tr[data-state=sent]')).to_have_count(3)
    links = []
    recipients = [STUDENT, SECOND, MOBILE]
    for recipient in recipients:
        messages = mailbox(teacher, recipient)
        assert len(messages) == 1
        message = messages[0]
        assert message['to'] == recipient and not message.get('cc') and not message.get('bcc')
        for other in recipients:
            if recipient != other:
                assert other not in message['body'] and other not in message['htmlBody']
        links.append(re.search(r'#invitacion=[a-f0-9-]{36}\.[a-f0-9]{64}', message['body'])[0])
    assert len(set(links)) == len(recipients)
    report = download(teacher, 'invite-report')
    assert STUDENT in report and SECOND in report and '#invitacion' not in report
    print('PASS · Editor, lista sin duplicados, tres enlaces individuales y reporte.')

    other = open_page(links[0])
    login(other, SECOND, 'estudiante')
    expect(other.locator('.exam-card')).to_contain_text('Abre tu enlace personal')
    expect(other.locator('#consent, [data-answer], [data-cloud=prepare]')).to_have_count(0)
    mobile = open_page(links[2], mobile=True, selected=MOBILE)
    if bridge:
        expect(mobile.locator('[name=mail]')).to_have_value('')
        assert len(mailbox(mobile, MOBILE)) == 1
        assert MOBILE not in code_requests
        choose_google(mobile, '#switch-google')
        redeem(mobile, MOBILE, 'estudiante')
        print('PASS · La cuenta UPCH elegida en el celular recibe un solo código sin escribir el correo.')
    else:
        login(mobile, MOBILE, 'estudiante')
    expect(mobile.locator('#view')).to_contain_text(re.compile('computador|desde una PC|escritorio', re.I))
    expect(mobile.locator('[data-answer], [data-cloud=begin]:enabled')).to_have_count(0)
    student = open_page(links[0], displays=True)
    student.add_init_script("if (!location.search) { window.testRestore=window.getScreenDetails; window.getScreenDetails=undefined; }")
    student.reload()
    if bridge:
        student.locator('[name=mail]').fill(STUDENT)
        choose_google(student, '#switch-google')
        expect(student.locator('[name=mail]')).to_have_value(STUDENT)
        assert len(mailbox(student, STUDENT)) == 1
        assert STUDENT not in code_requests
    login(student, STUDENT, 'estudiante')
    expect(student.locator('#consent')).to_be_visible()
    if bridge:
        print('PASS · Elegir otra cuenta de Google conserva el correo y la invitación.')
    assert not urlsplit(student.url).fragment
    expect(action(student, 'begin')).to_be_disabled()
    expect(student.locator('[data-answer]')).to_have_count(0)
    expect(action(student, 'users')).to_have_count(0)
    student.locator('#consent').check()
    student.evaluate("setMockDisplays(1); window.dispatchEvent(new Event('focus'))")
    expect(action(student, 'displays')).to_be_hidden()
    expect(student.locator('#display-status')).to_contain_text('no puede comprobar')
    expect(action(student, 'begin')).to_be_disabled()
    print('PASS · Navegador sin capacidad de verificar pantallas bloqueado antes de consumir el enlace.')
    student.evaluate("window.getScreenDetails=window.testRestore; setMockDisplays(2)")
    student.evaluate("window.dispatchEvent(new Event('focus'))")
    action(student, 'displays').click()
    expect(action(student, 'begin')).to_be_disabled()
    student.evaluate('setMockDisplays(1)')
    expect(action(student, 'begin')).to_be_enabled()
    action(student, 'begin').click()
    expect(student.locator('#answer-area')).to_be_visible()
    student.evaluate('setMockDisplays(2)')
    expect(student.locator('#answer-area')).to_be_hidden()
    student.evaluate('setMockDisplays(1)')
    expect(student.locator('#answer-area')).to_be_visible()
    student.locator('input[data-answer]').first.check()
    student.locator('textarea[data-answer]').fill(ANSWER)
    student.locator('textarea[data-answer]').evaluate("""element => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'texto de prueba sin registrar');
        element.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, clipboardData}));
    }""")
    expect(student.locator('#count')).to_contain_text('2 de 2')
    assert student.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Desborde en escritorio'
    action(student, 'sync').click()
    expect(student.locator('#sync-state')).to_contain_text('Guardado · ')
    print('PASS · Enlace vinculado al destinatario, consentimiento, PC y monitor único.')

    assert not student.evaluate("Object.keys(sessionStorage).some(k=>k.startsWith('examia:access:'))")
    action(teacher, 'invitations').click()
    used = teacher.locator('tr[data-state=used]')
    expect(used).to_contain_text(STUDENT)
    expect(used.locator('button')).to_have_count(0)
    assert 'Utilizado' in download(teacher, 'invite-report')
    print('PASS · Enlace consumido, sin reenvío y con registro de uso.')
    student.goto(app + '?prueba=recuperacion' + links[0])
    expect(student.locator('#toast')).to_contain_text('ya se utilizó')
    expect(student.locator('#consent')).to_have_count(0)
    expect(student.locator('.exam-card [data-cloud=prepare]')).to_contain_text('Reanudar examen')
    print('PASS · Enlace reabierto en la sesión original rechazado. Reanudar mantiene el intento.')
    student.reload()
    student.locator('.exam-card [data-cloud=prepare]').click()
    student.evaluate('setMockDisplays(1)')
    student.locator('#consent').check()
    action(student, 'displays').click()
    action(student, 'begin').click()
    expect(student.locator('input[data-answer]').first).to_be_checked()
    expect(student.locator('textarea[data-answer]')).to_have_value(ANSWER)
    confirmed(student, 'finish')
    expect(student.locator('#view')).to_contain_text('Comprobante')
    student.locator('#nav [data-cloud=attempts]').click()
    result = student.locator('.result-row')
    expect(result).to_contain_text('Nota pendiente de publicación')
    proof = download(student, 'proof')
    assert TITLE in proof and STUDENT in proof and 'Entregado' in proof
    print('PASS · Recuperación tras recarga, entrega y comprobante descargado.')

    teacher.locator('#nav [data-cloud=attempts]').click()
    action(teacher, 'review').click()
    expect(teacher.locator('#view')).to_contain_text(ANSWER)
    expect(teacher.locator('[data-event][data-type=paste]')).to_have_count(1)
    expect(teacher.locator('[data-event][data-type=display_blocked]')).to_have_count(1)
    expect(teacher.locator('[data-event][data-type=display_restored]')).to_have_count(1)
    teacher.locator('[data-mark]').fill('4')
    teacher.locator('#feedback').fill(FEEDBACK)
    teacher.locator('#review-note').fill(PRIVATE)
    action(teacher, 'grade').click()
    expect(teacher.locator('#toast')).to_contain_text(re.compile('guardad', re.I))
    event_log = download(teacher, 'export-csv')
    assert 'pegar' in event_log.lower() and 'texto de prueba sin registrar' not in event_log
    assert ANSWER in download(teacher, 'export-html')
    teacher.locator('#nav [data-cloud=home]').click()
    action(teacher, 'grades').click()
    expect(teacher.locator('.result-row[data-state=submitted]')).to_contain_text('18 / 20')
    expect(teacher.locator('.result-row[data-state=missing]')).to_have_count(2)
    grade_file = download(teacher, 'grades-csv')
    rows = list(csv.reader(io.StringIO(grade_file)))
    assert len(rows) == 4 and any(STUDENT in row and '18' in row for row in rows)
    student.reload()
    expect(student.locator('.exam-card')).to_be_visible()
    student.locator('#nav [data-cloud=attempts]').click()
    expect(result).to_contain_text('Nota pendiente de publicación')
    assert FEEDBACK not in result.inner_text()
    confirmed(teacher, 'release')
    expect(action(teacher, 'release')).to_contain_text('Ocultar')
    student.locator('#nav [data-cloud=attempts]').click()
    expect(result).to_contain_text('18 / 20')
    expect(result).to_contain_text(FEEDBACK)
    assert PRIVATE not in result.inner_text()
    expect(action(student, 'review')).to_have_count(0)
    other.locator('#nav [data-cloud=attempts]').click()
    expect(other.locator('#filtered-empty')).to_be_visible()
    expect(other.locator('.result-row')).to_have_count(0)
    print('PASS · Revisión, puntaje 9/10 = 18/20, publicación, privacidad e informes.')

    teacher.locator('#nav [data-cloud=home]').click()
    action(teacher, 'prepare').click()
    teacher.locator('#consent').check()
    expect(action(teacher, 'displays')).to_have_count(0)
    action(teacher, 'begin').click()
    expect(teacher.locator('#answer-area')).to_be_visible()
    teacher.locator('input[data-answer]').first.check()
    teacher.locator('textarea[data-answer]').fill('Vista previa')
    confirmed(teacher, 'finish')
    expect(teacher.locator('#view')).to_contain_text('Comprobante')
    teacher.locator('#nav [data-cloud=home]').click()
    action(teacher, 'grades').click()
    expect(teacher.locator('.result-row')).to_have_count(3)
    assert TEACHER not in download(teacher, 'grades-csv')
    print('PASS · Prueba del docente móvil independiente del registro de clase.')

    action(student, 'logout').click()
    expect(student.locator('[name=mail]')).to_be_visible()
    student.reload()
    expect(student.locator('[name=mail]')).to_be_visible()
    if bridge:
        block_embedded = True
        popup_page = open_page(mobile=True, selected=POPUP_TEACHER)
        fallback = open_page(links[1], mobile=True)
        retry = open_page(mobile=True)
        desktop = open_page()
        # This must be the very first view, even when the silent bridge never answers.
        expect(popup_page.locator('[name=mail]')).to_be_visible(timeout=3000)
        expect(popup_page.locator('#switch-google')).to_be_visible()
        assert popup_page.url == app
        assert POPUP_TEACHER not in code_requests and not mailbox(popup_page, POPUP_TEACHER)
        popup = choose_google(popup_page, '#switch-google')
        panel = mobile_form(popup, 'code')
        expect(popup_page.locator('#login-form')).to_have_count(0)
        if os.environ.get('EXAMIA_MOBILE_REVIEW'):
            popup.screenshot(path=os.environ['EXAMIA_MOBILE_REVIEW'])
        redeem(panel, POPUP_TEACHER, 'docente')
        expect(action(panel, 'new')).to_be_visible()
        action(panel, 'new').click()
        expect(panel.locator('[data-ed-field=title]')).to_be_visible()
        action(panel, 'logout').click()
        expect(panel.locator('[name=mail]')).to_be_visible()
        expect(panel.locator('#nav')).to_be_hidden()
        assert popup_page.url == app and not popup.is_closed()
        popup_page.context.close()
        print('PASS · Conexión incrustada bloqueada en móvil, código, panel docente y salida en la misma ventana.')
        choose_google(fallback, '#switch-google', cancel=True)
        expect(fallback.locator('#primary-google')).to_be_enabled(timeout=12000)
        assert POPUP_STUDENT not in code_requests
        with fallback.expect_popup() as primary:
            fallback.locator('#primary-google').click()
        panel = mobile_form(primary.value)
        assert bridge_params(primary.value.url)['authuser'] == ['0']
        assert bridge_params(primary.value.url)['intent'] == ['code']
        login(panel, POPUP_STUDENT, 'estudiante')
        expect(panel.locator('#view')).to_contain_text('Necesitas una computadora')
        expect(panel.locator('[data-answer], [data-cloud=begin]:enabled')).to_have_count(0)
        assert fallback.url == app
        fallback.context.close()
        print('PASS · Cancelar, usar la cuenta principal y bloquear el examen en celular durante el acceso alternativo.')
        desktop.locator('[name=mail]').fill(PC)
        assert PC not in code_requests
        pc_popup = choose_google(desktop, '#login-form button[type=submit]')
        expect(desktop.locator('[name=code]')).to_be_visible(timeout=12000)
        expect(pc_popup.frame_locator('iframe').frame_locator('iframe').locator('#go')).to_be_visible(timeout=9000)
        redeem(desktop, PC, 'estudiante')
        print('PASS · Recibir código conserva el correo escrito y completa el envío al confirmar Google.')
        assert desktop.url == app and not pc_popup.is_closed()
        expect(retry.locator('#check-google')).to_be_visible(timeout=15000)
        expect(retry.locator('#check-google')).to_be_enabled(timeout=15000)
        block_embedded = False
        retry.locator('#check-google').click()
        expect(retry.locator('#login-form[data-google="ready"] [name=mail]')).to_be_visible()
        assert len(retry.context.pages) == 1
        retry.context.close()
        pc_popup.close()
        expect(desktop.locator('#reconnect')).to_be_visible()
        desktop.locator('#reconnect .secondary').click()
        expect(desktop.locator('#reconnect')).to_have_count(0)
        action(desktop,'logout').click()
        expect(desktop.locator('[name=mail]')).to_be_visible()
        assert sorted(code_requests) == sorted([ADMIN, *SYNTHETIC[:7]])
        print('PASS · Acceso alternativo en PC, reconexión y salida sin abandonar Pages.')
    assert not errors, 'Se produjeron errores de JavaScript en la interfaz.'
    assert not unexpected, 'Se bloqueó una solicitud externa inesperada.'
    print('PASS · Cierre de sesión, sin llamadas externas ni errores JavaScript.')


if __name__ == '__main__':
    with server() as base_url, sync_playwright() as playwright:
        chromium = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        try:
            check_workflow(chromium, base_url)
        finally:
            chromium.close()
