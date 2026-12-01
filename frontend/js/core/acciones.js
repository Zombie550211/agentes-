/**
 * Acciones delegadas: reemplazo de los on*="…" que el JS mete en innerHTML, para poder quitar
 * 'unsafe-inline' de script-src en la CSP (main.py → _CSP).
 *
 *   html += '<button' + CRMAcciones.attr('click', 'openRoleModal', [uid]) + '>Perfil</button>';
 *   CRMAcciones.registrar(['openRoleModal', …]);   // una vez por pantalla
 *
 * - Solo se llaman funciones REGISTRADAS por la pantalla (window[nombre]) o las propias de
 *   este archivo (_acc*), nunca una global cualquiera: un data-on-click inyectado no puede
 *   invocar lo que quiera.
 * - Los argumentos viajan como JSON escapado para atributo: un nombre con comillas ya no
 *   rompe el HTML ni el JS (antes se armaba "fn('…')" a mano → XSS).
 * - Marcadores en los argumentos: CRMAcciones.EL (el elemento, el `this` de antes),
 *   CRMAcciones.EV (el evento), CRMAcciones.CHECKED, CRMAcciones.VALUE.
 * - Opciones: {stop: true} → event.stopPropagation(); {prevent: true} → preventDefault()
 *   (el «return false» de antes); {teclado: true} (solo 'click') → Enter y Espacio también
 *   lo disparan (filas con tabindex).
 * - Escucha en fase de CAPTURA: corre antes que los addEventListener de la página, como
 *   corrían los on*= del elemento, y un stopPropagation de un contenedor no lo deja sordo.
 *   En eventos que burbujean recorre del elemento más interno al más externo (como on*=),
 *   salvo que uno pare la propagación. Los que no burbujean (mouseenter, mouseleave, focus,
 *   blur, error, load) solo actúan sobre el propio elemento.
 */
(function () {
  'use strict';
  if (window.CRMAcciones) return;

  var BURBUJEAN = ['click', 'change', 'input', 'keydown', 'dragstart', 'dragend', 'dragover', 'dragleave', 'drop'];
  var DIRECTOS = ['mouseenter', 'mouseleave', 'focus', 'blur', 'error', 'load'];
  var permitidas = Object.create(null);   // nombre → función propia, o true = window[nombre]
  var EL = { $: 'el' }, EV = { $: 'ev' }, CHECKED = { $: 'checked' }, VALUE = { $: 'value' };

  function escAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function nombreValido(fn) { return typeof fn === 'string' && /^[A-Za-z_$][\w$]*$/.test(fn); }

  /** Atributos (con espacio delante) para pegar en una etiqueta generada. */
  function attr(evento, fn, args, opts) {
    if (!nombreValido(fn)) throw new Error('CRMAcciones: nombre no válido ' + fn);
    var pre = ' data-on-' + evento;
    var s = pre + '="' + fn + '"';
    if (args && args.length) s += pre + '-args="' + escAttr(JSON.stringify(args)) + '"';
    if (opts && opts.stop) s += pre + '-stop="1"';
    if (opts && opts.prevent) s += pre + '-prevent="1"';
    if (opts && opts.teclado) s += ' data-on-teclado="1"';
    return s;
  }

  function registrar(nombres) {
    nombres.forEach(function (n) { if (nombreValido(n) && !permitidas[n]) permitidas[n] = true; });
  }

  function valor(v, el, ev) {
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && '$' in v) {
      if (v.$ === 'el') return el;
      if (v.$ === 'ev') return ev;
      if (v.$ === 'checked') return el.checked;
      if (v.$ === 'value') return el.value;
    }
    return v;
  }

  function llamar(el, tipo, ev) {
    var fn = el.getAttribute('data-on-' + tipo);
    var f = permitidas[fn] === true ? window[fn] : permitidas[fn];
    if (typeof f !== 'function') {
      console.warn('[CRMAcciones] acción no registrada:', fn);
      return;
    }
    var args = [];
    var crudo = el.getAttribute('data-on-' + tipo + '-args');
    if (crudo) {
      try { args = JSON.parse(crudo); } catch (e) { console.warn('[CRMAcciones] args no válidos', crudo); return; }
    }
    if (el.hasAttribute('data-on-' + tipo + '-stop')) ev.stopPropagation();
    if (el.hasAttribute('data-on-' + tipo + '-prevent')) ev.preventDefault();
    f.apply(el, args.map(function (v) { return valor(v, el, ev); }));
  }

  function burbuja(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var tipo = ev.type;
    // Enter / Espacio sobre una fila con tabindex = clic.
    if (tipo === 'keydown' && (ev.key === 'Enter' || ev.key === ' ') &&
        t.hasAttribute('data-on-teclado') && t.hasAttribute('data-on-click')) {
      ev.preventDefault();
      llamar(t, 'click', ev);
    }
    var sel = '[data-on-' + tipo + ']';
    var el = t.closest(sel);
    while (el) {
      llamar(el, tipo, ev);
      if (ev.cancelBubble) break;
      el = el.parentElement && el.parentElement.closest(sel);
    }
  }

  function directo(ev) {
    var t = ev.target;
    if (t && t.hasAttribute && t.hasAttribute('data-on-' + ev.type)) llamar(t, ev.type, ev);
  }

  BURBUJEAN.forEach(function (tipo) { document.addEventListener(tipo, burbuja, true); });
  DIRECTOS.forEach(function (tipo) { document.addEventListener(tipo, directo, true); });

  // ── Acciones comunes (sin registrar en cada pantalla) ──
  // Imagen rota → otra imagen (una sola vez, para no entrar en bucle).
  permitidas._accImgRespaldo = function (el, src) {
    if (el.dataset.accFallo) return;
    el.dataset.accFallo = '1';
    el.src = src;
  };
  // Imagen rota → el contenedor muestra un texto (las iniciales).
  permitidas._accImgTexto = function (el, texto) {
    var p = el.parentNode;
    if (p) p.textContent = texto;
  };
  // Botón que abre el <input type=file> que tiene al lado.
  permitidas._accClicSiguiente = function (el) {
    if (el.nextElementSibling) el.nextElementSibling.click();
  };

  window.CRMAcciones = { attr: attr, registrar: registrar, EL: EL, EV: EV, CHECKED: CHECKED, VALUE: VALUE };
})();
