// residencial-costumer-ev.js — manejadores migrados de on*= del HTML residencial/costumer.html.
// Externalizado para quitar 'unsafe-inline' de la CSP. Preserva EXPR, this y event.
document.addEventListener('DOMContentLoaded', function () {
  function _ev(marker, tipo, fn) {
    document.querySelectorAll('[data-ev="' + marker + '"]').forEach(function (el) {
      el.addEventListener(tipo, fn);
    });
  }
  _ev("residencial-costumer-1", "click", function (event) { cerrarModal() });
  _ev("residencial-costumer-2", "click", function (event) { liberarDeReservaConAsignacion() });
  _ev("residencial-costumer-3", "click", function (event) { cerrarModal() });
  _ev("residencial-costumer-4", "click", function (event) { guardarCambiosLead() });
  _ev("residencial-costumer-5", "click", function (event) { closeBulkStatusPhoneModal() });
  _ev("residencial-costumer-6", "click", function (event) { switchBulkTab('phone') });
  _ev("residencial-costumer-7", "click", function (event) { switchBulkTab('name') });
  _ev("residencial-costumer-8", "click", function (event) { closeBulkStatusPhoneModal() });
  _ev("residencial-costumer-9", "click", function (event) { executeBulkStatus() });
  _ev("residencial-costumer-10", "click", function (event) { closeCuadraturaModal() });
  _ev("residencial-costumer-11", "click", function (event) { switchCuadMode('puntaje') });
  _ev("residencial-costumer-12", "click", function (event) { switchCuadMode('telefonos') });
  _ev("residencial-costumer-13", "click", function (event) { switchCuadTab(this) });
  _ev("residencial-costumer-14", "click", function (event) { switchCuadTab(this) });
  _ev("residencial-costumer-15", "click", function (event) { switchCuadTab(this) });
  _ev("residencial-costumer-16", "click", function (event) { switchCuadTab(this) });
  _ev("residencial-costumer-17", "click", function (event) { closeCuadraturaModal() });
  _ev("residencial-costumer-18", "click", function (event) { limpiarCuadratura() });
  _ev("residencial-costumer-19", "click", function (event) { limpiarCuadraturaTelefonos() });
  _ev("residencial-costumer-20", "click", function (event) { ejecutarCuadratura() });
  _ev("residencial-costumer-21", "click", function (event) { ejecutarCuadraturaTelefonos() });
  _ev("residencial-costumer-22", "error", function (event) { void 0 });
  _ev("residencial-costumer-23", "click", function (event) { if(event.target===this)window.closeEditModal() });
});
