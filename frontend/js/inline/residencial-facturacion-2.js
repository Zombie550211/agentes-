// residencial-facturacion-2.js — extraído del <script> en línea de residencial/facturacion.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Escapa texto antes de meterlo en innerHTML (nombres de asesores y publicistas).
function _escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/* =====================================================================
   AUTH GUARD (solo administradores)
   ===================================================================== */
(async function guardAdmin() {
  if (window.PORTAL) return;   // en el portal la sesión la comprueba js/portal/portal.js
  try {
    const res = await fetch('/api/auth/verify-server', { credentials: 'include' });
    if (!res.ok) throw new Error('No autenticado');
    const data = await res.json();
    if (!data.authenticated) { window.location.replace('/login.html'); return; }
    const role = (data?.user?.role || '').toLowerCase();
    const acc = data?.user?.acciones;
    // Con Roles y permisos: «Facturación de Residencial». Sin acciones, la regla anterior.
    // Sin acceso: a su inicio (antes '/', que acababa en el login).
    const permitido = Array.isArray(acc) ? acc.includes('facturacion.residencial')
      : ['admin','administrador','administrativo','administrador general'].includes(role);
    if (!permitido) {
      window.location.replace('/residencial/inicio.html');
    }
  } catch (e) {
    window.location.href = '/login.html';
  }
})();

/* Registrar datalabels */
try {
  const DL = window.ChartDataLabels || window.ChartjsPluginDatalabels;
  if (DL && window.Chart) Chart.register(DL);
} catch(e) {}

/* =====================================================================
   GLOBALS
   ===================================================================== */
const filtroMes  = document.getElementById("filtroMes");
const filtroAno  = document.getElementById("filtroAno");
const excelBody  = document.getElementById("excelBody");
const btnGuardar = document.getElementById('btnGuardarFacturacion');

let currentMonth, currentYear;
let currentMode = 'residencial';  // 'residencial' | 'lineas'
let datosFacturacionIndex = {};   // fechaKey -> array de campos (NUM_CAMPOS) guardados
let prevAgg = { fact: 0, ventas: 0, valor: 0, lineasFact: 0, lineasVentas: 0 };  // mes anterior (para deltas)
let datosLineasIndex = {};        // fechaKey -> array de campos (9) líneas-publicidad
let prevAggL = { fact: 0, ventas: 0 };
let lineasInit = false;           // la vista líneas se carga la primera vez que se abre

// Aporte de las columnas "Tito Líneas" y "Garay Líneas" (esta, solo hasta sep-2026; ver
// garayEsResidencial) de la tabla residencial a los KPI de Líneas Móviles — se suma al
// total real de lineas_clientes, no al de Residencial.
let manualLineasMonto = 0;
let manualLineasVentas = 0;
let totalLineas = { monto: 0, ventas: 0 };   // Líneas móviles del mes (actualizarKpiLineasMoviles)
let ultimoTotalesL = null;        // último `t` calculado por renderFilaTotalesL, para poder
                                   // refrescar los KPI de Líneas sin re-renderizar su tabla

/* Selector de años */
(function(){
  const yearNow = new Date().getFullYear();
  let anos = '';
  for (let y = yearNow - 2; y <= yearNow + 1; y++) anos += `<option value="${y}">${y}</option>`;
  filtroAno.innerHTML = anos;
  filtroMes.value = new Date().getMonth() + 1;
  filtroAno.value = yearNow;
  currentMonth = parseInt(filtroMes.value, 10);
  currentYear  = parseInt(filtroAno.value, 10);
})();

/* =====================================================================
   HELPERS
   ===================================================================== */
function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
function num(v) { return parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0; }
function truncateTo2(n) { return isFinite(n) ? Math.trunc(n * 100) / 100 : 0; }
function money(n) { return "$" + truncateTo2(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function intFmt(n) { return (Math.round(Number(n) || 0)).toLocaleString('en-US'); }

function toFechaKey(fecha) {
  try {
    if (!fecha) return '';
    const s = String(fecha).trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
    let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
    if (m) return `${m[3].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[1]}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${String(parseInt(m[1])).padStart(2,'0')}/${String(parseInt(m[2])).padStart(2,'0')}/${m[3]}`;
    return s;
  } catch { return String(fecha || ''); }
}

/* Celda de fecha: se ve «jue 10» y la fecha completa (dd/mm/aaaa), que es la que
   envían los guardados, queda en data-fecha de la fila. */
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function celdaFecha(td, tr, dia, mes, ano) {
  tr.dataset.fecha = `${String(dia).padStart(2,'0')}/${String(mes).padStart(2,'0')}/${ano}`;
  td.textContent = `${DIAS_SEMANA[new Date(ano, mes - 1, dia).getDay()]} ${dia}`;
  td.title = tr.dataset.fecha;
  td.contentEditable = false;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2800);
}

/* Columnas (td index), cada publicista en el orden Monto · Ventas · Valor venta:
   1 Alexis Monto, 2 Alexis Ventas, 3 Alexis ValorVenta(calc),
   4 Alexis 2 Monto, 5 Alexis 2 Ventas, 6 Alexis 2 ValorVenta(calc),
   7 Garay Monto, 8 Garay Ventas, 9 Garay ValorVenta(calc),
   10 Tito Monto, 11 Tito Ventas, 12 Tito ValorVenta(calc),
   13 Tito Líneas Monto, 14 Tito Líneas Ventas, 15 Tito Líneas ValorVenta(calc),
   16 Total día(calc), 17 Total ventas(calc), 18 Valor venta(calc), 19 Puntos, 20 CPA puntos(calc)
   El orden de las celdas NO es el de `campos` en el servidor: ver renderTablaDias y
   guardarTodoFacturacion (Alexis 2 va en campos[17..19], añadidos al final). */
const COL = { aMonto:1, aVentas:2, aValor:3, a2Monto:4, a2Ventas:5, a2Valor:6,
              jMonto:7, jVentas:8, jValor:9, tMonto:10, tVentas:11, tValor:12,
              tlMonto:13, tlVentas:14, tlValor:15,
              totalDia:16, totalVentas:17, valorVenta:18, puntos:19, cpa:20 };
const EDIT_COLS = [1,2,4,5,7,8,10,11,13,14,19];              // editables
const CALC_COLS = [3,6,9,12,15,16,17,18,20];                 // calculadas
const MONEY_COLS = [1,3,4,6,7,9,10,12,13,15,16,18,20];       // se muestran con $
const NUM_COLS = 21;                                         // 0..20
const NUM_CAMPOS = 20;                                       // largo de `campos` en el servidor

/* =====================================================================
   VISIBILIDAD ALEJANDRO (solo desde Febrero)
   ===================================================================== */
function setColumnVisibility(tableEl, colIndex, show) {
  if (!tableEl) return;
  // Excluir la fila de encabezados de grupo (usa colspans, no columnas 1:1)
  tableEl.querySelectorAll(`tr:not(.group-header-row) > *:nth-child(${colIndex})`).forEach(el => { el.style.display = show ? '' : 'none'; });
}
function garayVisible() { return parseInt(filtroMes.value, 10) >= 2 || parseInt(filtroAno.value, 10) > 2026; }

/* La cuenta de Garay de esta tabla fue «Garay Líneas» hasta septiembre de 2026 y
   desde octubre de 2026 es «Garay Residencial»: sus montos y ventas cuentan en el
   KPI de Residencial y no en el de Líneas móviles. Los meses anteriores no cambian. */
function garayEsResidencial(mes, ano) { return ano * 12 + mes >= 2026 * 12 + 10; }
function nombreGaray(mes, ano) { return garayEsResidencial(mes, ano) ? 'Garay Residencial' : 'Garay Líneas'; }

function applyAlejandroVisibility() {
  const show = garayVisible();
  const mainTable = document.getElementById('tablaExcel');
  const cols = [COL.jVentas, COL.jValor, COL.jMonto];
  cols.forEach(c => setColumnVisibility(mainTable, c + 1, show));   // nth-child empieza en 1
  cols.forEach(c => {
    const el = document.getElementById('total-col-' + c);
    if (el) el.style.display = show ? '' : 'none';
  });
  // Y su título de grupo: si se queda, su colspan=3 empuja los títulos siguientes
  // y "Tito" acaba encima de las columnas de Tito Líneas.
  const titulo = mainTable.querySelector('.group-header-row .gh-alejandro');
  if (titulo) {
    titulo.style.display = show ? '' : 'none';
    titulo.textContent = nombreGaray(currentMonth, currentYear);
  }
}

/* =====================================================================
   DATA FETCH
   ===================================================================== */
async function fetchFacturacionMes(mes, ano) {
  try {
    const url = `/api/facturacion/${ano}/${String(mes).padStart(2,'0')}`;
    const res = await fetch(url, { method: 'GET', credentials: 'include' });
    const data = await res.json().catch(() => null);
    let arr = [];
    if (data?.ok && Array.isArray(data.data)) arr = data.data;
    else if (Array.isArray(data))             arr = data;
    datosFacturacionIndex = {};
    for (const fila of arr) {
      const key = toFechaKey(fila?.fecha);
      if (key) datosFacturacionIndex[key] = Array.isArray(fila?.campos) ? fila.campos : [];
    }
  } catch (e) {
    console.error('Error cargando facturación:', e);
    datosFacturacionIndex = {};
  }
}

/* Array de NUM_CAMPOS campos guardados para una fecha (o vacío). */
function camposGuardados(fecha) {
  const c = datosFacturacionIndex[toFechaKey(fecha)];
  const a = Array.isArray(c) ? c.slice() : [];
  while (a.length < NUM_CAMPOS) a.push('');
  return a;
}

/* Agregados de un mes para los deltas "vs mes anterior". Se reparten igual que
   los KPI del mes actual: fact/ventas = Residencial (Alexis + Alexis 2 + Tito, y
   Garay si ese mes ya era Residencial, como leerTotales) y lineas* = Tito Líneas
   (y Garay si aún era Líneas), que van al KPI de Líneas Móviles (como manualLineasMonto). */
async function aggregateMes(mes, ano) {
  try {
    const r = await fetch(`/api/facturacion/${ano}/${String(mes).padStart(2,'0')}`, { credentials: 'include' });
    const d = await r.json().catch(() => null);
    const arr = (d?.ok && Array.isArray(d.data)) ? d.data : [];
    const garayRes = garayEsResidencial(mes, ano);
    let fact = 0, ventas = 0, lineasFact = 0, lineasVentas = 0;
    arr.forEach(row => {
      const c = Array.isArray(row.campos) ? row.campos : [];
      fact         += num(c[0]) + num(c[17]) + num(c[9]);    // montos Alexis + Alexis 2 + Tito
      ventas       += num(c[1]) + num(c[18]) + num(c[10]);   // ventas Alexis + Alexis 2 + Tito
      lineasFact   += num(c[6]);                             // monto Tito Líneas
      lineasVentas += num(c[7]);                             // ventas Tito Líneas
      if (garayRes) { fact += num(c[3]); ventas += num(c[4]); }            // Garay Residencial
      else          { lineasFact += num(c[3]); lineasVentas += num(c[4]); } // Garay Líneas
    });
    return { fact, ventas, valor: ventas > 0 ? fact / ventas : 0, lineasFact, lineasVentas };
  } catch (_) { return { fact: 0, ventas: 0, valor: 0, lineasFact: 0, lineasVentas: 0 }; }
}

function mesAnterior(mes, ano) {
  return mes <= 1 ? { mes: 12, ano: ano - 1 } : { mes: mes - 1, ano };
}

/* =====================================================================
   RENDER TABLA
   ===================================================================== */
async function renderTablaDias(mes, ano) {
  await fetchFacturacionMes(mes, ano);
  excelBody.innerHTML = "";
  const numDias = daysInMonth(ano, mes);

  for (let i = 0; i < numDias; i++) {
    const fecha = `${String(i+1).padStart(2,'0')}/${String(mes).padStart(2,'0')}/${ano}`;
    const g = camposGuardados(fecha);
    // Mapeo backend(NUM_CAMPOS) -> celdas editables
    const editVal = {};
    editVal[COL.aVentas] = g[1];  editVal[COL.aMonto] = g[0];
    editVal[COL.a2Ventas] = g[18]; editVal[COL.a2Monto] = g[17];
    editVal[COL.jVentas] = g[4];  editVal[COL.jMonto] = g[3];
    editVal[COL.tVentas] = g[10]; editVal[COL.tMonto] = g[9];
    editVal[COL.tlVentas] = g[7]; editVal[COL.tlMonto] = g[6];
    editVal[COL.puntos]  = g[15];

    const tr = document.createElement("tr");
    for (let c = 0; c < NUM_COLS; c++) {
      const td = document.createElement("td");
      if (c === 0) {
        celdaFecha(td, tr, i + 1, mes, ano);
      } else if (EDIT_COLS.includes(c)) {
        let val = String(editVal[c] ?? '').trim();
        if (val !== "" && MONEY_COLS.includes(c)) val = money(num(val));
        td.textContent = val;
        td.contentEditable = true;
      } else {
        td.textContent = "";        // calculada: la llena recalcularFila
        td.contentEditable = false;
      }
      tr.appendChild(td);
    }
    excelBody.appendChild(tr);
    recalcularFila(tr);
  }

  applyAlejandroVisibility();
  renderFilaTotalesFacturacion();
}

/* =====================================================================
   CÁLCULO POR FILA
   ===================================================================== */
function recalcularFila(tr) {
  const tds = Array.from(tr.children);
  const raw = i => num(tds[i].textContent);

  const aVentas = raw(COL.aVentas), aMonto = raw(COL.aMonto);
  tds[COL.aValor].textContent = aVentas > 0 ? money(aMonto / aVentas) : "";

  const a2Ventas = raw(COL.a2Ventas), a2Monto = raw(COL.a2Monto);
  tds[COL.a2Valor].textContent = a2Ventas > 0 ? money(a2Monto / a2Ventas) : "";

  const jVentas = raw(COL.jVentas), jMonto = raw(COL.jMonto);
  tds[COL.jValor].textContent = jVentas > 0 ? money(jMonto / jVentas) : "";

  const tVentas = raw(COL.tVentas), tMonto = raw(COL.tMonto);
  tds[COL.tValor].textContent = tVentas > 0 ? money(tMonto / tVentas) : "";

  const tlVentas = raw(COL.tlVentas), tlMonto = raw(COL.tlMonto);
  tds[COL.tlValor].textContent = tlVentas > 0 ? money(tlMonto / tlVentas) : "";

  // La columna Totales suma las 5 columnas (Alexis + Alexis 2 + Garay + Tito + Tito
  // Líneas); los KPI las separan en Residencial y Líneas móviles (ver leerTotales y
  // actualizarKpiLineasMoviles).
  const totalDia    = aMonto + a2Monto + jMonto + tMonto + tlMonto;
  const totalVentas = aVentas + a2Ventas + jVentas + tVentas + tlVentas;
  tds[COL.totalDia].textContent    = totalDia > 0 ? money(totalDia) : "";
  tds[COL.totalVentas].textContent = totalVentas > 0 ? intFmt(totalVentas) : "";

  const valorVenta = totalVentas > 0 ? totalDia / totalVentas : 0;
  tds[COL.valorVenta].textContent = totalVentas > 0 ? money(valorVenta) : "";

  // CPA puntos = total del día ÷ puntos (los puntos se escriben a mano).
  const puntos = raw(COL.puntos);
  tds[COL.cpa].textContent = puntos > 0 ? money(totalDia / puntos) : "";
}

// Enter baja, Tab avanza; la celda nunca crece con un salto de línea.
navegacionCeldas(excelBody);

excelBody.addEventListener('input', function(e) {
  const td = e.target;
  if (EDIT_COLS.includes(td.cellIndex)) {
    recalcularFila(td.parentElement);
    renderFilaTotalesFacturacion();
    refreshDashboard();
  }
});

/* =====================================================================
   FILA DE TOTALES
   ===================================================================== */
function renderFilaTotalesFacturacion() {
  const t = Array(NUM_COLS).fill(0);
  Array.from(excelBody.querySelectorAll('tr')).forEach(tr => {
    const tds = Array.from(tr.children);
    EDIT_COLS.forEach(c => { t[c] += num(tds[c].textContent); });
  });

  t[COL.aValor] = t[COL.aVentas] > 0 ? t[COL.aMonto] / t[COL.aVentas] : 0;
  t[COL.a2Valor] = t[COL.a2Ventas] > 0 ? t[COL.a2Monto] / t[COL.a2Ventas] : 0;
  t[COL.jValor] = t[COL.jVentas] > 0 ? t[COL.jMonto] / t[COL.jVentas] : 0;
  t[COL.tValor] = t[COL.tVentas] > 0 ? t[COL.tMonto] / t[COL.tVentas] : 0;
  t[COL.tlValor] = t[COL.tlVentas] > 0 ? t[COL.tlMonto] / t[COL.tlVentas] : 0;
  t[COL.totalDia]    = t[COL.aMonto]  + t[COL.a2Monto]  + t[COL.jMonto]  + t[COL.tMonto]  + t[COL.tlMonto];
  t[COL.totalVentas] = t[COL.aVentas] + t[COL.a2Ventas] + t[COL.jVentas] + t[COL.tVentas] + t[COL.tlVentas];
  t[COL.valorVenta]  = t[COL.totalVentas] > 0 ? t[COL.totalDia] / t[COL.totalVentas] : 0;
  t[COL.cpa]         = t[COL.puntos] > 0 ? t[COL.totalDia] / t[COL.puntos] : 0;

  for (let i = 1; i < NUM_COLS; i++) {
    const el = document.getElementById('total-col-' + i);
    if (!el) continue;
    if (MONEY_COLS.includes(i))       el.textContent = money(t[i]);
    else if (i === COL.totalVentas)   el.textContent = intFmt(t[i]);
    else                              el.textContent = t[i] ? t[i].toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
  }
  refreshDashboard();

  // Tito Líneas (y Garay mientras era Líneas) alimentan el KPI de Líneas Móviles, no el residencial.
  const garayLineas = !garayEsResidencial(currentMonth, currentYear);
  manualLineasMonto  = t[COL.tlMonto]  + (garayLineas ? t[COL.jMonto]  : 0);
  manualLineasVentas = t[COL.tlVentas] + (garayLineas ? t[COL.jVentas] : 0);
  actualizarKpiLineasMoviles();
  ajustarAnchoTablas();   // los totales del mes son las cifras más anchas
}

/* Lee los totales actuales desde la fila de totales.
   El KPI Residencial refleja Alexis + Alexis 2 + Tito, y Garay desde oct-2026
   (garayEsResidencial). Tito Líneas, y Garay en los meses anteriores, son de Líneas
   Móviles y no se suman aquí (van en actualizarKpiLineasMoviles / manualLineasMonto). */
function leerTotales() {
  const g = id => num(document.getElementById(id)?.textContent);
  const alexis     = g('total-col-' + COL.aMonto);
  const alexis2    = g('total-col-' + COL.a2Monto);
  const alejandro  = g('total-col-' + COL.jMonto);
  const tito       = g('total-col-' + COL.tMonto);
  const titoLineas = g('total-col-' + COL.tlMonto);
  const alexisVentas  = g('total-col-' + COL.aVentas);
  const alexis2Ventas = g('total-col-' + COL.a2Ventas);
  const garayVentas  = g('total-col-' + COL.jVentas);
  const titoVentas   = g('total-col-' + COL.tVentas);
  const puntos       = g('total-col-' + COL.puntos);
  const totalDiaMes  = g('total-col-' + COL.totalDia);

  const garayRes  = garayEsResidencial(currentMonth, currentYear);
  const facturado = alexis + alexis2 + tito + (garayRes ? alejandro : 0);
  const ventas    = alexisVentas + alexis2Ventas + titoVentas + (garayRes ? garayVentas : 0);
  const valor     = ventas > 0 ? facturado / ventas : 0;
  return {
    facturado,
    ventas,
    valor,
    puntos,
    // Igual que la columna «CPA puntos» de la fila de totales: total día del mes ÷ puntos.
    cpa: puntos > 0 ? totalDiaMes / puntos : 0,
    alexis, alexis2, alejandro, tito, titoLineas, garayRes,
    alexisVentas, alexis2Ventas, garayVentas, titoVentas,
  };
}

/* =====================================================================
   KPIs · RESUMEN · TOP ASESORES
   ===================================================================== */
function deltaHTML(cur, prev) {
  if (!prev || prev <= 0) return '';
  const pct = ((cur - prev) / prev) * 100;
  const up = pct >= 0;
  return `<span class="${up ? 'delta-up' : 'delta-down'}">${up ? '+' : ''}${pct.toFixed(1)}%</span> vs mes anterior`;
}

function refreshDashboard() {
  const T = leerTotales();

  document.getElementById('kpi-facturado').textContent = money(T.facturado);
  document.getElementById('kpi-ventas').textContent    = intFmt(T.ventas);
  document.getElementById('kpi-valor').textContent     = money(T.valor);
  document.getElementById('kpi-facturado-sub').innerHTML = deltaHTML(T.facturado, prevAgg.fact);
  document.getElementById('kpi-ventas-sub').innerHTML    = deltaHTML(T.ventas, prevAgg.ventas);
  document.getElementById('kpi-valor-sub').innerHTML     = deltaHTML(T.valor, prevAgg.valor);

  // Mejor asesor / activos — solo Residencial (Alexis, Alexis 2, Tito y, desde oct-2026,
  // Garay Residencial); Tito Líneas se muestra en el KPI de Líneas Móviles, no aquí.
  const garay = { nombre: nombreGaray(currentMonth, currentYear), monto: T.alejandro, ventas: T.garayVentas, color: 'var(--c-alejandro)' };
  const asesores = [
    { nombre: 'Alexis', monto: T.alexis, ventas: T.alexisVentas, color: 'var(--c-alexis)' },
    { nombre: 'Alexis 2', monto: T.alexis2, ventas: T.alexis2Ventas, color: 'var(--c-alexis2)' },
    ...(T.garayRes ? [garay] : []),
    { nombre: 'Tito', monto: T.tito, ventas: T.titoVentas, color: 'var(--c-tito)' },
  ];
  // Mejor asesor = el que más ventas tiene en el mes (antes era el de más monto facturado).
  // Empate en ventas: gana el que gastó menos por venta.
  const cpv = a => a.ventas > 0 ? a.monto / a.ventas : Infinity;
  const mejor = asesores.slice().sort((a, b) => (b.ventas - a.ventas) || (cpv(a) - cpv(b)))[0];
  document.getElementById('kpi-mejor').textContent = mejor.ventas > 0 ? mejor.nombre : '—';
  // Las ventas resaltadas: cifra grande en azul y «ventas» al lado (createElement: sin innerHTML).
  const sub = document.getElementById('kpi-mejor-sub');
  sub.textContent = '';
  if (mejor.ventas > 0) {
    const n = document.createElement('strong');
    n.className = 'kpi-mejor-num';
    n.textContent = intFmt(mejor.ventas);
    sub.append(n, ' ' + (mejor.ventas === 1 ? 'venta' : 'ventas'));
  }
  const activos = asesores.filter(a => a.monto > 0).length;
  document.getElementById('kpi-activos').textContent = activos;
  document.getElementById('kpi-activos-sub').textContent = `de ${asesores.length} totales`;

  // Resumen del mes y fila «Total»: Residencial + Líneas (ver actualizarTotalGeneral).
  actualizarTotalGeneral();

  // Gasto por publicista: todas las cuentas de la tabla, también las de Líneas
  // (Garay Líneas solo desde febrero, igual que su columna).
  const cuentas = [
    ...asesores,
    ...(!T.garayRes && garayVisible() ? [garay] : []),
    { nombre: 'Tito Líneas', monto: T.titoLineas, color: 'var(--c-tito-lineas)' },
  ].sort((a, b) => b.monto - a.monto);
  const max = Math.max(...cuentas.map(a => a.monto), 1);
  document.getElementById('topAsesores').innerHTML = cuentas.map((a, i) => `
    <div class="top-item">
      <div class="top-rank">${i + 1}</div>
      <div class="top-main">
        <div class="top-name">${_escHtml(a.nombre)}</div>
        <div class="top-bar"><span style="width:${Math.max(4, (a.monto / max) * 100)}%;background:${a.color}"></span></div>
      </div>
      <div class="top-val">${money(a.monto)}</div>
    </div>`).join('');
}

/* =====================================================================
   GUARDAR
   ===================================================================== */
btnGuardar.addEventListener('click', () => currentMode === 'lineas' ? guardarLineas() : guardarTodoFacturacion());

async function guardarTodoFacturacion() {
  btnGuardar.disabled = true;
  btnGuardar.innerHTML = '<i class="ph ph-arrows-clockwise fc-gira" aria-hidden="true"></i> Guardando…';
  const filas = Array.from(document.querySelectorAll('#excelBody tr'));
  let guardados = 0, errores = 0;

  for (const tr of filas) {
    recalcularFila(tr);
    const tds = Array.from(tr.children);
    const fecha = tr.dataset.fecha;
    const cell = i => String(tds[i].textContent || '').replace(/[$,]/g, '').trim();

    // Preservar campos previos (pad 16) y sobrescribir el resto
    const orig = camposGuardados(fecha);
    const g = Array.from({ length: NUM_CAMPOS }, (_, i) => String(orig[i] ?? ''));
    g[0]  = cell(COL.aMonto);   g[1]  = cell(COL.aVentas);  g[2]  = cell(COL.aValor);
    g[3]  = cell(COL.jMonto);   g[4]  = cell(COL.jVentas);  g[5]  = cell(COL.jValor);
    g[6]  = cell(COL.tlMonto);  g[7]  = cell(COL.tlVentas); g[8]  = cell(COL.tlValor);
    g[9]  = cell(COL.tMonto);   g[10] = cell(COL.tVentas);  g[11] = cell(COL.tValor);
    g[12] = cell(COL.totalDia); g[13] = cell(COL.totalVentas); g[14] = cell(COL.valorVenta);
    g[15] = cell(COL.puntos);
    // g[16] = pad -> preservado
    g[17] = cell(COL.a2Monto);  g[18] = cell(COL.a2Ventas); g[19] = cell(COL.a2Valor);

    // Se guarda la fila si tiene datos… o si los TENÍA guardados: al borrar todas las
    // cifras de un día la fila queda vacía, y si no se envía, el servidor conserva los
    // valores viejos y reaparecen al recargar la tabla.
    const tieneDato = EDIT_COLS.some(c => cell(c) !== "");
    const teniaDato = [0, 1, 3, 4, 6, 7, 9, 10, 15, 17, 18].some(i => String(orig[i] ?? '').replace(/[$,]/g, '').trim() !== "");
    if (!tieneDato && !teniaDato) continue;

    const res = await fetch('/api/facturacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ fecha, campos: g })
    });
    let ok = false;
    try { if (res.ok) { const d = await res.json(); ok = d?.ok === true || d?.success === true || (res.status >= 200 && res.status < 300); } } catch (_) {}
    if (ok) guardados++; else errores++;
  }

  await renderTablaDias(currentMonth, currentYear);
  actualizarGrafica();
  setUltimaActualizacion();
  btnGuardar.disabled = false;
  btnGuardar.innerHTML = '<i class="ph ph-floppy-disk" aria-hidden="true"></i> Guardar';
  showToast(`✓ Guardados: ${guardados}${errores ? ` · Errores: ${errores}` : ''}`);
}

/* =====================================================================
   GRÁFICA ANUAL
   ===================================================================== */
let grafica;
async function actualizarGrafica() {
  try {
    const ano  = parseInt(filtroAno.value, 10);
    const resp = await fetch(`/api/facturacion/anual/${ano}`, { credentials: 'include' });
    let totalesPorMes = Array(12).fill(0);
    if (resp.ok) {
      const data = await resp.json().catch(() => null);
      if (data?.ok && Array.isArray(data.totalesPorMes)) totalesPorMes = data.totalesPorMes.map(v => Number(v) || 0);
    }

    if (grafica) grafica.destroy();
    const ctx = document.getElementById('graficaGastosMes').getContext('2d');
    grafica = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"],
        datasets: [{
          data: totalesPorMes,
          backgroundColor: totalesPorMes.map((v, i) => i === (currentMonth - 1) ? '#007098' : 'rgba(48,160,200,0.28)'),
          borderColor: 'transparent', borderRadius: 0,
          datalabels: {
            anchor: 'end', align: 'end', offset: 4, color: '#14212a',
            font: { family: "'Inter', sans-serif", weight: '700', size: 11 },
            formatter: v => v > 0 ? "$" + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) : ''
          }
        }]
      },
      options: {
        plugins: { legend: { display: false }, datalabels: { display: ctx => Number(ctx?.dataset?.data?.[ctx?.dataIndex]) > 0 } },
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 30 } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#62707a", font: { family: "'Inter', sans-serif", size: 11 } }, border: { display: false } },
          y: { grid: { display: false }, ticks: { display: false }, border: { display: false } }
        }
      }
    });
  } catch (e) { console.error('Error gráfica anual:', e); }
}

/* =====================================================================
   ════════════════════  MODO LÍNEAS (Garay / Connecting)  ════════════════════
   campos(9): [0]G ventas [1]G líneas [2]G monto [3]C ventas [4]C líneas
              [5]C monto [6]total monto [7]total ventas [8]total líneas
   ===================================================================== */
const COLL = { gV:1, gL:2, gCV:3, gCL:4, gM:5, cV:6, cL:7, cCV:8, cCL:9, cM:10,
               totV:11, valV:12, totL:13, valL:14 };
const EDIT_COLS_L  = [1,2,5,6,7,10];
const CALC_COLS_L  = [3,4,8,9,11,12,13,14];
const MONEY_COLS_L = [3,4,5,8,9,10,12,14];
const INT_COLS_L   = [1,2,6,7,11,13];
const NUM_COLS_L   = 15;
const excelBodyL   = document.getElementById('excelBodyL');

async function fetchLineasMes(mes, ano) {
  try {
    const r = await fetch(`/api/facturacion-lineas-pub/${ano}/${String(mes).padStart(2,'0')}`, { credentials: 'include' });
    const d = await r.json().catch(() => null);
    const arr = (d?.ok && Array.isArray(d.data)) ? d.data : (Array.isArray(d) ? d : []);
    datosLineasIndex = {};
    for (const fila of arr) {
      const key = toFechaKey(fila?.fecha);
      if (key) datosLineasIndex[key] = Array.isArray(fila?.campos) ? fila.campos : [];
    }
  } catch (e) { console.error('Error cargando líneas:', e); datosLineasIndex = {}; }
}

function camposLineas(fecha) {
  const c = datosLineasIndex[toFechaKey(fecha)];
  const a = Array.isArray(c) ? c.slice() : [];
  while (a.length < 9) a.push('');
  return a;
}

async function aggregateMesL(mes, ano) {
  try {
    const r = await fetch(`/api/facturacion-lineas-pub/${ano}/${String(mes).padStart(2,'0')}`, { credentials: 'include' });
    const d = await r.json().catch(() => null);
    const arr = (d?.ok && Array.isArray(d.data)) ? d.data : [];
    let fact = 0, ventas = 0;
    arr.forEach(row => {
      const c = Array.isArray(row.campos) ? row.campos : [];
      fact   += num(c[2]) + num(c[5]);   // monto Garay + Connecting
      ventas += num(c[0]) + num(c[3]);   // ventas Garay + Connecting
    });
    return { fact, ventas };
  } catch (_) { return { fact: 0, ventas: 0 }; }
}

async function renderTablaDiasL(mes, ano) {
  await fetchLineasMes(mes, ano);
  excelBodyL.innerHTML = "";
  const numDias = daysInMonth(ano, mes);
  for (let i = 0; i < numDias; i++) {
    const fecha = `${String(i+1).padStart(2,'0')}/${String(mes).padStart(2,'0')}/${ano}`;
    const g = camposLineas(fecha);
    const editVal = {};
    editVal[COLL.gV] = g[0]; editVal[COLL.gL] = g[1]; editVal[COLL.gM] = g[2];
    editVal[COLL.cV] = g[3]; editVal[COLL.cL] = g[4]; editVal[COLL.cM] = g[5];

    const tr = document.createElement("tr");
    for (let c = 0; c < NUM_COLS_L; c++) {
      const td = document.createElement("td");
      if (c === 0) {
        celdaFecha(td, tr, i + 1, mes, ano);
      } else if (EDIT_COLS_L.includes(c)) {
        let val = String(editVal[c] ?? '').trim();
        if (val !== "" && MONEY_COLS_L.includes(c)) val = money(num(val));
        td.textContent = val; td.contentEditable = true;
      } else { td.textContent = ""; td.contentEditable = false; }
      tr.appendChild(td);
    }
    excelBodyL.appendChild(tr);
    recalcularFilaL(tr);
  }
  renderFilaTotalesL();
}

function recalcularFilaL(tr) {
  const tds = Array.from(tr.children);
  const raw = i => num(tds[i].textContent);

  const gV = raw(COLL.gV), gL = raw(COLL.gL), gM = raw(COLL.gM);
  const cV = raw(COLL.cV), cL = raw(COLL.cL), cM = raw(COLL.cM);

  const costoVentaG = gV > 0 ? gM / gV : 0;
  const costoLineaG = gL > 0 ? gM / gL : 0;
  const costoVentaC = cV > 0 ? cM / cV : 0;
  const costoLineaC = cL > 0 ? cM / cL : 0;
  tds[COLL.gCV].textContent = gV > 0 ? money(costoVentaG) : "";
  tds[COLL.gCL].textContent = gL > 0 ? money(costoLineaG) : "";
  tds[COLL.cCV].textContent = cV > 0 ? money(costoVentaC) : "";
  tds[COLL.cCL].textContent = cL > 0 ? money(costoLineaC) : "";

  const totV = gV + cV, totL = gL + cL;
  tds[COLL.totV].textContent = totV > 0 ? intFmt(totV) : "";
  tds[COLL.totL].textContent = totL > 0 ? intFmt(totL) : "";
  // Fórmula literal: (costo venta Garay + costo venta Connecting) / total ventas
  tds[COLL.valV].textContent = totV > 0 ? money((costoVentaG + costoVentaC) / totV) : "";
  // Literal-paralelo: (costo línea Garay + costo línea Connecting) / total líneas
  tds[COLL.valL].textContent = totL > 0 ? money((costoLineaG + costoLineaC) / totL) : "";
}

navegacionCeldas(excelBodyL);

excelBodyL.addEventListener('input', function(e) {
  const td = e.target;
  if (EDIT_COLS_L.includes(td.cellIndex)) {
    recalcularFilaL(td.parentElement);
    renderFilaTotalesL();
  }
});

function renderFilaTotalesL() {
  const t = Array(NUM_COLS_L).fill(0);
  Array.from(excelBodyL.querySelectorAll('tr')).forEach(tr => {
    const tds = Array.from(tr.children);
    EDIT_COLS_L.forEach(c => { t[c] += num(tds[c].textContent); });
  });
  const costoVentaG = t[COLL.gV] > 0 ? t[COLL.gM] / t[COLL.gV] : 0;
  const costoLineaG = t[COLL.gL] > 0 ? t[COLL.gM] / t[COLL.gL] : 0;
  const costoVentaC = t[COLL.cV] > 0 ? t[COLL.cM] / t[COLL.cV] : 0;
  const costoLineaC = t[COLL.cL] > 0 ? t[COLL.cM] / t[COLL.cL] : 0;
  t[COLL.gCV] = costoVentaG; t[COLL.gCL] = costoLineaG;
  t[COLL.cCV] = costoVentaC; t[COLL.cCL] = costoLineaC;
  t[COLL.totV] = t[COLL.gV] + t[COLL.cV];
  t[COLL.totL] = t[COLL.gL] + t[COLL.cL];
  t[COLL.valV] = t[COLL.totV] > 0 ? (costoVentaG + costoVentaC) / t[COLL.totV] : 0;
  t[COLL.valL] = t[COLL.totL] > 0 ? (costoLineaG + costoLineaC) / t[COLL.totL] : 0;

  for (let i = 1; i < NUM_COLS_L; i++) {
    const el = document.getElementById('ltotal-col-' + i);
    if (!el) continue;
    if (MONEY_COLS_L.includes(i))   el.textContent = money(t[i]);
    else if (INT_COLS_L.includes(i)) el.textContent = intFmt(t[i]);
    else                             el.textContent = t[i] ? t[i].toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
  }
  refreshDashboardL(t);
  ajustarAnchoTablas();
}

/* KPI Líneas Móviles = total real de lineas_clientes + lo cargado a mano en
   "Tito Líneas" (y "Garay Líneas" hasta sep-2026) dentro de la tabla residencial. */
function actualizarKpiLineasMoviles() {
  const t = ultimoTotalesL;
  const totMontoReal  = t ? (t[COLL.gM] || 0) + (t[COLL.cM] || 0) : 0;
  const totVentasReal = t ? (t[COLL.totV] || 0) : 0;
  const totLineas     = t ? (t[COLL.totL] || 0) : 0;
  const valorLinea    = t ? (t[COLL.valL] || 0) : 0;

  const totMonto   = totMontoReal + manualLineasMonto;
  const totVentas  = totVentasReal + manualLineasVentas;
  totalLineas = { monto: totMonto, ventas: totVentas };
  const valorVenta = totVentas > 0 ? totMonto / totVentas : 0;

  document.getElementById('lkpi-facturado').textContent = money(totMonto);
  document.getElementById('lkpi-ventas').textContent    = intFmt(totVentas);
  document.getElementById('lkpi-lineas').textContent    = intFmt(totLineas);
  document.getElementById('lkpi-vventa').textContent    = money(valorVenta);
  document.getElementById('lkpi-vlinea').textContent    = money(valorLinea);
  // El mes anterior se suma igual que el actual: tabla de Líneas + lo cargado a mano.
  document.getElementById('lkpi-facturado-sub').innerHTML = deltaHTML(totMonto, prevAggL.fact + prevAgg.lineasFact);
  document.getElementById('lkpi-ventas-sub').innerHTML    = deltaHTML(totVentas, prevAggL.ventas + prevAgg.lineasVentas);

  document.getElementById('lres-facturado').textContent = money(totMonto);
  document.getElementById('lres-ventas').textContent    = intFmt(totVentas);
  document.getElementById('lres-lineas').textContent    = intFmt(totLineas);
  document.getElementById('lres-vlinea').textContent    = money(valorLinea);
  actualizarTotalGeneral();
}

/* Total general = Residencial (Alexis, Alexis 2, Tito) + Líneas móviles (tabla de Líneas +
   Tito Líneas, y Garay hasta sep-2026, de la tabla residencial). Alimenta la fila de KPI
   «Total» y el bloque «Resumen del mes». El CPA es el de la fila de totales de la tabla
   (total día del mes ÷ puntos). */
function actualizarTotalGeneral() {
  const T = leerTotales();
  const facturado = T.facturado + totalLineas.monto;
  const ventas    = T.ventas + totalLineas.ventas;
  const valor     = ventas > 0 ? facturado / ventas : 0;
  const cpa       = T.cpa;
  // Mes anterior, sumado igual que el actual.
  const prevFact   = prevAgg.fact + prevAggL.fact + prevAgg.lineasFact;
  const prevVentas = prevAgg.ventas + prevAggL.ventas + prevAgg.lineasVentas;
  const prevValor  = prevVentas > 0 ? prevFact / prevVentas : 0;

  document.getElementById('gkpi-facturado').textContent = money(facturado);
  document.getElementById('gkpi-ventas').textContent    = intFmt(ventas);
  document.getElementById('gkpi-valor').textContent     = money(valor);
  document.getElementById('gkpi-cpa').textContent       = money(cpa);
  document.getElementById('gkpi-facturado-sub').innerHTML = deltaHTML(facturado, prevFact);
  document.getElementById('gkpi-ventas-sub').innerHTML    = deltaHTML(ventas, prevVentas);
  document.getElementById('gkpi-valor-sub').innerHTML     = deltaHTML(valor, prevValor);

  document.getElementById('res-facturado').textContent = money(facturado);
  document.getElementById('res-ventas').textContent    = intFmt(ventas);
  document.getElementById('res-valor').textContent     = money(valor);
  document.getElementById('res-cpa').textContent       = money(cpa);
}

function refreshDashboardL(t) {
  ultimoTotalesL = t;
  actualizarKpiLineasMoviles();

  const pubs = [
    { nombre: 'Garay', monto: t[COLL.gM] || 0, color: '#f59e0b' },
    { nombre: 'Connecting', monto: t[COLL.cM] || 0, color: 'var(--accent)' },
  ];
  const ordenados = pubs.slice().sort((a, b) => b.monto - a.monto);
  const max = Math.max(...pubs.map(p => p.monto), 1);
  document.getElementById('topPublicistas').innerHTML = ordenados.map((p, i) => `
    <div class="top-item">
      <div class="top-rank">${i + 1}</div>
      <div class="top-main">
        <div class="top-name">${_escHtml(p.nombre)}</div>
        <div class="top-bar"><span style="width:${Math.max(4, (p.monto / max) * 100)}%;background:${p.color}"></span></div>
      </div>
      <div class="top-val">${money(p.monto)}</div>
    </div>`).join('');
}

async function guardarLineas() {
  btnGuardar.disabled = true;
  btnGuardar.innerHTML = '<i class="ph ph-arrows-clockwise fc-gira" aria-hidden="true"></i> Guardando…';
  const filas = Array.from(excelBodyL.querySelectorAll('tr'));
  let guardados = 0, errores = 0;

  for (const tr of filas) {
    recalcularFilaL(tr);
    const tds = Array.from(tr.children);
    const fecha = tr.dataset.fecha;
    const cell = i => String(tds[i].textContent || '').replace(/[$,]/g, '').trim();

    const gV = cell(COLL.gV), gL = cell(COLL.gL), gM = cell(COLL.gM);
    const cV = cell(COLL.cV), cL = cell(COLL.cL), cM = cell(COLL.cM);
    // Igual que en facturación: una fila que tenía datos y se vació también se envía,
    // o el borrado no llega al servidor y las cifras reaparecen.
    const tieneDato = [gV,gL,gM,cV,cL,cM].some(v => v !== "");
    const origL = camposLineas(fecha);
    const teniaDato = [0, 1, 2, 3, 4, 5].some(i => String(origL[i] ?? '').replace(/[$,]/g, '').trim() !== "");
    if (!tieneDato && !teniaDato) continue;

    const campos = [
      gV, gL, gM, cV, cL, cM,
      String(num(gM) + num(cM)),   // [6] total monto
      String(num(gV) + num(cV)),   // [7] total ventas
      String(num(gL) + num(cL)),   // [8] total líneas
    ];
    const res = await fetch('/api/facturacion-lineas-pub', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ fecha, campos })
    });
    let ok = false;
    try { if (res.ok) { const d = await res.json(); ok = d?.ok === true || (res.status >= 200 && res.status < 300); } } catch (_) {}
    if (ok) guardados++; else errores++;
  }

  await renderTablaDiasL(currentMonth, currentYear);
  actualizarGraficaL();
  setUltimaActualizacion();
  btnGuardar.disabled = false;
  btnGuardar.innerHTML = '<i class="ph ph-floppy-disk" aria-hidden="true"></i> Guardar';
  showToast(`✓ Guardados: ${guardados}${errores ? ` · Errores: ${errores}` : ''}`);
}

let graficaL;
async function actualizarGraficaL() {
  try {
    const ano = parseInt(filtroAno.value, 10);
    const resp = await fetch(`/api/facturacion-lineas-pub/anual/${ano}`, { credentials: 'include' });
    let totalesPorMes = Array(12).fill(0);
    if (resp.ok) {
      const data = await resp.json().catch(() => null);
      if (data?.ok && Array.isArray(data.totalesPorMes)) totalesPorMes = data.totalesPorMes.map(v => Number(v) || 0);
    }
    if (graficaL) graficaL.destroy();
    const ctx = document.getElementById('graficaGastosMesL').getContext('2d');
    graficaL = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"],
        datasets: [{
          data: totalesPorMes,
          backgroundColor: totalesPorMes.map((v, i) => i === (currentMonth - 1) ? '#a16207' : 'rgba(202,138,4,0.22)'),
          borderColor: 'transparent', borderRadius: 0,
          datalabels: {
            anchor: 'end', align: 'end', offset: 4, color: '#14212a',
            font: { family: "'Inter', sans-serif", weight: '700', size: 11 },
            formatter: v => v > 0 ? "$" + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) : ''
          }
        }]
      },
      options: {
        plugins: { legend: { display: false }, datalabels: { display: ctx => Number(ctx?.dataset?.data?.[ctx?.dataIndex]) > 0 } },
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 30 } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#62707a", font: { family: "'Inter', sans-serif", size: 11 } }, border: { display: false } },
          y: { grid: { display: false }, ticks: { display: false }, border: { display: false } }
        }
      }
    });
  } catch (e) { console.error('Error gráfica líneas:', e); }
}

/* =====================================================================
   TOGGLE DE MODO
   ===================================================================== */
async function setMode(mode) {
  currentMode = mode;
  const esLineas = mode === 'lineas';
  document.getElementById('view-residencial').style.display = esLineas ? 'none' : '';
  document.getElementById('view-lineas').style.display      = esLineas ? '' : 'none';
  document.getElementById('btnModoLabel').textContent = esLineas ? 'Residencial' : 'Líneas';
  document.getElementById('btnModo').classList.toggle('activo', esLineas);
  document.querySelector('.topbar-title p').textContent =
    esLineas ? 'Líneas — Garay / Connecting' : 'Control y seguimiento de ventas por asesor';

  if (esLineas) {
    const { mes, ano } = mesAnterior(currentMonth, currentYear);
    prevAggL = await aggregateMesL(mes, ano);
    await renderTablaDiasL(currentMonth, currentYear);
    actualizarGraficaL();
    lineasInit = true;
  }
}

document.getElementById('btnModo').addEventListener('click', () => {
  setMode(currentMode === 'lineas' ? 'residencial' : 'lineas');
});

/* =====================================================================
   FILTROS
   ===================================================================== */
async function updateTableByFilters() {
  currentMonth = parseInt(filtroMes.value, 10);
  currentYear  = parseInt(filtroAno.value, 10);
  const { mes, ano } = mesAnterior(currentMonth, currentYear);
  // Se recargan las dos tablas, como al abrir la página: los KPI de Líneas Móviles
  // (siempre a la vista) salen de la tabla de Líneas + Tito Líneas (y Garay) de la
  // residencial. Recargando solo una, mezclaban datos de dos meses distintos.
  prevAgg  = await aggregateMes(mes, ano);
  prevAggL = await aggregateMesL(mes, ano);
  await renderTablaDias(currentMonth, currentYear);
  await renderTablaDiasL(currentMonth, currentYear);
  if (currentMode === 'lineas') actualizarGraficaL(); else actualizarGrafica();
}
filtroMes.addEventListener('change', updateTableByFilters);
filtroAno.addEventListener('change', updateTableByFilters);

function setUltimaActualizacion() {
  const now = new Date();
  document.getElementById('ultimaActualizacion').textContent =
    `Última actualización: ${now.toLocaleDateString('es')} ${now.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`;
}

/* =====================================================================
   INIT
   ===================================================================== */
window.addEventListener('DOMContentLoaded', async () => {
  const { mes, ano } = mesAnterior(currentMonth, currentYear);
  prevAgg = await aggregateMes(mes, ano);
  await renderTablaDias(currentMonth, currentYear);
  actualizarGrafica();

  // KPI de Líneas ahora se muestran siempre (ya no dependen del toggle btnModo oculto)
  prevAggL = await aggregateMesL(mes, ano);
  await renderTablaDiasL(currentMonth, currentYear);

  setUltimaActualizacion();
});

/* =====================================================================
   QUE LA TABLA QUEPA A LO ANCHO
   El ancho de las 21 columnas depende de las cifras del mes: un total de
   $77,663.91 ocupa más que uno de $5,862.54. Si la tabla no cabe en su tarjeta
   se baja la letra de medio en medio punto hasta LETRA_MIN; si ni así cabe, la
   tabla se desplaza a lo ancho (clase con-scroll) en vez de cortar columnas.
   En móvil la tabla ya se desplaza por CSS y aquí no se toca.
   ===================================================================== */
const LETRA_MIN = 9.5;
function ajustarAnchoTablas() {
  document.querySelectorAll('.fact-table').forEach(t => {
    const caja = t.parentElement;
    t.style.fontSize = '';
    caja.classList.remove('con-scroll');
    if (!caja.clientWidth || getComputedStyle(caja).overflowX !== 'visible') return;
    const cabe = () => t.getBoundingClientRect().width <= caja.clientWidth + 0.5;
    let letra = parseFloat(getComputedStyle(t).fontSize);
    while (!cabe() && letra > LETRA_MIN) {
      letra -= 0.5;
      t.style.fontSize = letra + 'px';
    }
    if (!cabe()) caja.classList.add('con-scroll');
  });
}
(function reajustarAlCambiarAncho() {
  if (!window.ResizeObserver) { addEventListener('resize', ajustarAnchoTablas); return; }
  // Solo cuenta el ancho: al cambiar la letra cambia el alto de la caja, y
  // reaccionar a eso volvería a disparar el observador.
  const anchos = new WeakMap();
  const ro = new ResizeObserver(entradas => {
    if (entradas.some(e => anchos.get(e.target) !== e.contentRect.width)) {
      entradas.forEach(e => anchos.set(e.target, e.contentRect.width));
      ajustarAnchoTablas();
    }
  });
  document.querySelectorAll('.table-scroll').forEach(c => ro.observe(c));
})();

/* =====================================================================
   TABLA A PANTALLA COMPLETA (botón «Expandir», visible en pantallas estrechas)
   En el móvil no caben las 21 columnas: la tarjeta de la tabla pasa a ocupar toda la
   pantalla, con la columna Fecha fija al desplazarse a los lados y su propio Guardar.
   ===================================================================== */
(function tablaExpandible() {
  const seccion = document.querySelector('#view-residencial .table-section');
  const boton = document.getElementById('fcExpandir');
  if (!seccion || !boton) return;
  function expandir(si) {
    seccion.classList.toggle('fc-expandida', si);
    document.documentElement.classList.toggle('fc-sin-scroll', si);
    boton.setAttribute('aria-expanded', String(si));
    document.getElementById('fcExpandirTxt').textContent = si ? 'Cerrar' : 'Expandir';
    seccion.querySelector('.table-scroll').scrollTo(0, 0);
    ajustarAnchoTablas();
  }
  boton.addEventListener('click', () => expandir(!seccion.classList.contains('fc-expandida')));
  document.getElementById('fcGuardarExp').addEventListener('click', () => btnGuardar.click());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && seccion.classList.contains('fc-expandida')) expandir(false);
  });
})();

/* =====================================================================
   FILA TOTALES FIJA ABAJO, SOLO CUANDO LA TABLA YA ESTÁ A LA VISTA
   Se fija (clase totales-fijos) cuando entre la cabecera de la tabla y el borde
   inferior de la pantalla cabe la fila y un par de días; si la tabla apenas
   asoma, TOTALES se queda en su sitio, al final, sin tapar la cabecera.
   ===================================================================== */
(function totalesFijos() {
  const tablas = [...document.querySelectorAll('.fact-table')];
  let pendiente = false;
  function revisar() {
    pendiente = false;
    tablas.forEach(t => {
      if (!t.tHead || !t.tFoot) return;
      const libre = innerHeight - t.tHead.getBoundingClientRect().bottom;
      t.classList.toggle('totales-fijos', libre > t.tFoot.offsetHeight + 60);
    });
  }
  function programar() {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(revisar);
  }
  addEventListener('scroll', programar, { passive: true });
  addEventListener('resize', programar);
  // Al pintar los días la tabla cambia de alto sin que haya scroll.
  if (window.ResizeObserver) tablas.forEach(t => new ResizeObserver(programar).observe(t));
  programar();
})();
