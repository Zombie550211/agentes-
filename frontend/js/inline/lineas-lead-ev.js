// lineas-lead-ev.js — manejadores migrados de on*= del HTML lineas/lead.html.
// Externalizado para quitar 'unsafe-inline' de la CSP. Preserva EXPR, this y event.
document.addEventListener('DOMContentLoaded', function () {
  function _ev(marker, tipo, fn) {
    document.querySelectorAll('[data-ev="' + marker + '"]').forEach(function (el) {
      el.addEventListener(tipo, fn);
    });
  }
  _ev("lineas-lead-1", "dragover", function (event) { event.preventDefault();this.classList.add('encima'); });
  _ev("lineas-lead-1", "dragleave", function (event) { this.classList.remove('encima'); });
  _ev("lineas-lead-1", "drop", function (event) { _llImgDrop(event) });
});
