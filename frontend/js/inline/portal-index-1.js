// portal-index-1.js — extraído del <script> en línea de portal/index.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* Login del portal (POST /api/portal/login). Con sesión abierta, directo al inicio. */
(function () {
  'use strict';
  var INICIO = '/portal/inicio.html';
  var $ = function (id) { return document.getElementById(id); };

  fetch('/api/portal/me', { credentials: 'include' }).then(function (r) { if (r.ok) location.replace(INICIO); });

  function error(msg) {
    $('alerta-texto').textContent = msg;
    $('alerta').classList.add('show');
  }

  $('pw-ver').addEventListener('click', function () {
    var p = $('password'), ver = p.type === 'password';
    p.type = ver ? 'text' : 'password';
    $('pw-icono').className = 'fas ' + (ver ? 'fa-eye' : 'fa-eye-slash');
  });

  $('form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var u = $('username').value.trim(), p = $('password').value;
    $('alerta').classList.remove('show');
    if (!u || !p) { error('Escribe tu usuario y tu contraseña.'); return; }
    var b = $('entrar');
    b.disabled = true;
    b.classList.add('loading');
    try {
      var r = await fetch('/api/portal/login', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p }),
      });
      if (r.ok) { location.replace(INICIO); return; }
      var d = await r.json().catch(function () { return {}; });
      error(r.status === 429 ? (typeof d.detail === 'string' ? d.detail : 'Demasiados intentos. Espera un minuto.')
        : 'Usuario o contraseña incorrectos.');
    } catch (_) {
      error('No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.');
    }
    b.disabled = false;
    b.classList.remove('loading');
  });
})();
