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
  var MESES_GRAFICA = 6;            // barras de las tarjetas: el mes elegido y los 5 anteriores
  var MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  var $ = function (id) { return document.getElementById(id); };
  var pedido = 0;                   // descarta respuestas de un mes que ya no está elegido
  var historico = {};               // 'YYYY-MM' → promesa del resumen de un mes ya cerrado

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
  function pedir(params) {
    var q = new URLSearchParams(Object.assign({ limit: '500' }, params)).toString();
    return fetch('/api/ranking?' + q, { credentials: 'include' }).then(function (r) {
      if (r.status === 401) { location.replace('/login.html'); throw new Error('sin sesión'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function lista(d) { return Array.isArray(d && d.ranking) ? d.ranking : []; }
  function clave(a) { return String(a.nombreNormalizado || a.username || a.nombre || '').toLowerCase(); }
  function suma(arr, campo) { return arr.reduce(function (s, a) { return s + (+a[campo] || 0); }, 0); }

  // Totales de un mes: lo que muestran las barras de las tarjetas.
  function resumen(d) {
    var ag = lista(d);
    return {
      ventas: suma(ag, 'ventas'),
      activas: suma(ag, 'activas'),
      puntos: suma(ag, 'puntos'),
      enMeta: ag.filter(function (a) { return (a.puntos || 0) >= META_AGENTE; }).length,
    };
  }

  // Meses anteriores (completos): no cambian, se piden una sola vez por visita.
  function resumenMes(y, m) {
    var k = ym(y, m);
    if (!historico[k]) {
      historico[k] = pedir({ month: k }).then(resumen, function () { delete historico[k]; return null; });
    }
    return historico[k];
  }

  function cargar(y, m) {
    var yo = ++pedido;
    var hoy = hoySv();
    var enCurso = y === hoy.y && m === hoy.m;
    var ant = mesAnterior(y, m);
    var paramsAnt = { month: ym(ant.y, ant.m) };
    if (enCurso) {
      // Mes en curso: el anterior solo del 1 al mismo día de hoy.
      var dia = Math.min(hoy.d, diasDelMes(ant.y, ant.m));
      paramsAnt.hasta = ym(ant.y, ant.m) + '-' + String(dia).padStart(2, '0');
    }
    $('rv').setAttribute('aria-busy', 'true');
    $('rv-error').hidden = true;

    var meses = [];                   // del más antiguo al anterior al elegido
    var p = { y: y, m: m };
    for (var i = 1; i < MESES_GRAFICA; i++) { p = mesAnterior(p.y, p.m); meses.unshift(p); }

    Promise.all([
      pedir({ month: ym(y, m) }),
      pedir(paramsAnt).catch(function () { return null; }),
      pedir({ month: ym(y, m), mercado: 'ICON' }).catch(function () { return null; }),
      pedir({ month: ym(y, m), mercado: 'BAMO' }).catch(function () { return null; }),
      Promise.all(meses.map(function (x) { return resumenMes(x.y, x.m); })),
    ]).then(function (r) {
      if (yo !== pedido) return;
      var serie = meses.map(function (x, i) { return { y: x.y, m: x.m, r: r[4][i] }; });
      serie.push({ y: y, m: m, r: resumen(r[0]), actual: true, enCurso: enCurso });
      pintar({ y: y, m: m, enCurso: enCurso, hoy: hoy, act: r[0], ant: r[1], icon: r[2], bamo: r[3], serie: serie });
    }).catch(function () {
      if (yo !== pedido) return;
      $('rv-error').textContent = 'No se pudo cargar el ranking. Revisa tu conexión y vuelve a intentarlo.';
      $('rv-error').hidden = false;
    }).then(function () { if (yo === pedido) { $('rv').setAttribute('aria-busy', 'false'); entrada(); } });
  }

  // ── Pintado ───────────────────────────────────────────────────────
  function pintar(d) {
    var agentes = lista(d.act).slice().sort(function (a, b) {
      return (b.puntos || 0) - (a.puntos || 0) || (b.ventas || 0) - (a.ventas || 0);
    });

    var ventas = suma(agentes, 'ventas');
    var puntos = suma(agentes, 'puntos');
    var puntosAnt = d.ant ? suma(lista(d.ant), 'puntos') : 0;
    var conVentas = agentes.filter(function (a) { return (a.ventas || 0) > 0; }).length;
    var meta = META_AGENTE * conVentas;
    var avance = meta > 0 ? puntos / meta * 100 : 0;
    var enMeta = agentes.filter(function (a) { return (a.puntos || 0) >= META_AGENTE; }).length;

    // Tarjetas
    $('k-puntos').textContent = num(puntos);
    $('k-ventas').textContent = num(ventas);
    $('k-enmeta').textContent = enMeta;
    $('k-enmeta-de').textContent = 'de ' + agentes.length;

    graficaMeses($('k-puntos-g'), d.serie, 'puntos', num, 'Puntos por mes');
    graficaMeses($('k-ventas-g'), d.serie, 'ventas', num, 'Ventas por mes');
    graficaMeses($('k-enmeta-g'), d.serie, 'enMeta', String, 'Agentes en meta por mes');

    ranking(agentes, lista(d.ant));
    comparativa(d.serie);
    estadoVentas((d.act && d.act.meta && d.act.meta.porStatus) || {});
    mercado(d, ventas);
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
    [92, 60, 17], [86, 56, 16], [81, 52, 15.5], [77, 48, 14.5], [74, 46, 14], [71, 44, 13.5], [68, 42, 13],
  ];
  var SEP = 10;
  var carrusel = { filas: [], ini: 0 };

  function ranking(agentes, anteriores) {
    var ol = $('rv-gan-filas');
    ol.textContent = '';
    carrusel = { filas: [], ini: 0 };
    var antes = {};
    anteriores.slice().sort(function (a, b) { return (b.puntos || 0) - (a.puntos || 0) || (b.ventas || 0) - (a.ventas || 0); })
      .forEach(function (a, i) { antes[clave(a)] = i + 1; });
    var liston = $('rv-gan-liston'), gan = agentes[0];
    liston.textContent = gan ? (gan.nombre || '—') : 'Sin ganador aún';
    // Nombres largos: letra más chica para que no se salgan del listón.
    var largo = liston.textContent.length;
    liston.style.fontSize = (largo <= 8 ? 20 : largo <= 11 ? 16.5 : largo <= 14 ? 14 : largo <= 18 ? 12 : 10.5) + 'px';
    liston.title = gan ? '1.er lugar: ' + (gan.nombre || '') + ' · ' + num(gan.puntos) + ' pts' : '';
    $('rv-gan-t').textContent = gan ? 'Ranking del mes. 1.er lugar: ' + (gan.nombre || '') + ', ' + num(gan.puntos) + ' puntos' : 'Ranking del mes';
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
      pts.appendChild(el('b', null, num(a.puntos)));
      pts.appendChild(el('small', null, 'pts'));
      li.appendChild(pts);
      li.setAttribute('aria-label', 'Lugar ' + pos + ': ' + (a.nombre || '') + ', ' + num(a.puntos) + ' puntos. ' + fl.title);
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
    var vals = serie.map(function (s) { return s.r ? s.r.activas : null; });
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
      desc.push(MESES[s.m - 1] + ' ' + s.y + ': ' + (v == null ? 'sin datos' : num(v) + ' activas') + (s.enCurso ? ' (en curso)' : ''));
    });
    var t = tendencia(serie, vals);
    if (t) {
      var f = function (i) { return Math.max(0, Math.min(max, t.m * i + t.b)); };
      svg.appendChild(nodo('line', { x1: cx(0), y1: y(f(0)), x2: cx(n - 1), y2: y(f(n - 1)), class: 'rv-est-tend' }));
      caja.title = 'Tendencia: ' + (t.m >= 0 ? '+' : '') + num(t.m) + ' activas por mes (sin contar el mes en curso)';
    } else caja.removeAttribute('title');
    encima.forEach(function (t) { svg.appendChild(t); });
    caja.appendChild(svg);
    caja.setAttribute('aria-label', 'Ventas activas por mes. ' + desc.join('; '));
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
    // pista gris (lo que aún no se llena) y canto, de abajo hacia arriba
    for (var d = CANTO; d >= 1; d--) {
      anillo(d, 0, Math.PI * 2, '#dde3ec');
      tramos.forEach(function (t) { anillo(d, t[0], t[1], oscurecer(t[2], 0.72)); });
    }
    anillo(0, 0, Math.PI * 2, '#eef1f6');
    tramos.forEach(function (t) { anillo(0, t[0], t[1], t[2]); });
  }

  function barridoDona() {
    cancelAnimationFrame(dona.anim);
    var t0 = null, DUR = 1300;
    function paso(t) {
      if (t0 == null) t0 = t;
      var p = Math.min((t - t0) / DUR, 1);
      dibujarDona(1 - Math.pow(1 - p, 3));          // desacelera al final
      if (p < 1) dona.anim = requestAnimationFrame(paso);
    }
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) dibujarDona(1);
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
    $('rv-dona').setAttribute('aria-label', 'Ventas del mes por status: ' +
      (items.map(function (it) { return it.t + ' ' + num(it.n); }).join(', ') || 'ninguna'));
  }

  function mercado(d, ventas) {
    var vi = d.icon ? suma(lista(d.icon), 'ventas') : 0;
    var vb = d.bamo ? suma(lista(d.bamo), 'ventas') : 0;
    var tot = vi + vb;
    var pi = tot ? vi / tot * 100 : 0;
    var barra = $('rv-dist');
    barra.children[0].style.setProperty('--ancho', pi + '%');
    barra.children[1].style.setProperty('--ancho', (tot ? 100 - pi : 0) + '%');
    var items = [
      { clase: 'rv-azul-b', t: 'ICON', v: pct(pi) },
      { clase: 'rv-verde-b', t: 'BAMO', v: pct(tot ? 100 - pi : 0) },
    ];
    var otros = ventas - tot;
    if (otros > 0 && ventas) items.push({ clase: 'rv-gris-b', t: 'Otros', v: num(otros) });
    leyenda($('rv-dist-l'), items);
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
  var entro = false, entradaHecha = false;
  function entrada() {
    if (entro) return;
    entro = true;
    var rv = $('rv'), img = document.querySelector('.rv-gan-insignia img');
    var lista = img && img.decode ? img.decode().catch(function () {}) : Promise.resolve();
    var tope = new Promise(function (r) { setTimeout(r, 1500); });   // si tarda, no esperar más
    Promise.race([lista, tope]).then(function () {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          rv.classList.remove('rv-cargando');
          rv.classList.add('rv-entrada');
          entradaHecha = true;
          setTimeout(barridoDona, 640);
          setTimeout(function () { rv.classList.remove('rv-entrada'); }, 3600);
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
  function init() {
    var hoy = hoySv();
    controlesLista();
    selectorMes(hoy, function (valor) {
      cargar(+valor.slice(0, 4), +valor.slice(5, 7));
    });
    cargar(hoy.y, hoy.m);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
