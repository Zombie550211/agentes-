// residencial-reglas-2.js — extraído del <script> en línea de residencial/reglas.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Índice: marca la sección que se está leyendo.
  document.addEventListener('DOMContentLoaded', function () {
    var enlaces = Array.prototype.slice.call(document.querySelectorAll('.rg-indice a'));
    if (!('IntersectionObserver' in window) || !enlaces.length) return;
    var obs = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (!e.isIntersecting) return;
        enlaces.forEach(function (a) { a.classList.toggle('activo', a.getAttribute('href') === '#' + e.target.id); });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    enlaces.forEach(function (a) { var s = document.querySelector(a.getAttribute('href')); if (s) obs.observe(s); });
  });
