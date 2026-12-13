/* ranking-ventas.js — página «Ranking de Ventas» (ranking/ranking.html).
 *
 * Datos: GET /api/ranking (routers/ranking/ranking.py). Por agente: ventas, activas, puntos,
 * team y foto.
 *  - Mes elegido completo (o hasta hoy si es el mes en curso).
 *  - Los 5 meses anteriores completos, para las barras comparativas de las tarjetas.
 *  - Mes anterior, cortado en el mismo día (`hasta`), para que la comparación sea justa.
 *  - El mismo mes por mercado (ICON / BAMO) para «Distribución por Mercado».
 * Meta: 17 puntos por agente (la de Comisiones). Meta del equipo = 17 × agentes con ventas.
 * Todo se pinta con textContent / createElement: los nombres vienen de la base.
 */
(function () {
  'use strict';

  var META_AGENTE = 17;
  var TZ = 'America/El_Salvador';
  var MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  var $ = function (id) { return document.getElementById(id); };
  var pedido = 0;                   // descarta respuestas de un mes que ya no está elegido

  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }

  // ── Fechas (hora de El Salvador) ──────────────────────────────────
  function hoySv() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return { y: +p.slice(0, 4), m: +p.slice(5, 7), d: +p.slice(8, 10) };
  }
  function ym(y, m) { return y + '-' + String(m).padStart(2, '0'); }
  function diasDelMes(y, m) { return new Date(y, m, 0).getDate(); }
  function mesAnterior(y, m) { return m === 1 ? { y: y - 1, m: 12 } : { y: y, m: m - 1 }; }

  // ── Formato ───────────────────────────────────────────────────────
  var nf = new Intl.NumberFormat('es-SV', { maximumFractionDigits: 1 });
  function num(n) { return nf.format(Math.round((n || 0) * 10) / 10); }
  function pct(n) { return Math.round(n) + '%'; }
  function delta(act, ant) { return ant > 0 ? (act - ant) / ant * 100 : null; }

  // ── Datos ─────────────────────────────────────────────────────────
  // Una sola llamada trae todo el tablero: el mes, el mes anterior (para las flechas) y los
  // 6 meses de las gráficas (routers/ranking/ranking.py → /api/ranking/tablero).
  function pedirTablero(mes) {
    return fetch('/api/ranking/tablero?month=' + encodeURIComponent(mes), { credentials: 'include' }).then(function (r) {
      if (r.status === 401) { location.replace('/login.html'); throw new Error('sin sesión'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function lista(d) { return Array.isArray(d && d.ranking) ? d.ranking : []; }

  // ── Vista: Ranking de Ventas o Ranking de Activaciones ─────────────
  // La misma página sirve a las dos (menú: Ranking residencial → Ranking de Ventas →
  // Ranking Activaciones, que abre ?vista=activaciones). En activaciones se ordena por
  // ventas con status de la venta «Active» (el mismo grupo de «Estado de las ventas»:
  // ventasActive de /api/ranking; empate: sus puntos, puntosActive) y cada fila muestra
  // esas ventas en lugar de los puntos.
  var ACT = /[?&]vista=activaciones(&|$)/.test(location.search);
  var VAL = ACT ? 'ventasActive' : 'puntos', UNI = ACT ? 'activas' : 'pts', UNI_LARGA = ACT ? 'ventas activas' : 'puntos';
  function orden(a, b) {
    return ACT
      ? (b.ventasActive || 0) - (a.ventasActive || 0) || (b.puntosActive || 0) - (a.puntosActive || 0)
      : (b.puntos || 0) - (a.puntos || 0) || (b.ventas || 0) - (a.ventas || 0);
  }
  if (ACT) {
    document.title = 'Ranking de activaciones · Residencial';
    document.documentElement.classList.add('rv-vista-act');   // filas con una columna más (puntos)
    document.addEventListener('DOMContentLoaded', function () {
      var h1 = document.querySelector('.rv h1');
      if (h1) h1.textContent = 'Ranking de Activaciones';
      [['k-ventas', 'Activas del mes'], ['k-puntos', 'Puntos activos del mes']].forEach(function (p) {
        var k = $(p[0]), t = k && k.closest('.rv-kpi').querySelector('.rv-kpi-t');
        if (t) t.textContent = p[1];
      });
      // Gráficas del panel derecho: por puntaje en lugar de cantidad de ventas.
      $('rv-status-t').textContent = 'Puntaje según status de la venta';
      var ley = document.querySelector('#rv-est + .rv-leyenda .rv-ley-t');
      if (ley) ley.textContent = 'Puntos activos';
      var centro = document.querySelector('.rv-dona-c span');
      if (centro) centro.textContent = 'Puntos';
    });
  }
  function clave(a) { return String(a.nombreNormalizado || a.username || a.nombre || '').toLowerCase(); }
  function suma(arr, campo) { return arr.reduce(function (s, a) { return s + (+a[campo] || 0); }, 0); }

  function cargar(y, m, promesa) {
    var yo = ++pedido;
    $('rv').setAttribute('aria-busy', 'true');
    $('rv-error').hidden = true;
    (promesa || pedirTablero(ym(y, m))).then(function (t) {
      if (yo !== pedido) return;
      var serie = (t.serie || []).map(function (x) {
        return { y: +x.month.slice(0, 4), m: +x.month.slice(5, 7), r: x, actual: !!x.actual, enCurso: !!x.enCurso };
      });
      pintar({ y: y, m: m, enCurso: !!t.enCurso, act: t.actual, ant: { ranking: t.anterior || [] }, serie: serie });
    }).catch(function () {
      if (yo !== pedido) return;
      $('rv-error').textContent = 'No se pudo cargar el ranking. Revisa tu conexión y vuelve a intentarlo.';
      $('rv-error').hidden = false;
    }).then(function () { if (yo === pedido) { $('rv').setAttribute('aria-busy', 'false'); entrada(); } });
  }

  // ── Pintado ───────────────────────────────────────────────────────
  function pintar(d) {
    var agentes = lista(d.act).slice().sort(orden);

    var ventas = suma(agentes, 'ventas');
    var puntos = suma(agentes, 'puntos');
    var puntosAnt = d.ant ? suma(lista(d.ant), 'puntos') : 0;
    var conVentas = agentes.filter(function (a) { return (a.ventas || 0) > 0; }).length;
    var meta = META_AGENTE * conVentas;
    var avance = meta > 0 ? puntos / meta * 100 : 0;
    // En la vista de activaciones, la meta se mide con los puntos activos (ventas «Active»).
    var enMeta = agentes.filter(function (a) { return (ACT ? a.puntosActive : a.puntos) >= META_AGENTE; }).length;

    // Tarjetas
    $('k-puntos').textContent = num(ACT ? suma(agentes, 'puntosActive') : puntos);
    $('k-ventas').textContent = num(ACT ? suma(agentes, 'ventasActive') : ventas);
    $('k-enmeta').textContent = enMeta;
    $('k-enmeta-de').textContent = 'de ' + agentes.length;

    graficaMeses($('k-puntos-g'), d.serie, ACT ? 'puntosActive' : 'puntos', num, ACT ? 'Puntos activos por mes' : 'Puntos por mes');
    graficaMeses($('k-ventas-g'), d.serie, ACT ? 'ventasActive' : 'ventas', num, ACT ? 'Ventas activas por mes' : 'Ventas por mes');
    graficaMeses($('k-enmeta-g'), d.serie, ACT ? 'enMetaActive' : 'enMeta', String, 'Agentes en meta por mes');

    ranking(agentes, lista(d.ant));
    comparativa(d.serie);
    estadoVentas((d.act && d.act.meta && d.act.meta[ACT ? 'porStatusPuntos' : 'porStatus']) || {});
    mercado(d);
    insights(d, puntos, puntosAnt, meta, avance);
  }

  // Barras verticales, una por mes, con el valor encima y el mes debajo.
  // El mes elegido va en el color principal; los anteriores, en un tono suave.
  function graficaMeses(nodo, serie, campo, fmt, titulo) {
    nodo.textContent = '';
    var vals = serie.map(function (s) { return s.r ? +s.r[campo] || 0 : null; });
    var max = Math.max.apply(null, vals.map(function (v) { return v || 0; }).concat([1]));
    var desc = [];
    serie.forEach(function (s, i) {
      var v = vals[i];
      var mes = MESES_CORTO[s.m - 1] + (s.m === 1 || i === 0 ? ' ' + String(s.y).slice(2) : '');
      var col = el('div', 'rv-gm-col' + (s.actual ? ' rv-gm-actual' : ''));
      col.appendChild(el('span', 'rv-gm-v', v == null ? '—' : fmt(v)));
      var pista = el('div', 'rv-gm-pista');
      var b = el('span', 'rv-gm-b' + (v ? '' : ' rv-cero'));
      b.style.setProperty('--alto', (v ? Math.max(v / max * 100, 4) : 0) + '%');
      pista.appendChild(b);
      col.appendChild(pista);
      col.appendChild(el('span', 'rv-gm-n', mes));
      if (s.enCurso) col.title = 'Mes en curso (hasta hoy)';
      nodo.appendChild(col);
      desc.push(MESES[s.m - 1] + ' ' + s.y + ': ' + (v == null ? 'sin datos' : fmt(v)));
    });
    nodo.setAttribute('aria-label', titulo + '. ' + desc.join('; '));
  }

  function leyenda(ul, items) {
    ul.textContent = '';
    items.forEach(function (it) {
      var li = el('li');
      var punto = el('span', 'rv-punto ' + it.clase);
      li.appendChild(punto);
      li.appendChild(el('span', 'rv-ley-t', it.t));
      li.appendChild(el('b', null, it.v));
      ul.appendChild(li);
    });
  }

  // ── Ranking (insignia + filas) ────────────────────────────────────
  // El 1.er lugar va en el listón de la insignia. Debajo, del 2.º al último, en «puestos» fijos
  // que se achican hacia abajo (perspectiva). La lista avanza de a un lugar (rueda, flechas,
  // deslizar o los botones): cada fila se mueve al puesto de arriba y toma su tamaño; la de
  // arriba sale desvaneciéndose y por abajo entra la siguiente.
  // La flecha compara el lugar de hoy con el del mismo periodo del mes anterior.
  var PUESTOS = [                   // ancho %, alto px, letra px
    // Se angostan poco (de 96 % a 80 %) para que el nombre se lea también en las de abajo.
    [96, 60, 17], [93, 56, 16], [90, 52, 15.5], [87, 48, 14.5], [85, 46, 14], [82, 44, 13.5], [80, 42, 13],
  ];
  var SEP = 10;
  var carrusel = { filas: [], ini: 0 };

  function ranking(agentes, anteriores) {
    var ol = $('rv-gan-filas');
    ol.textContent = '';
    carrusel = { filas: [], ini: 0 };
    var antes = {};
    anteriores.slice().sort(orden)
      .forEach(function (a, i) { antes[clave(a)] = i + 1; });
    var liston = $('rv-gan-liston'), gan = agentes[0];
    liston.textContent = gan ? (gan.nombre || '—') : 'Sin ganador aún';
    // Nombres largos: letra más chica para que no se salgan del listón.
    var largo = liston.textContent.length;
    liston.style.fontSize = (largo <= 8 ? 20 : largo <= 11 ? 16.5 : largo <= 14 ? 14 : largo <= 18 ? 12 : 10.5) + 'px';
    liston.title = gan ? '1.er lugar: ' + (gan.nombre || '') + ' · ' + num(gan[VAL]) + ' ' + UNI +
      (ACT ? ' · ' + num(gan.puntosActive) + ' pts' : '') : '';
    // Cifras del 1.er lugar bajo la insignia: ventas (o activas) y puntos (o puntos activos).
    var datos = $('rv-gan-datos');
    datos.textContent = '';
    datos.hidden = !gan;
    if (gan) {
      var c1 = el('span'), c2 = el('span');
      c1.appendChild(el('b', null, num(ACT ? gan.ventasActive : gan.ventas)));
      c1.appendChild(document.createTextNode(' ' + (ACT ? 'activas' : 'ventas')));
      c2.appendChild(el('b', null, num(ACT ? gan.puntosActive : gan.puntos)));
      c2.appendChild(document.createTextNode(' pts'));
      datos.appendChild(c1);
      datos.appendChild(el('i', null, '·'));
      datos.appendChild(c2);
    }
    $('rv-gan-t').textContent = gan ? 'Ranking del mes. 1.er lugar: ' + (gan.nombre || '') + ', ' + num(gan[VAL]) + ' ' + UNI_LARGA : 'Ranking del mes';
    if (agentes.length < 2) {
      ol.style.height = '';
      ol.appendChild(el('li', 'rv-vacio', agentes.length ? 'Solo hay un agente con ventas este mes.' : 'Todavía no hay ventas este mes.'));
      moverLista(0);
      return;
    }
    agentes.slice(1).forEach(function (a, i) {
      var pos = i + 2, prev = antes[clave(a)];
      var li = el('li', 'rv-gan-fila');
      var fl = el('span', 'rv-gan-flecha');
      if (!prev) { fl.classList.add('rv-gan-igual'); fl.title = 'Sin lugar el mes anterior'; }
      else if (pos < prev) { fl.classList.add('rv-gan-sube'); fl.title = 'Subió ' + (prev - pos) + (prev - pos === 1 ? ' lugar' : ' lugares'); }
      else if (pos > prev) { fl.classList.add('rv-gan-baja'); fl.title = 'Bajó ' + (pos - prev) + (pos - prev === 1 ? ' lugar' : ' lugares'); }
      else { fl.classList.add('rv-gan-igual'); fl.title = 'Mismo lugar que el mes anterior'; }
      fl.setAttribute('aria-hidden', 'true');
      li.appendChild(fl);
      li.appendChild(el('span', 'rv-gan-pos', String(pos).padStart(2, '0')));
      var quien = el('span', 'rv-gan-nom');
      quien.appendChild(el('b', null, a.nombre || '—'));
      if (a.team) quien.appendChild(el('small', null, a.team));
      li.appendChild(quien);
      var pts = el('span', 'rv-gan-pts');
      pts.appendChild(el('b', null, num(a[VAL])));
      pts.appendChild(el('small', null, UNI));
      li.appendChild(pts);
      // Activaciones: también el puntaje de esas ventas activas.
      var extra = '';
      if (ACT) {
        var pa = el('span', 'rv-gan-pts');
        pa.appendChild(el('b', null, num(a.puntosActive)));
        pa.appendChild(el('small', null, 'pts'));
        li.appendChild(pa);
        extra = ', ' + num(a.puntosActive) + ' puntos activos';
      }
      li.setAttribute('aria-label', 'Lugar ' + pos + ': ' + (a.nombre || '') + ', ' + num(a[VAL]) + ' ' + UNI_LARGA + extra + '. ' + fl.title);
      ol.appendChild(li);
      carrusel.filas.push(li);
    });
    var n = Math.min(PUESTOS.length, carrusel.filas.length), alto = 0;
    for (var k = 0; k < n; k++) alto += PUESTOS[k][1] + (k ? SEP : 0);
    ol.style.height = alto + 'px';
    ol.classList.add('rv-sin-transicion');           // primera colocación, sin animar
    moverLista(0);
    void ol.offsetHeight;
    ol.classList.remove('rv-sin-transicion');
  }

  // Coloca cada fila en su puesto según `ini` (la fila que va en el puesto de arriba).
  function moverLista(ini) {
    var filas = carrusel.filas, max = Math.max(0, filas.length - PUESTOS.length);
    ini = Math.max(0, Math.min(ini, max));
    carrusel.ini = ini;
    var tops = [], t = 0;
    PUESTOS.forEach(function (p, k) { tops.push(t); t += p[1] + SEP; });
    filas.forEach(function (li, i) {
      var s = i - ini, p = PUESTOS[Math.max(0, Math.min(s, PUESTOS.length - 1))], fuera = s < 0 || s >= PUESTOS.length;
      li.style.setProperty('--w', p[0] + '%');
      li.style.setProperty('--h', p[1] + 'px');
      li.style.setProperty('--fs', p[2] + 'px');
      li.style.setProperty('--top', (s < 0 ? -p[1] * 0.6 : s >= PUESTOS.length ? t - SEP - p[1] * 0.4 : tops[s]) + 'px');
      li.classList.toggle('rv-fuera', fuera);
      li.tabIndex = fuera ? -1 : 0;
      li.setAttribute('aria-hidden', String(fuera));
    });
    var hay = filas.length > PUESTOS.length;
    $('rv-gan-nav').hidden = !hay;
    $('rv-gan-arriba').disabled = ini <= 0;
    $('rv-gan-abajo').disabled = ini >= max;
    if (hay) $('rv-gan-cuenta').textContent = (ini + 2) + '–' + (ini + 1 + PUESTOS.length) + ' de ' + (filas.length + 1);
  }

  function controlesLista() {
    var caja = $('rv-gan-scroll'), acum = 0, ultimo = 0;
    function paso(d) { moverLista(carrusel.ini + d); }
    // Rueda: un lugar por «golpe»; si la lista ya no puede moverse, deja bajar la página.
    caja.addEventListener('wheel', function (e) {
      var max = Math.max(0, carrusel.filas.length - PUESTOS.length);
      var d = e.deltaY > 0 ? 1 : -1;
      if ((d > 0 && carrusel.ini >= max) || (d < 0 && carrusel.ini <= 0)) return;
      e.preventDefault();
      acum += e.deltaY;
      var ahora = Date.now();
      if (Math.abs(acum) >= 40 && ahora - ultimo > 140) { paso(d); acum = 0; ultimo = ahora; }
    }, { passive: false });
    var y0 = null;
    caja.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
    caja.addEventListener('touchmove', function (e) {
      if (y0 == null) return;
      var dy = y0 - e.touches[0].clientY;
      if (Math.abs(dy) > 34) { paso(dy > 0 ? 1 : -1); y0 = e.touches[0].clientY; }
    }, { passive: true });
    caja.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); paso(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); paso(-1); }
    });
    $('rv-gan-arriba').addEventListener('click', function () { paso(-1); });
    $('rv-gan-abajo').addEventListener('click', function () { paso(1); });
  }

  // «Gráfica comparativa»: ventas activas del mes elegido y de los 5 anteriores, una barra
  // por mes con su valor encima. Recta de tendencia por mínimos cuadrados con los meses
  // cerrados: el mes en curso va incompleto y la jalaría hacia abajo, así que no entra en
  // el cálculo; la recta solo se prolonga hasta él.
  function comparativa(serie) {
    var caja = $('rv-est');
    caja.textContent = '';
    var ns = 'http://www.w3.org/2000/svg';
    function nodo(tag, at, txt) {
      var e = document.createElementNS(ns, tag);
      Object.keys(at).forEach(function (k) { e.setAttribute(k, at[k]); });
      if (txt != null) e.textContent = txt;
      return e;
    }
    var W = 288, H = 170, ARR = 26, ABA = 18, n = serie.length;
    var alto = H - ARR - ABA, paso = W / n, ancho = Math.min(paso * 0.5, 28);
    // Activaciones: puntos de las ventas «Active» por mes; ventas: ventas activas por mes.
    var vals = serie.map(function (s) { return s.r ? (ACT ? s.r.puntosActive : s.r.activas) : null; });
    var unidad = ACT ? ' pts activos' : ' activas';
    var max = Math.max.apply(null, vals.map(function (v) { return v || 0; }).concat([1]));
    var y = function (v) { return ARR + alto - (v || 0) / max * alto; };
    var cx = function (i) { return paso * i + paso / 2; };
    var svg = nodo('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'rv-est-svg' });
    svg.appendChild(nodo('line', { x1: 0, x2: W, y1: ARR + alto, y2: ARR + alto, class: 'rv-est-eje' }));
    var desc = [], encima = [];
    serie.forEach(function (s, i) {
      var v = vals[i];
      if (v) {
        // Barra en 3D: frente, cara superior y costado derecho (profundidad P).
        var x0 = cx(i) - ancho / 2, x1 = x0 + ancho, y0 = y(v), base = ARR + alto, P = 6;
        var g = nodo('g', { class: 'rv-est-barra' + (s.actual ? ' rv-est-actual' : '') });
        g.appendChild(nodo('polygon', { points: [x1, base, x1 + P, base - P, x1 + P, y0 - P, x1, y0].join(' '), class: 'rv-3d-lado' }));
        g.appendChild(nodo('polygon', { points: [x0, y0, x0 + P, y0 - P, x1 + P, y0 - P, x1, y0].join(' '), class: 'rv-3d-tapa' }));
        g.appendChild(nodo('rect', { x: x0, width: ancho, y: y0, height: base - y0, class: 'rv-3d-frente' }));
        svg.appendChild(g);
      }
      encima.push(nodo('text', { x: cx(i) + 3, y: y(v) - 10, class: 'rv-est-v' + (s.actual ? ' rv-est-fuerte' : '') }, v == null ? '—' : num(v)));
      var mes = MESES_CORTO[s.m - 1] + (s.m === 1 || i === 0 ? ' ' + String(s.y).slice(2) : '');
      svg.appendChild(nodo('text', { x: cx(i), y: H - 4, class: 'rv-est-n' + (s.actual ? ' rv-est-fuerte' : '') }, mes));
      desc.push(MESES[s.m - 1] + ' ' + s.y + ': ' + (v == null ? 'sin datos' : num(v) + unidad) + (s.enCurso ? ' (en curso)' : ''));
    });
    var t = tendencia(serie, vals);
    if (t) {
      var f = function (i) { return Math.max(0, Math.min(max, t.m * i + t.b)); };
      svg.appendChild(nodo('line', { x1: cx(0), y1: y(f(0)), x2: cx(n - 1), y2: y(f(n - 1)), class: 'rv-est-tend' }));
      caja.title = 'Tendencia: ' + (t.m >= 0 ? '+' : '') + num(t.m) + unidad + ' por mes (sin contar el mes en curso)';
    } else caja.removeAttribute('title');
    encima.forEach(function (t) { svg.appendChild(t); });
    caja.appendChild(svg);
    caja.setAttribute('aria-label', (ACT ? 'Puntos activos por mes. ' : 'Ventas activas por mes. ') + desc.join('; '));
  }

  // Mínimos cuadrados sobre los meses cerrados con datos: valor ≈ m·índice + b.
  function tendencia(serie, vals) {
    var xs = [], ys = [];
    serie.forEach(function (s, i) { if (vals[i] != null && !s.enCurso) { xs.push(i); ys.push(vals[i]); } });
    if (xs.length < 2) return null;
    var mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
    var my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length;
    var sxy = 0, sxx = 0;
    xs.forEach(function (x, k) { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) * (x - mx); });
    var m = sxx ? sxy / sxx : 0;
    return { m: m, b: my - m * mx };
  }

  // «Estado de las ventas»: ventas del mes según el STATUS de la venta (leads.status), que el
  // servidor manda agrupado en meta.porStatus. El status de comisión no entra aquí.
  var STATUS = [
    ['active', 'Active', '#1d4ed8'],
    ['pending', 'Pending', '#d97706'],
    ['hold', 'Hold', '#7c3aed'],
    ['oficina', 'Oficina', '#0e9f6e'],
    ['reserva', 'Reserva', '#0891b2'],
    ['repro', 'Repro', '#64748b'],
    ['reprog_pend', 'Reprog. pendiente', '#a16207'],
    ['reasignada', 'Reasignada', '#94a3b8'],
    ['cancelled', 'Cancelled', '#b91c1c'],
    ['otros', 'Otros', '#cbd5e1'],
  ];
  // Dona 3D en <canvas>: anillo inclinado (elipse) con canto más oscuro. Se dibuja de una vez
  // (antes eran 8 capas CSS con máscara y filtro, pesadas de animar). La entrada es un barrido:
  // los tramos se llenan alrededor del anillo desde arriba.
  var dona = { items: [], total: 0, anim: 0 };
  var INCLINA = 0.6, CANTO = 11;    // achatamiento de la elipse y grosor del canto (px)

  function oscurecer(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgb(' + Math.round((n >> 16) * f) + ',' + Math.round((n >> 8 & 255) * f) + ',' + Math.round((n & 255) * f) + ')';
  }

  function dibujarDona(avance) {
    var cv = $('rv-dona-cv'), dpr = window.devicePixelRatio || 1;
    var W = 220, H = 150;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    var R = 92, r = R * 0.6, cx = W / 2, cy = (H - CANTO) / 2;
    var tramos = [], ini = -Math.PI / 2, tope = ini + Math.PI * 2 * avance;
    if (dona.total) {
      dona.items.forEach(function (it) {
        var fin = ini + it.n / dona.total * Math.PI * 2;
        if (ini < tope) tramos.push([ini, Math.min(fin, tope), it.c]);
        ini = fin;
      });
    }
    function anillo(dy, a0, a1, color) {
      c.save();
      c.translate(cx, cy + dy);
      c.scale(1, INCLINA);
      c.beginPath();
      c.arc(0, 0, R, a0, a1);
      c.arc(0, 0, r, a1, a0, true);
      c.closePath();
      c.fillStyle = color;
      c.fill();
      c.restore();
    }
    // Canto como paredes lisas: la de afuera se ve adelante (ángulos 0..π) y la de adentro,
    // por el hueco, atrás. Ángulos en el rango -π/2..3π/2 (se empieza arriba).
    var PI = Math.PI;
    function pared(rad, a0, a1, color) {
      var vis = rad === R ? [[0, PI]] : [[-PI / 2, 0], [PI, 1.5 * PI]];
      vis.forEach(function (v) {
        var b0 = Math.max(a0, v[0]), b1 = Math.min(a1, v[1]);
        if (b1 <= b0) return;
        var n = Math.max(2, Math.ceil((b1 - b0) * 40)), k, a;
        c.beginPath();
        for (k = 0; k <= n; k++) { a = b0 + (b1 - b0) * k / n; c.lineTo(cx + rad * Math.cos(a), cy + INCLINA * rad * Math.sin(a)); }
        for (k = n; k >= 0; k--) { a = b0 + (b1 - b0) * k / n; c.lineTo(cx + rad * Math.cos(a), cy + CANTO + INCLINA * rad * Math.sin(a)); }
        c.closePath();
        c.fillStyle = color;
        c.fill();
      });
    }
    [r, R].forEach(function (rad) {
      var f = rad === R ? 0.72 : 0.6;                 // la pared de adentro, más en sombra
      pared(rad, -PI / 2, 1.5 * PI, rad === R ? '#d5dce7' : '#c9d1dd');
      tramos.forEach(function (t) { pared(rad, t[0], t[1], oscurecer(t[2], f)); });
    });
    anillo(0, -PI / 2, 1.5 * PI, '#eef1f6');
    tramos.forEach(function (t) { anillo(0, t[0], t[1], t[2]); });
  }

  function barridoDona() {
    cancelAnimationFrame(dona.anim);
    var t0 = null, DUR = 900;
    function paso(t) {
      if (t0 == null) t0 = t;
      var p = Math.min((t - t0) / DUR, 1);
      dibujarDona(1 - Math.pow(1 - p, 3));          // desacelera al final
      if (p < 1) dona.anim = requestAnimationFrame(paso);
    }
    if (ligera || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) dibujarDona(1);
    else dona.anim = requestAnimationFrame(paso);
  }

  function estadoVentas(porStatus) {
    var items = STATUS.map(function (s) { return { k: s[0], t: s[1], c: s[2], n: +porStatus[s[0]] || 0 }; })
      .filter(function (it) { return it.n > 0; })
      .sort(function (a, b) { return b.n - a.n; });
    var total = items.reduce(function (a, it) { return a + it.n; }, 0);
    $('rv-dona-n').textContent = num(total);

    dona.items = items;
    dona.total = total;
    if (entradaHecha) barridoDona(); else dibujarDona(0);   // en la 1.ª carga barre al entrar

    var ul = $('rv-dona-l');
    ul.textContent = '';
    if (!total) ul.appendChild(el('li', 'rv-vacio', 'Sin ventas este mes.'));
    items.forEach(function (it) {
      var li = el('li');
      var p = el('span', 'rv-punto');
      p.style.background = it.c;
      li.appendChild(p);
      li.appendChild(el('span', 'rv-ley-t', it.t));
      li.appendChild(el('b', null, num(it.n)));
      li.appendChild(el('span', 'rv-ley-p', pct(it.n / total * 100)));
      ul.appendChild(li);
    });
    $('rv-dona').setAttribute('aria-label', (ACT ? 'Puntaje del mes por status: ' : 'Ventas del mes por status: ') +
      (items.map(function (it) { return it.t + ' ' + num(it.n); }).join(', ') || 'ninguna'));
  }

  // «Distribución por mercado»: una fila por status de la venta (mismos status y colores que
  // «Estado de las ventas»), cada una con su barra ICON / BAMO / otros. Lo manda el servidor
  // en meta.porStatusMercado = {status: {ICON, BAMO, OTRO}}.
  function mercado(d) {
    var psm = (d.act && d.act.meta && d.act.meta[ACT ? 'porStatusMercadoPuntos' : 'porStatusMercado']) || {};
    var MK = [['ICON', 'rv-azul-b'], ['BAMO', 'rv-verde-b'], ['OTRO', 'rv-gris-b']];
    var tot = { ICON: 0, BAMO: 0, OTRO: 0 };
    var filas = STATUS.map(function (s) {
      var f = psm[s[0]] || {};
      var n = { ICON: +f.ICON || 0, BAMO: +f.BAMO || 0, OTRO: +f.OTRO || 0 };
      MK.forEach(function (m) { tot[m[0]] += n[m[0]]; });
      return { t: s[1], c: s[2], n: n, total: n.ICON + n.BAMO + n.OTRO };
    }).filter(function (f) { return f.total > 0; })
      .sort(function (a, b) { return b.total - a.total; });

    // Leyenda arriba: totales del mes por mercado (Otros solo si hay).
    var gran = tot.ICON + tot.BAMO + tot.OTRO;
    leyenda($('rv-dist-l'), MK.filter(function (m) { return m[0] !== 'OTRO' || tot.OTRO; })
      .map(function (m) {
        return { clase: m[1], t: m[0] === 'OTRO' ? 'Otros' : m[0], v: num(tot[m[0]]) + (gran ? ' · ' + pct(tot[m[0]] / gran * 100) : '') };
      }));

    var ul = $('rv-dist-filas');
    ul.textContent = '';
    if (!filas.length) { ul.appendChild(el('li', 'rv-vacio', 'Sin ventas este mes.')); return; }
    filas.forEach(function (f) {
      var li = el('li', 'rv-dist-fila');
      var cab = el('div', 'rv-dist-cab');
      var p = el('span', 'rv-punto');
      p.style.background = f.c;
      cab.appendChild(p);
      cab.appendChild(el('span', 'rv-ley-t', f.t));
      var cifras = el('span', 'rv-dist-n');
      MK.forEach(function (m) {
        if (m[0] === 'OTRO' && !f.n.OTRO) return;
        var c = el('span', 'rv-dist-c');
        c.appendChild(el('span', 'rv-punto ' + m[1]));
        c.appendChild(el('b', null, num(f.n[m[0]])));
        cifras.appendChild(c);
      });
      cab.appendChild(cifras);
      li.appendChild(cab);
      var barra = el('div', 'rv-dist');
      MK.forEach(function (m) {
        if (!f.n[m[0]]) return;
        var sp = el('span', m[1]);
        sp.style.setProperty('--ancho', (f.n[m[0]] / f.total * 100) + '%');
        barra.appendChild(sp);
      });
      li.appendChild(barra);
      li.setAttribute('aria-label', f.t + (ACT ? ' (puntos)' : '') + ': ICON ' + num(f.n.ICON) + ', BAMO ' + num(f.n.BAMO) + (f.n.OTRO ? ', otros ' + num(f.n.OTRO) : ''));
      ul.appendChild(li);
    });
  }

  function insights(d, puntos, puntosAnt, meta, avance) {
    var dl = delta(puntos, puntosAnt);
    var t1 = $('rv-ins-t1');
    if (dl == null) {
      t1.className = 'rv-res-t';
      t1.textContent = puntos ? 'Inicio de mes' : 'Sin ventas todavía';
      $('rv-ins-t2').textContent = 'No hay datos del mes anterior para comparar.';
    } else if (dl >= 0) {
      t1.className = 'rv-res-t rv-res-sube';
      t1.textContent = 'Buen desempeño';
      $('rv-ins-t2').textContent = 'Los puntos del equipo van ' + nf.format(Math.round(dl * 10) / 10) + '% arriba respecto al mismo periodo del mes anterior.';
    } else {
      t1.className = 'rv-res-t rv-res-baja';
      t1.textContent = 'Por debajo del mes anterior';
      $('rv-ins-t2').textContent = 'Los puntos del equipo van ' + nf.format(Math.round(-dl * 10) / 10) + '% abajo respecto al mismo periodo del mes anterior.';
    }
    var falta = Math.max(meta - puntos, 0);
    $('rv-ins-meta').textContent = !meta ? 'La meta se calcula con los agentes que tengan ventas.'
      : falta <= 0 ? 'Meta mensual del equipo alcanzada.'
      : d.enCurso ? 'Faltan ' + num(falta) + ' pts (' + pct(100 - avance) + ') para alcanzar la meta mensual.'
      : 'El equipo cerró el mes al ' + pct(avance) + ' de la meta.';
  }

  // ── Animación de entrada ──────────────────────────────────────────
  // Una sola vez, cuando llegan los datos: quita «rv-cargando» y pone «rv-entrada» (las
  // animaciones están en el CSS, solo opacidad y transform). Se quita al terminar para que
  // cambiar de mes no vuelva a animar toda la página.
  // Para que no se trabe al arrancar: espera a que la insignia (APNG de 16 cuadros) esté
  // decodificada y deja pasar dos cuadros, así armar filas/gráficas no coincide con la animación.
  //
  // Modo ligero (PCs modestas): mientras llegan los datos se mide cuánto tarda cada cuadro
  // (el indicador de carga gira, así que el navegador está pintando). Si va por debajo de
  // ~45 cuadros/s, o el equipo reporta pocos núcleos/poca memoria, la entrada es solo un
  // fundido por bloques (.rv-ligera) y la dona se dibuja de una vez.
  var medidor = { cuadros: [], ultimo: 0, id: 0 };
  (function medir(t) {
    if (medidor.ultimo) medidor.cuadros.push(t - medidor.ultimo);
    medidor.ultimo = t;
    if (medidor.cuadros.length < 40) medidor.id = requestAnimationFrame(medir);
  })(0);
  function pcLenta() {
    cancelAnimationFrame(medidor.id);
    var nav = navigator, c = medidor.cuadros.slice(2).sort(function (a, b) { return a - b; });
    if ((nav.hardwareConcurrency && nav.hardwareConcurrency <= 2) || (nav.deviceMemory && nav.deviceMemory <= 2)) return true;
    if (c.length < 6) return false;                      // pestaña en segundo plano: sin datos
    return c[Math.floor(c.length * 0.75)] > 22;           // 3 de cada 4 cuadros tardan más de 22 ms
  }

  // Títulos con letras que caen: cada letra en un <span> con su índice (--i) y el título con
  // su retraso base (--d0), en sintonía con la tarjeta. El lector de pantalla lee el título
  // completo (aria-label); las letras van ocultas para él. Al terminar se vuelve al texto
  // plano, así no quedan cientos de <span> en la página.
  function letrasCaen() {
    var titulos = [];
    document.querySelectorAll('.rv-kpi-t').forEach(function (t, i) { titulos.push([t, 0.08 + i * 0.06]); });
    document.querySelectorAll('.rv-card-cab h2').forEach(function (t, i) { titulos.push([t, 0.22 + i * 0.07]); });
    titulos.forEach(function (par) {
      var t = par[0], texto = t.textContent.trim(), n = 0;
      if (!texto) return;
      t.setAttribute('aria-label', texto);
      t.textContent = '';
      texto.split(/\s+/).forEach(function (palabra, k) {
        if (k) t.appendChild(document.createTextNode(' '));
        var pw = el('span', 'rv-palabra');
        pw.setAttribute('aria-hidden', 'true');
        Array.from(palabra).forEach(function (ch) {
          var l = el('span', 'rv-letra', ch);
          l.style.setProperty('--i', n++);
          pw.appendChild(l);
        });
        t.appendChild(pw);
      });
      t.style.setProperty('--d0', par[1] + 's');
      t.dataset.texto = texto;
    });
    setTimeout(function () {
      titulos.forEach(function (par) {
        var t = par[0];
        if (!t.dataset.texto) return;
        t.textContent = t.dataset.texto;
        t.removeAttribute('aria-label');
        t.style.removeProperty('--d0');
        delete t.dataset.texto;
      });
    }, 1700);
  }

  var entro = false, entradaHecha = false, ligera = false;
  function entrada() {
    if (entro) return;
    entro = true;
    if (window.performance && performance.mark) performance.mark('rv-datos');   // para medir la espera
    ligera = pcLenta();
    var rv = $('rv'), img = document.querySelector('.rv-gan-insignia img');
    var lista = img && img.decode ? img.decode().catch(function () {}) : Promise.resolve();
    // Las fuentes también: si la de los títulos (Chicken Pie, precargada en el HTML) llega a
    // media animación, los títulos cambian de letra y saltan; eso se veía como una trabada.
    var fuentes = document.fonts && document.fonts.load
      ? Promise.all([document.fonts.load('16px "Chicken Pie"'), document.fonts.ready]).catch(function () {})
      : Promise.resolve();
    var tope = new Promise(function (r) { setTimeout(r, 800); });    // si tarda, no esperar más
    Promise.race([Promise.all([lista, fuentes]), tope]).then(function () {
      // Partir los títulos en letras ANTES de mostrar la página: ese trabajo y su maquetación
      // quedan en un cuadro aparte y el primer cuadro de la animación sale liviano.
      if (!ligera && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) letrasCaen();
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (ligera) rv.classList.add('rv-ligera');
          rv.classList.remove('rv-cargando');
          rv.classList.add('rv-entrada');
          if (window.performance && performance.mark) performance.mark('rv-entrada');
          entradaHecha = true;
          if (ligera) dibujarDona(1); else setTimeout(barridoDona, 300);
          setTimeout(function () { rv.classList.remove('rv-entrada'); }, 1600);
        });
      });
    });
  }

  // ── Selector de mes ───────────────────────────────────────────────
  // Lista desplegable propia (la de <select> no se puede estilizar): botón + listbox con
  // teclado (flechas, Inicio/Fin, Enter/Espacio, Esc) y cierre al hacer clic fuera.
  function selectorMes(hoy, alCambiar) {
    var btn = $('rv-mes'), lista = $('rv-mes-lista'), txt = $('rv-mes-txt');
    var y = hoy.y, m = hoy.m, elegido = 0, activo = 0, opciones = [];
    for (var i = 0; i < 12; i++) {
      var li = el('li', 'rv-mes-op', i === 0 ? 'Este mes' : MESES[m - 1] + ' ' + y);
      li.id = 'rv-mes-op-' + i;
      li.setAttribute('role', 'option');
      li.dataset.valor = ym(y, m);
      li.dataset.i = i;
      lista.appendChild(li);
      opciones.push(li);
      var a = mesAnterior(y, m); y = a.y; m = a.m;
    }
    function marcar() {
      opciones.forEach(function (o, k) {
        o.setAttribute('aria-selected', String(k === elegido));
        o.classList.toggle('rv-activo', k === activo);
      });
      lista.setAttribute('aria-activedescendant', opciones[activo].id);
      // Desplaza solo la lista (scrollIntoView movería también la página).
      var o = opciones[activo];
      if (o.offsetTop < lista.scrollTop) lista.scrollTop = o.offsetTop;
      else if (o.offsetTop + o.offsetHeight > lista.scrollTop + lista.clientHeight) lista.scrollTop = o.offsetTop + o.offsetHeight - lista.clientHeight;
    }
    function abrir() {
      lista.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      activo = elegido;
      marcar();
      lista.focus({ preventScroll: true });
    }
    function cerrar(devolverFoco) {
      if (lista.hidden) return;
      lista.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (devolverFoco) btn.focus();
    }
    function elegir(k) {
      cerrar(true);
      if (k === elegido) return;
      elegido = k;
      txt.textContent = opciones[k].textContent;
      marcar();
      alCambiar(opciones[k].dataset.valor);
    }
    btn.addEventListener('click', function () { if (lista.hidden) abrir(); else cerrar(true); });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(); }
    });
    lista.addEventListener('click', function (e) {
      var li = e.target.closest('.rv-mes-op');
      if (li) elegir(+li.dataset.i);
    });
    lista.addEventListener('mousemove', function (e) {
      var li = e.target.closest('.rv-mes-op');
      if (li && +li.dataset.i !== activo) { activo = +li.dataset.i; marcar(); }
    });
    lista.addEventListener('keydown', function (e) {
      var n = opciones.length;
      if (e.key === 'ArrowDown') activo = Math.min(activo + 1, n - 1);
      else if (e.key === 'ArrowUp') activo = Math.max(activo - 1, 0);
      else if (e.key === 'Home') activo = 0;
      else if (e.key === 'End') activo = n - 1;
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(activo); return; }
      else if (e.key === 'Escape') { e.preventDefault(); cerrar(true); return; }
      else if (e.key === 'Tab') { cerrar(false); return; }
      else return;
      e.preventDefault();
      marcar();
    });
    document.addEventListener('click', function (e) {
      if (!$('rv-mes-caja').contains(e.target)) cerrar(false);
    });
    marcar();
  }

  // ── Inicio ────────────────────────────────────────────────────────
  // Los datos del mes se piden apenas corre el script, sin esperar a que termine de armarse
  // la página; init() solo espera la respuesta.
  var HOY = hoySv();
  var primera = pedirTablero(ym(HOY.y, HOY.m));
  primera.catch(function () {});     // el error se muestra en cargar()

  function init() {
    controlesLista();
    selectorMes(HOY, function (valor) {
      cargar(+valor.slice(0, 4), +valor.slice(5, 7));
    });
    cargar(HOY.y, HOY.m, primera);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
