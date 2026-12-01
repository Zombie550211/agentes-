// residencial-ranking-2.js — extraído del <script> en línea de residencial/ranking.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Copia los nombres y puntos del podio (los scripts rellenan los elementos ocultos).
  document.addEventListener('DOMContentLoaded', function () {
    [
      ['.first-pos .astronaut-name', 'label-first-name'],
      ['.first-pos .astronaut-score', 'label-first-score'],
      ['.second-pos .astronaut-name', 'label-second-name'],
      ['.second-pos .astronaut-score', 'label-second-score'],
      ['.third-pos .astronaut-name', 'label-third-name'],
      ['.third-pos .astronaut-score', 'label-third-score']
    ].forEach(function (par) {
      var src = document.querySelector(par[0]), dest = document.getElementById(par[1]);
      if (!src || !dest) return;
      new MutationObserver(function () {
        if (src.textContent && src.textContent !== '—' && src.textContent !== '0') dest.textContent = src.textContent;
      }).observe(src, { childList: true, characterData: true, subtree: true });
    });
  });
