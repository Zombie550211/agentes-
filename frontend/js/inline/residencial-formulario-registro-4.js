// residencial-formulario-registro-4.js — extraído del <script> en línea de residencial/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function() {
    try {
      const shouldSilence = typeof localStorage !== 'undefined' && localStorage.getItem('silenceLogs') === '1';
      if (shouldSilence && typeof console !== 'undefined') {
        const noop = function(){};
        console.log = noop;
        console.info = noop;
      }
    } catch (e) {}
  })();
