// residencial-costumer-3.js — extraído del <script> en línea de residencial/costumer.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
document.addEventListener('DOMContentLoaded', function () {
    // Listas desplegables con estilo propio en los filtros y la paginación. Las de la
    // tabla son nativas con estilo (hay cientos y se repintan con cada filtro).
    if (window.Selector) { Selector.auto(document.querySelector('.cl-filtros')); Selector.auto(document.querySelector('.cl-pag')); }
  });
