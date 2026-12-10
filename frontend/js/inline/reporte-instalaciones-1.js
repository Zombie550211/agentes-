// reporte-instalaciones-1.js — sesión de la página Reporte de instalaciones (CSP sin 'unsafe-inline').
// La cabecera (menú e iconos) la reutiliza; sin sesión, al login.
window.__sesion = fetch('/api/auth/verify-server', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : { authenticated: false }; })
      .then(function (d) { if (!d.authenticated) { location.replace('/login.html'); } return d; })
      .catch(function () { location.replace('/login.html'); return {}; });
