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
  var FILAS_INICIALES = 7;          // del 4.º al 10.º; «Ver todos» muestra el resto
  var MESES_GRAFICA = 6;            // barras de las tarjetas: el mes elegido y los 5 anteriores
  var MESES_CORTO = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  var $ = function (id) { return document.getElementById(id); };
  var verTodos = false;
  var ultimo = null;                // último resultado pintado (para «Ver todos»)
  var pedido = 0;                   // descarta respuestas de un mes que ya no está elegido
  var historico = {};               // 'YYYY-MM' → promesa del resumen de un mes ya cerrado

  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto != null) e.textContent = texto;
    return e;
  }
  function ico(clase) { var i = el('i', clase); i.setAttribute('aria-hidden', 'true'); return i; }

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

  function pintarDelta(nodo, d) {
    if (d == null || !isFinite(d)) { nodo.hidden = true; return; }
    nodo.hidden = false;
    nodo.className = 'rv-delta ' + (d >= 0 ? 'rv-sube' : 'rv-baja');
    nodo.textContent = '';
    nodo.appendChild(ico(d >= 0 ? 'ph ph-caret-up' : 'ph ph-caret-down'));
    nodo.appendChild(document.createTextNode((d >= 0 ? '+' : '') + nf.format(Math.round(d * 10) / 10) + '%'));
    nodo.title = 'Contra el mismo periodo del mes anterior';
  }

  // ── Fotos ─────────────────────────────────────────────────────────
  // Igual que ranking-page.js: Cloudinary pasa por /api/media/proxy (la CSP no lo admite directo).
  function fotoUrl(raw) {
    var url = String(raw || '').trim();
    if (!url) return '';
    if (url.indexOf('//') === 0) url = location.protocol + url;
    if (/^https?:\/\/res\.cloudinary\.com\//i.test(url)) return '/api/media/proxy?url=' + encodeURIComponent(url);
    if (/^(https?:\/\/|\/|data:image\/)/i.test(url)) return url;
    if (/^uploads\//i.test(url)) return '/' + url;
    return '';
  }
  function iniciales(nombre) {
    var p = String(nombre || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function avatar(a, clase) {
    var caja = el('span', 'rv-av ' + (clase || ''));
    var url = fotoUrl(a.avatarUrl || a.imageUrl);
    var ini = el('span', 'rv-av-ini', iniciales(a.nombre));
    caja.appendChild(ini);
    if (url) {
      var img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', function () { img.remove(); });
      img.src = url;
      caja.appendChild(img);
    }
    return caja;
  }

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
  function suma(arr, campo) { return arr.reduce(function (s, a) { return s + (+a[campo] || 0); }, 0); }
  function clave(a) { return String(a.nombreNormalizado || a.username || a.nombre || '').toLowerCase(); }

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
      ultimo = { y: y, m: m, enCurso: enCurso, hoy: hoy, act: r[0], ant: r[1], icon: r[2], bamo: r[3], serie: serie };
      pintar(ultimo);
    }).catch(function () {
      if (yo !== pedido) return;
      $('rv-error').textContent = 'No se pudo cargar el ranking. Revisa tu conexión y vuelve a intentarlo.';
      $('rv-error').hidden = false;
    }).then(function () { if (yo === pedido) $('rv').setAttribute('aria-busy', 'false'); });
  }

  // ── Pintado ───────────────────────────────────────────────────────
  function pintar(d) {
    var agentes = lista(d.act).slice().sort(function (a, b) {
      return (b.puntos || 0) - (a.puntos || 0) || (b.ventas || 0) - (a.ventas || 0);
    });
    var previos = {};
    lista(d.ant).forEach(function (a) { previos[clave(a)] = a; });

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

    podio(agentes);
    tabla(agentes, previos);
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

  function podio(agentes) {
    var caja = $('rv-podio');
    caja.textContent = '';
    if (!agentes.length) { caja.appendChild(el('p', 'rv-vacio', 'Todavía no hay ventas este mes.')); return; }
    var LUGAR = ['1.er lugar', '2.º lugar', '3.er lugar'];
    [[1, 'rv-p2'], [0, 'rv-p1'], [2, 'rv-p3']].forEach(function (par) {
      var i = par[0], a = agentes[i];
      var col = el('article', 'rv-pod ' + par[1]);
      if (!a) { col.classList.add('rv-pod-vacio'); caja.appendChild(col); return; }

      var cab = el('div', 'rv-pod-cab');
      var ins = el('span', 'rv-pod-ins', String(i + 1));
      ins.setAttribute('aria-hidden', 'true');
      cab.appendChild(ins);
      cab.appendChild(el('span', 'rv-pod-lugar', LUGAR[i]));
      if (i === 0) cab.appendChild(ico('ph ph-trophy rv-pod-trofeo'));
      col.appendChild(cab);

      col.appendChild(avatar(a, 'rv-av-xl'));
      col.appendChild(el('h3', 'rv-pod-nom', a.nombre || '—'));
      col.appendChild(el('span', 'rv-pod-team', a.team || ' '));

      var met = el('dl', 'rv-pod-met');
      [['Puntos', num(a.puntos)], ['Ventas', num(a.ventas)]].forEach(function (m) {
        var d = el('div');
        d.appendChild(el('dt', null, m[0]));
        d.appendChild(el('dd', null, m[1]));
        met.appendChild(d);
      });
      col.appendChild(met);

      var p = (a.puntos || 0) / META_AGENTE * 100;
      var meta = el('div', 'rv-pod-meta');
      var fila = el('div', 'rv-pod-meta-t');
      fila.appendChild(el('span', null, 'Meta (' + META_AGENTE + ' pts)'));
      fila.appendChild(el('b', p >= 100 ? 'rv-ok-t' : null, pct(p)));
      meta.appendChild(fila);
      var pista = el('span', 'rv-mini-pista');
      var barra = el('span', p >= 100 ? 'rv-ok' : '');
      barra.style.setProperty('--ancho', Math.min(p, 100) + '%');
      pista.appendChild(barra);
      meta.appendChild(pista);
      col.appendChild(meta);

      col.setAttribute('aria-label', LUGAR[i] + ': ' + (a.nombre || '') + ', ' + num(a.puntos) + ' puntos');
      caja.appendChild(col);
    });
  }

  function tabla(agentes, previos) {
    var tb = $('rv-filas');
    tb.textContent = '';
    var resto = agentes.slice(3);
    var mostrar = verTodos ? resto : resto.slice(0, FILAS_INICIALES);
    if (!resto.length) {
      var tr0 = el('tr'), td0 = el('td', 'rv-vacio', agentes.length ? 'Solo hay ' + agentes.length + ' agentes con ventas este mes.' : 'Sin datos.');
      td0.colSpan = 6; tr0.appendChild(td0); tb.appendChild(tr0);
    }
    mostrar.forEach(function (a, i) {
      var tr = el('tr');
      tr.appendChild(el('td', 'rv-pos', String(i + 4)));
      var tdN = el('td');
      var quien = el('div', 'rv-quien');
      quien.appendChild(avatar(a));
      var nom = el('div');
      nom.appendChild(el('b', null, a.nombre || '—'));
      if (a.team) nom.appendChild(el('small', null, a.team));
      quien.appendChild(nom);
      tdN.appendChild(quien);
      tr.appendChild(tdN);
      tr.appendChild(el('td', 'rv-num', num(a.puntos)));
      tr.appendChild(el('td', 'rv-num', num(a.ventas)));
      var p = (a.puntos || 0) / META_AGENTE * 100;
      var tdM = el('td');
      var m = el('div', 'rv-mini');
      m.appendChild(el('span', 'rv-mini-p', pct(p)));
      var pista = el('span', 'rv-mini-pista');
      var barra = el('span', p >= 100 ? 'rv-ok' : '');
      barra.style.setProperty('--ancho', Math.min(p, 100) + '%');
      pista.appendChild(barra);
      m.appendChild(pista);
      tdM.appendChild(m);
      tr.appendChild(tdM);
      var tdE = el('td');
      var prev = previos[clave(a)];
      var dlt = prev ? delta(a.puntos || 0, prev.puntos || 0) : null;
      if (dlt == null) tdE.appendChild(el('span', 'rv-delta rv-nuevo', prev ? '—' : 'Nuevo'));
      else { var sp = el('span'); pintarDelta(sp, dlt); tdE.appendChild(sp); }
      tr.appendChild(tdE);
      tb.appendChild(tr);
    });
    var btn = $('rv-ver-todos');
    btn.hidden = resto.length <= FILAS_INICIALES;
    btn.setAttribute('aria-expanded', String(verTodos));
    btn.firstChild.textContent = verTodos ? 'Ver menos ' : 'Ver todos ';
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
  var CAPAS_DONA = 7;               // capas apiladas que dan el grosor en 3D

  function estadoVentas(porStatus) {
    var items = STATUS.map(function (s) { return { k: s[0], t: s[1], c: s[2], n: +porStatus[s[0]] || 0 }; })
      .filter(function (it) { return it.n > 0; })
      .sort(function (a, b) { return b.n - a.n; });
    var total = items.reduce(function (a, it) { return a + it.n; }, 0);
    $('rv-dona-n').textContent = num(total);

    // conic-gradient con un tramo por status
    var acum = 0, tramos = items.map(function (it) {
      var de = acum / total * 100; acum += it.n;
      return it.c + ' ' + de.toFixed(2) + '% ' + (acum / total * 100).toFixed(2) + '%';
    });
    var fondo = total ? 'conic-gradient(' + tramos.join(', ') + ')' : 'var(--rv-pista)';
    var giro = $('rv-dona-giro');
    giro.textContent = '';
    for (var i = CAPAS_DONA; i >= 0; i--) {
      var capa = el('span', 'rv-dona-capa' + (i ? ' rv-dona-canto' : ''));
      capa.style.background = fondo;
      capa.style.setProperty('--z', (-i * 1.5) + 'px');
      giro.appendChild(capa);
    }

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
    selectorMes(hoy, function (valor) {
      verTodos = false;
      cargar(+valor.slice(0, 4), +valor.slice(5, 7));
    });
    $('rv-ver-todos').addEventListener('click', function () {
      verTodos = !verTodos;
      if (ultimo) pintar(ultimo);
    });
    cargar(hoy.y, hoy.m);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
