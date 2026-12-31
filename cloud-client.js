/* ExamIA · The deployed Apps Script requires a Google session before the UPCH challenge. */
'use strict';
window.ExamIAClient = class {
  constructor(config) {
    this.url = config.apiUrl;
    this.transport = config.transport || 'bridge';
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(this.url))
      throw new Error('No se pudo abrir ExamIA. Inténtalo de nuevo.');
    this.pending = new Map();
    this.channel = this.random();
    this.key = 'examia-session:' + this.url;
    this.token = '';
    try {
      this.token = sessionStorage.getItem(this.key) || '';
    } catch {}

    if (this.transport === 'bridge') this.ready = null;
    else if (this.transport === 'fetch') this.ready = Promise.resolve();
    else throw new Error('No se pudo abrir la conexión.');
  }
  random() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  }
  async verify(payload) {
    const result = await this.call('verifyCode', payload);
    if (!result?.token || !result.user) throw new Error('No pudimos confirmar el ingreso.');
    this.token = result.token;
    try {
      sessionStorage.setItem(this.key, this.token);
    } catch {}
    return result;
  }
  forget() {
    try {
      sessionStorage.removeItem(this.key);
    } catch {}
    this.token = '';
  }
  async signOut() {
    try {
      await this.call('logout');
    } finally {
      this.forget();
      if (this.transport === 'bridge') this.disconnect();
    }
  }
  disconnect(closePopup = true) {
    const cancel = this.cancelHandshake;
    this.cancelHandshake = null;
    this.channel = null;
    if (cancel) cancel('Se inició otra conexión con Google.');
    clearTimeout(this.handshake);
    clearInterval(this.watcher);
    if (this.onMessage) window.removeEventListener('message', this.onMessage);
    this.frame?.remove();
    if (closePopup && this.popup && !this.popup.closed) this.popup.close();
    this.frame = this.popup = this.peer = this.ready = null;
    for (const item of this.pending.values()) {
      clearTimeout(item.timeout);
      item.reject(new Error('La conexión se interrumpió. Revisa el estado antes de repetir la operación.'));
    }
    this.pending.clear();
  }
  connect(mode) {
    const popup = Boolean(mode);
    const channel = (this.channel = this.random());
    return new Promise((resolve, reject) => {
      let root;
      const sourceMatches = (node, source, depth = 0) => {
        if (!node || !source || depth > 4) return false;
        if (node === source) return true;
        try {
          for (let i = 0; i < node.length; i++)
            if (sourceMatches(node.frames[i], source, depth + 1)) return true;
        } catch {}
        return false;
      };
      const cancel = (message) => reject(Object.assign(new Error(message), { code: 'CONNECT' }));
      this.cancelHandshake = cancel;
      this.onMessage = (event) => {
        const m = event.data;
        if (
          channel !== this.channel ||
          !m ||
          m.nonce !== channel ||
          !/^https:\/\/([a-z0-9-]+\.)?googleusercontent\.com$/.test(event.origin)
        )
          return;
        if (m.type === 'examia-ready' && !this.peer && sourceMatches(root, event.source)) {
          this.peer = event.source;
          this.peerOrigin = event.origin;
          this.cancelHandshake = null;
          clearTimeout(this.handshake);
          this.peer.postMessage({ type: 'examia-connected', nonce: channel }, this.peerOrigin);
          resolve();
          return;
        }
        if (event.source !== this.peer || event.origin !== this.peerOrigin || m.type !== 'examia-result')
          return;
        const req = this.pending.get(m.id);
        if (req) {
          clearTimeout(req.timeout);
          this.pending.delete(m.id);
          req.resolve(m.result);
        }
      };
      window.addEventListener('message', this.onMessage);
      this.handshake = setTimeout(
        () =>
          cancel(
            popup
              ? 'Google no confirmó la conexión. Elige de nuevo o usa la cuenta principal.'
              : 'Elige la cuenta con la que quieres continuar.',
          ),
        popup ? 120000 : 9000,
      );
      if (popup) {
        // Only a fixed destination and a one-time channel go to Google. The
        // invitation, UPCH address and ExamIA session stay in the original tab.
        const destination = new URL(this.url);
        if (mode === 'primary') destination.searchParams.set('authuser', '0');
        destination.searchParams.set('mode', 'popup');
        destination.searchParams.set('nonce', channel);
        const chooser = new URL('https://accounts.google.com/AccountChooser');
        chooser.searchParams.set('continue', destination.href);
        root = this.popup = window.open(
          mode === 'primary' ? destination.href : chooser.href,
          '_blank',
          'popup,width=520,height=720',
        );
        if (!root) return cancel('Permite abrir la ventana de Google y vuelve a intentarlo.');
        this.watcher = setInterval(() => {
          if (channel !== this.channel || !root.closed) return;
          if (!this.peer) return cancel('Si ya elegiste una cuenta, pulsa «Volver a comprobar».');
          this.disconnect(false);
          window.dispatchEvent(new Event('examia-disconnected'));
        }, 900);
      } else {
        const frame = (this.frame = document.createElement('iframe'));
        frame.hidden = true;
        frame.title = 'Canal seguro de ExamIA';
        frame.referrerPolicy = 'no-referrer';
        frame.src = this.url + '?mode=bridge&nonce=' + channel;
        document.body.append(frame);
        root = frame.contentWindow;
      }
    });
  }
  async connectGoogle(popup = false) {
    if (this.transport !== 'bridge') return;
    if (this.popup?.closed) this.disconnect(false);
    if (!this.ready) {
      const job = this.connect(popup);
      this.ready = job;
      try {
        await job;
      } catch (error) {
        if (this.ready === job) this.disconnect();
        throw error;
      }
    } else await this.ready;
  }
  async call(action, payload = {}) {
    await this.connectGoogle();
    const request = { token: this.token, action, payload };
    let result;
    if (this.transport === 'fetch') {
      let r;
      try {
        r = await fetch(this.url, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(90000),
        });
      } catch {
        throw new Error('Sin confirmación del servicio. Verifica tu conexión antes de reintentar.');
      }
      if (!r.ok) throw new Error('El servicio no respondió correctamente.');
      try {
        result = await r.json();
      } catch {
        throw new Error('El servicio de ExamIA no respondió. Intenta más tarde.');
      }
    } else {
      result = await new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        const timeout = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('Tiempo de respuesta agotado. No se ha confirmado el guardado.'));
        }, 90000);
        this.pending.set(id, { resolve, reject, timeout });
        this.peer.postMessage({ type: 'examia-rpc', nonce: this.channel, id, request }, this.peerOrigin);
      });
    }
    if (!result || result.ok !== true) {
      const message = result?.error || 'Respuesta inválida del servidor.';
      if (/^AUTH:/.test(message))
        throw Object.assign(new Error('Tu sesión terminó. Vuelve a ingresar.'), { code: 'AUTH' });
      if (/^BUSY:/.test(message)) throw new Error('El servicio está ocupado. Inténtalo en unos segundos.');
      throw new Error(message);
    }
    this.serverNow = result.serverNow;
    return result.data;
  }
};
