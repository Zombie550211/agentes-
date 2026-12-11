/**
 * Iconos de la cabecera (ajustes, notificaciones y usuario), cada uno con su menú.
 * Lo usa la página de inicio junto a js/layout/topnav.js.
 *
 * La página aporta:  <div id="topbar-acciones" class="in-iconos"></div>
 * y window.__sesion (promesa de /api/auth/verify-server) si ya la tiene.
 *
 * ── Añadir opciones ──
 * Cada menú es una entrada de ACCIONES; cada opción, una línea en su `items`:
 *   { label: 'Texto', icon: 'ph-clock', href: '/ruta.html' }       → enlace
 *   { label: 'Texto', icon: 'ph-key', accion: 'nombre' }           → función de ACCIONES_JS
 *   roles: 'admin' (sólo administración) | 'gestion' (administración y back office)
 * Una acción sin items y con href es un icono-enlace directo (como el chat).
 * Ocultar una opción por rol es sólo navegación: cada página y su API vuelven a
 * comprobar el permiso.
 */
(function () {
  'use strict';
  // Portal de facturación (js/portal/portal.js): sin la sesión del CRM, este script no aplica.
  if (window.PORTAL) return;

  var ACCIONES = [
    { id: 'ajustes', icon: 'ph-gear-six', label: 'Ajustes', items: [
      { label: 'Nuevo ticket', icon: 'ph-note-pencil', accion: 'ticket' },
      { label: 'Tickets', icon: 'ph-chat-text', href: '/tickets.html' },
      { label: 'Promociones activas', icon: 'ph-megaphone-simple', href: '/ventas/promociones-validas.html' },
      { label: 'Horarios', icon: 'ph-clock', href: '/admin/horarios.html' },
      { label: 'Permisos y cuentas', icon: 'ph-key', href: '/admin/crear-cuenta.html', roles: 'gestion' },
      { label: 'Tiempo laboral', icon: 'ph-clock', href: '/admin/tiempo-laboral.html', roles: 'gestion' },
      { label: 'Usuarios del portal', icon: 'ph-globe', href: '/facturacion/portal-usuarios.html', roles: 'admin' },
    ] },
    // Chat desactivado por ahora (ver js/layout/sidebar.js).
    { id: 'avisos', icon: 'ph-bell', label: 'Notificaciones', panel: 'notificaciones' },
    { id: 'usuario', avatar: true, label: 'Mi cuenta', items: [
      { label: 'Mi horario', icon: 'ph-clock', href: '/admin/horarios.html' },
      { label: 'Cerrar sesión', icon: 'ph-sign-out', accion: 'salir', peligro: true },
    ] },
  ];

  var ACCIONES_JS = {
    // Ventana «Nuevo ticket» (js/componentes/tickets.js, se carga con la cabecera).
    ticket: function () { if (window.CRMTickets) window.CRMTickets.abrir(); },
    salir: function () {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
        .catch(function () {})
        .then(function () { location.replace('/login.html'); });
    },
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); }
  // Mismos criterios que js/layout/topnav.js (y ADMIN_ROLES de deps.py).
  function esAdmin(role) { var r = norm(role); return r === 'admin' || r === 'administrador' || r === 'administrativo' || r === 'administrator'; }
  function esBackoffice(role) { var r = norm(role); return r.indexOf('backoffice') >= 0 || r.indexOf('back office') >= 0 || r.indexOf('back_office') >= 0 || r === 'bo'; }
  function visible(it, u) {
    if (!it.roles) return true;
    if (!u) return false;
    if (it.roles === 'admin') return esAdmin(u.role);
    if (it.roles === 'gestion') return esAdmin(u.role) || esBackoffice(u.role);
    return true;
  }

  // ── Pintado ──
  function boton(a, n, u) {
    var nombre = u ? String(u.name || u.username || '').trim() : '';
    var cara = a.avatar
      ? '<span class="tb-avatar" aria-hidden="true">' + esc(nombre.charAt(0).toUpperCase() || '·') + '</span><i class="ph ph-caret-down tb-caret" aria-hidden="true"></i>'
      : '<i class="ph ' + a.icon + '" aria-hidden="true"></i>' + (a.panel === 'notificaciones' ? '<span class="tb-punto" hidden></span>' : '');
    if (a.href && !a.items && !a.panel) {
      return '<a class="tb-btn" href="' + esc(a.href) + '" title="' + esc(a.label) + '" aria-label="' + esc(a.label) + '">' + cara + '</a>';
    }
    var id = 'tb-menu-' + n;
    var cabecera = a.avatar && u
      ? '<div class="tb-quien"><strong>' + esc(nombre || u.username) + '</strong><span>' + esc(u.role || '') + (u.team ? ' · ' + esc(u.team) : '') + '</span></div>'
      : '<div class="tb-titulo">' + esc(a.label) + '</div>';
    var cuerpo = a.panel === 'notificaciones'
      ? '<div class="tb-avisos" data-avisos><div class="tb-vacio">Cargando…</div></div>'
      : (a.items || []).filter(function (it) { return visible(it, u); }).map(function (it) {
        var ico = it.icon ? '<i class="ph ' + it.icon + '" aria-hidden="true"></i>' : '';
        var cls = 'tb-item' + (it.peligro ? ' tb-peligro' : '');
        return it.accion
          ? '<button type="button" class="' + cls + '" data-accion="' + esc(it.accion) + '">' + ico + esc(it.label) + '</button>'
          : '<a class="' + cls + '" href="' + esc(it.href) + '">' + ico + esc(it.label) + '</a>';
      }).join('');
    return '<div class="tb-grupo" data-id="' + esc(a.id) + '">' +
      '<button type="button" class="tb-btn" aria-haspopup="true" aria-expanded="false" aria-controls="' + id + '" title="' + esc(a.label) + '" aria-label="' + esc(a.label) + '">' + cara + '</button>' +
      '<div class="tb-menu' + (a.panel ? ' tb-panel' : '') + '" id="' + id + '" hidden>' + cabecera + cuerpo + '</div></div>';
  }
  function render(cont, u) {
    cont.innerHTML = ACCIONES.map(function (a, i) { return boton(a, i, u); }).join('');
  }

  // ── Notificaciones: cambios de status de tus clientes (GET /api/notificaciones/status,
  //    últimas 48 h). El punto se enciende si hay alguno posterior a la última vez que se
  //    abrió la campana (se recuerda en este navegador).
  var VISTO = 'crm_campana_vista';
  var avisos = [];
  function leerVisto() { try { return localStorage.getItem(VISTO) || ''; } catch (e) { return ''; } }
  function hace(fecha) {
    var t = Date.parse(String(fecha).replace(' ', 'T') + 'Z');
    if (isNaN(t)) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'Ahora';
    if (m < 60) return 'Hace ' + m + ' min';
    if (m < 1440) return 'Hace ' + Math.floor(m / 60) + ' h';
    return 'Hace ' + Math.floor(m / 1440) + ' d';
  }
  function yoUsuario() {
    try {
      var u = JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || '{}');
      return String(u.username || '').trim().toLowerCase();
    } catch (e) { return ''; }
  }
  function pintarAvisos(cont) {
    var punto = cont.querySelector('.tb-punto'), lista = cont.querySelector('[data-avisos]');
    var visto = leerVisto();
    if (punto) punto.hidden = !avisos.some(function (n) { return String(n.fecha) > visto; });
    if (!lista) return;
    lista.innerHTML = avisos.length ? avisos.map(function (n) {
      if (n.old_status === 'TRANSFERENCIA') {   // transferencia asignada (routers/ventas/transferencias.py)
        return '<a class="tb-aviso" style="color:inherit;text-decoration:none" href="/' + (n.seccion === 'lineas' ? 'lineas' : 'residencial') + '/transferencia.html#trf-hist-title">' +
          '<i class="ph ph-bell-ringing" aria-hidden="true"></i><div>' +
          (n.agente && String(n.agente).trim().toLowerCase() !== yoUsuario()
            ? '<div>Transferencia de <strong>' + esc(n.cliente || 'un cliente') + '</strong> asignada a <strong>' + esc(n.agente) + '</strong></div>'
            : '<div>Te asignaron la transferencia de <strong>' + esc(n.cliente || 'un cliente') + '</strong></div>') +
          '<div class="tb-meta">' + (n.actor ? esc(n.actor) + ' · ' : '') + esc(hace(n.fecha)) + ' · 24 h para gestionarla</div></div></a>';
      }
      return '<div class="tb-aviso"><i class="ph ph-check-circle" aria-hidden="true"></i><div>' +
        '<div><strong>' + esc(n.cliente || 'Cliente') + '</strong> pasó a <strong>' + esc(n.new_status || '—') + '</strong>' +
          (n.seccion === 'lineas' ? ' (Líneas)' : '') + '</div>' +
        '<div class="tb-meta">' + (n.actor ? esc(n.actor) + ' · ' : '') + esc(hace(n.fecha)) + '</div></div></div>';
    }).join('') : '<div class="tb-vacio"><i class="ph ph-bell-slash" aria-hidden="true"></i>Sin novedades en las últimas 48 h.</div>';
  }
  function cargarAvisos(cont) {
    return fetch('/api/notificaciones/status', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { avisos = (d && d.items) || []; pintarAvisos(cont); })
      .catch(function () {
        var l = cont.querySelector('[data-avisos]');
        if (l) l.innerHTML = '<div class="tb-vacio">No se pudieron cargar las notificaciones.</div>';
      });
  }

  // ── Abrir y cerrar ──
  function cerrarTodos(cont, salvo) {
    cont.querySelectorAll('.tb-grupo').forEach(function (g) {
      if (g === salvo) return;
      g.querySelector('.tb-btn').setAttribute('aria-expanded', 'false');
      g.querySelector('.tb-menu').hidden = true;
    });
  }
  function mostrarTourActualizacion() {
    // Cada usuario la ve una vez por actualización: cambiar VERSION_NOVEDADES al publicar otra.
    var VERSION_NOVEDADES = '20261031-transferencias';
    // Se marca al mostrarla (no al cerrarla): sale una sola vez aunque cambie de página o
    // recargue sin tocar «Entendido». La guía del login usa otra clave (crm_guia_login_vista).
    try {
      if (localStorage.getItem('crm_novedades_vistas') === VERSION_NOVEDADES) return;
      localStorage.setItem('crm_novedades_vistas', VERSION_NOVEDADES);
    } catch (_) { return; }
    if (document.getElementById('tour-after-login')) return;

    var style = document.createElement('style');
    style.textContent = `
      #tour-after-login {
        position: fixed; inset: 0; z-index: 99999;
        display: flex; align-items: center; justify-content: center;
        background: rgba(15, 23, 42, 0.18);
        backdrop-filter: blur(2px);
        padding: 20px;
      }
      #tour-after-login .tour-panel {
        width: min(980px, 100%);
        background: rgba(255,255,255,.92);
        border: 1px solid rgba(148,163,184,.25);
        border-radius: 18px;
        box-shadow: 0 18px 42px rgba(15,23,42,.12);
        overflow: hidden;
      }
      #tour-after-login .tour-header {
        background: linear-gradient(135deg, rgba(176,225,245,.9), rgba(221,236,249,.85));
        border-bottom: 1px solid rgba(148,163,184,.20);
        display: flex; align-items: center; justify-content: space-between;
        gap: 12px; padding: 14px 18px;
      }
      #tour-after-login .tour-header .title {
        font-size: 12px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase;
        color: #1d4e89; font-family: 'Montserrat', 'Segoe UI', sans-serif;
      }
      #tour-after-login .tour-header .meta {
        font-size: 12px; font-weight: 700; letter-spacing: .10em; text-transform: uppercase;
        color: rgba(30,41,59,.72); font-family: 'Montserrat', 'Segoe UI', sans-serif;
      }
      #tour-after-login .tour-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
        background: rgba(255,255,255,.8);
      }
      #tour-after-login .tour-card {
        min-height: 205px; padding: 18px 18px 20px; border-right: 1px solid rgba(148,163,184,.22);
        background: rgba(255,255,255,.22);
      }
      #tour-after-login .tour-card:last-child { border-right: none; }
      #tour-after-login .tour-step {
        width: 32px; height: 32px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center;
        background: rgba(169, 214, 255, .3); color: #1c6bbd; font-size: 11px; font-weight: 800;
        margin-bottom: 12px; font-family: 'Montserrat', 'Segoe UI', sans-serif;
      }
      #tour-after-login .tour-card h3 {
        margin: 0 0 10px; font-size: 22px; line-height: 1.15; font-weight: 800; color: #1f2937;
        font-family: 'Montserrat', 'Segoe UI', sans-serif;
      }
      #tour-after-login .tour-card p {
        margin: 0; font-size: 12px; line-height: 1.6; color: rgba(30,41,59,.76);
        font-family: 'Montserrat', 'Segoe UI', sans-serif;
      }
      #tour-after-login .tour-close {
        border: none; border-radius: 999px; background: rgba(15, 23, 42, 0.06); color: #334155;
        width: 28px; height: 28px; font-size: 18px; cursor: pointer;
      }
      #tour-after-login .tour-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      #tour-after-login .tour-grid-4 .tour-card { min-height: 0; border-bottom: 1px solid rgba(148,163,184,.22); }
      #tour-after-login .tour-grid-4 .tour-card:nth-child(2n) { border-right: none; }
      #tour-after-login .tour-card p b { color: #0f172a; }
      #tour-after-login .tour-pie {
        display: flex; justify-content: flex-end; align-items: center; gap: 10px; padding: 14px 18px;
        background: rgba(255,255,255,.9); border-top: 1px solid rgba(148,163,184,.2);
      }
      #tour-after-login .tour-ok, #tour-after-login .tour-ir {
        padding: 9px 16px; font: 600 13px/1 'Montserrat', 'Segoe UI', sans-serif; cursor: pointer; text-decoration: none;
      }
      #tour-after-login .tour-ok { border: 1px solid rgba(0,112,152,.3); background: #fff; color: #004e6b; }
      #tour-after-login .tour-ir { border: 1px solid #007098; background: #007098; color: #fff; }
      #tour-after-login .tour-ok:focus-visible, #tour-after-login .tour-ir:focus-visible, #tour-after-login .tour-close:focus-visible {
        outline: 2px solid #007098; outline-offset: 2px;
      }
      @media (max-width: 760px) {
        #tour-after-login .tour-grid { grid-template-columns: 1fr; }
        #tour-after-login .tour-card { border-right: none; border-bottom: 1px solid rgba(148,163,184,.22); }
        #tour-after-login .tour-card:last-child { border-bottom: none; }
      }
    `;
    style.setAttribute('data-tour-after-login', '1');
    document.head.appendChild(style);

    var panel = document.createElement('div');
    panel.id = 'tour-after-login';
    panel.innerHTML = `
      <div class="tour-panel" role="dialog" aria-modal="true" aria-labelledby="tour-titulo">
        <div class="tour-header">
          <span class="title" id="tour-titulo">Así funciona Transferencias</span>
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="meta">Novedad</span>
            <button type="button" class="tour-close" aria-label="Cerrar guía">×</button>
          </div>
        </div>
        <div class="tour-grid tour-grid-4">
          <article class="tour-card">
            <div class="tour-step">01</div>
            <h3>Se asigna sola</h3>
            <p>Desde Residencial ya no eliges a quién transferir: la llamada va al primer agente de Líneas de la <b>cola</b>. En la cola solo entran los agentes conectados; quien recibe una baja al final y el siguiente pasa arriba.</p>
          </article>
          <article class="tour-card">
            <div class="tour-step">02</div>
            <h3>24 horas protegida</h3>
            <p>Quien la recibe tiene <b>24 h</b> para gestionarla: en la columna «Protegido» corre la cuenta regresiva con un candado. Si llega a 0 sin resultado, el candado se abre y cualquier agente del departamento puede <b>presionar el contador</b> para quedársela.</p>
          </article>
          <article class="tour-card">
            <div class="tour-step">03</div>
            <h3>Tu monedero</h3>
            <p>Cuando una llamada que transferiste se cierra como venta, entra una moneda a tu monedero. Cada línea vale <b>$1</b> si se cierra en los primeros 15 días, <b>$0.50</b> hasta el día 22 y <b>$0.25</b> después.</p>
          </article>
          <article class="tour-card">
            <div class="tour-step">04</div>
            <h3>Avisos con sonido</h3>
            <p>Cuando te asignen una transferencia verás un aviso en cualquier pantalla y en la campana, y <b>sonará una alerta</b>; la moneda del monedero también suena. Ten el volumen encendido: el sonido se activa con tu primer clic en el CRM.</p>
          </article>
        </div>
        <div class="tour-pie">
          <button type="button" class="tour-ok">Entendido</button>
          <a class="tour-ir" href="/ventas/transferencia.html">Ir a Transferencias</a>
        </div>
      </div>
    `;

    function removeTour() {
      try { localStorage.setItem('crm_novedades_vistas', VERSION_NOVEDADES); } catch (_) {}
      var existing = document.getElementById('tour-after-login');
      if (existing) existing.remove();
      var styleTag = document.querySelector('style[data-tour-after-login]');
      if (styleTag) styleTag.remove();
    }

    panel.addEventListener('click', function (event) {
      if (event.target === panel) removeTour();
    });
    panel.querySelector('.tour-close').addEventListener('click', removeTour);
    panel.querySelector('.tour-ok').addEventListener('click', removeTour);
    panel.querySelector('.tour-ir').addEventListener('click', function () {
      try { localStorage.setItem('crm_novedades_vistas', VERSION_NOVEDADES); } catch (_) {}
    });
    // «Ir a Transferencias» lleva a la de su sección; el foco va al botón principal.
    try {
      var uTour = JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || '{}');
      if (/linea/i.test(String(uTour.team || '') + String(uTour.role || ''))) panel.querySelector('.tour-ir').href = '/lineas/transferencia.html';
    } catch (_) {}
    document.body.appendChild(panel);
    panel.querySelector('.tour-ok').focus();

    window.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape') {
        removeTour();
        window.removeEventListener('keydown', onKey);
      }
    }, { once: true });
  }

  function iniciar(cont) {
    var sesion = window.__sesion || fetch('/api/auth/verify-server', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    render(cont, null);
    Promise.resolve(sesion).then(function (s) {
      render(cont, s && s.user);
      cargarAvisos(cont);
      mostrarTourActualizacion();
    });

    cont.addEventListener('click', function (e) {
      var acc = e.target.closest('[data-accion]');
      if (acc) { var f = ACCIONES_JS[acc.dataset.accion]; if (f) f(); cerrarTodos(cont); return; }
      var btn = e.target.closest('.tb-btn[aria-expanded]');
      if (!btn) return;
      var grupo = btn.parentElement, abrir = btn.getAttribute('aria-expanded') !== 'true';
      cerrarTodos(cont, grupo);
      btn.setAttribute('aria-expanded', String(abrir));
      grupo.querySelector('.tb-menu').hidden = !abrir;
      if (abrir && grupo.dataset.id === 'avisos') {
        cargarAvisos(cont).then(function () {
          if (avisos.length) { try { localStorage.setItem(VISTO, String(avisos[0].fecha)); } catch (err) {} }
          var p = cont.querySelector('.tb-punto'); if (p) p.hidden = true;
        });
      }
      if (abrir && e.detail === 0) { var p = grupo.querySelector('.tb-item'); if (p) p.focus(); }
    });
    document.addEventListener('click', function (e) { if (!cont.contains(e.target)) cerrarTodos(cont); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var abierto = cont.querySelector('.tb-btn[aria-expanded="true"]');
      cerrarTodos(cont);
      if (abierto) abierto.focus();
    });
    // La campana se refresca sola cada 2 minutos, solo con la pestaña a la vista (los agentes
    // tienen +15 pestañas abiertas); al volver a una pestaña oculta se pone al día.
    var ultimaCarga = Date.now();
    function refrescar() { ultimaCarga = Date.now(); cargarAvisos(cont); }
    setInterval(function () { if (!document.hidden) refrescar(); }, 120000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Date.now() - ultimaCarga > 120000) refrescar();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var cont = document.getElementById('topbar-acciones');
    if (cont) iniciar(cont);
    // Centro de notificaciones (una conexión en vivo por navegador) y, sobre él, los avisos
    // de faltas de Monitoreo. async=false: se ejecutan en este orden.
    ['/js/core/inactivity-manager.js?v=20261106a', '/js/core/notificaciones.js?v=20261105a', '/js/componentes/aviso-faltas.js?v=20261026d', '/js/componentes/aviso-aguinaldo.js?v=20261211a', '/js/componentes/aviso-transferencias.js?v=20261031b', '/js/componentes/tickets.js?v=20261105a'].forEach(function (src) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      document.head.appendChild(s);
    });
  });
})();
