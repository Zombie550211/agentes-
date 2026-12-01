// residencial-productividad-bo-2.js — extraído del <script> en línea de estadisticas/productividad-bo.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function () {
  'use strict';
  var API = '/api/productividad-bo';
  var MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  var DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];

  var sel = new Date();   // día local consultado
  var $ = function (id) { return document.getElementById(id); };

  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function esc(s) { var d = document.createElement('div'); d.textContent = String(s == null ? '' : s); return d.innerHTML; }
  function set(id, v) { var e = $(id); if (e) e.textContent = v; }
  function iniciales(n) { return String(n || '').split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join('').toUpperCase().slice(0, 2) || '?'; }
  function claseStatus(k) { k = String(k || '').toLowerCase(); return ['completed', 'cancelled', 'hold', 'pending'].indexOf(k) >= 0 ? k : 'otro'; }

  function pintarDia() {
    var hoy = ymd(new Date());
    var esHoy = ymd(sel) === hoy;
    var f = $('pb-fecha');
    f.value = ymd(sel);
    f.max = hoy;
    f.title = DIAS[sel.getDay()] + ' ' + sel.getDate() + ' de ' + MESES[sel.getMonth()] + (esHoy ? ' · hoy' : '');
    $('pb-next').disabled = esHoy;
    $('pb-today').disabled = esHoy;
  }

  async function cargar() {
    pintarDia();
    var box = $('pb-grid');
    box.innerHTML = '<div class="pb-vacio">Cargando…</div>';
    try {
      var r = await fetch(API + '?fecha=' + ymd(sel), { credentials: 'include' });
      if (!r.ok) throw new Error(r.status);
      pintar(await r.json());
    } catch (e) {
      console.warn('[productividad-bo]', e);
      box.innerHTML = '<div class="pb-vacio"><i class="ph ph-warning"></i> No se pudo cargar la información</div>';
    }
  }

  function pintar(j) {
    var cols = j.columns || [];
    var tot = j.totales || {};
    set('pb-k-completed', tot.COMPLETED || 0);
    set('pb-k-cancelled', tot.CANCELLED || 0);
    var instTotal = Number(j.instalan_hoy || 0), instHechas = Number(j.instaladas_hoy || 0);
    set('pb-k-install-total', instTotal);
    set('pb-k-install-done', instHechas + '/' + instTotal);
    $('pb-k-install-bar').style.width = (instTotal ? Math.min(100, Math.round(instHechas * 100 / instTotal)) : 0) + '%';
    set('pb-k-comision-done', j.comisiones_completadas || 0);
    var total = Number(j.total_general || 0);
    set('pb-total-chip', total + (total === 1 ? ' cambio' : ' cambios'));

    var box = $('pb-grid');
    var teams = j.teams || [];
    var filas = j.rows || [];
    if (!teams.length && !filas.length) {
      box.innerHTML = '<div class="pb-vacio">Sin cambios de status registrados este día</div>';
      return;
    }
    if (!teams.length) teams = [{ team: '', rows: filas, totales: tot, total: total }];
    var nCol = cols.length + 2;

    function celdas(cuentas) {
      return cols.map(function (c) {
        var n = (cuentas && cuentas[c.key]) || 0;
        return '<td class="pb-n"><span class="pb-pill ' + (n ? claseStatus(c.key) : 'cero') + '">' + n + '</span></td>';
      }).join('');
    }
    function sumas(cuentas) {
      return cols.map(function (c) { return '<td class="pb-n">' + ((cuentas && cuentas[c.key]) || 0) + '</td>'; }).join('');
    }

    var html = '<table class="pb-tbl"><thead><tr><th scope="col" class="pb-ag">Agente</th>' +
      cols.map(function (c) { return '<th scope="col"><span class="pb-dot ' + claseStatus(c.key) + '"></span>' + esc(c.label) + '</th>'; }).join('') +
      '<th scope="col">Total</th></tr></thead>';

    teams.forEach(function (tm) {
      var rs = tm.rows || [];
      html += '<tbody>';
      if (tm.team) {
        html += '<tr class="pb-band"><th scope="rowgroup" colspan="' + nCol + '"><div class="pb-band-in"><i class="ph ph-users-three" aria-hidden="true"></i>' +
          esc(tm.team) + '<span>' + rs.length + (rs.length === 1 ? ' usuario' : ' usuarios') + '</span></div></th></tr>';
      }
      rs.forEach(function (fr) {
        var sub = fr.nombre && fr.nombre !== fr.agente ? fr.nombre : (fr.nombre ? '' : (fr.rol || ''));
        html += '<tr><th scope="row" class="pb-ag"><div class="pb-ag-wrap">' +
          '<span class="pb-avatar" aria-hidden="true">' + esc(iniciales(fr.nombre || fr.agente)) + '</span>' +
          '<div class="pb-ag-txt"><span class="pb-ag-nom">' + esc(fr.agente) + '</span>' +
          (sub ? '<span class="pb-ag-sub">' + esc(sub) + '</span>' : '') + '</div></div></th>' +
          celdas(fr.counts) + '<td class="pb-n pb-tot">' + (fr.total || 0) + '</td></tr>';
      });
      if (tm.team && teams.length > 1) {
        html += '<tr class="pb-sub"><th scope="row" class="pb-ag">Subtotal ' + esc(tm.team) + '</th>' +
          sumas(tm.totales) + '<td class="pb-n pb-tot">' + (tm.total || 0) + '</td></tr>';
      }
      html += '</tbody>';
    });

    html += '<tfoot><tr><th scope="row" class="pb-ag">Totales</th>' + sumas(tot) +
      '<td class="pb-n pb-tot">' + total + '</td></tr></tfoot></table>';
    box.innerHTML = html;
  }

  $('pb-prev').addEventListener('click', function () { sel.setDate(sel.getDate() - 1); cargar(); });
  $('pb-next').addEventListener('click', function () {
    if (ymd(sel) >= ymd(new Date())) return;
    sel.setDate(sel.getDate() + 1); cargar();
  });
  $('pb-today').addEventListener('click', function () { sel = new Date(); cargar(); });
  $('pb-fecha').addEventListener('change', function () {
    var p = (this.value || '').split('-').map(Number);
    if (p.length !== 3 || !p[0]) { pintarDia(); return; }
    var d = new Date(p[0], p[1] - 1, p[2]);
    sel = ymd(d) > ymd(new Date()) ? new Date() : d;
    cargar();
  });

  cargar();
})();
