/* ExamIA · The deployed Apps Script requires a Google session before the UPCH challenge. */
'use strict';
window.ExamIAClient = class {
  constructor(config, port) {
    this.url = config.apiUrl;
    this.transport = config.transport || 'bridge';
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(this.url))
      throw new Error('No se pudo abrir ExamIA. Inténtalo de nuevo.');
    this.pending = new Map();
    this.channel = this.random();
    this.key = 'examia-session:' + this.url;
    this.token = '';
    this.selectedEmail = '';
    if (port) {
      this.transport = 'mobile';
      this.peer = port;
      port.onmessage = ({ data }) => this.receive(data);
      this.ready = Promise.resolve();
      return;
    }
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
    if (this.transport === 'mobile') return result;
    try {
      sessionStorage.setItem(this.key, this.token);
    } catch {}
    return result;
  }
  forget() {
    this.token = '';
    if (this.transport === 'mobile') return;
    try {
      sessionStorage.removeItem(this.key);
    } catch {}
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
    clearTimeout(this.transfer);
    this.relay?.close();
    this.relay = this.screen = null;
    this.mobileEmail = this.mobileChallenge = this.mobileMessage = undefined;
    this.selectedEmail = '';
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
  openFrame(nonce) {
    const frame = (this.frame = document.createElement('iframe'));
    frame.hidden = true;
    frame.title = 'Canal seguro de ExamIA';
    frame.referrerPolicy = 'no-referrer';
    frame.src = this.url + '?mode=bridge&nonce=' + nonce;
    document.body.append(frame);
    return frame.contentWindow;
  }
  // Only the Pages frame created directly by our authenticated Apps Script
  // peer can request this port. The active page never shares its session.
  offerMobile(email, challenge, message) {
    this.mobileEmail = email;
    this.mobileChallenge = challenge;
    this.mobileMessage = message;
    if (this.screen && this.peer && email !== undefined)
      this.screen.postMessage({ type: 'examia-mobile' }, location.origin);
  }
  mobileScreen(event, screen, channel) {
    if (event.origin !== location.origin || !this.popup || !screen || !event.source) return;
    try {
      if (event.source.parent !== screen || event.source.top !== this.popup) return;
    } catch {
      return;
    }
    if (event.data.type === 'examia-screen') {
      this.screen = event.source;
      this.offerMobile(this.mobileEmail, this.mobileChallenge, this.mobileMessage);
      return;
    }
    if (
      event.data.type !== 'examia-start-mobile' ||
      event.source !== this.screen ||
      this.peer !== screen ||
      this.relay ||
      this.token ||
      this.mobileEmail === undefined
    )
      return;
    const { port1, port2 } = new MessageChannel();
    this.relay = port1;
    port1.onmessage = async ({ data }) => {
      if (this.channel !== channel || this.relay !== port1 || !data) return;
      if (data.type === 'back') {
        this.disconnect();
        window.dispatchEvent(new Event('examia-return'));
        return;
      }
      if (data.type !== 'request' || typeof data.id !== 'string' || !data.request) return;
      let result;
      try {
        result = await this.bridgeCall(data.request);
      } catch (err) {
        result = { ok: false, error: err.message };
      }
      if (this.relay === port1) port1.postMessage({ id: data.id, result });
    };
    this.screen.postMessage(
      {
        type: 'examia-port',
        email: this.mobileEmail,
        challenge: this.mobileChallenge,
        message: this.mobileMessage,
      },
      location.origin,
      [port2],
    );
    this.mobileEmail = this.mobileChallenge = this.mobileMessage = undefined;
    this.selectedEmail = '';
    window.dispatchEvent(new Event('examia-mobile'));
  }
  connect(mode, identify) {
    const popup = Boolean(mode);
    let channel = (this.channel = this.random());
    return new Promise((resolve, reject) => {
      let root, screen, candidate;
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
      const finish = (peer, origin) => {
        this.peer = peer;
        this.peerOrigin = origin;
        this.cancelHandshake = null;
        clearTimeout(this.handshake);
        clearTimeout(this.transfer);
        resolve();
      };
      this.onMessage = (event) => {
        const m = event.data;
        if (channel !== this.channel || !m) return;
        if (screen && event.origin === location.origin) {
          this.mobileScreen(event, screen, channel);
          return;
        }
        if (!/^https:\/\/([a-z0-9-]+\.)?googleusercontent\.com$/.test(event.origin)) return;
        if (m.type === 'examia-ready' && !this.peer) {
          // Confirm an independent connection before closing the chooser.
          // Discard late messages from either losing window, including RPC replies.
          if (candidate && m.nonce === candidate && sourceMatches(this.frame?.contentWindow, event.source)) {
            clearInterval(this.watcher);
            channel = this.channel = candidate;
            this.popup = this.screen = screen = null;
            event.source.postMessage({ type: 'examia-connected', nonce: channel }, event.origin);
            finish(event.source, event.origin);
            try {
              if (!root.closed) root.close();
            } catch {}
            return;
          }
          if (screen || m.nonce !== channel || !sourceMatches(root, event.source)) return;
          event.source.postMessage({ type: 'examia-connected', nonce: channel }, event.origin);
          if (!popup) return finish(event.source, event.origin);
          // Capture only the explicitly chosen Google account. The subsequent
          // iframe may represent a different default account in this browser.
          this.selectedEmail =
            identify && typeof m.selected === 'string' ? m.selected.trim().toLowerCase() : '';
          screen = event.source;
          clearTimeout(this.handshake);
          candidate = this.random();
          this.openFrame(candidate);
          this.transfer = setTimeout(() => {
            if (channel !== this.channel || this.peer) return;
            this.frame?.remove();
            this.frame = candidate = null;
            if (root.closed) return cancel('Elige una cuenta de Google para continuar.');
            finish(screen, event.origin);
          }, 5000);
          return;
        }
        if (
          m.nonce !== channel ||
          event.source !== this.peer ||
          event.origin !== this.peerOrigin ||
          m.type !== 'examia-result'
        )
          return;
        this.receive(m);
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
        // Google receives only a fixed destination and a fresh channel.
        const destination = new URL(this.url);
        if (mode === 'primary') destination.searchParams.set('authuser', '0');
        if (identify) destination.searchParams.set('intent', 'code');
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
          if (channel !== this.channel || !root.closed || (screen && !this.peer)) return;
          if (!this.peer) return cancel('La selección se cerró. Puedes elegir otra cuenta.');
          const mobile = Boolean(this.relay);
          this.disconnect(false);
          window.dispatchEvent(new Event(mobile ? 'examia-return' : 'examia-disconnected'));
        }, 900);
      } else root = this.openFrame(channel);
    });
  }
  async connectGoogle(popup = false, identify = false) {
    if (this.transport !== 'bridge') return;
    if (this.popup?.closed) this.disconnect(false);
    if (!this.ready) {
      const job = this.connect(popup, identify);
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
      result = await this.bridgeCall(request);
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
  receive({ id, result }) {
    const req = this.pending.get(id);
    if (!req) return;
    clearTimeout(req.timeout);
    this.pending.delete(id);
    req.resolve(result);
  }
  bridgeCall(request) {
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Tiempo de respuesta agotado. No se ha confirmado el guardado.'));
      }, 90000);
      this.pending.set(id, { resolve, reject, timeout });
      if (this.transport === 'mobile') {
        if (!window.top.opener || window.top.opener.closed) {
          clearTimeout(timeout);
          this.pending.delete(id);
          reject(new Error('Se cerró la conexión con ExamIA. Vuelve a ingresar.'));
          return;
        }
        this.peer.postMessage({ type: 'request', id, request });
      } else this.peer.postMessage({ type: 'examia-rpc', nonce: this.channel, id, request }, this.peerOrigin);
    });
  }
};
