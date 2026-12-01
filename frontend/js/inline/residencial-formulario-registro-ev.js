// residencial-formulario-registro-ev.js — manejadores migrados de on*= del HTML residencial/formulario-registro.html.
// Externalizado para quitar 'unsafe-inline' de la CSP. Preserva EXPR, this y event.
document.addEventListener('DOMContentLoaded', function () {
  function _ev(marker, tipo, fn) {
    document.querySelectorAll('[data-ev="' + marker + '"]').forEach(function (el) {
      el.addEventListener(tipo, fn);
    });
  }
  _ev("residencial-formulario-registro-1", "click", function (event) { document.getElementById('img-file-input').click() });
  _ev("residencial-formulario-registro-1", "dragover", function (event) { event.preventDefault();this.classList.add('fr-arrastre') });
  _ev("residencial-formulario-registro-1", "dragleave", function (event) { this.classList.remove('fr-arrastre') });
  _ev("residencial-formulario-registro-1", "drop", function (event) { handleImgDrop(event) });
  _ev("residencial-formulario-registro-2", "click", function (event) { event.stopPropagation();openImgLightbox() });
  _ev("residencial-formulario-registro-3", "click", function (event) { event.stopPropagation();removeImg() });
  _ev("residencial-formulario-registro-4", "change", function (event) { handleImgSelect(event) });
});
