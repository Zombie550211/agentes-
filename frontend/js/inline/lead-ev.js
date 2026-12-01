// lead-ev.js — manejadores migrados de on*= del HTML lead.html.
// Externalizado para quitar 'unsafe-inline' de la CSP. Preserva EXPR, this y event.
document.addEventListener('DOMContentLoaded', function () {
  function _ev(marker, tipo, fn) {
    document.querySelectorAll('[data-ev="' + marker + '"]').forEach(function (el) {
      el.addEventListener(tipo, fn);
    });
  }
  _ev("lead-1", "click", function (event) { enviarLead() });
  _ev("lead-2", "click", function (event) { navMes(-1) });
  _ev("lead-3", "click", function (event) { navMes(1) });
  _ev("lead-4", "click", function (event) { verTodos() });
});
