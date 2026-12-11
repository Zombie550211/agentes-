/* aviso-aguinaldo.js — animación de «¡Hoy cae el aguinaldo!» al iniciar sesión.
 *
 * Lo cargan js/layout/topbar-acciones.js y js/layout/sidebar.js en todas las páginas.
 * js/paginas/login.js deja la marca `crm_aguinaldo` en sessionStorage al entrar; aquí se
 * consume: sale una vez por cada inicio de sesión, y SOLO el día del pago (FECHA_PAGO,
 * fecha local del navegador). Pasado ese día no hace nada.
 * Para verla a propósito: cualquier página con ?aguinaldo=1.
 */
(function () {
  'use strict';
  if (window.__avisoAguinaldo || window.PORTAL) return;
  window.__avisoAguinaldo = true;

  var FECHA_PAGO = '2026-12-11';
  var CLAVE = 'crm_aguinaldo';
  var DURACION_MS = 12000;

  function hoy() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  var forzar = /[?&]aguinaldo=1/.test(location.search);
  var marca = false;
  try { marca = sessionStorage.getItem(CLAVE) === '1'; sessionStorage.removeItem(CLAVE); } catch (_) {}
  if (!forzar && !(marca && hoy() === FECHA_PAGO)) return;

  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  function nombre() {
    try {
      var u = JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || '{}');
      var n = String(u.nombre || u.name || u.username || '').trim().split(/\s+/)[0];
      return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : '';
    } catch (_) { return ''; }
  }

  var FRASES = [
    '¡Llegó el día que todos esperábamos!',
    'Tu esfuerzo de todo el año ya viene en camino 💪',
    'Revisa tu cuenta… ¡que se viene lo bueno! 🤑',
    '¡Gracias por cada llamada, cada venta y cada sonrisa!'
  ];

  function mostrar() {
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/css/componentes/aviso-aguinaldo.css?v=20261211a';
    document.head.appendChild(l);

    var fondo = el('div', 'ag-fondo');
    fondo.setAttribute('role', 'dialog');
    fondo.setAttribute('aria-modal', 'true');
    fondo.setAttribute('aria-labelledby', 'ag-titulo');

    // Lluvia de billetes, monedas y confeti
    var lluvia = el('div', 'ag-lluvia');
    lluvia.setAttribute('aria-hidden', 'true');
    var cosas = ['💵', '💰', '🪙', '💸', '🎉', '✨', '💵', '🪙'];
    for (var i = 0; i < 70; i++) {
      var c = el('span', 'ag-cae', cosas[i % cosas.length]);
      c.style.setProperty('--x', (Math.random() * 100).toFixed(1) + 'vw');
      c.style.setProperty('--d', (3 + Math.random() * 4).toFixed(2) + 's');
      c.style.setProperty('--r', (Math.random() * 5).toFixed(2) + 's');
      c.style.setProperty('--s', (0.9 + Math.random() * 1.6).toFixed(2));
      c.style.setProperty('--g', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      lluvia.appendChild(c);
    }
    for (var k = 0; k < 40; k++) {
      var p = el('span', 'ag-confeti');
      p.style.setProperty('--x', (Math.random() * 100).toFixed(1) + 'vw');
      p.style.setProperty('--d', (2.5 + Math.random() * 3).toFixed(2) + 's');
      p.style.setProperty('--r', (Math.random() * 4).toFixed(2) + 's');
      p.style.setProperty('--h', Math.floor(Math.random() * 360));
      lluvia.appendChild(p);
    }
    fondo.appendChild(lluvia);

    var caja = el('div', 'ag-caja');
    caja.appendChild(el('div', 'ag-rayos'));
    var bolsa = el('div', 'ag-bolsa', '💰');
    bolsa.setAttribute('aria-hidden', 'true');
    caja.appendChild(bolsa);

    var n = nombre();
    caja.appendChild(el('div', 'ag-saludo', n ? '¡' + n + ', atención! 📣' : '¡Atención, equipo! 📣'));

    var titulo = el('h2', 'ag-titulo');
    titulo.id = 'ag-titulo';
    titulo.setAttribute('aria-label', '¡Hoy cae el aguinaldo!');
    // Cada palabra va en su propio bloque para que no se parta a media palabra.
    var idx = 0;
    '¡HOY CAE EL AGUINALDO!'.split(' ').forEach(function (palabra, w) {
      if (w) titulo.appendChild(document.createTextNode(' '));
      var bloque = el('span', 'ag-palabra');
      bloque.setAttribute('aria-hidden', 'true');
      for (var j = 0; j < palabra.length; j++) {
        var letra = el('span', 'ag-letra', palabra[j]);
        letra.style.setProperty('--i', idx++);
        bloque.appendChild(letra);
      }
      titulo.appendChild(bloque);
    });
    caja.appendChild(titulo);

    var frase = el('p', 'ag-frase', FRASES[0]);
    caja.appendChild(frase);
    var fi = 0;
    var tFrase = setInterval(function () {
      fi = (fi + 1) % FRASES.length;
      frase.classList.remove('ag-frase-in');
      void frase.offsetWidth;
      frase.textContent = FRASES[fi];
      frase.classList.add('ag-frase-in');
    }, 2600);

    var btn = el('button', 'ag-btn', '¡A celebrar se ha dicho! 🎉');
    btn.type = 'button';
    caja.appendChild(btn);
    fondo.appendChild(caja);
    document.body.appendChild(fondo);
    btn.focus();

    var cerrado = false;
    function cerrar() {
      if (cerrado) return;
      cerrado = true;
      clearInterval(tFrase);
      clearTimeout(tAuto);
      document.removeEventListener('keydown', tecla);
      fondo.classList.add('ag-sale');
      setTimeout(function () { fondo.remove(); }, 600);
    }
    function tecla(e) { if (e.key === 'Escape') cerrar(); }
    var tAuto = setTimeout(cerrar, DURACION_MS);
    btn.addEventListener('click', cerrar);
    fondo.addEventListener('click', function (e) { if (e.target === fondo) cerrar(); });
    document.addEventListener('keydown', tecla);
  }

  if (document.body) mostrar();
  else document.addEventListener('DOMContentLoaded', mostrar);
})();
