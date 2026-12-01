// residencial-tabla-puntaje-2.js — extraído del <script> en línea de residencial/tabla-puntaje.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* Tabla de puntaje: se arma con el catálogo de Permisos → Servicios y puntajes (GET /api/productos),
   el mismo que usa el CRM para calcular los puntos de cada venta (scoring.score_for). Así, un servicio
   nuevo o un puntaje cambiado aparece aquí solo. Las reglas especiales (XFINITY / DOUBLE PLAY según el
   tipo de servicio) mandan sobre el catálogo y vienen en la misma respuesta. */
(function () {
  'use strict';
  var RIESGOS = [['score_low', 'LOW'], ['score_medium', 'MEDIUM'], ['score_high', 'HIGH'], ['score_na', 'N/A']];
  var productos = [], especiales = [];

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function norm(s) { try { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); } catch (e) { return String(s || '').toLowerCase(); } }
  function fmt(n) { return n == null || isNaN(n) ? '—' : Number(n).toFixed(2); }
  function nivel(n) {
    if (n == null || isNaN(n) || Number(n) <= 0) return 'tp-na';
    return n >= 1.25 ? 'tp-alto' : n >= 0.7 ? 'tp-medio' : 'tp-bajo';
  }
  function pts(n) { return '<span class="tp-pts ' + nivel(n) + '">' + (n == null || Number(n) <= 0 ? 'N/A' : fmt(n)) + '</span>'; }
  // Puntaje fijo (score_base) o, si no hay, uno por riesgo del cliente.
  function celdaPuntos(p) {
    if (p.score_base != null) return pts(p.score_base);
    return '<div class="tp-riesgos">' + RIESGOS.map(function (r) {
      return '<span class="tp-riesgo"><small>' + r[1] + '</small>' + pts(p[r[0]]) + '</span>';
    }).join('') + '</div>';
  }
  function equivalentes(p) { return Array.isArray(p.equivalentes) ? p.equivalentes : []; }
  function texto(p) { return norm([p.servicio, p.categoria, p.tipo, p.sistema].concat(equivalentes(p)).join(' ')); }

  function tarjeta(titulo, chip, cabecera, filas) {
    return '<section class="pg-card in-glass tp-card"><div class="pg-card-head"><h2>' + esc(titulo) + '</h2>' +
      '<span class="pg-chip">' + chip + '</span></div><table class="pg-tbl tp-tbl"><thead><tr>' + cabecera +
      '</tr></thead><tbody>' + filas + '</tbody></table></section>';
  }

  function pintar() {
    var q = norm(document.getElementById('tp-buscar').value.trim());
    var html = '', vistos = 0;

    var esp = especiales.filter(function (e) { return !q || norm(e.tipo + ' ' + e.servicio + ' reglas especiales').indexOf(q) >= 0; });
    if (esp.length) {
      html += tarjeta('Reglas especiales', 'Mandan sobre el catálogo',
        '<th scope="col" class="pg-izq">Servicio</th><th scope="col" class="pg-izq">Si el tipo de servicio es</th><th scope="col" class="tp-col-pts">Puntos</th>',
        esp.map(function (e) {
          return '<tr><th scope="row" class="pg-izq tp-prod">' + esc(e.servicio) + '</th><td class="pg-izq tp-vel">' + esc(e.tipo) + '</td>' +
            '<td class="tp-col-pts">' + pts(e.puntaje) + '</td></tr>';
        }).join(''));
    }

    var grupos = {};
    productos.forEach(function (p) {
      if (q && texto(p).indexOf(q) < 0) return;
      var c = p.categoria || 'Sin categoría';
      (grupos[c] = grupos[c] || []).push(p);
    });
    Object.keys(grupos).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      var filas = grupos[c];
      vistos += filas.length;
      html += tarjeta(c, filas.length + (filas.length === 1 ? ' servicio' : ' servicios'),
        '<th scope="col" class="pg-izq">Servicio</th><th scope="col" class="pg-izq">Tipo</th><th scope="col" class="tp-col-pts">Puntos</th>',
        filas.map(function (p) {
          var eq = equivalentes(p);
          return '<tr><th scope="row" class="pg-izq tp-prod">' + esc(p.servicio) +
            (eq.length ? '<span class="tp-eq">También: ' + esc(eq.join(', ')) + '</span>' : '') + '</th>' +
            '<td class="pg-izq tp-vel">' + (p.tipo ? esc(p.tipo) : '<span class="tp-guion">—</span>') + '</td>' +
            '<td class="tp-col-pts">' + celdaPuntos(p) + '</td></tr>';
        }).join(''));
    });

    document.getElementById('tp-grid').innerHTML = html || '<div class="pg-vacio in-glass">Ningún servicio coincide con la búsqueda</div>';
    document.getElementById('tp-resumen').textContent = q ? vistos + ' de ' + productos.length + ' servicios' : productos.length + ' servicios';
  }

  function error(msg) {
    document.getElementById('tp-grid').innerHTML = '<div class="pg-vacio in-glass">' + esc(msg) + '</div>';
  }

  document.getElementById('tp-buscar').addEventListener('input', pintar);
  document.getElementById('tp-grid').innerHTML = '<div class="pg-vacio in-glass">Cargando el catálogo…</div>';
  fetch('/api/productos', { credentials: 'include' })
    .then(function (r) { if (!r.ok) throw new Error('No se pudo cargar el catálogo (' + r.status + ')'); return r.json(); })
    .then(function (d) {
      // Solo los activos: los mismos que se pueden elegir en el formulario.
      productos = (d.productos || []).filter(function (p) { return p.activo !== false && p.activo !== 0; });
      especiales = d.reglas_especiales || [];
      pintar();
    })
    .catch(function (e) { error(e.message || 'No se pudo cargar el catálogo'); });
})();
