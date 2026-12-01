// residencial-comisiones-2.js — extraído del <script> en línea de facturacion/comisiones.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Eventos de los elementos generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).
var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;
/* ══════════════════════════════════════════════════════
   AUTH helpers
══════════════════════════════════════════════════════ */
const AUTH = (function(){
  function getUser(){ try{ return JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}'); }catch(_){ return {}; } }
  function redirectLogin(){ sessionStorage.setItem('crm_redirect_after_login', window.location.pathname); window.location.replace('/login.html'); }
  async function verifySession(){
    try{
      const r = await fetch('/api/auth/verify-server', { credentials:'include' });
      if(!r.ok) return null;
      const d = await r.json();
      return d.authenticated ? (d.user || null) : null;
    }catch(_){ return null; }
  }
  async function sf(url,opts){
    try{
      const res=await fetch(url,Object.assign({ credentials:'include' },opts,{
        headers:Object.assign({'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},(opts&&opts.headers)||{})
      }));
      if(res.status===401){ redirectLogin(); return null; }
      return res;
    }catch(e){ return null; }
  }
  return { getUser, verifySession, sf, redirectLogin };
})();

/* ══════════════════════════════════════════════════════
   ROLE HELPERS
══════════════════════════════════════════════════════ */
function isAdmin(role){
  const r=String(role||'').toLowerCase();
  return ['admin','administrador','administrator','administrativo','backoffice','back office','back_office','bo','b.o','rol_icon','rol-icon','rol_bamo'].some(v=>r===v||r.includes(v));
}
function isAgentRole(role){
  const r=String(role||'').toLowerCase();
  return ['agente','agent','agentes','vendedor','vendedores','seller'].some(v=>r===v||r.includes(v));
}
function isSupervisorRole(role){
  return String(role||'').toLowerCase().includes('supervisor');
}
// El supervisor (no admin) solo ve las comisiones de los agentes de SU equipo,
// definido por la "card de team" de la página de permisos (users.team) vía /api/teams/agents.
let _teamAgentKeys = null;   // Set de nombres normalizados; null = aún no cargado
function _agentMatchKey(s){
  return normalizeAgentName(String(s||'')).toLowerCase().replace(/\./g,' ').replace(/\s+/g,' ').trim();
}
async function _loadTeamScope(){
  _teamAgentKeys = null;
  if(isAdmin(_user?.role) || !isSupervisorRole(_user?.role)) return;
  try{
    const sid = _user?.username || _user?.name || _user?.id || '';
    const res = await AUTH.sf('/api/teams/agents?supervisor=' + encodeURIComponent(sid));
    const j = await res.json();
    const keys = new Set();
    ((j && j.data) || []).forEach(function(a){
      [a.name, a.username].forEach(function(v){ const k = _agentMatchKey(v); if(k) keys.add(k); });
    });
    _teamAgentKeys = keys;
  }catch(e){
    console.error('[comisiones] No se pudo cargar el equipo del supervisor:', e);
    _teamAgentKeys = new Set();  // ante fallo: no exponer agentes de otros equipos
  }
}
function _scopeAgentsForRole(){
  if(isAdmin(_user?.role) || !isSupervisorRole(_user?.role)) return;
  if(!_teamAgentKeys) return;  // aún sin cargar (se carga en init antes del primer loadData)
  _agents = _agents.filter(function(a){ return _teamAgentKeys.has(_agentMatchKey(a.rawName)); });
}

/* ══════════════════════════════════════════════════════
   COMMISSION FORMULA — RESIDENCIAL
   Solo cuenta: completed del mes + colchones completed
   Escala basada en puntos (floor):
     17-20 → $6/pto | 21-25 → $12/pto | 26-30 → $15/pto | 31+ → $18/pto
   Decimal bonus (solo si puntos >= 17):
     .25/.35 → +$2 | .45/.75 → +$3 | .80/.85 → +$4
══════════════════════════════════════════════════════ */
function calcComision(puntos) {
  const p = (typeof puntos === 'number' ? puntos : parseFloat(puntos||0)) || 0;
  if (p < 17) return 0;

  const base = Math.floor(p);
  let tasa = 0;
  if      (base >= 31) tasa = 18;
  else if (base >= 26) tasa = 15;
  else if (base >= 21) tasa = 12;
  else if (base >= 17) tasa = 6;

  const frac = parseFloat((p - base).toFixed(2));
  let bonus = 0;
  if (frac >= 0.85)      bonus = 4;
  else if (frac >= 0.80) bonus = 4;
  else if (frac >= 0.75) bonus = 3;
  else if (frac >= 0.45) bonus = 3;  // Changed from 0.50 to 0.45
  else if (frac >= 0.35) bonus = 2;
  else if (frac >= 0.25) bonus = 2;

  return (base * tasa) + bonus;
}

function getEscala(p) {
  if (p >= 31) return 'Escala 31+';
  if (p >= 26) return 'Escala 26-30';
  if (p >= 21) return 'Escala 21-25';
  if (p >= 17) return 'Escala 17-20';
  return 'Sin meta';
}

function getTasa(p) {
  if (p >= 31) return 18;
  if (p >= 26) return 15;
  if (p >= 21) return 12;
  if (p >= 17) return 6;
  return 0;
}

function getEscalaPct(p) {
  if (p >= 31) return 100;
  if (p >= 26) return Math.min(100, ((p-26)/(31-26))*100);
  if (p >= 21) return Math.min(100, ((p-21)/(26-21))*100);
  if (p >= 17) return Math.min(100, ((p-17)/(21-17))*100);
  return Math.min(100, (p/17)*100);
}

/* ══════════════════════════════════════════════════════
   AGENTE NUEVO LOGIC
   Mes 1: sin meta, todos los pts × $5 + bonus decimal
   Mes 2: meta 14 pts, desde 14 pts × $6 + bonus decimal
══════════════════════════════════════════════════════ */
function _bonusDecimal(p) {
  const frac = parseFloat((p - Math.floor(p)).toFixed(2));
  // Redondeo: 0.45 se trata como 0.50 y paga $3
  if (frac >= 0.80) return 4;
  if (frac >= 0.75) return 3;
  if (frac >= 0.45) return 3;  // Changed from 0.50 to 0.45 (includes 0.45-0.49 → $3)
  if (frac >= 0.35) return 2;
  if (frac >= 0.25) return 2;
  return 0;
}

function calcComisionNuevo(p, mes) {
  if (mes === 1) {
    // Mes 1: pts enteros × $10 + bonus decimal (misma tabla que regulares)
    return (Math.floor(p) * 10) + _bonusDecimal(p);
  }
  if (mes === 2) {
    // Mes 2: misma escala que regular pero meta mínima 14 pts
    if (p < 14) return 0;
    const base = Math.floor(p);
    let tasa = 0;
    if      (base >= 31) tasa = 18;
    else if (base >= 26) tasa = 15;
    else if (base >= 21) tasa = 12;
    else                 tasa = 6;
    return (base * tasa) + _bonusDecimal(p);
  }
  return calcComision(p);
}

function getEscalaNuevo(p, mes) {
  if (mes === 1) return 'Nuevo · Mes 1 ($10/pto)';
  if (mes === 2) {
    if (p < 14) return 'Sin meta (mín. 14)';
    if (p >= 31) return 'Nuevo M2 · 31+';
    if (p >= 26) return 'Nuevo M2 · 26-30';
    if (p >= 21) return 'Nuevo M2 · 21-25';
    return 'Nuevo M2 · 14-20';
  }
  return getEscala(p);
}

function getTasaNuevo(p, mes) {
  if (mes === 1) return 10;
  if (mes === 2) {
    if (p < 14) return 0;
    if (p >= 31) return 18;
    if (p >= 26) return 15;
    if (p >= 21) return 12;
    return 6;
  }
  return getTasa(p);
}

function getEscalaPctNuevo(p, mes) {
  if (mes === 1) return Math.min(100, (p / 25) * 100);
  if (mes === 2) return p < 14 ? Math.min(100, (p/14)*100) : getEscalaPct(p);
  return getEscalaPct(p);
}

// _usersCreatedAt: eliminado — ya no se llama /api/users/admin-list
// La detección de agentes nuevos usa override manual (localStorage) únicamente
let _usersCreatedAt = {};
async function loadUsersCreatedAt(){ /* no-op: removido para reducir llamadas API */ }

// Devuelve cuántos meses han pasado desde la creación del usuario hasta el mes visualizado
function getMonthsWorked(agentKey, targetYM){
  const createdAt = _usersCreatedAt[agentKey];
  if(!createdAt) {
    return 99; // no encontrado → regular
  }
  const created = new Date(createdAt);
  const [ty, tm] = targetYM.split('-').map(Number);
  const months = (ty - created.getFullYear()) * 12 + (tm - (created.getMonth()+1));
  return months;
  // <0 → no existía aún, 0 → primer mes, 1 → segundo mes, 2+ → regular
}

// Tipo automático basado en createdAt, overrideable manualmente
// localStorage override: { 'agentkey': 1|2|99 }  99=forzar regular
function getNuevoMap() {
  try { return JSON.parse(localStorage.getItem('com_nuevo_map')||'{}'); } catch { return {}; }
}
function setAgentOverride(agentKey, val) {
  const m = getNuevoMap();
  if(val === null) delete m[agentKey]; else m[agentKey] = val;
  localStorage.setItem('com_nuevo_map', JSON.stringify(m));
}

function getAgentMes(agentKey, targetYM) {
  const overrides = getNuevoMap();
  if(agentKey in overrides) {
    const val = overrides[agentKey] === 99 ? 0 : overrides[agentKey];
    return val;
  }
  // Auto-detect por antigüedad relativa al mes visualizado
  const months = getMonthsWorked(agentKey, targetYM);
  let tipo = 0;
  if(months < 0) tipo = 0;  // no existía aún → regular
  else if(months === 0) tipo = 1; // primer mes
  else if(months === 1) tipo = 2; // segundo mes
  else tipo = 0; // 2+ meses → regular
  return tipo;
}

function fmtUSD2(n){
  const v = typeof n==='number'?n:parseFloat(n||0)||0;
  return '$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}
window.updatePayKPIs = function(payKey, totalCom) {
  const el = id => document.getElementById(id);
  if(_excluidos[payKey]) {
    if(el('kpi-total-com'))   el('kpi-total-com').textContent   = '$0.00';
    if(el('kpi-subtotal'))    el('kpi-subtotal').textContent    = '$0.00';
    if(el('kpi-renta'))       el('kpi-renta').textContent       = '−$0.00';
    if(el('kpi-total-pagar')) el('kpi-total-pagar').textContent = '$0.00';
    return;
  }
  const cbEl  = document.getElementById('kpi-cb-input');
  const antEl = document.getElementById('kpi-anticipo-input');
  const cb  = parseFloat((cbEl?.value  ?? cbEl?.textContent  ?? 0))||0;
  const ant = parseFloat((antEl?.value ?? antEl?.textContent ?? 0))||0;
  _payInputs[payKey+'_cb']  = cb;
  _payInputs[payKey+'_ant'] = ant;
  try{ localStorage.setItem('com_pay_inputs', JSON.stringify(_payInputs)); }catch{}
  const sub   = totalCom - cb;
  const renta = sub * 0.1;
  const total = sub - renta - ant;
  if(el('kpi-total-com'))   el('kpi-total-com').textContent   = fmtUSD2(totalCom);
  if(el('kpi-subtotal'))    el('kpi-subtotal').textContent    = fmtUSD2(Math.max(0,sub));
  if(el('kpi-renta'))       el('kpi-renta').textContent       = '−'+fmtUSD2(Math.max(0,renta));
  if(el('kpi-total-pagar')) el('kpi-total-pagar').textContent = fmtUSD2(Math.max(0,total));
};

// Click cicla: auto → forzar M1 → forzar M2 → forzar regular → auto
window.cycleAgentTipo = function(agentKey) {
  if(!isAdmin(_user?.role)) return; // solo admin puede cambiar el tipo de agente
  const overrides = getNuevoMap();
  const cur = agentKey in overrides ? overrides[agentKey] : 'auto';
  if(cur === 'auto') setAgentOverride(agentKey, 1);
  else if(cur === 1)  setAgentOverride(agentKey, 2);
  else if(cur === 2)  setAgentOverride(agentKey, 99);
  else                setAgentOverride(agentKey, null); // vuelve a auto
  const ym = getYM(_month.year, _month.month);
  _agents = aggregateAgents(_leads, ym);
  _scopeAgentsForRole();
  render();
};

/* ══════════════════════════════════════════════════════
   DATA HELPERS
══════════════════════════════════════════════════════ */
function normalizeStatus(s){
  const v=String(s||'').trim().toLowerCase();
  if(v==='completed'||v==='active'||v.includes('complet')||v.includes('activ')||v.includes('cerr')||v.includes('vend')) return 'completed';
  if(v==='cancelled'||v.includes('cancel')) return 'cancelled';
  if(v==='pending'||v.includes('pend')) return 'pending';
  if(v==='hold'||v.includes('hold')) return 'hold';
  if(v.includes('reserv')) return 'reserva';
  if(v.includes('resche')||v.includes('reagend')) return 'rescheduled';
  if(v.includes('oficin')) return 'oficina';
  return v;
}

function getYM(y,m){ return y+'-'+String(m).padStart(2,'0'); }

function isColchon(lead, targetYM){
  const dv=String(lead.dia_venta||lead.diaVenta||'').slice(0,7);
  const di=String(lead.dia_instalacion||lead.diaInstalacion||'').slice(0,7);
  if(!dv||!di) return false;
  return dv !== targetYM && di === targetYM;
}

// Cuenta para comisión: completed del mes + colchón completed
// REGLA: la venta cuenta en el mes en que se INSTALA, no en que se vende
// - Venta normal: dia_venta === targetYM Y dia_instalacion === targetYM (o sin instalación)
// - Colchón: dia_venta !== targetYM Y dia_instalacion === targetYM
// - Venta futura: dia_venta === targetYM pero dia_instalacion en mes siguiente → NO cuenta aún
function cuentaParaComision(lead, targetYM){
  // Solo comisiona el status de comisión del grupo completed: lleva la palabra ACTIVE
  // (ACTIVE, ACTIVE BY SYSTEM…). El status normal no cuenta (CRM_PYTHON/estado_comision.py).
  const grupo = lead.status_grupo || (String(lead.status_comision||'').toUpperCase().indexOf('ACTIVE') >= 0 ? 'completed' : '');
  if(grupo !== 'completed') return false;
  const dv = String(lead.dia_venta||lead.diaVenta||'').slice(0,7);
  const di = String(lead.dia_instalacion||lead.diaInstalacion||'').slice(0,7);

  // Colchón: vendido en mes anterior, instalado en targetYM → cuenta en targetYM
  if(isColchon(lead, targetYM)) return true;

  // Venta del mes: dia_venta === targetYM
  if(dv === targetYM){
    // Si tiene dia_instalacion en un mes FUTURO → no cuenta aún (será colchón del mes siguiente)
    if(di && di > targetYM) return false;
    return true;
  }

  return false;
}

function capName(s){
  return String(s||'').trim().split(/\s+/)
    .map(w=>w?w[0].toUpperCase()+w.slice(1).toLowerCase():'').join(' ');
}

function initials(name){
  return String(name||'').trim().split(/\s+/).slice(0,2)
    .map(w=>w[0]||'').join('').toUpperCase()||'??';
}

function fmtUSD(n){
  const v = typeof n==='number'?n:parseFloat(n||0)||0;
  return '$'+v.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:0});
}

function normalizeAgentName(s){
  return String(s||'').replace(/\./g,' ').trim();
}

// Teams: ya no se carga desde /api/teams — se usan directamente del lead
let _teams = [];

function normalizeStringForCompare(s){
  try{ return String(s||'').normalize('NFD').replace(/\p{Diacritic}+/gu,'').trim().toLowerCase().replace(/\s+/g,' '); }
  catch{ return String(s||'').trim().toLowerCase(); }
}

async function loadTeams(){ /* no-op: removido para reducir llamadas API */ }

function normalizeTeam(raw){
  // Usar el valor directamente del lead sin normalización contra backend
  return String(raw||'').trim();
}

/* ══════════════════════════════════════════════════════
   AGGREGATE — calcula puntos y comisión por agente
   a partir de leads del mes
══════════════════════════════════════════════════════ */
function aggregateAgents(leads, targetYM){
  const map = {};
  leads.forEach(lead => {
    if(!cuentaParaComision(lead, targetYM)) return;

    const rawName = String(
      lead.agenteNombre || lead.agente || lead.createdBy || lead.creadoPor || lead.usuario || ''
    ).trim();
    if(!rawName) return;
    const normName = normalizeAgentName(rawName);
    const key = normName.toLowerCase();
    const pts = parseFloat(lead.puntaje||lead.score||lead.puntos||0)||0;
    const rawTeam = String(lead.supervisor||lead.equipo||lead.team||'').trim();
    const team = normalizeTeam(rawTeam);
    const esColchon = isColchon(lead, targetYM);

    if(!map[key]){
      map[key] = {
        name:     capName(normName),
        rawName:  normName,
        team:     team,
        puntos:   0,
        ventas:   0,
        colchones:0,
      };
    }
    map[key].puntos += pts;
    if(esColchon) map[key].colchones++;
    else map[key].ventas++;
    if(!map[key].team && team) map[key].team = team;
  });

  return Object.values(map).map(a => {
    const p = parseFloat(a.puntos.toFixed(2));
    const tipo = getAgentMes(a.rawName.toLowerCase().replace(/\./g,' ').trim(), targetYM);
    return {
      ...a,
      puntos: p,
      tipo,
      comision: tipo > 0 ? calcComisionNuevo(p, tipo) : calcComision(p),
      escala:   tipo > 0 ? getEscalaNuevo(p, tipo)    : getEscala(p),
      tasa:     tipo > 0 ? getTasaNuevo(p, tipo)       : getTasa(p),
      pct:      tipo > 0 ? getEscalaPctNuevo(p, tipo)  : getEscalaPct(p),
      totalVentas: a.ventas + a.colchones,
    };
  }).sort((a,b) => ordenComision(a,b,targetYM));
}

// Comisiona = llega a la meta y no está desmarcado en «Comisiona este mes» (_excluidos).
function comisionaEnMes(a, ym){
  const agKey = (a.rawName||a.name||'').toLowerCase().replace(/\s+/g,'_');
  return a.comision > 0 && !_excluidos[ym+'_'+agKey];
}
// Primero los que comisionan (mayor monto arriba), luego los que no (por puntos).
function ordenComision(a, b, ym){
  const ca = comisionaEnMes(a, ym), cb = comisionaEnMes(b, ym);
  if(ca !== cb) return ca ? -1 : 1;
  if(ca && b.comision !== a.comision) return b.comision - a.comision;
  return b.puntos - a.puntos;
}

/* ══════════════════════════════════════════════════════
   STATE
══════════════════════════════════════════════════════ */
let _user = null;
let _view = 'admin'; // 'admin' | 'agent'
// Persistir CB y Anticipo por mes: { '2026-04_cb': 18.90, '2026-04_ant': 50 }
let _payInputs = (()=>{ try{ return JSON.parse(localStorage.getItem('com_pay_inputs')||'{}'); }catch{ return {}; } })();
// Agentes excluidos de comisión: { 'ym_agkey': true }
// Se llena desde el servidor (/api/comisiones/excluidos) al cargar cada mes.
let _excluidos = {};

window.toggleExcluido = function(payKey, totalCom) {
  _excluidos[payKey] = !_excluidos[payKey];
  const _sep = payKey.indexOf('_');
  AUTH.sf('/api/comisiones/excluidos', { method:'PUT', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ym: payKey.slice(0,_sep), agente_key: payKey.slice(_sep+1), excluido: !!_excluidos[payKey] }) })
    .then(r => { if(!r || !r.ok) toast('No se pudo guardar «Comisiona este mes»', 'err'); });
  // Si se excluye, poner KPIs en 0; si se incluye, recalcular
  const excluido = !!_excluidos[payKey];
  const chk = document.getElementById('chk-comisiona');
  if(chk) chk.checked = !excluido;
  if(excluido){
    const el = id => document.getElementById(id);
    if(el('kpi-total-com'))   el('kpi-total-com').textContent   = '$0.00';
    if(el('kpi-total-com-2')) el('kpi-total-com-2').textContent = '$0.00';
    if(el('kpi-subtotal'))    el('kpi-subtotal').textContent    = '$0.00';
    if(el('kpi-renta'))       el('kpi-renta').textContent       = '−$0.00';
    if(el('kpi-total-pagar')) el('kpi-total-pagar').textContent = '$0.00';
  } else {
    window.updatePayKPIs(payKey, totalCom);
    const el = document.getElementById('kpi-total-com');
    if(el) el.textContent = fmtUSD2(totalCom);
    const el2 = document.getElementById('kpi-total-com-2');
    if(el2) el2.textContent = fmtUSD2(totalCom);
  }
};
let _month = { year: new Date().getFullYear(), month: new Date().getMonth()+1 };
let _leads = [];
let _agents = [];
let _loading = false;
let _agentIdx = -1; // -1 = propio usuario; 0..n = índice en _agents (solo admins)

/* ══════════════════════════════════════════════════════
   FETCH LEADS
══════════════════════════════════════════════════════ */
async function fetchLeads(){
  // Solo trae los leads del mes activo — sin limit=10000, sin noAutoMonth
  const adminScope = isAdmin(_user?.role) ? '&scope=ranking' : '';
  const res = await AUTH.sf(`/api/leads?year=${_month.year}&month=${_month.month}${adminScope}`);
  if(!res||!res.ok) return [];
  try{
    const data = await res.json();
    return Array.isArray(data) ? data : (data.data||data.leads||[]);
  }catch(_){ return []; }
}

/* ══════════════════════════════════════════════════════
   RENDER
══════════════════════════════════════════════════════ */
function toast(msg, type='ok'){
  const t = document.createElement('div');
  t.className = 'toast '+type;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(()=>t.remove(), 2800);
}

function renderMonthNav(){
  const mn=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  return `<div class="pg-periodo">
    <button type="button" class="pg-paso" ${_acc('click','changeMonth',[-1])} aria-label="Mes anterior"><i class="ph ph-caret-left" aria-hidden="true"></i></button>
    <span class="pg-periodo-lbl">${mn[_month.month-1]} ${_month.year}</span>
    <button type="button" class="pg-paso" ${_acc('click','changeMonth',[1])} aria-label="Mes siguiente"><i class="ph ph-caret-right" aria-hidden="true"></i></button>
  </div>`;
}

function renderViewToggle(){
  if(!isAdmin(_user?.role)) return '';
  return `<div class="pg-tabs" role="group" aria-label="Vista">
    <button type="button" class="pg-tab" aria-pressed="${_view==='admin'}" ${_acc('click','switchView',['admin'])}><i class="ph ph-chart-bar" aria-hidden="true"></i>Vista admin</button>
    <button type="button" class="pg-tab" aria-pressed="${_view==='agent'}" ${_acc('click','switchView',['agent'])}><i class="ph ph-user" aria-hidden="true"></i>Mi vista</button>
  </div>`;
}

function renderAdminView(){
  const ym = getYM(_month.year, _month.month);
  // Cambiar el "tipo" de agente recalcula la comisión → solo admin; el supervisor es solo lectura.
  const canEditTipo = isAdmin(_user?.role);
  // Vista admin = SOLO el dashboard (diseño "Dashboard Comisiones").
  // Las antiguas secciones de cards y tabla quedan para el supervisor,
  // que no ve las gráficas.
  if(isAdmin(_user?.role)){
    return renderDcbKpis() + renderDashboard();
  }
  const kpis = renderDcbKpis();

  const cards = _agents.length === 0
    ? `<div class="empty"><div class="empty-icon">📋</div><span>Sin ventas completed para ${ym}</span></div>`
    : `<div class="agents-grid">${_agents.map(a=>renderAgentCard(a)).join('')}</div>`;

  // Table
  const tableRows = _agents.map((a,i)=>{
    const overrides = getNuevoMap();
    const agKeyNorm = a.rawName.toLowerCase().replace(/\./g,' ').trim();
    const isOverride = agKeyNorm in overrides;
    const tipoCls = a.tipo===1?'badge-nuevo1':a.tipo===2?'badge-nuevo2':'badge-regular';
    const tipoLbl = (a.tipo===1?'Nuevo M1':a.tipo===2?'Nuevo M2':'Regular')+(isOverride?' ✏':'');
    const escalaCls = a.comision>0?'badge-gold':'badge-gray';
    const agKey = a.rawName.toLowerCase().replace(/'/g,'\\\'');
    return `
    <tr>
      <td>${i+1}</td>
      <td>${esc(a.name)}</td>
      <td>${esc(a.team||'—')}</td>
      <td class="mono">${a.puntos.toFixed(2)}</td>
      <td class="mono">${a.ventas}</td>
      <td class="mono">${a.colchones}</td>
      <td class="mono">$${a.tasa}/pto</td>
      <td class="mono green" style="color:var(--green)">${fmtUSD(a.comision)}</td>
      <td><span class="badge ${escalaCls}">${a.escala}</span></td>
      <td><span class="badge ${tipoCls}"${canEditTipo?` ${_acc('click','cycleAgentTipo',[agKey])} title="Click para cambiar tipo" style="cursor:pointer"`:''}>${tipoLbl}</span></td>
    </tr>`;
  }).join('');

  return `
    ${kpis}
    <div class="section">
      <div class="section-head">
        <div class="section-title">Agentes con comisión</div>
      </div>
      ${cards}
    </div>
    <div class="section">
      <div class="section-head">
        <div class="section-title">Detalle por agente</div>
      </div>
      <div class="table-wrap in-glass">
        <table class="ctable">
          <thead>
            <tr>
              <th>#</th><th>Agente</th><th>Team</th><th>Puntos</th>
              <th>Ventas</th><th>Colchones</th><th>Tasa</th><th>Comisión</th><th>Escala</th><th>Tipo</th>
            </tr>
          </thead>
          <tbody>${tableRows||`<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--ink3)">Sin datos</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

function renderAgentCard(a){
  const pct = Math.min(100, a.pct).toFixed(0);
  const noMeta = a.comision === 0 && a.tipo !== 1; // Mes 1 nunca gris (siempre comisiona)
  const nuevoTag = a.tipo===1 ? '🆕 Agente Nuevo · Mes 1' : a.tipo===2 ? '🆕 Agente Nuevo · Mes 2' : '';
  return `
  <div class="agent-card in-glass ${noMeta?'no-meta':''}">
    ${noMeta?'<div class="no-meta-tag">Sin meta</div>':''}
    ${a.tipo?`<div class="no-meta-tag" style="background:rgba(37,99,235,.12);color:var(--blue);border-color:rgba(37,99,235,.25)">${nuevoTag}</div>`:''}
    <div class="agent-card-top">
      <div class="agent-avatar">${initials(a.name)}</div>
      <div>
        <div class="agent-name">${esc(a.name)}</div>
        <div class="agent-team">${esc(a.team||'Sin equipo')}</div>
      </div>
    </div>
    <div class="agent-rows">
      <div class="agent-row">
        <span class="agent-row-lbl">Puntaje</span>
        <span class="agent-row-val mono">${a.puntos.toFixed(2)} pts</span>
      </div>
      <div class="agent-row">
        <span class="agent-row-lbl">Ventas completed</span>
        <span class="agent-row-val">${a.ventas}</span>
      </div>
      <div class="agent-row">
        <span class="agent-row-lbl">Colchones completed</span>
        <span class="agent-row-val">${a.colchones}</span>
      </div>
      <div class="agent-row">
        <span class="agent-row-lbl">Tasa</span>
        <span class="agent-row-val">$${a.tasa}/pto · ${a.escala}</span>
      </div>
      <div class="agent-row">
        <span class="agent-row-lbl">Comisión estimada</span>
        <span class="agent-row-val ${(a.comision>0||a.tipo===1)?'green':''}">${a.tipo===1?fmtUSD(Math.round(a.puntos*10*100)/100):fmtUSD(a.comision)}</span>
      </div>
    </div>
    ${!noMeta?`
    <div class="prog-wrap">
      <div class="prog-lbl"><span>Progreso escala</span><span>${pct}%</span></div>
      <div class="prog-track"><div class="prog-fill green" style="width:${pct}%"></div></div>
    </div>`:''}
  </div>`;
}

function resolveAgentData(){
  const adminBrowsing = isAdmin(_user?.role) && _agents.length > 0;

  if(adminBrowsing){
    // Clamp index
    if(_agentIdx < 0) _agentIdx = 0;
    if(_agentIdx >= _agents.length) _agentIdx = _agents.length - 1;
    return { data: _agents[_agentIdx], isAdmin: true, idx: _agentIdx, total: _agents.length };
  }

  // Regular agent — match own name
  const userName = String(_user?.name||_user?.username||_user?.nombre||'').trim();
  const userNorm = normalizeAgentName(userName).toLowerCase();
  const userUsername = String(_user?.username||'').replace(/\./g,' ').trim().toLowerCase();

  const found = _agents.find(a => {
    const an = a.rawName.toLowerCase().replace(/\./g,' ').trim();
    const un = userNorm.replace(/\./g,' ').trim();
    if(an === un) return true;
    if(userUsername && an === userUsername) return true;
    const normWords = un.split(' ').filter(w=>w.length>2);
    const anWords   = an.split(' ').filter(w=>w.length>2);
    if(normWords.length === 0) return false;
    const allMatch = normWords.every(w => anWords.includes(w));
    return allMatch && Math.abs(normWords.length - anWords.length) <= 1;
  }) || {
    name: capName(userName)||'Mi usuario',
    rawName: userName || 'usuario',   // necesario: el código aguas abajo usa agentData.rawName.toLowerCase()
    team: '',
    puntos: 0, ventas: 0, colchones: 0,
    comision: 0, escala: 'Sin meta', tasa: 0, pct: 0, totalVentas: 0
  };

  return { data: found, isAdmin: false, idx: -1, total: 0 };
}

/* ══════════════════════════════════════════════════════
   MI VISTA — diseño Claude Design "Comisiones" (.mv-*)
   Mantiene la lógica existente: resolveAgentData, navAgent,
   updatePayKPIs (mismos ids kpi-*), _payInputs y _excluidos.
══════════════════════════════════════════════════════ */
function renderAgentSelfView(){
  const ym = getYM(_month.year, _month.month);
  const { data: agentData, isAdmin: adminBrowse, idx, total } = resolveAgentData();
  const p = agentData.puntos;
  const tipo = agentData.tipo || 0;
  const canEditPay = isAdmin(_user?.role);
  const agKey = (agentData.rawName||agentData.name||'').toLowerCase().replace(/\s+/g,'_');
  const payKey = ym+'_'+agKey;
  const excluido = !!_excluidos[payKey];

  const MESES_L = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const mesLabel = MESES_L[_month.month-1]+' '+_month.year;

  // Meta pill
  const metaOk = agentData.comision > 0 || tipo === 1;
  const metaColor  = metaOk ? 'var(--mv-green)' : 'var(--mv-amber)';
  const metaBg     = metaOk ? 'rgb(22 163 74 / .1)' : 'rgb(234 179 8 / .14)';
  const metaBorder = metaOk ? 'rgb(22 163 74 / .35)' : 'rgb(234 179 8 / .45)';
  const metaLabel  = metaOk ? 'META ALCANZADA' : 'SIN META';
  const minMeta = tipo===2 ? 14 : 17;
  const metaHint = metaOk ? 'Meta cumplida este mes' : 'Sin meta — mínimo '+minMeta+' puntos';

  // Track de escala según tipo (mismos tramos que la lógica de cálculo)
  let TRACK_MAX, nodes;
  if (tipo === 1) {
    TRACK_MAX = 20;
    nodes = [{pts:0,label:'0',rate:'—'},{pts:5,label:'5',rate:'$5/pto'},{pts:10,label:'10',rate:'$5/pto'},{pts:15,label:'15',rate:'$5/pto'},{pts:20,label:'20+',rate:'$5/pto'}];
  } else if (tipo === 2) {
    TRACK_MAX = 30;
    nodes = [{pts:0,label:'0',rate:'—'},{pts:14,label:'14',rate:'$6/pto'},{pts:20,label:'20',rate:'$6/pto'},{pts:25,label:'25',rate:'$6/pto'},{pts:30,label:'30+',rate:'$6/pto'}];
  } else {
    TRACK_MAX = 31;
    nodes = [{pts:0,label:'0',rate:'—'},{pts:17,label:'17',rate:'$6/pto'},{pts:21,label:'21',rate:'$12/pto'},{pts:26,label:'26',rate:'$15/pto'},{pts:31,label:'31+',rate:'$18/pto'}];
  }
  const fillPct = Math.max(0, Math.min(100, (p / TRACK_MAX) * 100)).toFixed(1);
  const steps = nodes.map(n=>{
    const reached = p >= n.pts;
    return `<div class="mv-step">
      <div class="dot" style="background:${reached?'var(--mv-cyan)':'#fff'};border:2px solid ${reached?'var(--mv-cyan)':'rgb(0 112 152 / .25)'};"></div>
      <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
        <div class="min">${n.label}</div>
        <div class="rate">${n.rate}</div>
      </div>
    </div>`;
  }).join('');

  // Barra del agente (nav solo para admins)
  const navPrev = adminBrowse && total>0 ? `<button class="mv-nav-btn" ${_acc('click','navAgent',[-1])} ${idx<=0?'disabled':''}>‹</button>` : '';
  const navSide = adminBrowse && total>0
    ? `<div class="mv-bar-side">
        <div class="mv-bar-count">Agente ${idx+1} de ${total}</div>
        <button class="mv-nav-btn" ${_acc('click','navAgent',[1])} ${idx>=total-1?'disabled':''}>›</button>
      </div>` : '';
  const comisionaChk = canEditPay ? `
    <label style="display:inline-flex;align-items:center;gap:6px;margin-top:2px;cursor:pointer;font-size:11px;color:var(--mv-t3);user-select:none;">
      <input type="checkbox" id="chk-comisiona" ${!excluido?'checked':''}
        ${_acc('change','toggleExcluido',[payKey,agentData.comision])}
        style="accent-color:#007098;width:14px;height:14px;cursor:pointer;"/>
      Comisiona este mes
    </label>` : '';

  const bar = `
  <div class="mv-bar in-glass">
    ${navPrev}
    <div class="mv-bar-main">
      <div class="mv-avatar">${initials(agentData.name)}</div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:220px;">
        <div class="mv-agent-name">${esc(agentData.name)}</div>
        <div class="mv-agent-sub">${agentData.team ? esc(agentData.team)+' · ' : ''}${mesLabel}</div>
        <div class="mv-pill" style="background:${metaBg};border:1px solid ${metaBorder};">
          <span class="dot" style="background:${metaColor};"></span>
          <span class="lbl" style="color:${metaColor};">${metaLabel}</span>
        </div>
        ${comisionaChk}
      </div>
      <div style="flex:1;"></div>
      <div style="text-align:right;display:flex;flex-direction:column;gap:4px;">
        <div class="mv-com-lbl">COMISIÓN ESTIMADA · RESIDENCIAL</div>
        <div class="mv-com-val" id="kpi-total-com">${excluido ? '$0.00' : fmtUSD2(agentData.comision)}</div>
        <div class="mv-com-hint">${metaHint}</div>
      </div>
    </div>
    ${navSide}
  </div>`;

  // KPIs de pago (mismos ids que updatePayKPIs)
  const cbInput = canEditPay
    ? `<input id="kpi-cb-input" class="mv-num" type="number" min="0" step="0.01" placeholder="0.00"
        value="${_payInputs[payKey+'_cb']||''}" ${_acc('input','updatePayKPIs',[payKey,agentData.comision])}/>`
    : `<span id="kpi-cb-input" class="mv-num" style="pointer-events:none;">${_payInputs[payKey+'_cb']||'0.00'}</span>`;
  const antInput = canEditPay
    ? `<input id="kpi-anticipo-input" class="mv-num" type="number" min="0" step="0.01" placeholder="0.00"
        value="${_payInputs[payKey+'_ant']||''}" ${_acc('input','updatePayKPIs',[payKey,agentData.comision])}/>`
    : `<span id="kpi-anticipo-input" class="mv-num" style="pointer-events:none;">${_payInputs[payKey+'_ant']||'0.00'}</span>`;

  const pagos = `
  <div class="mv-grid6">
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">TOTAL COMISIÓN</div>
      <div class="mv-kpi-val" style="color:var(--mv-green);" id="kpi-total-com-2">${excluido ? '$0.00' : fmtUSD2(agentData.comision)}</div>
      <div class="mv-kpi-sub">Calculado automático</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">CB (MANUAL)</div>
      <div class="mv-input-wrap"><span class="pfx">$</span>${cbInput}</div>
      <div class="mv-kpi-sub">Resta al total</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">SUB TOTAL</div>
      <div class="mv-kpi-val" id="kpi-subtotal">${excluido ? '$0.00' : fmtUSD2(agentData.comision)}</div>
      <div class="mv-kpi-sub">Total - CB</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">RENTA (-10%)</div>
      <div class="mv-kpi-val" style="color:var(--mv-red);" id="kpi-renta">${excluido ? '−$0.00' : '−'+fmtUSD2(agentData.comision*0.1)}</div>
      <div class="mv-kpi-sub">10% del Sub Total</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">ANTICIPO (MANUAL)</div>
      <div class="mv-input-wrap"><span class="pfx">$</span>${antInput}</div>
      <div class="mv-kpi-sub">Resta al Sub Total</div>
    </div>
    <div class="mv-kpi hl in-glass">
      <div class="mv-kpi-lbl">TOTAL A PAGAR</div>
      <div class="mv-kpi-val" id="kpi-total-pagar">${excluido ? '$0.00' : fmtUSD2(agentData.comision*0.9)}</div>
      <div class="mv-kpi-sub">Sub Total - Renta - Anticipo</div>
    </div>
  </div>`;

  const stats = `
  <div class="mv-grid4">
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">VENTAS COMPLETADAS</div>
      <div class="mv-kpi-val">${agentData.ventas}</div>
      <div class="mv-kpi-sub">Activas este mes</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">COLCHONES</div>
      <div class="mv-kpi-val">${agentData.colchones}</div>
      <div class="mv-kpi-sub">Instalados este mes</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">PUNTAJE</div>
      <div class="mv-kpi-val" style="color:var(--mv-amber);">${p.toFixed(2)}</div>
      <div class="mv-kpi-sub">Puntos acumulados</div>
    </div>
    <div class="mv-kpi in-glass">
      <div class="mv-kpi-lbl">TASA ACTUAL</div>
      <div class="mv-kpi-val">$${agentData.tasa}<span style="font-size:14px;font-weight:600;color:var(--mv-t4);">/pto</span></div>
      <div class="mv-kpi-sub">${agentData.escala}${tipo===1?' · Nuevo M1':tipo===2?' · Nuevo M2':''}</div>
    </div>
  </div>`;

  const escala = `
  <div class="mv-scale in-glass">
    <div class="mv-scale-head"><span class="dash"></span><span class="ttl">PROGRESO DE ESCALA</span></div>
    <div class="mv-steps">
      <div class="rail"></div>
      <div class="fill" style="width:${fillPct}%;"></div>
      ${steps}
    </div>
  </div>`;

  return `<div class="mv">${bar}${pagos}${stats}${escala}</div>`;
}

/* ══════════════════════════════════════════════════════
   DASHBOARD COMISIONES (diseño "Dashboard Comisiones")
   Gráficas con datos reales del mes activo. Solo admin.
══════════════════════════════════════════════════════ */
const DCB_COLORS = ['#007098','#30a0c8','#16a34a','#eab308','#6cbfe0','#12566e','#8f9ca6'];
const DCB_MESES = ['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
let _dashCache = {};   // ym → { pts, ventas, teamVentas:{team:n} } (meses ya consultados)
let _dashToken = 0;    // invalida cargas en vuelo al cambiar de mes

function esc(s){ const d=document.createElement('div'); d.textContent=String(s==null?'':s); return d.innerHTML; }

function dcbServiceName(lead){
  let s = lead.servicios;
  if(typeof s === 'string'){ try{ const j=JSON.parse(s); if(Array.isArray(j)) s=j; }catch(_){} }
  if(Array.isArray(s) && s.length) return String(s[0]||'').trim();
  return String(lead.tipo_servicio||lead.tipoServicio||'').trim();
}

// Agregados de un array de leads para un mes (mismo criterio que la comisión)
function dcbAggregates(leads, ym){
  let pts=0, ventas=0; const teamVentas={}; const productos={};
  (leads||[]).forEach(l=>{
    if(!cuentaParaComision(l, ym)) return;
    ventas++;
    const p = parseFloat(l.puntaje||l.score||l.puntos||0)||0;
    pts += p;
    const t = normalizeTeam(String(l.supervisor||l.equipo||l.team||'').trim()) || 'Sin equipo';
    teamVentas[t] = (teamVentas[t]||0)+1;
    const svc = dcbServiceName(l) || 'Sin producto';
    if(!productos[svc]) productos[svc] = { n:0, pts:0 };
    productos[svc].n++;
    productos[svc].pts += p;
  });
  return { pts: parseFloat(pts.toFixed(2)), ventas, teamVentas, productos };
}

function renderDcbKpis(){
  const totalPuntos = _agents.reduce((s,a)=>s+a.puntos,0).toFixed(2);
  const ym = getYM(_month.year, _month.month);
  const totalComision = _agents.reduce((s,a)=>s+(comisionaEnMes(a, ym)?a.comision:0),0);
  const totalVentas = _agents.reduce((s,a)=>s+a.totalVentas,0);
  const conMeta = _agents.filter(a=>comisionaEnMes(a, ym)).length;
  const metaPct = _agents.length ? Math.round(conMeta/_agents.length*100) : 0;
  const k = (label,value,sub,accent,progressPct)=>`
    <div class="dcb-kpi in-glass" style="border-top:3px solid ${accent};">
      <div class="dcb-kpi-lbl">${label}</div>
      <div class="dcb-kpi-val">${value}</div>
      <div class="dcb-kpi-sub">${sub}</div>
      ${progressPct==null?'':`<div class="dcb-prog"><div style="width:${progressPct}%;background:${accent};"></div></div>`}
    </div>`;
  return `<div class="dcb dcb-kpis">
    ${k('AGENTES ACTIVOS', _agents.length, conMeta+' con meta de comisión', '#007098', metaPct)}
    ${k('VENTAS TOTALES', totalVentas, 'completadas este mes', '#16a34a', null)}
    ${k('PUNTOS TOTALES', totalPuntos, 'suma de puntajes', '#30a0c8', null)}
    ${k('COMISIÓN TOTAL', fmtUSD(totalComision), 'a pagar este mes', '#eab308', null)}
  </div>`;
}

let _dcbProd = [];        // datos de la gráfica para los handlers de hover
let _dcbProdTotal = 0;
let _dcbOtrosOpen = false;

window.dcbProdHover = function(i){
  const svg=document.getElementById('dcb-prod-svg'); if(!svg) return;
  svg.classList.add('dcb-hl');
  svg.querySelectorAll('.dcb-arc').forEach((el,idx)=>el.classList.toggle('is-hl', idx===i));
  document.querySelectorAll('#dcb-prod-legend .dcb-legend-row').forEach((el,idx)=>el.classList.toggle('is-hl', idx===i));
  const p=_dcbProd[i]; if(!p) return;
  const v=document.getElementById('dcb-prod-val'), l=document.getElementById('dcb-prod-lbl');
  if(v){ v.textContent=p.value; v.setAttribute('fill', '#14212a'); }
  if(l) l.textContent=(p.name.length>18?p.name.slice(0,17)+'…':p.name)+' · '+p.pts.toFixed(2)+' pts';
};
window.dcbProdLeave = function(){
  const svg=document.getElementById('dcb-prod-svg'); if(!svg) return;
  svg.classList.remove('dcb-hl');
  svg.querySelectorAll('.dcb-arc.is-hl').forEach(el=>el.classList.remove('is-hl'));
  document.querySelectorAll('#dcb-prod-legend .dcb-legend-row.is-hl').forEach(el=>el.classList.remove('is-hl'));
  const v=document.getElementById('dcb-prod-val'), l=document.getElementById('dcb-prod-lbl');
  if(v) v.textContent=_dcbProdTotal;
  if(l) l.textContent='ventas totales';
};
window.dcbToggleOtros = function(ev){
  if(ev) ev.stopPropagation();
  _dcbOtrosOpen = !_dcbOtrosOpen;
  const box=document.getElementById('dcb-otros-list');
  const tog=document.getElementById('dcb-otros-toggle');
  if(box) box.style.display=_dcbOtrosOpen?'block':'none';
  if(tog) tog.textContent=_dcbOtrosOpen?'▲ ocultar':'▼ detalle';
};

function renderDcbProductos(){
  const ym = getYM(_month.year, _month.month);
  const agg = dcbAggregates(_leads, ym);
  const entries = Object.entries(agg.productos).sort((a,b)=>b[1].n-a[1].n);
  const top = entries.slice(0,6);
  const otros = entries.slice(6);
  const restosN = otros.reduce((s,e)=>s+e[1].n,0);
  const restosPts = otros.reduce((s,e)=>s+e[1].pts,0);
  const total = entries.reduce((s,e)=>s+e[1].n,0);
  if(!total) return `<div class="dcb-card in-glass"><div class="dcb-card-head"><h3>Ventas por Producto</h3><span class="dcb-card-tag">RADIAL</span></div><div class="dcb-loading">Sin ventas completed este mes</div></div>`;

  const items = top.map(([name,d])=>({name, value:d.n, pts:d.pts}));
  if(restosN>0) items.push({name:'Otros productos', value:restosN, pts:restosPts, esOtros:true});

  // Donut por sectores de anillo (paths): cobertura total del círculo con
  // separación fina y bordes limpios. Hover: la porción se desplaza hacia afuera.
  const CX=150, CY=150, R1=126, R0=72;
  const GAP_DEG = 1.4;                       // separación angular entre porciones
  const gap = GAP_DEG*Math.PI/180;
  const pol = (r,a)=> (CX+r*Math.cos(a)).toFixed(2)+','+(CY+r*Math.sin(a)).toFixed(2);
  function sectorPath(a0, a1){
    const large = (a1-a0) > Math.PI ? 1 : 0;
    return `M${pol(R1,a0)} A${R1},${R1} 0 ${large} 1 ${pol(R1,a1)} L${pol(R0,a1)} A${R0},${R0} 0 ${large} 0 ${pol(R0,a0)} Z`;
  }

  let angle = -Math.PI/2;                    // arranque a las 12 en punto
  _dcbProd = items.map((p,i)=>{
    const frac = p.value/total, pct = frac*100;
    const span = frac*2*Math.PI;
    const a0 = angle + gap/2, a1 = angle + Math.max(span - gap/2, gap/2 + 0.015);
    angle += span;
    const mid = (a0+a1)/2;
    const color = p.esOtros ? '#b6c1c8' : DCB_COLORS[i%DCB_COLORS.length];
    return { ...p, pct, color,
      d: sectorPath(a0, a1),
      tx: (Math.cos(mid)*7).toFixed(2), ty: (Math.sin(mid)*7).toFixed(2) };
  });
  _dcbProdTotal = total;

  const bg = `
    <circle cx="${CX}" cy="${CY}" r="${(R0+R1)/2}" fill="none" stroke="rgba(0,112,152,.05)" stroke-width="${R1-R0+8}"></circle>
    <circle cx="${CX}" cy="${CY}" r="${R0-9}" fill="none" stroke="rgba(0,112,152,.14)" stroke-width="1.5" stroke-dasharray="2 6"></circle>
    <circle cx="${CX}" cy="${CY}" r="${R0-12}" fill="url(#dcb-center-glow)"></circle>`;
  const defs = `<defs>
      <radialGradient id="dcb-center-glow">
        <stop offset="0%" stop-color="rgba(48,160,200,.14)"/>
        <stop offset="70%" stop-color="rgba(48,160,200,.04)"/>
        <stop offset="100%" stop-color="rgba(48,160,200,0)"/>
      </radialGradient>
    </defs>`;
  const arcs = _dcbProd.map((p,i)=>`<path class="dcb-arc" d="${p.d}" fill="${p.color}"
    style="--tx:${p.tx}px;--ty:${p.ty}px;animation-delay:${(i*80)}ms;color:${p.color};"
    ${_acc('mouseenter','dcbProdHover',[i])} ${_acc('mouseleave','dcbProdLeave')}>
    <title>${esc(p.name)}: ${p.value} ventas · ${p.pts.toFixed(2)} pts (${p.pct.toFixed(1)}% del total)</title></path>`).join('');

  const legend = _dcbProd.map((p,i)=>{
    const otrosBtn = p.esOtros
      ? `<span id="dcb-otros-toggle" class="dcb-otros-toggle dcb-t4" ${_acc('click','dcbToggleOtros',[_accEV])}>${_dcbOtrosOpen?'▲ ocultar':'▼ detalle'}</span>` : '';
    const row = `
    <div class="dcb-legend-row" ${_acc('mouseenter','dcbProdHover',[i])} ${_acc('mouseleave','dcbProdLeave')} ${p.esOtros?_acc('click','dcbToggleOtros',[_accEV]):''}>
      <span class="dcb-legend-dot" style="background:${p.color};color:${p.color};"></span>
      <span class="dcb-t2" style="flex:1;">${esc(p.name)}${otrosBtn}</span>
      <span class="dcb-mono dcb-t3">${p.value}</span>
      <span class="dcb-mono dcb-t4" style="width:74px;text-align:right;">${p.pts.toFixed(2)} pts</span>
    </div>`;
    // Desglose exacto de "Otros productos"
    if(p.esOtros){
      const subs = otros.map(([n,d])=>`
        <div class="dcb-legend-sub">
          <span class="dcb-t3" style="flex:1;">${esc(n)}</span>
          <span class="dcb-mono dcb-t4">${d.n}</span>
          <span class="dcb-mono dcb-t4" style="width:74px;text-align:right;">${d.pts.toFixed(2)} pts</span>
        </div>`).join('');
      return row + `<div id="dcb-otros-list" style="display:${_dcbOtrosOpen?'block':'none'};border-left:2px solid rgba(0,112,152,.15);margin-left:9px;">${subs}</div>`;
    }
    return row;
  }).join('');

  return `<div class="dcb-card in-glass">
    <div class="dcb-card-head"><h3>Ventas por Producto</h3><span class="dcb-card-tag">RADIAL · ${entries.length} PRODUCTOS</span></div>
    <div class="dcb-radial-wrap">
      <svg id="dcb-prod-svg" width="220" height="220" viewBox="0 0 300 300" style="flex:0 0 auto;">
        ${defs}${bg}${arcs}
        <text id="dcb-prod-val" x="150" y="146" text-anchor="middle" font-family="Inter, sans-serif" font-weight="700" font-size="30" fill="#14212a">${total}</text>
        <text id="dcb-prod-lbl" x="150" y="168" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" fill="#62707a">ventas totales</text>
      </svg>
      <div class="dcb-legend" id="dcb-prod-legend">${legend}</div>
    </div>
  </div>`;
}

function renderDcbTeamsBody(){
  const ym = getYM(_month.year, _month.month);
  const agg = dcbAggregates(_leads, ym);
  // puntos por team desde _agents (ya agregados y con scope aplicado)
  const teamPts = {};
  _agents.forEach(a=>{ const t=a.team||'Sin equipo'; teamPts[t]=(teamPts[t]||0)+a.puntos; });
  const prev = (()=>{ let m=_month.month-1, y=_month.year; if(m<1){m=12;y--;} return _dashCache[getYM(y,m)]; })();
  const rows = Object.entries(agg.teamVentas).sort((a,b)=>b[1]-a[1]);
  if(!rows.length) return `<div class="dcb-loading">Sin ventas completed este mes</div>`;
  const maxScale = Math.max(...rows.map(([t,v])=>Math.max(v, (prev&&prev.teamVentas&&prev.teamVentas[t])||0))) || 1;
  return `<div class="dcb-teams">${rows.map(([t,v])=>{
    const meta = prev && prev.teamVentas ? (prev.teamVentas[t]||0) : null;
    const pts = (teamPts[t]||0).toFixed(2);
    const tip = `${t}: ${v} ventas · ${pts} pts${meta!=null?` (mes anterior ${meta})`:''}`;
    return `<div>
      <div class="dcb-team-lbl">
        <span class="dcb-t2" style="font-weight:600;">${esc(t)}</span>
        <span class="dcb-mono dcb-t3">${v} vtas · ${pts} pts</span>
      </div>
      <div class="dcb-bullet">
        <div class="dcb-bullet-fill" style="width:${(v/maxScale*100).toFixed(1)}%" title="${esc(tip)}"></div>
        ${meta!=null&&meta>0?`<div class="dcb-bullet-tick" style="left:${(meta/maxScale*100).toFixed(1)}%" title="Mes anterior: ${meta} ventas"></div>`:''}
      </div>
    </div>`;
  }).join('')}</div>`;
}

// Saltar al mes de un punto de la tendencia (gráfica funcional por mes)
window.dcbGoMonth = function(y, m){
  _month = { year: y, month: m };
  loadData();
};

// Curva suave (Catmull-Rom → Bézier cúbica), estilo "ventas mensuales"
function dcbSmoothPath(pts){
  if(pts.length<2) return '';
  let d = `M${pts[0].x},${pts[0].y}`;
  for(let i=0;i<pts.length-1;i++){
    const p0=pts[Math.max(0,i-1)], p1=pts[i], p2=pts[i+1], p3=pts[Math.min(pts.length-1,i+2)];
    const c1x=p1.x+(p2.x-p0.x)/6, c1y=p1.y+(p2.y-p0.y)/6;
    const c2x=p2.x-(p3.x-p1.x)/6, c2y=p2.y-(p3.y-p1.y)/6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x},${p2.y}`;
  }
  return d;
}

function dcbNiceMax(v){
  if(v<=0) return 10;
  const steps=[1,2,2.5,5,10];
  const mag=Math.pow(10, Math.floor(Math.log10(v)));
  for(const mult of [1,10]) for(const st of steps){
    const step=st*mag*mult;
    if(v <= step*4) return step*4;
  }
  return Math.ceil(v);
}

function renderDcbTrendBody(){
  // 6 meses terminando en el mes activo; usa _dashCache (el mes activo se calcula de _leads)
  const yms=[]; let y=_month.year, m=_month.month;
  for(let i=0;i<6;i++){ yms.unshift({ym:getYM(y,m), m, y}); m--; if(m<1){m=12;y--;} }
  const curYM = getYM(_month.year, _month.month);
  const vals = yms.map(o=> o.ym===curYM ? dcbAggregates(_leads,o.ym).pts : (_dashCache[o.ym]?_dashCache[o.ym].pts:null));
  if(vals.some(v=>v===null)) return `<div class="dcb-loading">Cargando tendencia…</div>`;

  const box=document.getElementById('dcb-trend-body');
  const W=Math.max(560,(box&&box.clientWidth||1000)-4), H=230, PL=46, PR=18, PT=16, PB=34;
  const yMax=dcbNiceMax(Math.max(...vals));
  const X=i=> PL+i*(W-PL-PR)/(vals.length-1);
  const Y=v=> PT+(1-v/yMax)*(H-PT-PB);
  const pts = vals.map((v,i)=>({ x:X(i), y:Y(v), v }));
  const line = dcbSmoothPath(pts);
  const area = `${line} L${pts[pts.length-1].x},${Y(0)} L${pts[0].x},${Y(0)} Z`;

  const first = vals[0]||0;
  const delta = first>0 ? ((vals[vals.length-1]-first)/first*100) : 0;
  const deltaTxt = (delta>=0?'▲ ':'▼ ')+Math.abs(delta).toFixed(1)+'% vs. '+DCB_MESES[yms[0].m-1];
  const tagEl = document.getElementById('dcb-trend-delta'); if(tagEl) tagEl.textContent = deltaTxt;

  // Grid horizontal punteado con escala (0 → yMax en 4 pasos)
  const grid=[0,1,2,3,4].map(i=>{
    const val=yMax*i/4, gy=Y(val);
    return `<line x1="${PL}" x2="${W-PR}" y1="${gy}" y2="${gy}" stroke="rgba(0,112,152,.12)" stroke-width="1" stroke-dasharray="3 5"></line>
      <text x="${PL-9}" y="${gy+3.5}" text-anchor="end" font-family="Inter, sans-serif" font-size="10.5" fill="#62707a">${val%1===0?val:val.toFixed(1)}</text>`;
  }).join('');

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="margin-top:8px;overflow:visible;display:block;">
    <defs>
      <linearGradient id="dcb-trend-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#30a0c8" stop-opacity=".3"/>
        <stop offset="70%" stop-color="#30a0c8" stop-opacity=".06"/>
        <stop offset="100%" stop-color="#30a0c8" stop-opacity="0"/>
      </linearGradient>
      <filter id="dcb-trend-glow" x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#007098" flood-opacity=".25"/>
      </filter>
    </defs>
    ${grid}
    <path d="${area}" fill="url(#dcb-trend-grad)"></path>
    <path d="${line}" fill="none" stroke="#007098" stroke-width="2.5" stroke-linecap="round" filter="url(#dcb-trend-glow)"></path>
    ${pts.map((p,i)=>`
      <circle class="dcb-tr-pt" cx="${p.x}" cy="${p.y}" r="5" fill="#fff" stroke="#007098" stroke-width="2.5"
        ${_acc('click','dcbGoMonth',[yms[i].y,yms[i].m])}>
        <title>${DCB_MESES[yms[i].m-1]} ${yms[i].y}: ${p.v.toFixed(2)} pts — clic para ver ese mes</title></circle>
      <text x="${p.x}" y="${H-10}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" fill="${yms[i].ym===curYM?'#007098':'#62707a'}" font-weight="${yms[i].ym===curYM?'700':'400'}">${DCB_MESES[yms[i].m-1]}</text>`).join('')}
  </svg>`;
}

let _dcbTopAll = false;
window.dcbToggleTop = function(){ _dcbTopAll = !_dcbTopAll; render(); };

function renderDcbTopAgentes(){
  const RANK1={bg:'#007098',color:'#fff'};
  const RANK2={bg:'#cfeaf5',color:'#004e6b'};
  const RANK3={bg:'#eaf6fb',color:'#004e6b'};
  const RANKN={bg:'#fff',color:'#53616b'};
  const RANKS=i=> i===0?RANK1 : i===1?RANK2 : i===2?RANK3 : RANKN;
  const ym = getYM(_month.year, _month.month);
  const sorted = _agents.slice().sort((a,b)=>ordenComision(a,b,ym));
  const top = _dcbTopAll ? sorted : sorted.slice(0,6);
  if(!top.length) return '';
  const nCom = sorted.filter(a=>comisionaEnMes(a, ym)).length;
  return `<div class="dcb-card in-glass">
    <div class="dcb-card-head" style="margin-bottom:12px;"><h3>Agentes · ${nCom} comisionan</h3>
      <a href="#" class="dcb-card-tag" style="text-decoration:none;cursor:pointer;" ${_acc('click','dcbToggleTop',null,{prevent:true})}>${_dcbTopAll?'Ver top 6 ←':'Ver todos →'}</a></div>
    <div class="dcb-top-grid">${top.map((a,i)=>`${i===nCom&&i>0?`
      <div class="dcb-t4" style="grid-column:1/-1;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;border-top:1px solid currentColor;padding-top:10px;margin-top:4px;opacity:.8;">No comisionan</div>`:''}
      <div class="dcb-top-card"${comisionaEnMes(a, ym)?'':' style="opacity:.6;"'}>
        <div style="display:flex;align-items:center;gap:9px;">
          <div class="dcb-rank" style="background:${RANKS(i).bg};color:${RANKS(i).color};">${i+1}</div>
          <div style="min-width:0;">
            <div class="dcb-t1" style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(a.name)}</div>
            <div class="dcb-t4" style="font-size:10.5px;">${esc(a.team||'Sin equipo')}</div>
          </div>
        </div>
        <div class="dcb-mono dcb-t1" style="font-size:19px;font-weight:700;margin-top:10px;">${a.puntos.toFixed(2)}<span class="dcb-t4" style="font-size:11px;font-weight:500;"> pts</span></div>
        <div class="dcb-mono dcb-t4" style="display:flex;justify-content:space-between;font-size:10.5px;margin-top:6px;">
          <span class="dcb-t4">${a.totalVentas} vtas</span><span class="dcb-t4">${fmtUSD(comisionaEnMes(a, ym)?a.comision:0)}</span>
        </div>
      </div>`).join('')}</div>
  </div>`;
}

function renderDashboard(){
  return `<div class="dcb">
    <div class="dcb-charts">
      ${renderDcbProductos()}
      <div class="dcb-card in-glass">
        <div class="dcb-card-head"><h3>Ventas y Puntos por Equipo</h3><span class="dcb-card-tag">BULLET · VS MES ANTERIOR</span></div>
        <div id="dcb-teams-body">${renderDcbTeamsBody()}</div>
      </div>
    </div>
    <div class="dcb-card in-glass">
      <div class="dcb-card-head"><h3>Tendencia de Puntaje — Últimos 6 Meses</h3><span class="dcb-card-tag" id="dcb-trend-delta"></span></div>
      <div id="dcb-trend-body">${renderDcbTrendBody()}</div>
    </div>
    ${renderDcbTopAgentes()}
  </div>`;
}

// Tendencia + metas de team: UNA llamada ligera (solo agregados, no leads)
async function loadDashDeferred(){
  const token = ++_dashToken;
  const yms=[]; let y=_month.year, m=_month.month;
  for(let i=0;i<5;i++){ m--; if(m<1){m=12;y--;} yms.push(getYM(y,m)); }
  if(yms.some(ym=>!_dashCache[ym])){
    try{
      const res = await AUTH.sf(`/api/comisiones/tendencia?year=${_month.year}&month=${_month.month}&n=5`);
      if(res&&res.ok){
        const j = await res.json();
        Object.entries((j&&j.months)||{}).forEach(([ym,agg])=>{ _dashCache[ym]=agg; });
      }
    }catch(_){}
  }
  if(token!==_dashToken) return; // cambió el mes: descartar
  const tb=document.getElementById('dcb-trend-body'); if(tb) tb.innerHTML=renderDcbTrendBody();
  const teams=document.getElementById('dcb-teams-body'); if(teams) teams.innerHTML=renderDcbTeamsBody();
}

// La tendencia se dibuja al ancho real del contenedor: re-render al redimensionar
let _dcbResizeT=null;
window.addEventListener('resize', function(){
  clearTimeout(_dcbResizeT);
  _dcbResizeT=setTimeout(function(){
    const tb=document.getElementById('dcb-trend-body');
    if(tb) tb.innerHTML=renderDcbTrendBody();
  },200);
});

function render(){
  const container = document.getElementById('main-content');
  if(!container) return;

  const userIsAdmin = isAdmin(_user?.role);
  // El supervisor ve la grilla del equipo (ya filtrada a sus agentes), siempre en solo lectura.
  const isSup = !userIsAdmin && isSupervisorRole(_user?.role);
  const showAdminView = (userIsAdmin && _view === 'admin') || isSup;

  container.innerHTML = `
    <section class="pg-barra in-glass" aria-label="Mes de comisiones">
      <div class="pg-titulo">
        <span class="pg-ico"><i class="ph ph-coins" aria-hidden="true"></i></span>
        <div>
          <h1>Comisiones</h1>
          <p>Cálculo basado en puntaje · solo ventas completed</p>
        </div>
      </div>
      <div class="pg-acciones">
        ${renderViewToggle()}
        ${renderMonthNav()}
      </div>
    </section>
    ${showAdminView ? renderAdminView() : renderAgentSelfView()}`;
  // Dashboard (admin): completar tendencia y metas de team en segundo plano
  if(!_loading && showAdminView && userIsAdmin){
    setTimeout(loadDashDeferred, 0);
  }
  // Inicializar KPIs de pago DESPUÉS de que el DOM esté listo
  if(!_loading && !showAdminView){
    const ym = getYM(_month.year, _month.month);
    const {data: ad} = resolveAgentData();
    const agKey = (ad.rawName||ad.name||'').toLowerCase().replace(/\s+/g,'_');
    window.updatePayKPIs(ym+'_'+agKey, ad.comision);
  }
}

/* ══════════════════════════════════════════════════════
   ACTIONS
══════════════════════════════════════════════════════ */
window.changeMonth = function(delta){
  let {year, month} = _month;
  month += delta;
  if(month>12){ month=1; year++; }
  if(month<1){ month=12; year--; }
  _month = {year, month};
  loadData();
};

window.switchView = function(v){
  _view = v;
  if(v === 'agent') _agentIdx = 0; // admin siempre arranca en el primer agente
  render();
};

window.navAgent = function(delta){
  _agentIdx = Math.max(0, Math.min(_agents.length - 1, _agentIdx + delta));
  render();
};

/* ══════════════════════════════════════════════════════
   LOAD DATA
══════════════════════════════════════════════════════ */
async function fetchExcluidos(ym){
  try{
    const r = await AUTH.sf('/api/comisiones/excluidos?ym='+ym);
    const d = r && r.ok ? await r.json() : null;
    Object.keys(_excluidos).forEach(k => { if(k.startsWith(ym+'_')) delete _excluidos[k]; });
    (d && d.excluidos || []).forEach(k => { _excluidos[ym+'_'+k] = true; });
  }catch(_){}
}

async function loadData(){
  _loading = true;
  const ym = getYM(_month.year, _month.month);
  const [leads] = await Promise.all([fetchLeads(), fetchExcluidos(ym)]);
  _leads = leads;
  _agents = aggregateAgents(leads, ym);
  _scopeAgentsForRole();
  _loading = false;
  render();
}

/* ══════════════════════════════════════════════════════
   INIT
══════════════════════════════════════════════════════ */
(async function init(){
  // ── Llamada 1: Auth desde localStorage (sin server call si hay sesión) ──
  let user = null;
  try {
    const cached = JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}');
    if (cached && cached.username) user = cached;
  } catch(_) {}

  if (!user) {
    // Solo ir al servidor si no hay sesión en localStorage
    user = await AUTH.verifySession();
    if (!user) { AUTH.redirectLogin(); return; }
    try { localStorage.setItem('user', JSON.stringify(user)); } catch(_) {}
  }

  _user = user;
  const role = String(_user?.role||'').toLowerCase();
  const allowed = isAdmin(role) || isAgentRole(role) || role.includes('supervisor');
  if (!allowed) {
    document.getElementById('main-content').innerHTML = `
      <div class="empty" style="height:60vh">
        <div class="empty-icon">🔒</div>
        <span>No tienes acceso a esta página</span>
      </div>`;
    return;
  }

  _view = isAdmin(role) ? 'admin' : 'agent';

  // Carga los agentes del equipo del supervisor (card de permisos) para acotar la vista.
  await _loadTeamScope();

  // ── Llamada 2: Leads del mes actual (filtrado, sin limit=10000) ──
  await loadData();
})();

CRMAcciones.registrar(['changeMonth','switchView','cycleAgentTipo','navAgent','toggleExcluido','updatePayKPIs',
  'dcbProdHover','dcbProdLeave','dcbToggleOtros','dcbGoMonth','dcbToggleTop']);
