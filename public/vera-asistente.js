// ──────────────────────────────────────────────────────────────────────────
// Vera asistente — chat con IA real en el onboarding del cliente
//
// Se incluye en las 3 páginas del onboarding (cliente-onboarding,
// datos-cliente, firmar). Botón flotante bottom-right; al abrirse muestra
// un chat con Vera asesora del proceso de onboarding.
//
// Backend: POST /api/vera-reply con body
//   { modo: 'onboarding', token, message, history, pagina_actual }
// Validación: el endpoint valida que `token` sea un envio vigente
// (anti-abuso). El system prompt se carga desde prompts_sistema con
// key 'vera_onboarding' (Sprint 15.23 — empático, didáctico, resolutivo).
//
// Sprint 15.23 — Chat IA real en onboarding.
// ──────────────────────────────────────────────────────────────────────────
(function() {
  if (window.__veraAsistenteInit) return;
  window.__veraAsistenteInit = true;

  const params = new URLSearchParams(window.location.search);
  const TOKEN = params.get('t') || params.get('token') || '';

  // Estado de la conversación (se pierde al refrescar; lo guardamos en
  // sessionStorage para resistir cambios de vista dentro del onboarding).
  const STORAGE_KEY = 'vera_asistente_history_' + (TOKEN ? TOKEN.slice(0, 8) : 'anon');
  let history = leerHistorial();
  let enviando = false;

  function leerHistorial() {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
    } catch { return []; }
  }
  function guardarHistorial() {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-20))); }
    catch {}
  }

  function detectarPagina() {
    const path = window.location.pathname;
    if (path.includes('cliente-onboarding')) return 'home (menú principal de las 3 secciones)';
    if (path.includes('firmar')) {
      const doc = params.get('doc') || '';
      return `firmar documento (${doc || 'contrato'})`;
    }
    if (path.includes('datos-cliente')) {
      const v = params.get('vista') || 'datos';
      const labels = {
        datos:  'datos empresa (paso 1)',
        subir:  'subir documentos (paso 3) — planillas + técnicos',
        firmar: 'firmar documentos (paso 2) — DPA + contrato + políticas',
      };
      return labels[v] || 'portal del cliente';
    }
    return 'desconocida';
  }

  // ── DOM helpers ─────────────────────────────────────────────────────
  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'class')   e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    if (children) (Array.isArray(children) ? children : [children]).forEach(c => {
      if (c == null) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
  }

  // Mini-renderer markdown: **negrita**, listas y saltos de línea.
  function renderMD(text) {
    let html = escapeHtml(text);
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    // Listas con guión al inicio de línea
    html = html.replace(/(^|\n)- (.+?)(?=\n|$)/g, '$1<li>$2</li>');
    if (html.includes('<li>')) {
      html = html.replace(/(<li>.+?<\/li>(?:\s*<li>.+?<\/li>)*)/gs, '<ul>$1</ul>');
    }
    // Saltos de línea dobles → párrafos
    html = html.split(/\n\n+/).map(p => p.startsWith('<') ? p : `<p>${p}</p>`).join('');
    // Saltos simples dentro del párrafo
    html = html.replace(/\n/g, '<br/>');
    return html;
  }

  function inyectarEstilos() {
    if (document.getElementById('vera-asistente-styles')) return;
    const css = `
      .va-toggle {
        position: fixed; bottom: 20px; right: 20px;
        z-index: 2147483640;
        background: #FF6428; color: #fff;
        border: 0; padding: 12px 18px;
        border-radius: 100px; cursor: pointer;
        font-family: 'Nunito', system-ui, sans-serif;
        font-size: 14px; font-weight: 800;
        box-shadow: 0 6px 24px rgba(255,100,40,0.35);
        display: flex; align-items: center; gap: 8px;
        transition: transform 0.15s;
      }
      .va-toggle:hover { transform: translateY(-2px); }
      .va-toggle-icon {
        width: 24px; height: 24px;
        background: #fff;
        border-radius: 50%;
        display: inline-flex; align-items: center; justify-content: center;
        font-size: 13px; font-weight: 800; color: #FF6428;
        overflow: hidden;
      }
      .va-toggle-icon img {
        width: 100%; height: 100%; display: block;
        object-fit: cover;
      }
      .va-toggle.va-cerrar { background: #1a1814; }
      .va-toggle.va-cerrar .va-toggle-icon {
        background: rgba(255,255,255,0.20); color: #fff;
      }

      .va-panel {
        position: fixed; bottom: 84px; right: 20px;
        z-index: 2147483639;
        width: 380px; max-width: calc(100vw - 32px);
        height: 540px; max-height: calc(100vh - 120px);
        background: #fff;
        border: 0.5px solid rgba(26,24,20,0.10);
        border-radius: 16px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.20);
        display: none; flex-direction: column;
        overflow: hidden;
        font-family: 'Nunito', system-ui, sans-serif;
        color: #1a1814;
      }
      .va-panel.abierto { display: flex; }

      .va-header {
        background: #FF6428; color: #fff;
        padding: 14px 16px;
        display: flex; align-items: center; gap: 10px;
      }
      .va-avatar {
        width: 36px; height: 36px; border-radius: 50%;
        background: #fff;
        display: inline-flex; align-items: center; justify-content: center;
        font-size: 18px; font-weight: 800; color: #FF6428;
        overflow: hidden;
        box-shadow: 0 1px 4px rgba(0,0,0,0.15);
      }
      .va-avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }
      .va-header-info { flex: 1; }
      .va-header-name { font-size: 14px; font-weight: 800; }
      .va-header-sub { font-size: 11.5px; color: rgba(255,255,255,0.85); }
      .va-clear {
        background: transparent; border: 0;
        color: rgba(255,255,255,0.85);
        font-size: 11.5px; cursor: pointer; padding: 4px 8px;
        border-radius: 6px;
      }
      .va-clear:hover { background: rgba(255,255,255,0.12); color: #fff; }

      .va-mensajes {
        flex: 1; overflow-y: auto;
        padding: 14px 14px 6px;
        background: #fafaf7;
      }
      .va-msg {
        margin-bottom: 10px;
        display: flex; gap: 8px;
        max-width: 88%;
      }
      .va-msg.user { margin-left: auto; flex-direction: row-reverse; }
      .va-msg-avatar {
        flex: 0 0 26px;
        width: 26px; height: 26px; border-radius: 50%;
        background: #fff;
        border: 0.5px solid rgba(26,24,20,0.10);
        display: inline-flex; align-items: center; justify-content: center;
        overflow: hidden;
        align-self: flex-end;
        margin-bottom: 2px;
      }
      .va-msg-avatar img { width: 100%; height: 100%; display: block; object-fit: cover; }
      .va-msg.user .va-msg-avatar { display: none; }
      .va-msg-bubble {
        padding: 9px 13px;
        border-radius: 14px;
        font-size: 13.5px; line-height: 1.55;
      }
      .va-msg.vera .va-msg-bubble {
        background: #fff;
        border: 0.5px solid rgba(26,24,20,0.10);
        color: #1a1814;
        border-bottom-left-radius: 4px;
      }
      .va-msg.user .va-msg-bubble {
        background: #FF6428;
        color: #fff;
        border-bottom-right-radius: 4px;
      }
      .va-msg-bubble p { margin: 0 0 6px; }
      .va-msg-bubble p:last-child { margin: 0; }
      .va-msg-bubble ul { margin: 6px 0 6px 18px; padding: 0; }
      .va-msg-bubble li { margin-bottom: 3px; }
      .va-msg-bubble strong { font-weight: 800; }

      .va-typing {
        display: inline-flex; gap: 4px; padding: 4px 0;
      }
      .va-typing span {
        width: 6px; height: 6px; border-radius: 50%;
        background: #6B6560;
        animation: va-typing-bounce 1.2s infinite ease-in-out;
      }
      .va-typing span:nth-child(2) { animation-delay: 0.15s; }
      .va-typing span:nth-child(3) { animation-delay: 0.30s; }
      @keyframes va-typing-bounce {
        0%, 80%, 100% { transform: scale(0.7); opacity: 0.4; }
        40%           { transform: scale(1.0); opacity: 1.0; }
      }

      .va-input-wrap {
        border-top: 0.5px solid rgba(26,24,20,0.10);
        padding: 10px 12px;
        background: #fff;
        display: flex; align-items: flex-end; gap: 8px;
      }
      .va-input {
        flex: 1; min-height: 36px; max-height: 120px;
        border: 0.5px solid rgba(26,24,20,0.10);
        border-radius: 10px;
        padding: 8px 12px;
        font-family: inherit;
        font-size: 13.5px;
        resize: none;
        line-height: 1.4;
        background: #fafaf7;
      }
      .va-input:focus {
        outline: none;
        border-color: #FF6428;
        background: #fff;
      }
      .va-send {
        background: #FF6428; color: #fff;
        border: 0; padding: 0 12px;
        height: 36px; border-radius: 10px;
        cursor: pointer;
        font-family: inherit; font-size: 13px; font-weight: 700;
      }
      .va-send:hover { background: #e0551f; }
      .va-send:disabled { opacity: 0.5; cursor: not-allowed; }

      .va-error {
        font-size: 11.5px; color: #b91c1c;
        background: rgba(239, 68, 68, 0.08);
        padding: 6px 10px; border-radius: 6px;
        margin: 0 14px 6px;
      }

      @media (max-width: 480px) {
        .va-panel {
          right: 12px; left: 12px; width: auto;
          bottom: 78px;
          height: calc(100vh - 100px);
        }
        .va-toggle { right: 12px; bottom: 12px; padding: 10px 14px; font-size: 13px; }
      }
    `;
    const style = el('style', { id: 'vera-asistente-styles', type: 'text/css' });
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  function abrirPanel() {
    document.getElementById('va-panel').classList.add('abierto');
    const toggle = document.getElementById('va-toggle');
    toggle.classList.add('va-cerrar');
    toggle.querySelector('.va-toggle-text').textContent = 'Cerrar';
    toggle.querySelector('.va-toggle-icon').innerHTML = '✕';
    // Focus en el input
    setTimeout(() => {
      const inp = document.getElementById('va-input');
      if (inp) inp.focus();
    }, 200);
  }

  function cerrarPanel() {
    document.getElementById('va-panel').classList.remove('abierto');
    const toggle = document.getElementById('va-toggle');
    toggle.classList.remove('va-cerrar');
    toggle.querySelector('.va-toggle-text').textContent = 'Vera te ayuda';
    toggle.querySelector('.va-toggle-icon').innerHTML =
      '<img src="/vera.png" alt="" />';
  }

  function avatarVeraMsg() {
    return el('div', { class: 'va-msg-avatar', 'aria-hidden': 'true' }, [
      el('img', { src: '/vera.png', alt: '' }),
    ]);
  }

  function pintarMensaje(role, content) {
    const mensajes = document.getElementById('va-mensajes');
    const esVera = role !== 'user';
    const claseRole = esVera ? 'vera' : 'user';
    const hijos = [];
    if (esVera) hijos.push(avatarVeraMsg());
    hijos.push(el('div', { class: 'va-msg-bubble', html: renderMD(content) }));
    const div = el('div', { class: `va-msg ${claseRole}` }, hijos);
    mensajes.appendChild(div);
    mensajes.scrollTop = mensajes.scrollHeight;
  }

  function pintarTyping() {
    const mensajes = document.getElementById('va-mensajes');
    const div = el('div', { id: 'va-typing-msg', class: 'va-msg vera' }, [
      avatarVeraMsg(),
      el('div', { class: 'va-msg-bubble' }, [
        el('span', { class: 'va-typing' }, [
          el('span'), el('span'), el('span'),
        ]),
      ]),
    ]);
    mensajes.appendChild(div);
    mensajes.scrollTop = mensajes.scrollHeight;
  }

  function quitarTyping() {
    const t = document.getElementById('va-typing-msg');
    if (t) t.remove();
  }

  function mostrarError(msg) {
    const exist = document.getElementById('va-error');
    if (exist) exist.remove();
    const err = el('div', { id: 'va-error', class: 'va-error' }, '⚠ ' + msg);
    const wrap = document.getElementById('va-mensajes');
    wrap.parentNode.insertBefore(err, document.getElementById('va-input-wrap'));
    setTimeout(() => { err.remove(); }, 6000);
  }

  async function enviar() {
    if (enviando) return;
    const inp = document.getElementById('va-input');
    const send = document.getElementById('va-send');
    const texto = inp.value.trim();
    if (!texto) return;

    if (!TOKEN) {
      mostrarError('No se detectó tu enlace de acceso. Refresca la página.');
      return;
    }

    inp.value = '';
    inp.style.height = 'auto';
    enviando = true;
    send.disabled = true;

    pintarMensaje('user', texto);
    history.push({ role: 'user', content: texto });
    guardarHistorial();
    pintarTyping();

    try {
      const r = await fetch('/api/vera-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modo: 'onboarding',
          token: TOKEN,
          message: texto,
          history: history.slice(0, -1), // sin incluir el último mensaje (ya está en `message`)
          pagina_actual: detectarPagina(),
        }),
      });
      quitarTyping();
      const data = await r.json();
      if (!r.ok || !data.reply) {
        throw new Error(data.error || 'No se pudo obtener respuesta');
      }
      pintarMensaje('vera', data.reply);
      history.push({ role: 'assistant', content: data.reply });
      guardarHistorial();
    } catch (e) {
      quitarTyping();
      mostrarError(e.message || 'Error de conexión');
    } finally {
      enviando = false;
      send.disabled = false;
    }
  }

  function limpiarChat() {
    if (!confirm('¿Borrar la conversación actual?')) return;
    history = [];
    guardarHistorial();
    const mensajes = document.getElementById('va-mensajes');
    mensajes.innerHTML = '';
    pintarMensajeBienvenida();
  }

  function pintarMensajeBienvenida() {
    if (history.length > 0) {
      // Reproducir historial existente
      history.forEach(m => pintarMensaje(m.role === 'user' ? 'user' : 'vera', m.content));
      return;
    }
    pintarMensaje('vera',
      'Hola, soy **Vera**. Estoy aquí para acompañarte con el onboarding de tu cuenta.\n\n' +
      'Puedes preguntarme sobre el contrato del piloto, el DPA, las plantillas CSV, ' +
      'cómo firmar electrónicamente o cualquier duda que tengas sobre el proceso. ' +
      '¿En qué te ayudo?'
    );
  }

  function autoExpand(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
  }

  function montar() {
    inyectarEstilos();

    const toggle = el('button', {
      id: 'va-toggle', class: 'va-toggle', type: 'button',
      'aria-label': 'Abrir asistente de Vera',
      onclick: () => {
        const panel = document.getElementById('va-panel');
        if (panel.classList.contains('abierto')) cerrarPanel(); else abrirPanel();
      },
    }, [
      el('span', { class: 'va-toggle-icon' }, [
        el('img', { src: '/vera.png', alt: '' }),
      ]),
      el('span', { class: 'va-toggle-text' }, 'Vera te ayuda'),
    ]);

    const panel = el('div', { id: 'va-panel', class: 'va-panel' }, [
      el('div', { class: 'va-header' }, [
        el('div', { class: 'va-avatar' }, [
          el('img', { src: '/vera.png', alt: '' }),
        ]),
        el('div', { class: 'va-header-info' }, [
          el('div', { class: 'va-header-name' }, 'Vera'),
          el('div', { class: 'va-header-sub' }, 'Asesora de onboarding'),
        ]),
        el('button', { class: 'va-clear', type: 'button', title: 'Borrar conversación', onclick: limpiarChat }, 'Limpiar'),
      ]),
      el('div', { id: 'va-mensajes', class: 'va-mensajes' }),
      el('div', { id: 'va-input-wrap', class: 'va-input-wrap' }, [
        el('textarea', {
          id: 'va-input', class: 'va-input',
          placeholder: 'Escribe tu pregunta…',
          rows: 1,
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); }
          },
          oninput: (e) => autoExpand(e.target),
        }),
        el('button', {
          id: 'va-send', class: 'va-send', type: 'button',
          onclick: enviar,
        }, 'Enviar'),
      ]),
    ]);

    document.body.appendChild(toggle);
    document.body.appendChild(panel);

    pintarMensajeBienvenida();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', montar);
  } else {
    montar();
  }
})();
