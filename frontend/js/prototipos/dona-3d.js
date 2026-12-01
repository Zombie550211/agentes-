/* Prototipo: Distribución de registros en 3D (frontend/prototipos/dona-3d.html).
 *
 * A · SVG hecho a mano. La dona es un anillo inclinado (elipse) con grosor. Para cada porción
 *     se dibujan sus caras en orden de atrás hacia adelante (pintor):
 *       1) pared interior de la mitad de atrás (se ve por el hueco),
 *       2) tapas de los cortes y pared exterior de la mitad de adelante,
 *       3) cara de arriba de todas las porciones, y un brillo suave encima.
 *     La porción bajo el cursor se levanta y se separa hacia afuera. Se gira arrastrando.
 * B · Highcharts 3D (vendor/highcharts + highcharts-3d), ya usado por las páginas de Líneas.
 *
 * Colores: los de status de la lista de clientes (chips, franjas y la dona 2D). */
(function () {
  'use strict';

  var GRUPOS = [
    { k: 'activas', lbl: 'Active', color: '#16a34a', n: 15 },
    { k: 'pend', lbl: 'Pending', color: '#eab308', n: 10 },
    { k: 'cancel', lbl: 'Cancelled', color: '#dc2626', n: 5 },
    { k: 'hold', lbl: 'Hold', color: '#8f9ca6', n: 5 },
    { k: 'oficina', lbl: 'Oficina', color: '#14212a', n: 5 },
    { k: 'otros', lbl: 'Reserva / Repro', color: '#007098', n: 0 }
  ];

  function total() { return GRUPOS.reduce(function (s, g) { return s + g.n; }, 0); }
  function pct(g) { var t = total(); return t ? g.n / t * 100 : 0; }
  function fmt(n) { return Number(n).toLocaleString('es-SV'); }

  // Oscurece o aclara un color #rrggbb (f < 0 oscurece, f > 0 aclara).
  function tono(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    var m = function (c) { return Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f); };
    return 'rgb(' + m(r) + ',' + m(g) + ',' + m(b) + ')';
  }

  // ── Tooltip compartido ──
  var tip = document.getElementById('pt-tip');
  function mostrarTip(g, x, y) {
    if (!g) { tip.hidden = true; return; }
    tip.innerHTML = '<span class="pt-tip-fila"><i style="background:' + g.color + '"></i><span>' + g.lbl +
      '</span><b>' + fmt(g.n) + ' · ' + pct(g).toFixed(1) + '%</b></span>';
    tip.hidden = false;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(innerWidth - w - 8, Math.max(8, x - w / 2)) + 'px';
    tip.style.top = Math.max(8, y - h - 14) + 'px';
  }

  // ── Leyendas ──
  function pintarLeyenda(id, alPasar) {
    var ul = document.getElementById(id);
    ul.innerHTML = GRUPOS.filter(function (g) { return g.n > 0; }).map(function (g) {
      return '<li data-k="' + g.k + '"><i style="background:' + g.color + '"></i><span>' + g.lbl + '</span><b>' +
        fmt(g.n) + '</b><small>' + pct(g).toFixed(1) + '%</small></li>';
    }).join('');
    if (!ul._ok) {
      ul._ok = true;
      ul.addEventListener('mousemove', function (e) {
        var li = e.target.closest('[data-k]');
        alPasar(li ? li.dataset.k : null, e.clientX, e.clientY);
      });
      ul.addEventListener('mouseleave', function () { alPasar(null); });
    }
  }
  function marcarLeyenda(id, k) {
    document.querySelectorAll('#' + id + ' li').forEach(function (li) { li.classList.toggle('is-activo', li.dataset.k === k); });
  }

  /* ═════════════ A · SVG hecho a mano ═════════════ */
  var svg = document.getElementById('a-svg');
  var CX = 130, CY = 82, R = 104, RI = 58, K = 0.48, D = 24, HUECO = 0.022, ELEVA = 9, SEPARA = 7;
  var rot = -Math.PI / 2 - 0.35, activo = null;
  var TAU = Math.PI * 2;

  function pt(a, rr, dz) { return [CX + rr * Math.cos(a), CY + rr * K * Math.sin(a) + (dz || 0)]; }
  function xy(p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }
  function arco(rr, a0, a1, dz, haciaAdelante) {
    var p = pt(haciaAdelante ? a1 : a0, rr, dz), grande = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
    return 'A ' + rr + ' ' + (rr * K).toFixed(2) + ' 0 ' + grande + ' ' + (haciaAdelante ? 1 : 0) + ' ' + xy(p);
  }
  // Cara de arriba de una porción (anillo entre a0 y a1).
  function caraArriba(a0, a1) {
    return 'M ' + xy(pt(a0, R)) + ' ' + arco(R, a0, a1, 0, true) + ' L ' + xy(pt(a1, RI)) + ' ' + arco(RI, a0, a1, 0, false) + ' Z';
  }
  // Pared curva (exterior o interior) entre s y e, con grosor D.
  function pared(rr, s, e) {
    return 'M ' + xy(pt(s, rr)) + ' ' + arco(rr, s, e, 0, true) + ' L ' + xy(pt(e, rr, D)) + ' ' + arco(rr, s, e, D, false) + ' Z';
  }
  // Tapa plana del corte en el ángulo a.
  function tapa(a) {
    return 'M ' + xy(pt(a, RI)) + ' L ' + xy(pt(a, R)) + ' L ' + xy(pt(a, R, D)) + ' L ' + xy(pt(a, RI, D)) + ' Z';
  }
  // Partes de [a0,a1] que caen en la mitad de adelante (sen > 0) o de atrás (sen < 0).
  function tramos(a0, a1, adelante) {
    var out = [], base = Math.floor(a0 / TAU) * TAU - TAU;
    for (var c = base; c < a1 + TAU; c += TAU) {
      var s = adelante ? c : c + Math.PI, e = s + Math.PI, i0 = Math.max(a0, s), i1 = Math.min(a1, e);
      if (i1 - i0 > 1e-4) out.push([i0, i1]);
    }
    return out;
  }

  function porciones() {
    var t = total(), acc = rot, vivos = GRUPOS.filter(function (g) { return g.n > 0; });
    var hueco = vivos.length > 1 ? HUECO : 0;
    return vivos.map(function (g) {
      var span = t ? g.n / t * TAU : 0, a0 = acc + hueco, a1 = acc + span - hueco;
      acc += span;
      if (a1 <= a0) a1 = a0 + 0.001;
      var mid = (a0 + a1) / 2;
      return { g: g, a0: a0, a1: a1, mid: mid };
    });
  }

  function dibujarA() {
    var ps = porciones();
    var html = '<defs>' +
      '<filter id="ptSombra" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>' +
      '<radialGradient id="ptBrillo" cx="40%" cy="20%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      '<ellipse cx="' + CX + '" cy="' + (CY + D + 12) + '" rx="' + (R * 0.92) + '" ry="' + (R * K * 0.55) + '" fill="rgb(20 33 42 / .22)" filter="url(#ptSombra)"/>';
    if (!ps.length) {
      svg.innerHTML = html + '<path d="' + caraArriba(0, TAU - 0.0001) + '" fill="#e6ebee"/>';
      return;
    }
    function piezas(p) {
      var c = p.g.color, s = '';
      tramos(p.a0, p.a1, false).forEach(function (t) { s += '<path d="' + pared(RI, t[0], t[1]) + '" fill="' + tono(c, -0.42) + '"/>'; });
      // Tapas: solo la que mira hacia el que ve (según de qué lado queda el corte).
      if (Math.cos(p.a0) < 0.98) s += '<path d="' + tapa(p.a0) + '" fill="' + tono(c, -0.28) + '"/>';
      if (Math.cos(p.a1) < 0.98) s += '<path d="' + tapa(p.a1) + '" fill="' + tono(c, -0.28) + '"/>';
      tramos(p.a0, p.a1, true).forEach(function (t) { s += '<path d="' + pared(R, t[0], t[1]) + '" fill="' + tono(c, -0.22) + '"/>'; });
      return s;
    }
    var fijas = ps.filter(function (p) { return p.g.k !== activo; });
    var alzada = ps.filter(function (p) { return p.g.k === activo; })[0];
    // 1) paredes de atrás de todas; 2) paredes de adelante de atrás hacia adelante; 3) caras de arriba.
    var ord = fijas.slice().sort(function (a, b) { return Math.sin(a.mid) - Math.sin(b.mid); });
    html += '<g>';
    ord.forEach(function (p) {
      html += '<g class="pt-seg" data-k="' + p.g.k + '">' + piezas(p) + '</g>';
    });
    ord.forEach(function (p) {
      html += '<path class="pt-seg" data-k="' + p.g.k + '" d="' + caraArriba(p.a0, p.a1) + '" fill="' + p.g.color + '"/>';
    });
    html += '<path d="' + anilloCompleto() + '" fill="url(#ptBrillo)" fill-rule="evenodd" pointer-events="none"/>';
    html += '</g>';
    if (alzada) {
      var dx = Math.cos(alzada.mid) * SEPARA, dy = Math.sin(alzada.mid) * SEPARA * K - ELEVA;
      html += '<g class="pt-seg" data-k="' + alzada.g.k + '" transform="translate(' + dx.toFixed(2) + ' ' + dy.toFixed(2) + ')">' +
        piezas(alzada) +
        '<path d="' + caraArriba(alzada.a0, alzada.a1) + '" fill="' + tono(alzada.g.color, 0.08) + '"/>' +
        '<path d="' + caraArriba(alzada.a0, alzada.a1) + '" fill="url(#ptBrillo)" pointer-events="none"/>' +
        '</g>';
    }
    svg.innerHTML = html;
    document.getElementById('a-total').textContent = fmt(total());
    svg.setAttribute('aria-label', 'Dona 3D: ' + GRUPOS.filter(function (g) { return g.n; }).map(function (g) { return g.lbl + ' ' + g.n; }).join(', '));
  }
  function anilloCompleto() {
    return 'M ' + xy(pt(0, R)) + ' ' + arco(R, 0, Math.PI, 0, true) + ' ' + arco(R, Math.PI, TAU, 0, true) +
      ' M ' + xy(pt(0, RI)) + ' ' + arco(RI, 0, Math.PI, 0, true) + ' ' + arco(RI, Math.PI, TAU, 0, true) + ' Z';
  }

  function activarA(k, x, y) {
    if (k !== activo) { activo = k; dibujarA(); marcarLeyenda('a-ley', k); }
    mostrarTip(k ? GRUPOS.filter(function (g) { return g.k === k; })[0] : null, x, y);
  }

  // Hover y arrastre para girar
  var arrastre = null;
  svg.addEventListener('pointerdown', function (e) {
    arrastre = { x: e.clientX, rot: rot, movio: false };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', function (e) {
    if (arrastre) {
      var dx = e.clientX - arrastre.x;
      if (Math.abs(dx) > 3) { arrastre.movio = true; svg.classList.add('is-arrastrando'); mostrarTip(null); }
      if (arrastre.movio) { rot = arrastre.rot + dx * 0.012; dibujarA(); return; }
    }
    var el = document.elementFromPoint(e.clientX, e.clientY), seg = el && el.closest && el.closest('[data-k]');
    activarA(seg && svg.contains(seg) ? seg.dataset.k : null, e.clientX, e.clientY);
  });
  function soltar() { arrastre = null; svg.classList.remove('is-arrastrando'); }
  svg.addEventListener('pointerup', soltar);
  svg.addEventListener('pointercancel', soltar);
  svg.addEventListener('pointerleave', function () { if (!arrastre) activarA(null); });

  // Giro automático (opcional)
  var girar = document.getElementById('a-girar'), anim = 0;
  var sinMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (sinMovimiento) girar.disabled = true;
  function paso() { rot += 0.006; dibujarA(); anim = requestAnimationFrame(paso); }
  girar.addEventListener('change', function () { cancelAnimationFrame(anim); if (girar.checked) anim = requestAnimationFrame(paso); });

  /* ═════════════ B · Highcharts 3D ═════════════ */
  var hc = null;
  function datosHC() {
    return GRUPOS.filter(function (g) { return g.n > 0; }).map(function (g) {
      return { name: g.lbl, y: g.n, color: g.color, k: g.k };
    });
  }
  function dibujarB() {
    if (!window.Highcharts) { document.getElementById('b-chart').textContent = 'Highcharts no cargó.'; return; }
    if (hc) {
      hc.series[0].setData(datosHC(), false);
      hc.setTitle({ text: '<b>' + fmt(total()) + '</b><br><span>registros</span>' }, null, false);
      hc.redraw();
      return;
    }
    hc = Highcharts.chart('b-chart', {
      chart: { type: 'pie', backgroundColor: 'transparent', options3d: { enabled: true, alpha: 52, beta: 0 },
        style: { fontFamily: 'Inter, system-ui, sans-serif' }, spacing: [0, 0, 0, 0] },
      title: { text: '<b>' + fmt(total()) + '</b><br><span>registros</span>', useHTML: false, verticalAlign: 'middle', y: 14,
        style: { fontSize: '22px', color: '#0f1d26', textAlign: 'center' } },
      credits: { enabled: false },
      accessibility: { enabled: false },
      tooltip: {
        backgroundColor: '#fff', borderColor: 'rgba(20,33,42,.12)', borderRadius: 8, shadow: true,
        pointFormatter: function () { return '<span style="color:' + this.color + '">●</span> ' + this.name + ': <b>' + fmt(this.y) + '</b> · ' + this.percentage.toFixed(1) + '%'; },
        headerFormat: ''
      },
      plotOptions: { pie: { innerSize: '55%', depth: 38, borderWidth: 2, borderColor: '#fff', dataLabels: { enabled: false },
        states: { hover: { brightness: 0.08 } }, slicedOffset: 12, point: { events: {
          mouseOver: function () { marcarLeyenda('b-ley', this.options.k); },
          mouseOut: function () { marcarLeyenda('b-ley', null); } } } } },
      series: [{ name: 'Registros', data: datosHC() }]
    });
  }
  function activarB(k, x, y) {
    marcarLeyenda('b-ley', k);
    if (!hc) return;
    hc.series[0].points.forEach(function (p) { p.slice(p.options.k === k, false, false); p.setState(p.options.k === k ? 'hover' : ''); });
    hc.redraw(false);
    mostrarTip(k ? GRUPOS.filter(function (g) { return g.k === k; })[0] : null, x, y);
  }

  /* ═════════════ Datos de ejemplo editables ═════════════ */
  var cajaDatos = document.getElementById('pt-datos');
  cajaDatos.innerHTML = GRUPOS.map(function (g) {
    return '<label><i style="background:' + g.color + '"></i>' + g.lbl + ' <input type="number" min="0" max="9999" value="' + g.n + '" data-k="' + g.k + '"></label>';
  }).join('');
  cajaDatos.addEventListener('input', function (e) {
    var k = e.target.dataset.k; if (!k) return;
    GRUPOS.forEach(function (g) { if (g.k === k) g.n = Math.max(0, parseInt(e.target.value, 10) || 0); });
    todo();
  });

  function todo() {
    pintarLeyenda('a-ley', activarA);
    pintarLeyenda('b-ley', activarB);
    dibujarA();
    dibujarB();
  }
  todo();
})();
