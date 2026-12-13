/**
 * Menú superior del CRM: las opciones del sidebar (js/layout/sidebar.js) agrupadas en
 * 6 botones con desplegable. Por ahora lo usa la página de inicio; está pensado para
 * sustituir al sidebar en el resto de páginas.
 *
 * La página aporta:  <nav id="topnav"></nav>
 * y window.__sesion (promesa con la respuesta de /api/auth/verify-server) si ya la tiene;
 * si no, la pide este módulo.
 *
 * Visibilidad según el perfil y el rol del usuario (no según la página en la que está):
 *  - sección: la del usuario (líneas si su equipo o su rol dicen "línea"; si no,
 *    residencial). Ve las opciones de su sección y las comunes; administración, back
 *    office y los roles de mercado (Rol_icon, Rol_bamo) ven las dos.
 *  - acciones: si la sesión trae `acciones` (Roles y permisos, rbac.py), cada opción con
 *    `accion` solo se ve con esa acción marcada, y «menu.ambas_secciones» muestra las dos
 *    secciones. Lo de abajo es la regla anterior por rol, que queda de respaldo.
 *  - rol: algunas opciones solo para administración ('admin': Facturación y Permisos, cuyas
 *    APIs exigen ADMIN_ROLES), para administración y back office ('gestion': Tiempo
 *    laboral) o para ellos y los supervisores ('equipo': Llamadas y Ventas por Team).
 * Un grupo sin opciones visibles no se muestra. Es solo navegación: cada página y su API
 * vuelven a comprobar el permiso.
 */
(function () {
  'use strict';

  // ── Temporada navideña ─────────────────────────────────────────────────────────────────
  // Del 1 de noviembre al 7 de enero (fecha del equipo). Fuera de ella el CRM vuelve solo a
  // su diseño normal: <html class="sin-navidad"> y no se carga la decoración. Para probar:
  // ?navidad=0 (apagada) o ?navidad=1 (encendida) en la dirección.
  function esNavidad(d) {
    var forzar = /[?&]navidad=([01])/.exec(location.search);
    if (forzar) return forzar[1] === '1';
    d = d || new Date();
    var mes = d.getMonth() + 1;
    return mes === 11 || mes === 12 || (mes === 1 && d.getDate() <= 7);
  }
  window.crmEsNavidad = esNavidad;
  if (!esNavidad()) document.documentElement.classList.add('sin-navidad');
  // Imágenes navideñas con su versión normal en data-sin-navidad (logos).
  function imagenesSinNavidad() {
    if (esNavidad()) return;
    document.querySelectorAll('img[data-sin-navidad]').forEach(function (i) {
      i.src = i.getAttribute('data-sin-navidad');
    });
  }
  // Portal de facturación (js/portal/portal.js): sin la sesión del CRM, este script no aplica.
  if (window.PORTAL) return;

  // seccion: 'res' (residencial), 'lin' (líneas) o 'comun' (todos).
  var GRUPOS = [
    { label: 'Clientes y ventas', items: [
      { label: 'Inicio', href: '/ventas/inicio.html', seccion: 'res' },
      { label: 'Formulario', href: '/ventas/formulario-registro.html', seccion: 'res' },
      { label: 'Transferir llamada', href: '/ventas/transferencia.html', seccion: 'res' },
      { label: 'Lista de Clientes', href: '/ventas/costumer.html', seccion: 'res' },
      { label: 'Reporte de instalaciones', href: '/ventas/reporte-instalaciones.html', seccion: 'res', roles: 'admin', accion: 'ventas.status_administrador' },
      { label: 'Promociones activas', href: '/ventas/promociones-validas.html', seccion: 'res' },
      { label: 'Llamadas y Ventas por Team', href: '/ventas/llamadas-ventas.html', seccion: 'res', roles: 'equipo', accion: 'llamadas_ventas.ver' },
    ] },
    { label: 'Estadísticas y productividad', items: [
      { label: 'Productividad B.O', href: '/estadisticas/productividad-bo.html', seccion: 'res' },
      { label: 'Estadísticas', href: '/estadisticas/estadisticas.html', seccion: 'res' },
      { label: 'Productividad', href: '/estadisticas/productividad.html', seccion: 'res' },
      { label: 'El Semáforo', href: '/estadisticas/semaforo.html', seccion: 'res' },
      { label: 'Monitoreo', href: '/estadisticas/monitoreo.html', seccion: 'res' },
      { label: 'Auditoría de llamadas', href: '/estadisticas/auditoria.html', seccion: 'res', roles: 'auditor' },
      { label: 'Consolidado', href: '/estadisticas/consolidado.html', seccion: 'res' },
    ] },
    { label: 'Ranking residencial', items: [
      // sub: opciones que se abren a un lado al pasar el cursor (o al enfocar con el teclado).
      { label: 'Ranking de Ventas', href: '/ranking/ranking.html', seccion: 'res', sub: [
        { label: 'Ranking Activaciones', href: '/ranking/ranking.html?vista=activaciones', seccion: 'res' },
      ] },
      { label: 'Reglas y Puntajes', href: '/ranking/reglas.html', seccion: 'res' },
      { label: 'Tabla de Puntaje', href: '/ranking/tabla-puntaje.html', seccion: 'res' },
      { label: 'Empleado del Mes', href: '/ranking/empleado-mes.html', seccion: 'res' },
    ] },
    { label: 'Facturación y comisiones', items: [
      { label: 'Facturación', href: '/facturacion/facturacion.html', seccion: 'res', roles: 'admin', accion: 'facturacion.residencial' },
      { label: 'Recibos Google Ads', href: '/facturacion/recibos-google.html', seccion: 'res', roles: 'admin', accion: 'recibos.google' },
      { label: 'Comisión', href: '/facturacion/comisiones.html', seccion: 'res' },
    ] },
    { label: 'Administración y personal', items: [
      { label: 'Permisos', href: '/admin/crear-cuenta.html', seccion: 'res', roles: 'admin', accion: 'usuarios.gestionar' },
      { label: 'Tiempo laboral', href: '/admin/tiempo-laboral.html', seccion: 'res', roles: 'gestion', accion: 'usuarios.ver_lista' },
      { label: 'Horarios', href: '/admin/horarios.html', seccion: 'comun' },
      // Chat desactivado por ahora (ver js/layout/sidebar.js).
    ] },
    { label: 'Servicios móviles', items: [
      { label: 'Inicio de móviles', href: '/lineas/inicio.html', seccion: 'lin' },
      { label: 'Nuevo Lead', href: '/lineas/lead.html', seccion: 'lin' },
      { label: 'Transferir llamada', href: '/lineas/transferencia.html', seccion: 'lin' },
      { label: 'Customer Líneas', href: '/lineas/costumer.html', seccion: 'lin' },
      { label: 'Estadísticas Líneas', href: '/lineas/estadisticas.html', seccion: 'lin' },
      { label: 'Ranking Líneas', href: '/lineas/ranking.html', seccion: 'lin' },
      { label: 'Consolidado Líneas', href: '/lineas/consolidado.html', seccion: 'lin' },
    ] },
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normPath(p) { return String(p || '').replace(/\/index\.html$/, '/').replace(/\/+$/, '') || '/'; }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  // Mismos roles que ADMIN_ROLES del backend (deps.py).
  function esAdmin(role) { var r = norm(role); return r === 'admin' || r === 'administrador' || r === 'administrativo' || r === 'administrator'; }
  function esSupervisor(role) { return norm(role).indexOf('supervisor') >= 0; }
  function esBackoffice(role) { var r = norm(role); return r.indexOf('backoffice') >= 0 || r.indexOf('back office') >= 0 || r.indexOf('back_office') >= 0 || r === 'bo'; }
  // Roles de mercado (Rol_icon, Rol_bamo): en el backend tienen acceso a Residencial y a
  // Líneas (routers/lineas/lineas.py → _is_admin_bo_lineas), así que ven las dos secciones.
  function esMercado(role) { var r = norm(role).replace(/[\s-]/g, '_'); return r.indexOf('rol_icon') >= 0 || r.indexOf('rol_bamo') >= 0 || r === 'icon' || r === 'bamo'; }
  function seccionDe(u) { return (norm(u.team).indexOf('linea') >= 0 || norm(u.role).indexOf('linea') >= 0) ? 'lin' : 'res'; }
  function visible(it, u) {
    if (!u) return it.seccion === 'comun';            // aún sin sesión: solo lo común
    // 'auditor': Auditoría de llamadas, solo Monitoreo (verify-server → user.auditor).
    if (it.roles === 'auditor') return !!u.auditor;
    // Con las acciones de Roles y permisos (las manda /api/auth/verify-server), el menú
    // muestra lo que el rol tiene marcado en Permisos → «Qué puede hacer cada rol».
    if (Array.isArray(u.acciones)) {
      if (it.accion && u.acciones.indexOf(it.accion) < 0) return false;
      return u.acciones.indexOf('menu.ambas_secciones') >= 0 || it.seccion === 'comun' || it.seccion === seccionDe(u);
    }
    // Sin acciones (sesión antigua o servidor anterior): regla por rol de siempre.
    var gestion = esAdmin(u.role) || esBackoffice(u.role);
    if (it.roles === 'admin' && !esAdmin(u.role)) return false;
    if (it.roles === 'gestion' && !gestion) return false;
    if (it.roles === 'equipo' && !gestion && !esSupervisor(u.role)) return false;
    return gestion || esMercado(u.role) || it.seccion === 'comun' || it.seccion === seccionDe(u);
  }

  // ¿El enlace es la página actual? Compara la ruta y, si el enlace lleva ?vista=..., también
  // esa vista (Ranking de Ventas y Ranking Activaciones son la misma página con otra vista).
  function esActual(href, ruta) {
    var partes = String(href).split('?'), vista = /[?&]vista=([^&]*)/.exec(location.search);
    if (normPath(partes[0]) !== ruta) return false;
    var suya = /(?:^|&)vista=([^&]*)/.exec(partes[1] || '');
    return (suya ? suya[1] : '') === (vista ? vista[1] : '');
  }
  function enlace(it, ruta, clase) {
    var act = esActual(it.href, ruta);
    return '<a href="' + esc(it.href) + '" class="' + clase + (act ? ' tn-item-activo' : '') + '"' +
      (act ? ' aria-current="page"' : '') + '>' + esc(it.label) + '</a>';
  }

  function render(nav, sesion) {
    var ruta = normPath(location.pathname);
    var u = sesion && sesion.user;                     // /api/auth/verify-server → { user: {...} }
    var n = 0;
    nav.innerHTML = GRUPOS.map(function (g) {
      var items = g.items.filter(function (it) { return visible(it, u); });
      if (!items.length) return '';
      var activo = items.some(function (it) { return normPath(it.href.split('?')[0]) === ruta; });
      var id = 'tn-menu-' + (n++);
      return '<div class="tn-grupo' + (activo ? ' tn-activo' : '') + '">' +
        '<button type="button" class="tn-btn" aria-expanded="false" aria-controls="' + id + '">' +
          esc(g.label) + '<i class="ph ph-caret-down" aria-hidden="true"></i></button>' +
        '<div class="tn-menu" id="' + id + '" hidden>' + items.map(function (it) {
          var sub = (it.sub || []).filter(function (s) { return visible(s, u); });
          if (!sub.length) return enlace(it, ruta, 'tn-item');
          var subAct = sub.some(function (s) { return esActual(s.href, ruta); });
          return '<div class="tn-con-sub' + (subAct ? ' tn-sub-activo' : '') + '">' +
            enlace(it, ruta, 'tn-item tn-item-sub') +
            '<div class="tn-submenu" role="group" aria-label="' + esc(it.label) + '">' +
              sub.map(function (s) { return enlace(s, ruta, 'tn-item'); }).join('') +
            '</div></div>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function cerrarTodos(nav, salvo) {
    nav.querySelectorAll('.tn-grupo').forEach(function (g) {
      if (g === salvo) return;
      g.querySelector('.tn-btn').setAttribute('aria-expanded', 'false');
      g.querySelector('.tn-menu').hidden = true;
    });
  }

  function iniciar(nav) {
    var sesion = window.__sesion || fetch('/api/auth/verify-server', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    render(nav, null);   // primero lo común a todos; al saber el rol se completa
    Promise.resolve(sesion).then(function (s) { render(nav, s); });

    nav.addEventListener('click', function (e) {
      var btn = e.target.closest('.tn-btn');
      if (!btn) return;
      var grupo = btn.parentElement, abrir = btn.getAttribute('aria-expanded') !== 'true';
      cerrarTodos(nav, grupo);
      btn.setAttribute('aria-expanded', String(abrir));
      grupo.querySelector('.tn-menu').hidden = !abrir;
      if (abrir) { var p = grupo.querySelector('.tn-item'); if (p && e.detail === 0) p.focus(); }
    });
    document.addEventListener('click', function (e) { if (!nav.contains(e.target)) cerrarTodos(nav); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var abierto = nav.querySelector('.tn-btn[aria-expanded="true"]');
      cerrarTodos(nav);
      if (abierto) abierto.focus();
    });
  }

  // Para Permisos → «Qué puede hacer cada rol»: la matriz sale de estas mismas reglas,
  // así no hay dos listas que se desincronicen.
  window.CRMMenu = { grupos: GRUPOS, visible: visible };

  // Rendimiento de usuarios: mide la carga de esta pantalla en esta PC (js/core/rendimiento.js).
  (function () {
    var sc = document.createElement('script');
    sc.src = '/js/core/rendimiento.js?v=20261105a';
    sc.async = true;
    (document.head || document.documentElement).appendChild(sc);
  })();

  // Decoración navideña de la barra del menú en todas las páginas (js/componentes/
  // guirnalda-navidad.js). Una sola vez aunque la página ya la cargue (Inicio).
  var VER_NAVIDAD = '20261124a';
  function cargarNavidad() {
    if (!document.querySelector('link[href*="guirnalda-navidad.css"]')) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = '/css/componentes/guirnalda-navidad.css?v=' + VER_NAVIDAD;
      document.head.appendChild(l);
    }
    if (!document.querySelector('script[src*="guirnalda-navidad.js"]')) {
      var sc = document.createElement('script');
      sc.src = '/js/componentes/guirnalda-navidad.js?v=' + VER_NAVIDAD;
      document.head.appendChild(sc);
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var nav = document.getElementById('topnav');
    if (nav) iniciar(nav);
    imagenesSinNavidad();
    if (nav && document.querySelector('.in-head') && esNavidad()) cargarNavidad();
  });
})();
