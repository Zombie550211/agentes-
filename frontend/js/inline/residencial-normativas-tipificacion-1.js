// residencial-normativas-tipificacion-1.js — extraído del <script> en línea de residencial/normativas-tipificacion.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
window.__sesion = fetch('/api/auth/verify-server', { credentials: 'include' })
      .then(function (r) { return r.ok ? r.json() : { authenticated: false }; })
      .then(function (d) { if (!d.authenticated) { location.replace('/login.html'); } return d; })
      .catch(function () { location.replace('/login.html'); return {}; });
