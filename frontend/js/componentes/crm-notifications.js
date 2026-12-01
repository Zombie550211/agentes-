'use strict';
// ─────────────────────────────────────────────────────────────
//  crm-notifications.js
//  Sistema global de notificaciones CRM.
//  Se carga en TODAS las páginas vía sidebar-loader.js.
//  - Conecta socket.io y registra al usuario con su rol
//  - Muestra notificaciones estilo card (in-page) en todas las páginas
//  - Emite notificaciones nativas del OS cuando la pestaña está en background
//  - Maneja force-logout emitido por el admin
// ─────────────────────────────────────────────────────────────

(function () {
  // No inicializar dos veces
  if (window.__CRM_NOTIF_LOADED__) return;
  window.__CRM_NOTIF_LOADED__ = true;

  // ── Helpers ────────────────────────────────────────────────
  function getUserData() {
    try { return JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}'); } catch (_) { return {}; }
  }
  function escH(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function redirectToLogin() {
    const base = window.location.pathname.includes('/frontend/') ? '/frontend/login.html' : '/login.html';
    window.location.href = base;
  }

  // ── Card notifications ─────────────────────────────────────
  var _container = null;
  function getContainer() {
    if (!_container || !document.body.contains(_container)) {
      _container = document.createElement('div');
      _container.id = 'crm-notif-stack';
      _container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
      document.body.appendChild(_container);
    }
    return _container;
  }

  var TYPE_CFG = {
    status:  { color: '#a855f7', bg: 'rgba(168, 85, 247, 0.15)', icon: '🔄', label: 'Cambio de Status'  },
    edicion: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', icon: '✏️',  label: 'Lead Editado'      },
    nota:    { color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)', icon: '📝',  label: 'Nota Agregada'     },
    deleted: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)',  icon: '🗑️',  label: 'Lead Eliminado'    },
    info:    { color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)',  icon: 'ℹ️',  label: 'Notificación'      },
    warn:    { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)',  icon: '⚠️',  label: 'Aviso'             },
    chat:    { color: '#6366f1', bg: 'rgba(99, 102, 241, 0.15)',  icon: '💬',  label: 'Mensaje nuevo'     },
    email:   { color: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.15)',  icon: '📧',  label: 'Correo nuevo'      },
  };

  if (!document.getElementById('crm-notif-kf')) {
    var style = document.createElement('style');
    style.id = 'crm-notif-kf';
    style.textContent = '@keyframes crm-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}';
    document.head.appendChild(style);
  }

  function dismissCard(card) {
    card.style.opacity = '0';
    card.style.transform = 'translateX(360px)';
    setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 380);
  }

  window.showCRMNotif = function (tipo, data) {
    var cfg = TYPE_CFG[tipo] || TYPE_CFG.info;
    var actor   = data.actor   || '';
    var cliente = data.cliente || '';
    var detalle = data.detalle || '';
    var extra   = data.extra   || '';
    var hora    = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

    var card = document.createElement('div');
    card.className = 'crm-notif-card';
    card.style.cssText = [
      'pointer-events:all;width:320px;background:rgba(30, 41, 59, 0.7);border-radius:14px;',
      'box-shadow:0 8px 32px rgba(0,0,0,.3);overflow:hidden;display:flex;flex-direction:column;',
      'border:1px solid rgba(255,255,255,0.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);',
      'transform:translateX(360px);transition:transform .35s cubic-bezier(.16,1,.3,1),opacity .35s;opacity:0;',
      'font-family:system-ui,sans-serif;color:#fff;'
    ].join('');

    card.innerHTML = [
      '<div style="height:4px;background:' + cfg.color + '"></div>',
      '<div style="padding:14px 16px;display:flex;gap:12px;align-items:flex-start;">',
        '<div style="width:38px;height:38px;border-radius:10px;background:' + cfg.bg + ';display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0;">' + cfg.icon + '</div>',
        '<div style="flex:1;min-width:0;">',
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:3px;">',
            '<span style="font-size:.72rem;font-weight:700;color:' + cfg.color + ';text-transform:uppercase;letter-spacing:.04em;">' + cfg.label + '</span>',
            '<span style="font-size:.68rem;color:#9ca3af;">' + hora + '</span>',
          '</div>',
          (cliente ? '<div style="font-size:.85rem;font-weight:700;color:#f3f4f6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px;">' + escH(cliente) + '</div>' : ''),
          (actor ? [
            '<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">',
              '<div style="width:20px;height:20px;border-radius:50%;background:' + cfg.color + ';color:#fff;font-size:.62rem;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">' + escH(actor.charAt(0).toUpperCase()) + '</div>',
              '<span style="font-size:.78rem;color:#e5e7eb;font-weight:600;">' + escH(actor) + '</span>',
            '</div>'
          ].join('') : ''),
          (detalle ? '<div style="font-size:.76rem;color:#9ca3af;margin-top:2px;">' + escH(detalle) + '</div>' : ''),
          (extra ? '<div style="font-size:.74rem;color:' + cfg.color + ';font-weight:600;margin-top:4px;padding:3px 8px;background:' + cfg.bg + ';border-radius:6px;display:inline-block;">' + escH(extra) + '</div>' : ''),
        '</div>',
        '<button style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:1rem;padding:0;line-height:1;flex-shrink:0;" data-notif-cerrar="1">✕</button>',
      '</div>',
      '<div style="height:3px;background:' + cfg.color + ';transform-origin:left;animation:crm-shrink 6s linear forwards;"></div>'
    ].join('');

    var cerrar = card.querySelector('[data-notif-cerrar]');
    if (cerrar) cerrar.addEventListener('click', function () { card.remove(); });

    getContainer().appendChild(card);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        card.style.transform = 'translateX(0)';
        card.style.opacity = '1';
      });
    });

    var timer = setTimeout(function () { dismissCard(card); }, 6000);
    card.addEventListener('mouseenter', function () { clearTimeout(timer); });
    card.addEventListener('mouseleave', function () { timer = setTimeout(function () { dismissCard(card); }, 3000); });

    // Notificación nativa del OS (solo cuando la pestaña no está visible)
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification(cfg.label + (cliente ? ' — ' + cliente : ''), { body: (actor ? actor + ': ' : '') + detalle, icon: '/favicon.ico' }); } catch (_) {}
    }
  };

  // Retrocompatibilidad
  window.showWinNotif = function (title, body) {
    window.showCRMNotif('info', { cliente: title, detalle: body, actor: '' });
  };

  // ── Permiso de notificaciones ──────────────────────────────
  function initNotifPermission() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    var banner = document.createElement('div');
    banner.id = 'crm-notif-banner';
    banner.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:99998;background:rgba(30, 27, 75, 0.85);color:#fff;border-radius:12px;padding:14px 18px;display:flex;align-items:center;gap:12px;box-shadow:0 4px 20px rgba(0,0,0,.3);font-size:.82rem;max-width:320px;font-family:system-ui,sans-serif;border:1px solid rgba(255,255,255,0.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);';
    banner.innerHTML = '<span style="font-size:1.3rem">🔔</span><span style="flex:1;line-height:1.4;">Activa las notificaciones para recibir alertas en tiempo real</span><button id="crm-notif-allow" style="background:#6C47FF;color:#fff;border:none;border-radius:8px;padding:6px 14px;font-size:.78rem;font-weight:600;cursor:pointer;white-space:nowrap;">Activar</button><button id="crm-notif-dismiss" style="background:transparent;color:#cbd5e1;border:none;cursor:pointer;font-size:1rem;padding:0 2px;">✕</button>';
    document.body.appendChild(banner);
    document.getElementById('crm-notif-allow').addEventListener('click', function () {
      Notification.requestPermission().then(function (p) {
        banner.remove();
        if (p === 'granted') showCRMNotif('info', { cliente: 'Notificaciones activadas', detalle: 'Recibirás alertas de cambios en tiempo real', actor: '' });
      });
    });
    document.getElementById('crm-notif-dismiss').addEventListener('click', function () { banner.remove(); });
  }

  // ── Popup anuncio único ────────────────────────────────────
  function initAnnouncement() {
    if (localStorage.getItem('crm_notif_announcement_v1')) return;
    setTimeout(function () {
      if (localStorage.getItem('crm_notif_announcement_v1')) return; // doble check
      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);font-family:system-ui,sans-serif;';
      overlay.innerHTML = [
        '<div style="background:rgba(30, 41, 59, 0.7);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(255,255,255,0.15);border-radius:20px;max-width:420px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.4);color:#fff;">',
          '<div style="background:linear-gradient(135deg,rgba(108,71,255,0.8),rgba(168,85,247,0.8));padding:28px 28px 20px;color:#fff;text-align:center;">',
            '<div style="font-size:2.5rem;margin-bottom:8px;">🔔</div>',
            '<div style="font-size:1.2rem;font-weight:700;margin-bottom:4px;">Sistema de Notificaciones</div>',
            '<div style="font-size:.82rem;opacity:.85;">Ya está activo en el CRM — en todas las páginas</div>',
          '</div>',
          '<div style="padding:24px 28px;">',
            '<ul style="list-style:none;padding:0;margin:0 0 20px;display:flex;flex-direction:column;gap:12px;">',
              '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">🔄</span><div><strong style="display:block;font-size:.85rem;color:#f3f4f6;">Cambio de status</strong><span style="font-size:.78rem;color:#9ca3af;">Alerta cuando se modifica el status de un lead</span></div></li>',
              '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">✏️</span><div><strong style="display:block;font-size:.85rem;color:#f3f4f6;">Edición de leads</strong><span style="font-size:.78rem;color:#9ca3af;">Notificación cuando un agente edita información</span></div></li>',
              '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">📝</span><div><strong style="display:block;font-size:.85rem;color:#f3f4f6;">Notas nuevas</strong><span style="font-size:.78rem;color:#9ca3af;">Alerta cuando se agrega una nota a tu cliente</span></div></li>',
              '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">⚡</span><div><strong style="display:block;font-size:.85rem;color:#f3f4f6;">Funciona en todas las páginas</strong><span style="font-size:.78rem;color:#9ca3af;">No necesitas estar en Costumer para recibirlas</span></div></li>',
            '</ul>',
            '<button id="crm-ann-activate" style="width:100%;background:#6C47FF;color:#fff;border:none;border-radius:12px;padding:13px;font-size:.9rem;font-weight:700;cursor:pointer;">Activar notificaciones ahora</button>',
            '<button id="crm-ann-skip" style="width:100%;background:none;border:none;color:#cbd5e1;font-size:.78rem;cursor:pointer;margin-top:8px;padding:6px;">Quizás más tarde</button>',
          '</div>',
        '</div>'
      ].join('');
      document.body.appendChild(overlay);
      document.getElementById('crm-ann-activate').addEventListener('click', function () {
        if ('Notification' in window && Notification.permission === 'default') {
          Notification.requestPermission().then(function (p) {
            if (p === 'granted') showCRMNotif('info', { cliente: 'Notificaciones activadas', detalle: 'Recibirás alertas en tiempo real desde cualquier página', actor: '' });
          });
        }
        localStorage.setItem('crm_notif_announcement_v1', '1');
        overlay.remove();
      });
      document.getElementById('crm-ann-skip').addEventListener('click', function () {
        localStorage.setItem('crm_notif_announcement_v1', '1');
        overlay.remove();
      });
    }, 1500);
  }

  // ── Cambios de status pendientes (ocurridos sin estar conectado) ──
  // Al entrar tras el login se piden los cambios de status aplicados a los
  // clientes del usuario desde su última visita y se muestran como
  // notificación emergente. El timestamp de la última consulta se guarda en
  // localStorage para que cada cambio se muestre una sola vez.
  function initPendingStatusNotifs() {
    var ud = getUserData();
    if (!ud || !(ud.role || ud.rol)) return;

    var KEY = 'crm_status_notif_since';
    var since = localStorage.getItem(KEY) || '';
    var url = '/api/notificaciones/status' + (since ? '?desde=' + encodeURIComponent(since) : '');

    fetch(url, { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.success) return;
        if (data.ahora) localStorage.setItem(KEY, data.ahora);
        var items = data.items || [];
        if (!items.length) return;

        var MAX = 5;
        items.slice(0, MAX).forEach(function (n, i) {
          setTimeout(function () {
            showCRMNotif('status', {
              cliente: n.cliente,
              actor:   n.actor,
              detalle: 'Cambió el status' + (n.seccion === 'lineas' ? ' (Líneas)' : '') + ' mientras no estabas',
              extra:   'Status: ' + (n.old_status ? n.old_status + ' → ' : '') + (n.new_status || '')
            });
          }, 900 + i * 750);
        });
        if (items.length > MAX) {
          setTimeout(function () {
            showCRMNotif('info', {
              cliente: 'Cambios de status',
              detalle: 'Y ' + (items.length - MAX) + ' cambio(s) más desde tu última visita',
              actor: ''
            });
          }, 900 + MAX * 750);
        }
      })
      .catch(function () { /* silencioso */ });
  }

  // ── Socket.io ──────────────────────────────────────────────
  function initSocket() {
    if (window.__CRM_SOCKET__) return;
    if (typeof io !== 'function') return;

    var ud = getUserData();
    var userRole = String(ud.role || ud.rol || '').toLowerCase();
    var userName = ud.username || ud.name || '';

    var socket = io({ transports: ['websocket', 'polling'], withCredentials: true });
    window.__CRM_SOCKET__ = socket;

    socket.on('connect', function () {
      socket.emit('register', { username: userName, role: userRole });
    });

    // Nota agregada al propio lead
    socket.on('note-added', function (p) {
      showCRMNotif('nota', { cliente: p.clientName, actor: p.author, detalle: 'Agregó una nota al lead' });
    });

    // Eventos solo para admins/backoffice
    var isAdmin = ['admin', 'administrador', 'administrator', 'backoffice', 'back office', 'back_office', 'b.o', 'bo'].some(function (r) {
      return userRole === r || userRole.includes(r);
    });

    if (isAdmin) {
      socket.on('lead-updated', function (p) {
        var detalle = p.tipo === 'status'  ? 'Cambió el status del lead'
                    : p.tipo === 'nota'    ? 'Agregó una nota'
                    : 'Editó la información del lead';
        var extra = (p.tipo === 'status' && p.status) ? 'Nuevo status: ' + p.status : '';
        showCRMNotif(p.tipo || 'edicion', { cliente: p.clientName, actor: p.actor, detalle: detalle, extra: extra });
      });

      socket.on('lead-deleted', function (p) {
        showCRMNotif('deleted', { cliente: 'ID ...' + String(p.leadId || '').slice(-6), actor: p.actor, detalle: 'Eliminó un lead del sistema' });
      });
    }

    // Mensajes de chat/correo entrantes — en TODAS las páginas excepto chat.html
    // (en chat.html lo gestiona chat-page.js para evitar duplicados)
    socket.on('chat:message', function (msg) {
      if (msg.to !== userName) return;
      if (window.location.pathname.toLowerCase().includes('chat.html')) return;
      var tipo = (msg.type === 'email') ? 'email' : 'chat';
      var preview = String(msg.body || '').replace(/<[^>]+>/g, '').slice(0, 80);
      showCRMNotif(tipo, {
        cliente: msg.fromName || msg.from || 'Alguien',
        actor:   msg.fromName || msg.from || '',
        detalle: preview || '(mensaje sin texto)',
        extra:   msg.subject ? 'Asunto: ' + msg.subject : ''
      });
    });

    // Force logout emitido por el admin
    socket.on('force-logout', function () {
      showCRMNotif('warn', { cliente: 'Sesión cerrada', detalle: 'El administrador cerró todas las sesiones', actor: '' });
      setTimeout(function () { redirectToLogin(); }, 2500);
    });
  }

  // ── Cargar socket.io si no está disponible aún ─────────────
  function ensureSocketIO(cb) {
    if (typeof io === 'function') { cb(); return; }
    var s = document.createElement('script');
    s.src = '/socket.io/socket.io.js';
    s.onload = cb;
    s.onerror = function () { console.warn('[CRM-NOTIF] socket.io no disponible'); };
    document.head.appendChild(s);
  }

  // ── Inicializar cuando el DOM esté listo ───────────────────
  function init() {
    initNotifPermission();
    initAnnouncement();
    initPendingStatusNotifs();
    ensureSocketIO(initSocket);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
