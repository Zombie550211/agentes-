// residencial-llamadas-ventas-2.js — extraído del <script> en línea de residencial/llamadas-ventas.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Pestañas Residencial / Líneas (con teclado: ← →)
  (function () {
    var tabs = [document.getElementById('lv-tab-resi'), document.getElementById('lv-tab-lin')];
    function elegir(t, foco) {
      tabs.forEach(function (x) {
        var on = x === t;
        x.setAttribute('aria-selected', String(on));
        x.tabIndex = on ? 0 : -1;
        document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
      });
      if (foco) t.focus();
      try { sessionStorage.setItem('lv-seccion', t.id); } catch (e) {}
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { elegir(t); });
      t.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); elegir(tabs[(i + 1) % 2], true); }
      });
    });
    try { var g = sessionStorage.getItem('lv-seccion'); if (g && document.getElementById(g)) elegir(document.getElementById(g)); } catch (e) {}
  })();
