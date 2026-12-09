(function () {
  'use strict';

  let __allLeadsData      = [];
  let __kpiLeadsData      = []; // siempre datos reales del mes, no resultados de búsqueda
  let __filteredLeads     = [];
  let __allAvailableMonths = new Set(); // acumulador — nunca se encoge
  let currentPage     = 1;
  let pageSize        = 100;
  // Orden elegido en la cabecera de la tabla (null = por fecha, el de siempre).
  let ordenCol = null, ordenDir = 1;
  let activeStatusTab = 'all';
  // ── FIX: onlyTwoMonths arranca en FALSE para supervisores ──
  let onlyTwoMonths   = false;
  // Flag: true cuando __allLeadsData fue cargado con allData=true (sin límite de fechas)
  let __allDataLoaded = false;
  // true cuando el usuario ELIGE un mes en el filtro: entonces el mes es por día de venta.
  // En la carga inicial (sin tocar el filtro) el mes es por día de instalación.
  let __mesPorVenta = false;
  // Flag: true cuando __allLeadsData contiene solo resultados de búsqueda (no el mes completo)
  let __searchResultsOnly = false;
  let __socket        = null;

  const NOTES_STORE   = {};
  let noteAttachments = { images: [], audio: null };
  const NOTE_MAX_CHARS = 500;
  const NOTE_TYPE_META = {
    general:     { emoji:'💬', label:'General',     cls:'general'     },
    llamada:     { emoji:'📞', label:'Llamada',     cls:'llamada'     },
    visita:      { emoji:'🏠', label:'Visita',      cls:'visita'      },
    alerta:      { emoji:'⚠️',  label:'Alerta',      cls:'alerta'      },
    seguimiento: { emoji:'📌', label:'Seguimiento', cls:'seguimiento' },
  };

  /* ── AUTH — cookie httpOnly, sin localStorage token ── */
  const AUTH = (function () {
    const USER_KEY='crm_user';
    function clearSession() { localStorage.removeItem(USER_KEY); sessionStorage.removeItem(USER_KEY); }
    function redirectToLogin(reason) { clearSession(); sessionStorage.setItem('crm_redirect_after_login',window.location.pathname+window.location.search); window.location.replace('/login.html'+(reason?'?reason='+encodeURIComponent(reason):'')); }
    function check() { return 'cookie'; }
    function authHeaders(extra) { return Object.assign({'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},extra||{}); }
    async function secureFetch(url,options) {
      try {
        const headers=authHeaders((options||{}).headers);
        const res=await fetch(url,Object.assign({},options,{credentials:'include',headers}));
        if(res.status===401){clearSession();showToast('Tu sesión ha expirado. Redirigiendo…','error');setTimeout(function(){redirectToLogin('token_rejected');},1200);return null;}
        if(res.status===403){showToast('No tienes permisos para realizar esta acción','error');return null;}
        return res;
      } catch(err){console.error('[AUTH] Error de red:',err);showToast('Error de conexión. Verifica tu red.','error');return null;}
    }
    async function verifySession() {
      try{const res=await fetch('/api/auth/verify-server',{credentials:'include'});if(!res.ok)return false;const d=await res.json();return !!d.authenticated;}catch(_){return false;}
    }
    function getToken() { return null; }
    return {getToken,check,authHeaders,secureFetch,clearSession,redirectToLogin,verifySession};
  })();

  /* ── HELPERS ── */
  function escHTML(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  // imagen_url se interpola en src="…" y en onclick="…('…')". Escapar no basta: el
  // navegador decodifica las entidades del atributo antes de ejecutar el onclick, así
  // que una comilla simple escapada vuelve a ser comilla y cierra el literal JS (XSS
  // almacenado). Se descartan las URLs con caracteres capaces de salir de cualquiera
  // de los dos contextos. El backend valida lo mismo al guardar
  // (validators.validar_imagen_url); esto cubre los valores guardados antes.
  function _safeImgUrl(u){
    if(!u)return '';
    u=String(u).trim();
    if(/["'<>`\\\x00-\x1f\x7f]/.test(u)||u.indexOf('..')!==-1||u.indexOf('//')===0)return '';
    if(/^https?:\/\//i.test(u))return u;
    if(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(u))return '';  // javascript:, data:, …
    return u.charAt(0)==='/'?u:'/'+u;
  }
  function showToast(msg,type){
    const t=document.createElement('div');
    t.textContent=msg;
    t.setAttribute('role','alert');
    t.setAttribute('aria-live','assertive');
    const bg = type==='ok' ? 'rgba(0, 196, 140, 0.75)' : type==='error' ? 'rgba(255, 77, 109, 0.75)' : 'rgba(255, 159, 28, 0.75)';
    Object.assign(t.style,{
      position:'fixed',
      bottom:'24px',
      left:'50%',
      transform:'translateX(-50%)',
      background:bg,
      color:'#fff',
      padding:'10px 22px',
      borderRadius:'var(--rf)',
      fontSize:'.8rem',
      fontWeight:'700',
      zIndex:'9999',
      boxShadow:'0 8px 32px rgba(0,0,0,.3)',
      border:'1px solid rgba(255,255,255,0.1)',
      backdropFilter:'blur(10px)',
      webkitBackdropFilter:'blur(10px)'
    });
    document.body.appendChild(t);
    setTimeout(function(){t.remove();},3000);
  }
  function getVal(id){return(document.getElementById(id)?document.getElementById(id).value:'').trim();}
  function setVal(id,v){const el=document.getElementById(id);if(el)el.value=(v==null)?'':String(v);}
  function _stripAccents(s){try{return s.normalize('NFD').replace(/[̀-ͯ]/g,'');}catch(_){return s;}}
  function setSelectSafe(id,value){const el=document.getElementById(id);if(!el)return;const v=(value==null)?'':String(value).trim();if(!v){el.value='';return;}const opts=Array.from(el.options);if(opts.some(function(o){return o.value===v;})){el.value=v;return;}const vL=v.toLowerCase();const hit=opts.find(function(o){return o.value.toLowerCase()===vL;});if(hit){el.value=hit.value;return;}const vS=_stripAccents(vL);const hit2=opts.find(function(o){return _stripAccents(o.value.toLowerCase())===vS;});if(hit2){el.value=hit2.value;return;}const opt=document.createElement('option');opt.value=v;opt.textContent=v;el.appendChild(opt);el.value=v;}
  function fmtDate(rawDate){if(!rawDate)return'—';try{const str=String(rawDate).trim();if(/^\d{4}-\d{2}-\d{2}$/.test(str)){const parts=str.split('-');const dt=new Date(parseInt(parts[0],10),parseInt(parts[1],10)-1,parseInt(parts[2],10));return dt.toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'});}return new Date(rawDate).toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'});}catch(_){return String(rawDate);}}
  function cell(txt){return'<td>'+(txt||'—')+'</td>';}
  // El rol del usuario viene de /api/auth/verify-server (window.__sesion). El login actual
  // ya NO rellena localStorage['user'], así que leer solo de ahí dejaba el rol vacío y el
  // formulario de edición (status, mercado, etc.) salía DESHABILITADO para todos, incluidos
  // administradores (no se podía cambiar de status). Se prioriza la sesión real.
  var _sesionUser=null;
  function getUserData(){
    if(_sesionUser&&(_sesionUser.role||_sesionUser.rol))return _sesionUser;
    try{return JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');}catch(_){return{};}
  }
  (function(){
    try{
      if(window.__sesion&&window.__sesion.then){
        window.__sesion.then(function(d){
          if(d&&d.user){
            _sesionUser=d.user;
            try{aplicarVistaAdmin(true);}catch(_){}
            try{localStorage.setItem('user',JSON.stringify(d.user));}catch(_){}
            // Si ya hay una ficha abierta, repintarla para que tome el rol real (canEdit).
            try{if(typeof pintarDetalle==='function'&&__selLid)pintarDetalle();}catch(_){}
          }
        });
      }
    }catch(_){}
  })();
  // Muestra el supervisor tal como lo guarda la BD (sin mapa de nombres hardcodeado).
  function fmtSupervisor(val){
    return val ? String(val).trim() : '—';
  }

  function isAdminOrBackoffice(role){const r=String(role||'').toLowerCase();return['admin','administrador','administrator','administrativo','backoffice','back office','back_office','bo','b.o','rol_icon','rol-icon','rol_bamo','icon','bamo'].some(function(v){return r===v||r.includes(v);});}
  function isAgent(role){const r=String(role||'').toLowerCase();return['agente','agent','agentes','vendedor','vendedores','seller'].some(function(v){return r===v||r.includes(v);});}
  // Backoffice trabaja el status de comisión, no el status de la venta (el servidor lo rechaza).
  function isBackoffice(role){const r=String(role||'').toLowerCase();return r.includes('backoffice')||r.includes('back office')||r.includes('back_office');}
  function isSupervisor(role){const r=String(role||'').toLowerCase();return['supervisor','supervisores','supervisora'].some(function(v){return r===v||r.includes(v);});}
  /* ── VISTA DE ADMINISTRADORES (8-dic-2026) ──
     Solo el rol Administrador (no backoffice, ICON ni BAMO). Para ellos la lista es de VENTAS
     POR FECHA DE INSTALACIÓN y las pestañas Pending / Active / Hold / Reasignada, el KPI
     «Activas Hoy» y la tabla de % van por el campo STATUS de la venta (no el de comisión). */
  function isAdminPuro(role){const r=String(role||'').trim().toLowerCase();return r==='admin'||r==='administrator'||r.indexOf('administrador')===0;}
  function esVistaAdmin(){const ud=getUserData();return isAdminPuro(ud.role||ud.rol);}
  // Venta con la instalación reprogramada, pendiente de instalar. Se guarda como «pending_rp» y
  // NO como «reprogramada…»: en el backend un status con «repro» es una venta REPROCESADA que no
  // cuenta (pasa la comisión PENDING→REPRO y la sacan Ventas por equipo y CXC). «pending_rp» cuenta
  // como Pending en todo el CRM; solo la vista de administradores la muestra aparte.
  const STATUS_REPROG='pending_rp';
  function grupoStatus(lead){
    if(String(lead&&lead.status||'').trim().toLowerCase()===STATUS_REPROG)return'reprog_pend';
    const s=normalizeStatus(lead&&lead.status);return s==='completed'||s==='active'?'active':s;
  }
  function esActiveHoy(lead,hoy){return grupoStatus(lead)==='active'&&esInstalaHoy(lead,hoy);}
  // Pestaña y tarjeta «Active Hoy»: TODAS las ventas con fecha de instalación hoy, sea cual sea
  // su status. La gráfica por día cuenta solo las de Status Active.
  function esInstalaHoy(lead,hoy){return String(lead.dia_instalacion||'').slice(0,10)===hoy;}
  // Pestaña → grupo del campo Status (solo vista de administradores)
  const _TABS_POR_STATUS={pending:'pending',completed:'active',hold:'hold',reasignada:'reasignada'};

  /* ── NORMALIZATION ── */
  function formatAutopago(val){const v=String(val===undefined||val===null?'':val).toLowerCase().trim();if(v==='true'||v==='1'||v==='sí'||v==='si'||v==='yes')return'Si';if(v==='false'||v==='0'||v==='no')return'No';return v;}

  // Normaliza a mayúsculas (sin alias de nombres hardcodeados). El match de acceso
  // principal es por keywords del nombre/equipo del usuario (dinámico); esto es solo
  // el fallback de comparación exacta.
  function normalizeSupervisorName(name){
    return String(name||'').trim().toUpperCase();
  }

  function normalizePersonNameFull(v){
    return String(v||'')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'')
      .replace(/\./g,' ')
      .replace(/[^a-z0-9\s]/g,' ')
      .replace(/\s+/g,' ')
      .trim();
  }

  // Grupo del status de comisión, con los nombres que usa esta página (completed, pending,
  // cancelled, hold, oficina, reserva, rescheduled). Igual que estado_comision.grupo() del backend.
  function grupoComision(v){const s=String(v||'').trim().toUpperCase();if(s.indexOf('ACTIVE')>=0||s.indexOf('COMPLET')===0||s==='ACTIVO'||s==='ACTIVA')return'completed';if(s.indexOf('CANCEL')===0||s==='CHARGEBACK')return'cancelled';if(s==='HOLD')return'hold';if(s==='OFICINA')return'oficina';if(s.indexOf('RESERV')===0)return'reserva';if(s.indexOf('REPRO')>=0||s.indexOf('RESCHED')===0)return'rescheduled';return'pending';}
  function normalizeStatus(sv){const s=String(sv||'').trim().toLowerCase();if(!s)return'pending';if(s==='pending_rp')return s;/* Reprogramada pendiente: se conserva (ver STATUS_REPROG) */if(s==='pending'||s==='pendiente'||s.includes('pend'))return'pending';if(s==='reserva'||s.includes('reser'))return'reserva';if(s==='cancelled'||s.includes('cancel'))return'cancelled';if(s==='hold'||s.includes('hold'))return'hold';if(s==='rescheduled'||s.includes('resched')||s.includes('reagend')||s.includes('repro'))return'rescheduled';if(s==='oficina'||(s.includes('active')&&s.includes('oficina')))return'oficina';if(s==='active'||s==='activo'||s==='activa')return'active';if(s==='completed'||s.includes('complet')||s.includes('cerrad'))return'completed';return s;}
  function normalizeRiesgo(rv){const s=String(rv||'').trim().toLowerCase();if(s==='alto'||s==='high'||s==='h')return'Alto';if(s==='medio'||s==='medium'||s==='m')return'Medio';if(s==='bajo'||s==='low'||s==='l')return'Bajo';return String(rv||'');}
  function pickField(obj,keys,fallback){if(!obj)return fallback!==undefined?fallback:'';for(let i=0;i<keys.length;i++){const v=obj[keys[i]];if(v!==undefined&&v!==null&&String(v).trim()!=='')return v;}return fallback!==undefined?fallback:'';}

  /* ── MES DE LA VENTA ──
     Sin mes elegido, la lista de Clientes ubica cada venta en el mes de su INSTALACIÓN (el
     mismo criterio que Comisiones); sin fecha de instalación, en el de venta. Con un mes
     elegido en el filtro (__mesPorVenta), en el mes de su día de VENTA. */
  function _ym(v){const s=String(v||'').trim();return/^\d{4}-\d{2}/.test(s)?s.slice(0,7):'';}
  function fechaRef(lead){if(__mesPorVenta)return lead.dia_venta||lead.createdAt||lead.created_at||'';return lead.dia_instalacion||lead.dia_venta||lead.createdAt||lead.created_at||'';}
  function mesRef(lead){if(__mesPorVenta)return _ym(lead.dia_venta)||_ym(lead.createdAt||lead.created_at);return _ym(lead.dia_instalacion)||_ym(lead.dia_venta)||_ym(lead.createdAt||lead.created_at);}

  /* ── COLCHÓN DETECTION ── */
  function isColchonLead(lead, refMonthStr){
    try{
      const dv=String(lead.dia_venta||lead.diaVenta||'').slice(0,7);
      const di=String(lead.dia_instalacion||lead.diaInstalacion||'').slice(0,7);
      if(!dv||!di||dv===di)return false;
      if(refMonthStr){
        // Mes por venta: vendido EN X e instalado otro mes
        if(__mesPorVenta)return dv===refMonthStr&&di!==refMonthStr;
        // Colchón de X: instalado EN X, vendido en mes anterior
        return dv!==refMonthStr&&di===refMonthStr;
      }
      // Sin filtro de mes: colchón si instalación posterior a la venta
      return dv<di;
    }catch(_){return false;}
  }
  function isColchonActivo(lead, refMonthStr){
    return isColchonLead(lead, refMonthStr) && lead.status_grupo==='completed';
  }

  function extractMongoId(it, idx) {
    if (!it) return 'tmp-' + idx;
    var v = it._id !== undefined ? it._id : (it.id !== undefined ? it.id : null);
    if (!v) return 'tmp-' + idx;
    if (typeof v === 'string' && v.trim() && v !== '[object Object]') return v.trim();
    if (typeof v === 'object') {
      if (v.$oid) return String(v.$oid);
      if (v.oid)  return String(v.oid);
      if (typeof v.toHexString === 'function') return v.toHexString();
      var s = v.toString();
      if (s && s !== '[object Object]' && /^[a-f0-9]{24}$/i.test(s)) return s;
    }
    return 'tmp-' + idx;
  }

  function normalizeLeads(items){
    if(!Array.isArray(items))return[];
    return items.map(function(it,idx){
      const raw=(it&&it._raw&&typeof it._raw==='object')?it._raw:null;
      const pick=function(keys){var v=pickField(it,keys);if(v!==''&&v!==undefined&&v!==null)return v;return pickField(raw,keys);};
      const lead={
        _id:             extractMongoId(it, idx),
        _raw:            it,
        _es_colchon:     !!(it&&it._es_colchon),
        nombre_cliente:  pick(['nombre_cliente','clientName','nombre'])||'SIN NOMBRE',
        telefono:        pick(['telefono_principal','telefono','phone','telefonoPrincipal']),
        telefono_alt:    pick(['telefono_alt','telefono_alterno','telefono','altPhone','telefonoAlterno']),
        numero_cuenta:   pick(['numero_cuenta','no_cuenta','accountNumber','cuenta']),
        autopago:        formatAutopago(pick(['autopago','autoPago','autopay','auto_pay'])),
        direccion:       pick(['direccion','address','direccion_cliente']),
        sistema:         pick(['sistema','system']),
        riesgo:          normalizeRiesgo(pick(['riesgo','risk'])),
        dia_venta:       (function(){
          var v=pick(['dia_venta','saleDate','fecha_venta','fechaVenta','diaVenta']);
          if(v&&String(v).trim()&&String(v).trim()!=='')return String(v).slice(0,10);
          var fc=pick(['fecha_contratacion']);
          if(fc&&String(fc).trim())return String(fc).slice(0,10);
          var ca=pick(['creadoEn','createdAt','fecha_creacion']);
          if(ca)return String(ca).slice(0,10);
          return '';
        })(),
        dia_instalacion: String(pick(['dia_instalacion','installDate','fecha_instalacion','fechaInstalacion','diaInstalacion'])).slice(0,10),
        status:          normalizeStatus(pick(['status','Status','estado','state'])),
        // Status de comisión: el que mueve el CRM (valor de la lista, en mayúsculas) y su grupo.
        // `status` queda solo informativo.
        status_comision: String(pick(['status_comision','statusComision'])||'').trim().toUpperCase(),
        status_grupo:    grupoComision(pick(['status_grupo'])||pick(['status_comision','statusComision'])),
        servicios:       pick(['servicios','servicios_texto','producto_contratado','serviceDescription']),
        tipo_servicio:   pick(['tipo_servicio','serviceType','tipoServicio','tipo_servicios']),
        mercado:         pick(['mercado','market']),
        supervisor:      pick(['supervisor','SUPERVISOR','team','Team','equipo']),
        agente:          pick(['agenteNombre','agente','createdBy','creadoPor'])||pickField(raw,['agenteNombre','agente','createdBy','creadoPor'],''),
        motivo_llamada:  pick(['motivo_llamada','motivo','reason','motivoLlamada','comentario']),
        zip_code:        pick(['zip_code','zip','zipcode','zipCode']),
        puntaje:         (function(){
          var v=pickField(it,['puntaje','score','puntos','Puntaje','Score'],'');
          if(v===''||v===null||v===undefined)return '';
          var n=parseFloat(String(v).replace(',','.'));
          return isNaN(n)?'':n;
        })(),
        imagen_url:      (function(){var v=pick(['imagen_url','imagen','foto','image_url']);if(!v)return '';var s=String(v);if(/^\/api\/files\/\d+$/.test(s))return '';return(s.startsWith('/uploads/')||s.startsWith('http')||/^\/api\/files\/\d+\/image$/.test(s))?s:'';}()),
        notas:           it&&(it.notas||it.notas_cliente||it.notes)||[],
        was_reserva:     !!(it&&(it.was_reserva===true||it.was_reserva==='true'||it.was_reserva===1)),
        riesgo_cx:       String((it&&it.riesgo_cx)||'').toLowerCase(),
        riesgo_cx_manual:!!(it&&(it.riesgo_cx_manual===1||it.riesgo_cx_manual===true||it.riesgo_cx_manual==='1')),
      };
      if(!lead._es_colchon){lead._es_colchon=isColchonLead(lead)&&lead.status_grupo==='completed';}
      return lead;
    });
  }

  // Teams normalization helpers
  let _teams = [];
  // Mapa supervisor(nombre normalizado) -> equipo. Se arma del bootstrap (usuarios).
  // Necesario porque el nombre del supervisor puede NO coincidir con el del equipo
  // (ej. supervisor "Eduardo Nuñez" -> "TEAM MIGUEL NUÑEZ").
  var _supTeamMap = {};
  // Equipo efectivo de un lead: su team explícito o, si está vacío, el equipo de su supervisor.
  function _leadEffectiveTeam(lead){
    if(!lead) return '';
    var t = lead.team ? String(lead.team).trim() : '';
    if(t) return t;
    var sup = String(lead.supervisor || '');
    return _supTeamMap[normalizeStringForCompare(sup)] || sup || '';
  }
  // ¿El lead pertenece al equipo del filtro? (compara team efectivo, no el supervisor)
  function _teamMatches(lead, fTeam){
    if(!fTeam) return true;
    var a = normalizeStringForCompare(_leadEffectiveTeam(lead));
    var b = normalizeStringForCompare(fTeam);
    return a === b || (a && b && (a.indexOf(b) !== -1 || b.indexOf(a) !== -1));
  }
  function normalizeStringForCompare(s){
    try{ return String(s||'').normalize('NFD').replace(/\p{Diacritic}+/gu,'').trim().toLowerCase().replace(/\s+/g,' '); }
    catch{ return String(s||'').trim().toLowerCase(); }
  }
  async function loadTeams(){
    if(!AUTH.check()) return;
    try{
      const res = await AUTH.secureFetch('/api/teams?seccion=residencial&sales=1');
      if(!res||!res.ok) return;
      const data = await res.json();
      _teams = Array.isArray(data.teams) ? data.teams : (data.teams || []);
    }catch(_){ _teams = []; }
  }
  function normalizeTeam(raw){
    const r = String(raw||'').trim(); if(!r) return '';
    const n = normalizeStringForCompare(r);
    for(const t of (_teams||[])){
      const candidates = [t.value, t.label, t.supervisor, t.supervisorName];
      for(const c of candidates){ if(!c) continue; if(normalizeStringForCompare(c) === n) return t.label || t.value; }
    }
    return r;
  }

  /* ── FETCH ── */
  // month: 'YYYY-MM' opcional. Si no se pasa, usa el mes actual.
  async function fetchLeads(month) {
    if (!AUTH.check()) return [];
    const ud = getUserData();
    const role = String(ud.role||ud.rol||'').toLowerCase();
    const isAdm = isAdminOrBackoffice(role);
    const isSup = isSupervisor(role);
    const needsAll = isAdm || isSup;
    const limit = needsAll ? 2000 : 500;
    const scope = needsAll ? '&scope=ranking' : '';

    // Calcular rango del mes — si no hay mes (Todos) no se aplica filtro de fecha
    // month=undefined → carga inicial → backend aplica mes actual (rápido)
    // month=''       → usuario eligió "Todos" → noAutoMonth=1 para cargar todos
    // month='YYYY-MM' → mes específico → fechaInicio/fechaFin
    let dateParams = '';
    if (month) {
      const [y, m] = month.split('-').map(Number);
      const fi = month + '-01';
      const lastDay = new Date(y, m, 0).getDate();
      const ff = month + '-' + String(lastDay).padStart(2, '0');
      dateParams = '&fechaInicio=' + fi + '&fechaFin=' + ff;
    } else if (month === '') {
      // Explícitamente "Todos": deshabilitar filtro de mes actual del backend
      dateParams = '&noAutoMonth=1';
    }
    const fetchLimit = needsAll ? (month ? 2000 : 10000) : (month ? 500 : 5000);

    const url = '/api/leads?limit='+fetchLimit+'&offset=0'+scope+dateParams;
    const res = await AUTH.secureFetch(url);
    if (!res) return [];
    if (!res.ok) { showToast('Error del servidor: ' + res.status, 'error'); return []; }
    try {
      const data = await res.json();
      return Array.isArray(data) ? data : (data.data||data.leads||data.customers||[]);
    } catch (err) {
      console.error('fetchLeads parse error:', err);
      showToast('Error al procesar datos','error');
      return [];
    }
  }

  var __usersFromAPI=[];
  async function fetchUsersForFilters(){
    if(!AUTH.check())return null;
    const res=await AUTH.secureFetch('/api/users/agents?seccion=residencial');
    if(!res||!res.ok)return null;
    try{
      const data=await res.json();
      const users=data.agents||data.data||[];
      __usersFromAPI=users;
      // Poblar #liberar-agente-select con todos los agentes
      var liberarSel=document.getElementById('liberar-agente-select');
      if(liberarSel){
        var prevVal=liberarSel.value;
        liberarSel.innerHTML='<option value="">-- Selecciona agente --</option>';
        var getName=function(u){return(u.name||u.fullName||u.nombre||u.username||'').trim();};
        users.filter(function(u){var r=String(u.role||'').toLowerCase();return r.includes('agente')||r.includes('vendedor')||r.includes('agent');})
          .sort(function(a,b){return getName(a).localeCompare(getName(b));})
          .forEach(function(u){var n=getName(u);if(!n)return;var o=document.createElement('option');o.value=n;o.textContent=n;liberarSel.appendChild(o);});
        if(prevVal)liberarSel.value=prevVal;
      }
      return users;
    }catch(_){return null;}
  }
  async function fetchMonthsForFilters(){if(!AUTH.check())return null;const res=await AUTH.secureFetch('/api/leads/months?limit=120');if(!res||!res.ok)return null;try{const data=await res.json();return data.months||data.data||[];}catch(_){return null;}}

  /* ── RENDER ── */
  window.renderCostumerTable=function(items){__allLeadsData=normalizeLeads(items||[]);window.__allLeadsData=__allLeadsData;if(!__searchResultsOnly)__kpiLeadsData=__allLeadsData;currentPage=1;applyFilters();setTimeout(refreshFilterOptions,0);};

  function _fmtName(s){
    var parts=String(s||'').replace(/[._]/g,' ').replace(/\s+/g,' ').trim().split(' ').filter(Boolean);
    return parts.slice(0,2).map(function(w){return w.charAt(0).toUpperCase()+w.slice(1).toLowerCase();}).join(' ');
  }
  function refreshFilterOptions(){
    if(!__allLeadsData.length)return;
    const _ud=getUserData(),_role=String(_ud.role||'').toLowerCase();
    const _isAdm=isAdminOrBackoffice(_role),_isSup=isSupervisor(_role),_isAgt=isAgent(_role);
    const mercados=new Set(),meses=new Set();

    // ── TEAMS: fuente única = permisos (_teams del bootstrap) ──────────────
    // Solo se muestran equipos registrados en el sistema de usuarios.
    // Si un team se elimina/renombra en permisos, desaparece aquí automáticamente.
    const equipos=new Set();
    if(_teams&&_teams.length){
      _teams.forEach(function(t){if(t)equipos.add(t);});
    }

    // ── AGENTES: solo los que tienen team asignado en el sistema ──────────
    // Admin: todos los agentes con team. Supervisor/Agente: filtrado por su equipo.
    const agentes=new Set();
    if(__usersFromAPI&&__usersFromAPI.length){
      __usersFromAPI.forEach(function(u){
        var r=String(u.role||'').toLowerCase();
        var isAgentRole=r.includes('agente')||r.includes('vendedor')||r.includes('agent');
        if(!isAgentRole)return;
        var hasTeam=u.team&&String(u.team).trim()!=='';
        if(!hasTeam)return;
        // Supervisor: solo agentes de su team
        if(_isSup){
          var userTeam=String(_ud.team||_ud.supervisor||'').toUpperCase();
          var agentTeam=String(u.team||'').toUpperCase();
          if(!agentTeam.includes(userTeam)&&!userTeam.includes(agentTeam))return;
        }
        var n=_fmtName(u.name||u.fullName||u.nombre||u.username||'');
        if(n)agentes.add(n);
      });
    }

    // ── MERCADOS y MESES: siguen viniendo de los leads ────────────────────
    __allLeadsData.forEach(function(lead){
      if(lead.mercado)mercados.add(lead.mercado);
      var toYM=function(v){if(!v)return'';var s=String(v).trim();return s.length>=7?s.slice(0,7):'';};
      var fechas=[
        lead.dia_venta, lead.dia_instalacion,
        lead._raw&&lead._raw.fecha_contratacion,
        lead._raw&&lead._raw.creadoEn,
        lead._raw&&lead._raw.createdAt,
        lead._raw&&lead._raw.fecha_creacion,
      ].map(toYM).filter(function(f){return f&&f.length===7&&/^\d{4}-\d{2}$/.test(f);});
      fechas.forEach(function(f){meses.add(f);});
    });
    // Acumular meses persistentemente (nunca se encoge)
    meses.forEach(function(m){__allAvailableMonths.add(m);});
    function updateSelect(id,items){const el=document.getElementById(id);if(!el)return;const cur=el.value;el.innerHTML='<option value="">Todos</option>';Array.from(items).sort().forEach(function(v){const o=document.createElement('option');o.value=v;o.textContent=v;el.appendChild(o);});el.value=cur;}
    updateSelect('teamFilter',equipos);updateSelect('agentFilter',agentes);updateSelect('mercadoFilter',mercados);
    const monthEl=document.getElementById('monthFilter');
    if(monthEl){const cur=monthEl.value;monthEl.innerHTML='<option value="">Todos</option>';const mn=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];Array.from(__allAvailableMonths).sort().reverse().forEach(function(m){const o=document.createElement('option');const parts=m.split('-');o.value=m;o.textContent=mn[parseInt(parts[1],10)-1]+' '+parts[0];monthEl.appendChild(o);});monthEl.value=cur;}
  }
  window._refreshFilterOptions=refreshFilterOptions;

  /* ── FILTER ── */
  let applyFiltersTimer=null;
  function applyFiltersDebounced(){clearTimeout(applyFiltersTimer);applyFiltersTimer=setTimeout(applyFilters,350);}
  window.applyFilters=applyFilters;

  function applyFilters(){
    const search=getVal('costumer-search').toUpperCase();
    const svc=getVal('serviceFilter'),team=getVal('teamFilter'),agent=getVal('agentFilter'),mercado=getVal('mercadoFilter'),month=getVal('monthFilter'),from=getVal('dateFrom'),to=getVal('dateTo');
    const fVenta=getVal('fechaVentaFilter'),fInst=getVal('fechaInstFilter');
    const hoyStr=_ymd(new Date()),soloHoy=activeStatusTab==='hoy';

    // Si se borró el buscador y teníamos resultados de búsqueda, recargar el mes completo
    if(!search && __searchResultsOnly){
      __searchResultsOnly=false;
      (async function(){
        var data=await fetchBootstrap();
        if(data){_applyBootstrapFilters(data);window.renderCostumerTable(data.leads||[]);}
      })();
      return;
    }

    // Búsqueda: llamada directa al servidor con el término, ignora filtro de mes
    if(search && !__allDataLoaded){
      (async function(){
        var digits=search.replace(/\D/g,'');
        var qs=digits.length>=7
          ?'telefono='+encodeURIComponent(digits)
          :'nombre_cliente='+encodeURIComponent(search);
        var res=await AUTH.secureFetch('/api/leads?'+qs+'&limit=100');
        if(!res||!res.ok)return;
        try{
          var data=await res.json();
          __allDataLoaded=true;
          __searchResultsOnly=true;
          window.renderCostumerTable(data.data||[]);
          __allDataLoaded=false;
        }catch(_){__allDataLoaded=false;}
      })();
      return;
    }

    const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();
    const userName=String(ud.nombre||ud.name||ud.username||'').trim();
    const userUsername=String(ud.username||'').trim();
    const isAdm=isAdminOrBackoffice(role),isAgt=isAgent(role),isSup=isSupervisor(role);
    const vistaAdm=isAdminPuro(role);
    const d=new Date(),padZ=function(n){return String(n).padStart(2,'0');};
    const today=d.getFullYear()+'-'+padZ(d.getMonth()+1)+'-'+padZ(d.getDate());
    const curMon=d.getFullYear()+'-'+padZ(d.getMonth()+1);
    // Mes de referencia para detectar colchón: el filtro activo, o null (sin filtro = comparar fechas del lead)
    const refMes=month||null;
    // _es_colchon_route: cualquier lead con dia_instalacion en mes distinto a dia_venta
    __allLeadsData.forEach(function(lead){
      const isRoute=isColchonLead(lead,refMes);
      lead._es_colchon_route=isRoute;
      lead._es_colchon=isRoute;
    });


    __filteredLeads=__allLeadsData.filter(function(lead){
      // Supervisores SÍ pueden ver leads de oficina de su equipo
      if(!isAdm && !isSup){
        if(lead.status_grupo==='oficina')return false;
      }
      // Agentes solo ven sus propios leads
      if(isAgt){
        const normalize=function(s){return String(s||'').replace(/\./g,' ').trim().toLowerCase();};
        const agentMatch=normalize(lead.agente)===normalize(userName)||normalize(lead.agente)===normalize(userUsername)||normalize(lead.agenteNombre||'')===normalize(userName)||normalize(lead.agenteNombre||'')===normalize(userUsername);
        if(!agentMatch)return false;
      }
      // ══════════════════════════════════════════
      // FIX SUPERVISOR: comparación robusta
      // Usa las palabras del nombre y del team del usuario logueado
      // para matchear contra el campo supervisor del lead
      // ══════════════════════════════════════════
      else if(isSup){
        const leadSup = String(lead.supervisor || '').trim().toUpperCase();

        // Palabras clave del nombre del usuario (ej: "GUADALUPE SANTANA" → ["GUADALUPE","SANTANA"])
        // Convertir puntos a espacios para manejar usernames como "riquelmi.torres"
        const userNombreUpper = userName.replace(/\./g,' ').trim().toUpperCase();
        const userWords = userNombreUpper.split(/\s+/).filter(function(w){ return w.length >= 4; });

        // Palabras clave del team (ej: "TEAM GUADALUPE SANTANA" → ["GUADALUPE","SANTANA"])
        const userTeam = String(ud.team || '').trim().toUpperCase();
        const teamWords = userTeam.replace(/\bTEAM\b/g,'').trim().split(/\s+/).filter(function(w){ return w.length >= 4; });

        // Todas las keywords a buscar
        const keywords = userWords.concat(teamWords);

        // Normalización con la función existente como fallback
        const normLead = normalizeSupervisorName(leadSup);
        const normUser = normalizeSupervisorName(userNombreUpper);

        // Match si el campo supervisor del lead contiene ALGUNA keyword del usuario
        const keywordMatch = keywords.some(function(kw){ return leadSup.includes(kw); });
        // Match por normalizeSupervisorName
        const normMatch = normLead === normUser && normLead !== '';

        if(isSup) {
          // Debug solo para primeros 3 leads para no saturar consola
          if(__allLeadsData.indexOf(lead) < 3) {
          }
        }

        if(!keywordMatch && !normMatch) return false;
      }

      if(search){
        const searchDigits = search.replace(/\D/g,'');
        const normPhone = function(p){
          const d = String(p||'').replace(/\D/g,'');
          return d.length >= 10 ? d.slice(-10) : d;
        };
        if(searchDigits.length >= 7){
          const searchNorm = searchDigits.length >= 10 ? searchDigits.slice(-10) : searchDigits;
          const tel1 = normPhone(lead.telefono);
          const tel2 = normPhone(lead.telefono_alt);
          const phoneMatch = tel1.includes(searchNorm) || tel2.includes(searchNorm);
          if(phoneMatch) return true;
          const h = [lead.nombre_cliente,lead.numero_cuenta,lead.zip_code]
            .map(function(f){return String(f||'').toUpperCase();}).join('|');
          if(h.indexOf(search)===-1) return false;
        } else {
          const tel1raw = String(lead.telefono||'').toUpperCase();
          const tel2raw = String(lead.telefono_alt||'').toUpperCase();
          const tel1dig = normPhone(lead.telefono);
          const tel2dig = normPhone(lead.telefono_alt);
          const h = [
            lead.nombre_cliente, lead.numero_cuenta, lead.zip_code,
            tel1raw, tel2raw, tel1dig, tel2dig
          ].map(function(f){return String(f||'').toUpperCase();}).join('|');
          if(h.indexOf(search)===-1) return false;
        }
      }
      if(svc){const svcUp=svc.toUpperCase();const inSvc=String(lead.servicios||'').toUpperCase().indexOf(svcUp)!==-1;const inTipo=String(lead.tipo_servicio||'').toUpperCase().indexOf(svcUp)!==-1;if(!inSvc&&!inTipo)return false;}
      if(team && !_teamMatches(lead, team)) return false;
      if(agent){
        const normA=function(s){return String(s||'').replace(/[._]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().split(' ').filter(Boolean).slice(0,2).join(' ');};
        const agentOk=normA(lead.agente)===normA(agent)||normA(lead.agenteNombre||'')===normA(agent)||normA(lead.createdBy||'')===normA(agent);
        if(!agentOk)return false;
      }
      if(mercado&&lead.mercado!==mercado)return false;

      if(activeStatusTab&&activeStatusTab!=='all'){
        if(soloHoy){if(String(lead.dia_venta||'').slice(0,10)!==hoyStr)return false;}
        else if(activeStatusTab==='active_hoy'){if(!esInstalaHoy(lead,hoyStr))return false;}
        else if(vistaAdm&&_TABS_POR_STATUS[activeStatusTab]){
          // Pending incluye las reprogramadas pendientes (siguen sin instalarse).
          const g=grupoStatus(lead),quiere=_TABS_POR_STATUS[activeStatusTab];
          if(g!==quiere&&!(quiere==='pending'&&g==='reprog_pend'))return false;
        }
        else if(activeStatusTab==='colchon'){if(!lead._es_colchon_route)return false;}
        else if(activeStatusTab==='completed'){if(lead.status_grupo!=='completed')return false;}
        else if(activeStatusTab==='pending'){if(lead.status_grupo!=='pending')return false;}
        else{if(lead.status_grupo!==activeStatusTab)return false;}
      }

      // Mes = mes de instalación (ver mesRef); la pestaña Colchón deja solo las vendidas antes.
      // La pestaña Hoy no mira el mes: una venta de hoy puede instalarse el mes que viene.
      if(month && !__searchResultsOnly && !soloHoy && activeStatusTab!=='active_hoy' && mesRef(lead)!==month)return false;
      // Día exacto de venta / de instalación (calendarios junto al Mes).
      if(fVenta && String(lead.dia_venta||'').slice(0,10)!==fVenta)return false;
      if(fInst && String(lead.dia_instalacion||'').slice(0,10)!==fInst)return false;

      if(from&&to){const ref=fechaRef(lead);if(!ref)return false;const ld=new Date(ref);if(ld<new Date(from))return false;if(ld>new Date(to+'T23:59:59'))return false;}
      return true;
    });

    __filteredLeads.sort(function(a,b){return String(fechaRef(b)).localeCompare(String(fechaRef(a)));});
    ordenarLeads();
    currentPage=1;renderTableRows();updateKPIs();setTimeout(refreshFilterOptions,0);
  }

  /* ── ORDEN POR COLUMNA (cabecera de la tabla, th[data-orden]) ── */
  const ORDEN={
    cliente:function(l){return String(l.nombre_cliente||'').toLowerCase();},
    contacto:function(l){return String(l.telefono||'');},
    servicio:function(l){return String(Array.isArray(l.servicios)?l.servicios.join(' '):l.servicios||'').toLowerCase();},
    logistica:function(l){return String(l.dia_venta||'');},
    estatus:function(l){return String(l.status||'');},
    comision:function(l){return String(l.status_comision||'');},
    riesgo:function(l){return({bajo:1,medio:2,alto:3})[l.riesgo_cx]||0;},
    puntos:function(l){const n=parseFloat(String(l.puntaje==null?'':l.puntaje).replace(',','.'));return isNaN(n)?-1:n;}
  };
  function ordenarLeads(){
    const f=ORDEN[ordenCol];if(!f)return;
    __filteredLeads.sort(function(a,b){const x=f(a),y=f(b);return(x<y?-1:x>y?1:0)*ordenDir;});
  }
  function pintarOrden(){
    document.querySelectorAll('.cl-table th[data-orden]').forEach(function(th){
      const act=th.dataset.orden===ordenCol;
      th.setAttribute('aria-sort',act?(ordenDir>0?'ascending':'descending'):'none');
      const i=th.querySelector('i');if(i)i.className='ph '+(act?(ordenDir>0?'ph-caret-up':'ph-caret-down'):'ph-caret-up-down');
    });
  }
  window.ordenarPor=function(col){
    if(ordenCol===col){if(ordenDir>0)ordenDir=-1;else{ordenCol=null;ordenDir=1;}}   // asc → desc → sin orden
    else{ordenCol=col;ordenDir=1;}
    if(ordenCol)ordenarLeads();else applyFilters();
    pintarOrden();currentPage=1;renderTableRows();
  };

  /* ── STATUS CONFIG ── */
  const STATUS_CFG={completed:{label:'Completed',cls:'badge-active'},active:{label:'Completed',cls:'badge-active'},oficina:{label:'Oficina',cls:'badge-oficina'},pending:{label:'Pending',cls:'badge-pending'},reserva:{label:'Reserva',cls:'badge-pending'},cancelled:{label:'Cancelled',cls:'badge-cancelled'},hold:{label:'Hold',cls:'badge-hold'},rescheduled:{label:'Rescheduled',cls:'badge-hold'},reasignada:{label:'Reasignada',cls:'badge-hold'},pending_rp:{label:'Reprogramada pendiente',cls:'badge-pending'}};

  function badgeHTML(status,isColchon){
    const cfg=STATUS_CFG[status]||{label:status,cls:'badge-hold'};
    const statusBadge='<span class="cl-badge '+cfg.cls+'">'+escHTML(cfg.label)+'</span>';
    if(isColchon){return statusBadge+'<span class="cl-colchon">Colchón</span>';}
    return statusBadge;
  }

  function statusCellHTML(leadId,currentStatus,isColchon){
    const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();
    if(!isAdminOrBackoffice(role))return badgeHTML(currentStatus,isColchon);
    const lidStr=String(leadId);
    const cfg=STATUS_CFG[currentStatus]||{cls:'badge-hold'};
    // «active» es sinónimo antiguo de completed: sin esto la lista no encontraba su opción y
    // mostraba «Pending» (la primera) en una venta activa.
    const _cur=currentStatus==='active'?'completed':currentStatus;
    const allOpts=isAdminPuro(role)
      // Administradores (8-dic-2026): + Reasignada y Reprogramada (abre el calendario).
      ?(currentStatus===STATUS_REPROG?[{value:STATUS_REPROG,label:'Reprogramada pendiente'}]:[]).concat([{value:'pending',label:'Pending'},{value:'completed',label:'Active'},{value:'hold',label:'Hold'},{value:'reasignada',label:'Reasignada'},{value:'reprogramada',label:'Reprogramada'},{value:'cancelled',label:'Cancelled'},{value:'oficina',label:'Oficina'},{value:'reserva',label:'Reserva'}])
      :[{value:'pending',label:'Pending'},{value:'completed',label:'Completed'},{value:'cancelled',label:'Cancelled'},{value:'hold',label:'Hold'},{value:'oficina',label:'Oficina'},{value:'reserva',label:'Reserva'}];
    const opts=allOpts.map(function(o){return'<option value="'+o.value+'"'+(o.value===_cur?' selected':'')+'>'+o.label+'</option>';}).join('');
    const colchonAttr=isColchon?' data-is-colchon="1"':'';
    const colchonChip=isColchon?'<span class="cl-colchon">Colchón</span>':'';
    return'<select class="cl-sel '+cfg.cls+(isColchon?' colchon-select':'')+'" data-lead-id="'+escHTML(lidStr)+'"'+colchonAttr+' data-act="inline-status" aria-label="Cambiar status">'+opts+'</select>'+colchonChip;
  }

  /* ── STATUS COMISIÓN: el status que mueve el CRM (KPIs, comisión, semáforo, llamadas) ── */
  function statusComisionCellHTML(leadId,valor,isColchon){
    const v=LISTA_COMISION.indexOf(valor)>=0?valor:'';
    const colchonChip=isColchon?'<span class="cl-colchon">Colchón</span>':'';
    const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();
    if(!isAdminOrBackoffice(role))return'<span class="cl-badge '+comisionCls(v)+'">'+(v?escHTML(v):'—')+'</span>'+colchonChip;
    const opts=(v?'':'<option value="" selected disabled>—</option>')+
      LISTA_COMISION.map(function(o){return'<option class="'+comisionCls(o)+'" value="'+o+'"'+(o===v?' selected':'')+'>'+o+'</option>';}).join('');
    return'<select class="cl-sel cl-sel-sis '+comisionCls(v)+(isColchon?' colchon-select':'')+'" data-lead-id="'+escHTML(String(leadId))+'" data-act="inline-stcom" aria-label="Cambiar status de comisión">'+opts+'</select>'+colchonChip;
  }

  /* ── RIESGO CX ──
     Pone el color de salida del semáforo de clientes (CRM_PYTHON/casos.py):
     bajo = verde, medio = amarillo, alto = rojo. Mientras nadie lo fija a mano
     sigue al status (completed → bajo, pending → medio, cancelled → alto). */
  const RIESGO_CX={bajo:'Bajo',medio:'Medio',alto:'Alto'};
  function riesgoCxCellHTML(leadId,riesgo,manual){
    const r=RIESGO_CX[riesgo]?riesgo:'';
    const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();
    const auto=r&&!manual?'<span class="cl-auto" title="Sigue al status hasta que backoffice lo fije">automático</span>':'';
    if(!isAdminOrBackoffice(role)){
      return '<span class="cl-badge rcx-'+(r||'nada')+'">'+(r?RIESGO_CX[r]:'—')+'</span>';
    }
    let opts=(r?'':'<option value="" selected>—</option>')+
      ['bajo','medio','alto'].map(function(v){return'<option value="'+v+'"'+(v===r?' selected':'')+'>'+RIESGO_CX[v]+'</option>';}).join('');
    if(r&&manual)opts+='<option value="auto">Automático</option>';
    return'<select class="cl-sel rcx-'+(r||'nada')+'" data-lead-id="'+escHTML(String(leadId))+'" data-act="inline-riesgo" aria-label="Cambiar Riesgo CX">'+opts+'</select>'+auto;
  }
  window.inlineRiesgoCxChange=async function(selectEl){
    const leadId=selectEl.dataset.leadId,v=selectEl.value;
    const lead=__allLeadsData.find(function(l){return String(l._id)===leadId;});
    if(!lead||!v)return;
    if(String(leadId).startsWith('tmp-')){showToast('Este lead no tiene ID válido — recarga la página','error');return;}
    const previo=lead.riesgo_cx,previoManual=lead.riesgo_cx_manual;
    selectEl.disabled=true;
    const res=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(leadId)+'/riesgo-cx',{method:'PUT',body:JSON.stringify({riesgo_cx:v})});
    selectEl.disabled=false;
    if(res&&res.ok){
      const d=await res.json().catch(function(){return{};});
      lead.riesgo_cx=d.riesgo_cx||v;lead.riesgo_cx_manual=!!d.riesgo_cx_manual;
      const td=selectEl.closest('[data-celda],td');if(td)td.innerHTML=riesgoCxCellHTML(leadId,lead.riesgo_cx,lead.riesgo_cx_manual);
      showToast('Riesgo CX: '+(RIESGO_CX[lead.riesgo_cx]||lead.riesgo_cx)+(lead.riesgo_cx_manual?'':' (automático)')+' · el semáforo empieza a contar ✓','ok');
    }else if(res){
      const e=await res.json().catch(function(){return{};});
      selectEl.value=previo||'';lead.riesgo_cx=previo;lead.riesgo_cx_manual=previoManual;
      showToast(e.detail||'No se pudo cambiar el Riesgo CX','error');
    }
  };

  /* ── LISTA DEL STATUS DE COMISIÓN ──
     Mismo orden y colores que la columna SISTEMA de la hoja de comisiones (clases sis-* en
     clientes.css), más OFICINA, RESERVA y REPRO del CRM. Ver CRM_PYTHON/estado_comision.py. */
  const LISTA_COMISION=['ACTIVE','CANCEL','COLLECTION','HOLD','IL','FES','REC AUD','CHECK','CXNC','EDAB','ACTIVE BY SYSTEM','CHB ALERT','CUENTA SUSPENDIDA','CASO PTE','CHB','CANCEL BY SYSTEM','SNAR','NO SE PUEDE VALIDAR','ACTIVE BY FASTGM','NEXT PAY','PENDING','OFICINA','RESERVA','REPRO','CHARGEBACK'];
  const COLOR_COMISION={
    'ACTIVE':'verde','ACTIVE BY SYSTEM':'verde-osc','ACTIVE BY FASTGM':'verde-osc',
    'CANCEL':'rojo','CANCEL BY SYSTEM':'rojo','CHARGEBACK':'rojo','NO SE PUEDE VALIDAR':'rojo-osc','CASO PTE':'rojo-osc',
    'HOLD':'amarillo','COLLECTION':'amarillo','NEXT PAY':'amarillo',
    'CXNC':'azul','PENDING':'azul','FES':'morado',
    'CUENTA SUSPENDIDA':'naranja','CHB':'naranja','CHB ALERT':'naranja','OFICINA':'oficina'
  };
  function comisionCls(v){return v?'sis-'+(COLOR_COMISION[v]||'gris'):'';}

  /* ── Auditoría de llamadas (js/componentes/auditoria-cliente.js) ──
     Si el cliente tiene llamadas auditadas (por teléfono o No. de cuenta), «Acción» lleva el botón
     de audífonos de diadema (SVG propio: el de Phosphor no se reconocía). Lo ve todo el que ve la
     lista, solo en sus clientes (el servidor decide por cliente). Punto rojo: alguna con faltas. */
  function audBoton(lead,lid){
    const a=window.AudCliente&&window.AudCliente.tiene(lid);
    if(!a)return'';
    const t='Llamadas auditadas: '+a.llamadas+(a.faltas?' · '+a.faltas+(a.faltas===1?' falta':' faltas'):' · sin faltas');
    return'<button type="button" class="cl-accion cl-accion-aud'+(a.faltas?' cl-aud-falta':'')+'" data-act="auditoria" data-lid="'+lid+'" title="'+escHTML(t)+'" aria-label="'+escHTML(t)+'"><svg class="aud-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg></button>';
  }
  window.abrirAuditoriaCliente=function(lid){
    const lead=(__allLeadsData||[]).find(function(l){return String(l._id)===String(lid);});
    if(lead&&window.AudCliente)window.AudCliente.abrir(lead);
  };
  document.addEventListener('auditoria:vinculos',function(){renderTableRows();});

  /* ── Interacción del maestro-detalle (tarjetas, filtros plegables, orden y alto) ── */
  function _initMaestro(){
    const lista=document.getElementById('costumer-tbody');
    if(lista){
      lista.addEventListener('click',function(e){const c=e.target.closest('.cl-card');if(c)seleccionarCliente(c.dataset.id,false);});
      lista.addEventListener('dblclick',function(e){const c=e.target.closest('.cl-card');if(c)window.toggleRowExpand(c.dataset.id);});
      // ↑/↓ recorren la lista, Inicio/Fin van a los extremos.
      lista.addEventListener('keydown',function(e){
        const cards=Array.from(lista.querySelectorAll('.cl-card'));if(!cards.length)return;
        let i=cards.findIndex(function(c){return c.dataset.id===__selLid;});
        if(e.key==='ArrowDown')i=Math.min(cards.length-1,i+1);
        else if(e.key==='ArrowUp')i=Math.max(0,i-1);
        else if(e.key==='Home')i=0;
        else if(e.key==='End')i=cards.length-1;
        else return;
        e.preventDefault();seleccionarCliente(cards[i].dataset.id,true);
      });
    }

    // Filtros avanzados: se pliegan; el botón muestra cuántos hay puestos.
    const btnF=document.getElementById('cl-btn-filtros'),panelF=document.getElementById('cl-filtros-mas'),nF=document.getElementById('cl-filtros-n');
    if(btnF&&panelF){
      btnF.addEventListener('click',function(){const abrir=panelF.hidden;panelF.hidden=!abrir;btnF.setAttribute('aria-expanded',abrir?'true':'false');btnF.classList.toggle('is-active',abrir);_ajustarAlto();});
      const contar=function(){
        const n=['serviceFilter','teamFilter','agentFilter','mercadoFilter','monthFilter','fechaVentaFilter','fechaInstFilter','ordenSelect']
          .filter(function(id){const el=document.getElementById(id);if(!el||!el.value)return false;
          // El mes en curso viene puesto por defecto: no cuenta como filtro.
          if(id==='monthFilter'){const d=new Date();return el.value!==d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
          return true;}).length;
        if(nF){nF.hidden=!n;nF.textContent=n;}
        btnF.title=n?('Más filtros · '+n+(n===1?' activo':' activos')):'Más filtros';
      };
      panelF.addEventListener('change',contar);panelF.addEventListener('input',contar);
      setTimeout(contar,1500);
    }

    // Orden de la lista (antes: clic en la cabecera de la tabla).
    const ord=document.getElementById('ordenSelect');
    if(ord)ord.addEventListener('change',function(){
      const p=String(ord.value||'').split(':');
      ordenCol=p[0]||null;ordenDir=p[1]==='desc'?-1:1;
      if(ordenCol)ordenarLeads();else{applyFilters();return;}
      currentPage=1;renderTableRows();
    });

    // Pestañas de status: la flecha desplaza las que no caben.
    const tabs=document.getElementById('quickStatusChips'),mas=document.getElementById('cl-tabs-mas'),menos=document.getElementById('cl-tabs-menos');
    if(tabs&&mas){
      const flecha=function(){
        mas.hidden=tabs.scrollLeft+tabs.clientWidth>=tabs.scrollWidth-2;
        if(menos)menos.hidden=tabs.scrollLeft<=2;
      };
      mas.addEventListener('click',function(){tabs.scrollBy({left:160,behavior:'smooth'});});
      if(menos)menos.addEventListener('click',function(){tabs.scrollBy({left:-160,behavior:'smooth'});});
      tabs.addEventListener('scroll',flecha,{passive:true});
      if(window.ResizeObserver)new ResizeObserver(flecha).observe(tabs);
      flecha();
    }

    // Alto: los dos paneles llenan la ventana bajo la barra de arriba y cada uno se desplaza solo.
    window.addEventListener('resize',_ajustarAlto);
    _ajustarAlto();setTimeout(_ajustarAlto,400);
  }
  function _ajustarAlto(){
    const m=document.getElementById('cl-maestro');if(!m)return;
    if(window.matchMedia('(max-width:900px)').matches){m.style.removeProperty('--cl-alto');return;}
    // Administradores: los dos paneles miden lo que mide la columna derecha (resumen + ficha +
    // gráfica por día), así la lista corta justo donde termina la gráfica, sin blanco debajo.
    if(document.body.classList.contains('cl-vista-admin')){
      const det=document.getElementById('cl-panel-det');
      if(det){
        let h=0;
        Array.prototype.forEach.call(det.children,function(c){
          if(c.hidden||c.offsetParent===null)return;
          const cs=getComputedStyle(c);
          if(cs.position==='absolute'||cs.position==='fixed')return;   // adornos (guirnalda) flotan encima
          h+=c.offsetHeight+parseFloat(cs.marginTop||0)+parseFloat(cs.marginBottom||0);
        });
        const ds=getComputedStyle(det);
        h+=parseFloat(ds.paddingTop||0)+parseFloat(ds.paddingBottom||0)+parseFloat(ds.borderTopWidth||0)+parseFloat(ds.borderBottomWidth||0);
        m.style.setProperty('--cl-alto',Math.max(520,Math.ceil(h))+'px');
        return;
      }
    }
    const top=m.getBoundingClientRect().top+window.scrollY;
    m.style.setProperty('--cl-alto',Math.max(520,window.innerHeight-top-16)+'px');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',_initMaestro);else _initMaestro();
  window._clAjustarAlto=_ajustarAlto;

  /* ── LISTA DE TARJETAS + FICHA DEL CLIENTE (rediseño maestro-detalle, 24-nov-2026) ──
     A la izquierda una tarjeta por cliente en #costumer-tbody (mismo id que tenía el <tbody>);
     a la derecha la ficha del seleccionado en #cl-detalle. Los cambios de status, comisión y
     Riesgo CX se hacen desde la ficha con las mismas funciones inline de siempre. */
  let __selLid=null;
  // Botón Actualizar de la cabecera de la ficha (el clic lo atiende el listener de #refresh-table).
  const BTN_ACTUALIZAR='<button id="refresh-table" type="button" class="cl-btn"><i class="ph ph-arrows-clockwise" aria-hidden="true"></i><span>Actualizar</span></button>';
  function _esColchon(lead){const _dv7=String(lead.dia_venta||'').slice(0,7),_di7=String(lead.dia_instalacion||'').slice(0,7);return !!lead._es_colchon_route||!!(_dv7&&_di7&&_dv7!==_di7);}
  function _iniciales(n){return(String(n||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(function(w){return w.charAt(0);}).join('')||'?').toUpperCase();}
  function _servArr(lead){var s=lead.servicios;if(Array.isArray(s))return s.map(function(x){return String(x||'').trim();}).filter(Boolean);var str=String(s||'').trim();return str?[str]:[];}
  function _ptsNum(lead){if(lead.puntaje===''||lead.puntaje===null||lead.puntaje===undefined)return null;const n=parseFloat(String(lead.puntaje).replace(',','.'));return isNaN(n)?null:n;}
  function _ptsCls(p){return p===null?'cl-pts-nada':p>=1?'cl-pts-alto':p>=0.5?'cl-pts-medio':'cl-pts-bajo';}
  const _LBL_STATUS={active:'Active',pending:'Pending',reprog_pend:'Reprog. pendiente',hold:'Hold',reasignada:'Reasignada',oficina:'Oficina',reserva:'Reserva',cancelled:'Cancelled',rescheduled:'Repro'};
  function _badgeStatus(lead){const g=grupoStatus(lead);return'<span class="cl-badge cl-stv cl-stv-'+escHTML(g)+'" title="Status de la venta">'+escHTML(_LBL_STATUS[g]||g)+'</span>';}
  function _badgeComision(valor){const v=LISTA_COMISION.indexOf(valor)>=0?valor:'';return'<span class="cl-badge '+(v?comisionCls(v):'cl-badge-nada')+'">'+(v?escHTML(v):'Sin status')+'</span>';}
  function _mesLargo(ym){if(!/^\d{4}-\d{2}$/.test(ym||''))return'—';const p=ym.split('-');const t=new Date(+p[0],+p[1]-1,1).toLocaleDateString('es-MX',{month:'short',year:'numeric'}).replace('.','');return t.charAt(0).toUpperCase()+t.slice(1);}
  function _txt(x){const s=String(x==null?'':x).trim();return s&&s.toUpperCase()!=='N/A'?escHTML(s):'<span class="cl-nada">—</span>';}

  /* Color propio de cada agente (siempre el mismo para el mismo nombre): tinte claro + tinta
     oscura del mismo tono, para que el avatar diga de quién es la venta de un vistazo. */
  const COLORES_AGENTE=[['#dbeafe','#1e3a8a'],['#dcfce7','#14532d'],['#fef3c7','#78350f'],['#fce7f3','#831843'],['#ede9fe','#4c1d95'],
    ['#ccfbf1','#134e4a'],['#ffedd5','#7c2d12'],['#e0e7ff','#312e81'],['#fae8ff','#701a75'],['#e2e8f0','#1e293b']];
  function _colorAgente(nombre){
    const s=_stripAccents(String(nombre||'').toLowerCase().replace(/[._]/g,' ').replace(/\s+/g,' ').trim());
    if(!s)return['#eef1f3','#8a979f'];
    let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;
    return COLORES_AGENTE[h%COLORES_AGENTE.length];
  }
  function _diaCorto(v){const s=String(v||'').slice(0,10);return/^\d{4}-\d{2}-\d{2}$/.test(s)?_fechaCorta(s):'';}

  function cardHTML(lead){
    const lid=String(lead._id),isCol=_esColchon(lead),st=String(lead.status_grupo||'pending'),sel=lid===__selLid;
    const pts=_ptsNum(lead),col=_colorAgente(lead.agente),tel=lead.telefono?normalizePhoneNumber(lead.telefono):'';
    const telFmt=tel.length===10?tel.slice(0,3)+'-'+tel.slice(3,6)+'-'+tel.slice(6):tel;
    const dv=_diaCorto(lead.dia_venta),di=_diaCorto(lead.dia_instalacion);
    const merc=String(lead.mercado||'').trim().toUpperCase();
    return'<button type="button" role="option" aria-selected="'+sel+'" tabindex="'+(sel?'0':'-1')+'" data-id="'+escHTML(lid)+'" class="cl-card st-'+escHTML(st)+(isCol?' cl-es-colchon':'')+(sel?' is-sel':'')+'">'+
      '<span class="cl-card-av" style="background:'+col[0]+';color:'+col[1]+'" title="'+escHTML(lead.agente||'Sin agente')+'" aria-hidden="true">'+escHTML(lead.agente?_iniciales(lead.agente):'?')+'</span>'+
      '<span class="cl-card-txt">'+
        '<span class="cl-nombre">'+
          (isCol?'<i class="ph ph-bed cl-ico-colchon" title="Venta colchón"></i>':'')+
          '<span class="cl-nombre-txt">'+escHTML(lead.nombre_cliente)+'</span>'+
          (_hasUnreadNotes(lead)?'<span class="cl-sin-leer unread-note-dot" title="Nota sin leer"></span>':'')+
        '</span>'+
        '<span class="cl-card-agente"><span>'+escHTML(lead.agente||'Sin agente')+'</span>'+(telFmt?'<span class="cl-card-tel">'+escHTML(telFmt)+'</span>':'')+'</span>'+
      '</span>'+
      '<span class="cl-card-pts '+_ptsCls(pts)+'"><b>'+(pts!==null?escHTML(pts.toFixed(2)):'—')+'</b><small>pts</small></span>'+
      '<span class="cl-card-pie">'+
        (esVistaAdmin()?_badgeStatus(lead):'')+
        _badgeComision(lead.status_comision)+
        (merc&&merc!=='N/A'?'<span class="cl-card-merc">'+escHTML(merc)+'</span>':'')+
        '<span class="cl-card-fechas" title="Día de venta → día de instalación">'+
          '<span><em>V</em>'+(dv?escHTML(dv):'—')+'</span><i class="ph ph-caret-right" aria-hidden="true"></i><span><em>I</em>'+(di?escHTML(di):'—')+'</span>'+
        '</span>'+
      '</span>'+
    '</button>';
  }

  function detalleHTML(lead){
    const lid=String(lead._id),isCol=_esColchon(lead),pts=_ptsNum(lead);
    const tel=lead.telefono?normalizePhoneNumber(lead.telefono):'';
    const alt=lead.telefono_alt?normalizePhoneNumber(lead.telefono_alt):'';
    const img=_safeImgUrl(lead.imagen_url);
    const notas=Array.isArray(lead.notas)?lead.notas.length:0;
    const servicios=_servArr(lead);
    function tarjeta(ico,titulo,cuerpo){return'<section class="cl-det-card"><h3><i class="ph '+ico+'" aria-hidden="true"></i>'+titulo+'</h3>'+cuerpo+'</section>';}
    function dato(lbl,val){return'<div class="cl-dato"><dt>'+lbl+'</dt><dd>'+val+'</dd></div>';}
    function cifra(lbl,val){return'<div class="cl-cifra"><span class="cl-cifra-lbl">'+lbl+'</span><div class="cl-cifra-val">'+val+'</div></div>';}
    const nivel=pts===null?'Sin puntaje':pts>=1?'Puntaje alto':pts>=0.5?'Puntaje medio':'Puntaje bajo';
    return''+
      '<header class="cl-det-cab">'+
        '<span class="cl-avatar cl-avatar-xl" aria-hidden="true">'+escHTML(_iniciales(lead.nombre_cliente))+'</span>'+
        '<div class="cl-det-tit">'+
          '<span class="cl-det-eti">Cliente'+(isCol?' · <span class="cl-colchon-eti"><i class="ph ph-bed" aria-hidden="true"></i> Venta colchón</span>':'')+'</span>'+
          '<h2 class="cl-det-nombre">'+escHTML(lead.nombre_cliente)+'</h2>'+
          '<span class="cl-det-agente">'+escHTML(lead.agente||'Sin agente')+'</span>'+
        '</div>'+
        '<div class="cl-det-acc">'+
          _badgeComision(lead.status_comision)+
          audBoton(lead,lid)+
          '<button type="button" class="cl-btn-sec cl-btn-editar" data-act="toggle-row" data-lid="'+lid+'"><i class="ph ph-pencil-simple" aria-hidden="true"></i><span>Editar</span></button>'+
          '<button type="button" class="cl-btn-icono cl-btn-borrar" data-act="del-lead" data-lid="'+lid+'" title="Eliminar cliente" aria-label="Eliminar cliente"><i class="ph ph-trash" aria-hidden="true"></i></button>'+
          BTN_ACTUALIZAR+
        '</div>'+
      '</header>'+
      '<div class="cl-det-cifras">'+
        cifra('Status comisión','<div data-celda>'+statusComisionCellHTML(lid,lead.status_comision,false)+'</div>')+
        cifra('Estatus','<div data-celda>'+statusCellHTML(lid,lead.status,false)+'</div>')+
        cifra('Riesgo CX','<div data-celda>'+riesgoCxCellHTML(lid,lead.riesgo_cx,lead.riesgo_cx_manual)+'</div>')+
        cifra('Puntos','<span class="cl-pts cl-pts-xl '+_ptsCls(pts)+'">'+(pts!==null?escHTML(String(lead.puntaje)):'—')+'</span>')+
        cifra('Mes','<span class="cl-cifra-txt">'+escHTML(_mesLargo(mesRef(lead)))+'</span>')+
      '</div>'+
      '<div class="cl-det-grid">'+
        tarjeta('ph-phone','Contacto & Dirección',
          '<div class="cl-tel-xl">'+(tel?escHTML(tel):'<span class="cl-nada">Sin teléfono</span>')+'</div>'+
          (alt&&alt!==tel?'<div class="cl-tel-alt">Alterno: '+escHTML(alt)+'</div>':'')+
          '<p class="cl-dir-xl">'+_txt(lead.direccion)+'</p>'+
          '<dl class="cl-datos">'+dato('ZIP',_txt(lead.zip_code))+'</dl>')+
        tarjeta('ph-wifi-high','Servicio & Detalle',
          '<div class="cl-tags cl-tags-xl">'+(servicios.map(function(sv){return'<span class="cl-tag">'+escHTML(sv)+'</span>';}).join('')||'<span class="cl-nada">Sin servicio</span>')+
            (lead.sistema&&lead.sistema!=='N/A'?'<span class="cl-tag cl-tag-sis">'+escHTML(lead.sistema)+'</span>':'')+'</div>'+
          '<dl class="cl-datos">'+dato('Tipo',_txt(lead.tipo_servicio))+dato('Mercado',_txt(lead.mercado))+dato('No. cuenta','<span class="cl-num">'+_txt(lead.numero_cuenta)+'</span>')+'</dl>')+
        tarjeta('ph-calendar-check','Fechas clave',
          '<dl class="cl-datos cl-datos-fechas">'+dato('Día de venta',escHTML(fmtDate(lead.dia_venta)))+dato('Día de instalación',escHTML(fmtDate(lead.dia_instalacion)))+dato('Colchón',isCol?'Sí':'No')+'</dl>')+
        tarjeta('ph-credit-card','Pago & Riesgo',
          '<dl class="cl-datos">'+dato('Autopago',_txt(lead.autopago))+dato('Riesgo',lead.riesgo?'<span class="cl-tag cl-tag-riesgo cl-riesgo-'+escHTML(String(lead.riesgo).toLowerCase())+'">'+escHTML(lead.riesgo)+'</span>':'<span class="cl-nada">—</span>')+'</dl>')+
        tarjeta('ph-user-circle','Asesor',
          '<div class="cl-asesor"><span class="cl-avatar" style="background:'+_colorAgente(lead.agente)[0]+';color:'+_colorAgente(lead.agente)[1]+';border-color:transparent" aria-hidden="true">'+escHTML(lead.agente?_iniciales(lead.agente):'?')+'</span><div><strong>'+_txt(lead.agente)+'</strong><span>'+_txt(fmtSupervisor(lead.supervisor))+'</span></div></div>'+
          '<dl class="cl-datos">'+dato('Motivo',_txt(lead.motivo_llamada))+'</dl>')+
        tarjeta('ph-chart-bar','Resumen',
          '<div class="cl-resumen-pts"><span class="cl-pts-grande">'+(pts!==null?escHTML(pts.toFixed(2)):'—')+'</span><small>pts</small></div>'+
          '<div class="cl-barra" role="img" aria-label="'+nivel+'"><span class="'+_ptsCls(pts)+'" style="width:'+(pts===null?0:Math.min(100,Math.round(pts/1.5*100)))+'%"></span></div>'+
          '<dl class="cl-datos">'+dato('Nivel',nivel)+dato('Notas',notas?notas+(notas===1?' nota':' notas')+(_hasUnreadNotes(lead)?' · <span class="cl-nueva">nueva</span>':''):'Sin notas')+'</dl>'+
          (img?'<button type="button" class="cl-comprobante" data-act="lb-src" data-src="'+escHTML(img)+'"><img src="'+escHTML(img)+'" alt="Imagen del cliente" loading="lazy"><span><i class="ph ph-magnifying-glass" aria-hidden="true"></i> Ver imagen</span></button>':''))+
      '</div>';
  }

  function pintarDetalle(){
    const box=document.getElementById('cl-detalle');if(!box)return;
    const lead=__selLid?(__allLeadsData||[]).find(function(l){return String(l._id)===__selLid;}):null;
    box.innerHTML=lead?detalleHTML(lead):'<div class="cl-det-vacio"><i class="ph ph-users" aria-hidden="true"></i><strong>Ningún cliente seleccionado</strong><span>Elige un cliente de la lista para ver su ficha.</span>'+BTN_ACTUALIZAR+'</div>';
  }

  function seleccionarCliente(lid,conFoco){
    __selLid=String(lid);
    document.querySelectorAll('#costumer-tbody .cl-card').forEach(function(c){
      const on=c.dataset.id===__selLid;
      c.classList.toggle('is-sel',on);c.setAttribute('aria-selected',on?'true':'false');c.tabIndex=on?0:-1;
      if(on&&conFoco){c.focus({preventScroll:true});c.scrollIntoView({block:'nearest'});}
    });
    pintarDetalle();
    const det=document.getElementById('cl-detalle');if(det)det.scrollTop=0;
    // En pantallas angostas la ficha va debajo de la lista: llevarla a la vista.
    if(!conFoco&&window.matchMedia('(max-width:900px)').matches){const p=document.getElementById('cl-panel-det');if(p)p.scrollIntoView({behavior:'smooth',block:'start'});}
  }

  function renderTableRows(){
    const lista=document.getElementById('costumer-tbody');if(!lista)return;
    const total=__filteredLeads.length,ps=pageSize===99999?total:pageSize,start=(currentPage-1)*ps,paged=__filteredLeads.slice(start,start+ps);
    if(!paged.length){
      __selLid=null;
      lista.innerHTML='<div class="cl-vacia-box"><i class="ph ph-magnifying-glass" aria-hidden="true"></i><strong>Sin resultados</strong><span>Prueba con otros filtros o limpia la búsqueda.</span></div>';
    }else{
      // Se conserva el cliente elegido mientras siga en la página; si no, el primero.
      if(!__selLid||!paged.some(function(l){return String(l._id)===__selLid;}))__selLid=String(paged[0]._id);
      lista.innerHTML=paged.map(cardHTML).join('');
    }
    pintarDetalle();
    if(window.AudCliente&&paged.length)window.AudCliente.pedir(paged.map(function(l){return String(l._id);}));
    window._openCostumerImgLightbox=function(src){
      var ov=document.createElement('div');
      // z-index por encima del modal "Editar cliente" (10000) y del aviso superior
      // de casos (99999): con 9999 la imagen se abría detrás y no se veía.
      ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,0.88);z-index:100001;display:flex;align-items:center;justify-content:center;cursor:zoom-out;padding:20px;';
      // createElement en vez de innerHTML: .src toma el valor como dato y nunca lo
      // interpreta como HTML, así una URL con comillas no puede inyectar onerror=.
      var im=document.createElement('img');
      im.src=String(src||'');
      im.style.cssText='max-width:100%;max-height:95vh;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,0.6);';
      ov.appendChild(im);
      // Escape cierra solo la imagen (fase de captura: no llega a cerrar el modal).
      function cerrar(){ if(ov.parentNode) ov.parentNode.removeChild(ov); document.removeEventListener('keydown',onKey,true); }
      function onKey(e){ if(e.key==='Escape'){ e.stopPropagation(); e.preventDefault(); cerrar(); } }
      ov.onclick=cerrar;
      document.addEventListener('keydown',onKey,true);
      document.body.appendChild(ov);
    };
    const countEl=document.getElementById('recuentoCount');if(countEl){countEl.value=total;countEl.textContent=total.toLocaleString('es-SV');countEl.title=total===1?'1 registro':total.toLocaleString('es-SV')+' registros';}
    const puntajeTotal=__filteredLeads.reduce(function(sum,lead){
      const raw=lead._raw||{};
      const candidates=[lead.puntaje,raw.puntaje,raw.score,raw.puntos,raw.Puntaje,raw.Score,raw.Puntos];
      var p=0;
      for(var i=0;i<candidates.length;i++){var v=candidates[i];if(v===null||v===undefined||v==='')continue;var n=parseFloat(String(v).replace(',','.'));if(!isNaN(n)&&n>0){p=n;break;}}
      return sum+p;
    },0);
    const puntajeEl=document.getElementById('puntajeTotalCount');
    if(puntajeEl)puntajeEl.value=puntajeTotal.toFixed(2)+' pts';
    const pages=Math.ceil(total/(pageSize===99999?total||1:pageSize))||1;
    const pageEl=document.getElementById('pageInfo');if(pageEl){const _ini=total?start+1:0,_fin=Math.min(start+ps,total);pageEl.textContent=_ini+'–'+_fin+' de '+total.toLocaleString('es-SV');pageEl.title='Página '+currentPage+' de '+pages;}
    const prev=document.getElementById('pagePrev'),next=document.getElementById('pageNext');
    if(prev)prev.disabled=currentPage<=1;if(next)next.disabled=currentPage>=pages;
    const first=document.getElementById('pageFirst'),last=document.getElementById('pageLast'),num=document.getElementById('pageNum');
    if(first)first.disabled=currentPage<=1;if(last)last.disabled=currentPage>=pages;if(num)num.textContent=currentPage;
  }

  /* ── KPIs ── */
  // KPIs respetan filtros activos (mes, team, agente, servicio, mercado)
  // pero NO la pestaña de status activa.
  // Cada venta cuenta en el mes de su instalación (mesRef), igual que la tabla y Comisiones;
  // Colchón dice cuántas de ese mes se vendieron un mes anterior (ya suman en sus status).
  // Hoy cuenta las vendidas hoy aunque se instalen otro mes.
  /* ── RESUMEN (arriba de la ficha): Distribución de registros y Resumen de puntos ──
     Los datos salen de updateKPIs: mismos filtros (team, agente, servicio, mercado, mes o día)
     y NO la pestaña de status. Colores: los de status de toda la página (chips y franjas). */
  const RES_GRUPOS=[
    {k:'activas',lbl:'Active',color:'#16a34a'},
    {k:'pend',lbl:'Pending',color:'#eab308'},
    {k:'cancel',lbl:'Cancelled',color:'#dc2626'},
    {k:'hold',lbl:'Hold',color:'#8f9ca6'},
    {k:'oficina',lbl:'Oficina',color:'#14212a'},
    {k:'otros',lbl:'Reserva / Repro',color:'#007098'}
  ];
  function _grupoRes(st){return st==='completed'||st==='active'?'activas':st==='pending'?'pend':st==='cancelled'?'cancel':st==='hold'?'hold':st==='oficina'?'oficina':'otros';}
  function _ptsDe(l){const n=parseFloat(String(l.puntaje==null?'':l.puntaje).replace(',','.'));return isNaN(n)||n<0?0:n;}
  function _fmtN(n){return Number(n).toLocaleString('es-SV');}
  function _fmtPts(n){return Number(n).toLocaleString('es-SV',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function _ymd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function _fechaCorta(ymd){const p=ymd.split('-');return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString('es-MX',{day:'numeric',month:'short'}).replace('.','');}

  let __res={mes:[],todos:[],refMon:'',rango:'mes'};

  // Tooltip compartido (hover en barra, dona y gráfica)
  function _tip(html,x,y){
    let t=document.getElementById('cl-tip');
    if(!t){t=document.createElement('div');t.id='cl-tip';t.className='cl-tip';t.setAttribute('role','tooltip');document.body.appendChild(t);}
    if(html==null){t.hidden=true;return;}
    t.innerHTML=html;t.hidden=false;
    const w=t.offsetWidth,h=t.offsetHeight;
    t.style.left=Math.min(window.innerWidth-w-8,Math.max(8,x-w/2))+'px';
    t.style.top=Math.max(8,y-h-12)+'px';
  }
  function _tipFila(color,lbl,val){return'<span class="cl-tip-fila">'+(color?'<i style="background:'+color+'"></i>':'')+'<span>'+lbl+'</span><b>'+val+'</b></span>';}

  function pintarResumen(delMes,filtrados,refMon){
    __res.mes=delMes||[];__res.todos=filtrados||[];__res.refMon=refMon||'';
    pintarDistribucion();pintarPuntos();
  }

  function pintarVentasDia(v,hoyYmd){
    const n=document.getElementById('cl-vd-num');if(!n)return;
    n.textContent=_fmtN(v.ventas);
    const f=document.getElementById('cl-vd-fecha');if(f)f.textContent='Hoy · '+_fechaCorta(hoyYmd);
    const set=function(id,t){const e=document.getElementById(id);if(e)e.textContent=t;};
    set('cl-vd-icon',_fmtN(v.icon));set('cl-vd-bamo',_fmtN(v.bamo));set('cl-vd-pts',_fmtPts(v.pts));
    const fuera=document.getElementById('cl-vd-fuera');
    if(fuera){fuera.hidden=!v.fuera;fuera.textContent=v.fuera+(v.fuera===1?' venta de hoy no cuenta':' ventas de hoy no cuentan')+' (canceladas, repro o excluidas del reporte)';}
  }

  function pintarDistribucion(){
    if(esVistaAdmin()){pintarTablaStatus();return;}
    const tot=document.getElementById('cl-dist-total');if(!tot)return;
    const c={activas:0,pend:0,cancel:0,hold:0,oficina:0,otros:0};
    __res.mes.forEach(function(l){c[_grupoRes(l.status_grupo)]++;});
    const total=__res.mes.length;
    const grupos=RES_GRUPOS.filter(function(g){return c[g.k]>0||['activas','pend','cancel','hold'].indexOf(g.k)>=0;});
    tot.textContent=_fmtN(total);
    const sub=document.getElementById('cl-dist-sub');
    if(sub){const fv=getVal('fechaVentaFilter'),fi=getVal('fechaInstFilter');sub.textContent=fv||fi?'Registros del día · todos los status':'Por día de venta · todos los status · '+_mesLargo(__res.refMon);}
    const pct=function(n){return total?n/total*100:0;};

    // Barra apilada (2px de separación entre tramos)
    const barra=document.getElementById('cl-dist-barra');
    if(barra){
      barra.innerHTML=total?grupos.filter(function(g){return c[g.k];}).map(function(g){
        return'<span data-g="'+g.k+'" style="flex:'+c[g.k]+' 1 0;background:'+g.color+'"></span>';}).join(''):'<span class="cl-vacio-barra"></span>';
    }
    // Dona: un círculo por tramo con stroke-dasharray (pathLength 100) y 1.2 de hueco
    const dona=document.getElementById('cl-dona');
    if(dona){
      let acc=0,html='<circle cx="50" cy="50" r="38" class="cl-dona-fondo" pathLength="100"></circle>';
      const conDatos=grupos.filter(function(g){return c[g.k];});
      const hueco=conDatos.length>1?1.2:0;
      conDatos.forEach(function(g){
        const p=pct(c[g.k]),largo=Math.max(0.01,p-hueco);
        html+='<circle data-g="'+g.k+'" cx="50" cy="50" r="38" pathLength="100" stroke="'+g.color+'" stroke-dasharray="'+largo.toFixed(3)+' '+(100-largo).toFixed(3)+'" stroke-dashoffset="'+(-acc).toFixed(3)+'"></circle>';
        acc+=p;
      });
      dona.innerHTML=html;
      dona.setAttribute('aria-label','Distribución: '+conDatos.map(function(g){return g.lbl+' '+c[g.k];}).join(', ')||'sin registros');
    }
    // Leyenda: nombre + conteo (el color nunca va solo)
    const ley=document.getElementById('cl-dist-ley');
    if(ley)ley.innerHTML=grupos.map(function(g){return'<li data-g="'+g.k+'"><i style="background:'+g.color+'"></i><span>'+g.lbl+'</span><b>'+_fmtN(c[g.k])+'</b></li>';}).join('');

    // Hover: el mismo tooltip para barra, dona y leyenda
    [barra,dona,ley].forEach(function(el){
      if(!el||el._hoverOk)return;el._hoverOk=true;
      el.addEventListener('mousemove',function(e){
        const t=e.target.closest('[data-g]');if(!t){_tip(null);return;}
        const g=RES_GRUPOS.find(function(x){return x.k===t.dataset.g;});
        const n=__res.mes.filter(function(l){return _grupoRes(l.status_grupo)===g.k;}).length,tt=__res.mes.length;
        _tip(_tipFila(g.color,g.lbl,_fmtN(n)+' · '+(tt?(n/tt*100).toFixed(1):'0.0')+'%'),e.clientX,e.clientY);
      });
      el.addEventListener('mouseleave',function(){_tip(null);});
    });
  }

  /* ── Vista de administradores: tarjeta «Activas Hoy», tabla de % por status y Reprogramar ── */
  const TABLA_STATUS=[
    {k:'active',lbl:'ACTIVE',color:'#16a34a'},
    {k:'pending',lbl:'PENDING',color:'#eab308'},
    {k:'reprog_pend',lbl:'REPROGRAMADA PEND.',color:'#ea580c'},
    {k:'hold',lbl:'HOLD',color:'#8f9ca6'},
    {k:'reasignada',lbl:'REASIGNADA',color:'#7c3aed'}
  ];
  function pintarTablaStatus(){
    const caja=document.getElementById('cl-st-tabla');if(!caja)return;
    const c={active:0,pending:0,reprog_pend:0,hold:0,reasignada:0},total=__res.mes.length;let otros=0;
    __res.mes.forEach(function(l){const g=grupoStatus(l);if(Object.prototype.hasOwnProperty.call(c,g))c[g]++;else otros++;});
    const ancho=function(n){return total?(n/total*100):0;};
    const fila=function(color,lbl,n,titulo){
      return'<tr'+(titulo?' title="'+escHTML(titulo)+'"':'')+'><th scope="row"><i style="background:'+color+'" aria-hidden="true"></i>'+lbl+'</th>'+
        '<td class="cl-st-n">'+_fmtN(n)+'</td>'+
        '<td class="cl-st-pct"><span class="cl-st-barra" aria-hidden="true"><span style="width:'+ancho(n).toFixed(1)+'%;background:'+color+'"></span></span><b>'+ancho(n).toFixed(1)+'%</b></td></tr>';
    };
    caja.innerHTML='<table class="cl-st-tabla"><thead><tr><th scope="col">Status</th><th scope="col">Ventas</th><th scope="col">%</th></tr></thead><tbody>'+
      TABLA_STATUS.map(function(g){return fila(g.color,g.lbl,c[g.k]);}).join('')+
      (otros?fila('#cbd5e1','OTROS',otros,'Cancelled, Oficina, Reserva y Repro'):'')+
      '</tbody><tfoot><tr><th scope="row">Total</th><td class="cl-st-n">'+_fmtN(total)+'</td><td class="cl-st-pct">'+(total?'100%':'—')+'</td></tr></tfoot></table>';
    const tot=document.getElementById('cl-st-total');if(tot)tot.textContent=_fmtN(total);
    pintarDiasActivas();
    const sub=document.getElementById('cl-st-sub');
    if(sub){const fi=getVal('fechaInstFilter');sub.textContent=fi?'Instalaciones del '+_fechaCorta(fi):'Por fecha de instalación · '+_mesLargo(__res.refMon);}
  }
  // Gráfica «Ventas activas por día» (debajo de la ficha, solo administradores): ventas con
  // Status Active por DÍA DE INSTALACIÓN del mes elegido, con los mismos filtros que la tabla.
  const COLOR_ACTIVE='#007098';   // azul del logo (C interior); hoy va en el azul claro del logo
  const _DIAS_SEM=['Dom','Lun','Mar','Mier','Jue','Vie','Sab'];   // etiquetas del eje (pedido del 8-dic-2026)
  // Filtro de mes propio de la gráfica (‹ mes ›): navega sin cambiar la lista. null = sigue el
  // mes de la lista. Los meses que la lista no tiene cargados se piden aparte (bootstrap por
  // instalación) y se guardan sin filtrar; los filtros de team/agente/servicio/mercado se
  // aplican al pintar, igual que en updateKPIs.
  let __diasMes=null;
  const __diasCache={};
  function _pasaFiltrosLista(l){
    const fTeam=getVal('teamFilter'),fAgent=getVal('agentFilter'),fSvc=getVal('serviceFilter'),fMercado=getVal('mercadoFilter');
    const nn=function(s){return String(s||'').replace(/[._]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().split(' ').filter(Boolean).slice(0,2).join(' ');};
    if(fTeam&&!_teamMatches(l,fTeam))return false;
    if(fAgent&&nn(l.agente)!==nn(fAgent)&&nn(l.agenteNombre||'')!==nn(fAgent))return false;
    if(fMercado&&l.mercado!==fMercado)return false;
    if(fSvc){const su=fSvc.toUpperCase();if(String(l.servicios||'').toUpperCase().indexOf(su)===-1&&String(l.tipo_servicio||'').toUpperCase().indexOf(su)===-1)return false;}
    return true;
  }
  function _mesesGrafica(ymActual){
    const ms=[].map.call((document.getElementById('monthFilter')||{options:[]}).options,function(o){return o.value;})
      .filter(function(v){return /^\d{4}-\d{2}$/.test(v);});
    if(ymActual&&ms.indexOf(ymActual)<0)ms.push(ymActual);
    if(__res.refMon&&ms.indexOf(__res.refMon)<0)ms.push(__res.refMon);
    return ms.sort().reverse();   // más reciente primero, como el filtro Mes
  }
  function _pintarNavDias(ym){
    const sel=document.getElementById('cl-dias-mes');if(!sel)return;
    const ms=_mesesGrafica(ym);
    sel.innerHTML=ms.map(function(v){return'<option value="'+v+'"'+(v===ym?' selected':'')+'>'+escHTML(_mesLargo(v))+'</option>';}).join('');
    const i=ms.indexOf(ym);
    const prev=document.getElementById('cl-dias-prev'),next=document.getElementById('cl-dias-next');
    if(prev)prev.disabled=i<0||i>=ms.length-1;   // mes anterior = más abajo en la lista
    if(next)next.disabled=i<=0;
    const vol=document.getElementById('cl-dias-volver');if(vol)vol.hidden=!__diasMes||__diasMes===__res.refMon;
  }
  function _irMesDias(ym){
    __diasMes=(ym&&ym!==__res.refMon)?ym:null;
    pintarDiasActivas();
  }
  document.addEventListener('change',function(e){if(e.target&&e.target.id==='cl-dias-mes')_irMesDias(e.target.value);});
  document.addEventListener('click',function(e){
    const b=e.target.closest('#cl-dias-prev,#cl-dias-next,#cl-dias-volver');if(!b||b.disabled)return;
    if(b.id==='cl-dias-volver'){_irMesDias(null);return;}
    const ym=__diasMes||__res.refMon,ms=_mesesGrafica(ym),i=ms.indexOf(ym);
    const destino=ms[b.id==='cl-dias-prev'?i+1:i-1];if(destino)_irMesDias(destino);
  });
  function pintarDiasActivas(){
    const caja=document.getElementById('cl-dias-graf');if(!caja)return;
    const ym=__diasMes||__res.refMon;
    if(!/^\d{4}-\d{2}$/.test(ym||'')){caja.innerHTML='';return;}
    _pintarNavDias(ym);
    let fuente;
    if(ym===__res.refMon)fuente=__res.mes;
    else if(__diasCache[ym])fuente=__diasCache[ym].filter(function(l){return mesRef(l)===ym&&_pasaFiltrosLista(l);});
    else{
      caja.innerHTML='<div class="cl-spark-vacio">Cargando '+escHTML(_mesLargo(ym))+'…</div>';
      const td=document.getElementById('cl-tdias');if(td)td.innerHTML='<div class="cl-spark-vacio">Cargando '+escHTML(_mesLargo(ym))+'…</div>';
      fetchBootstrap(ym).then(function(d){
        __diasCache[ym]=normalizeLeads((d&&d.leads)||[]);
        if((__diasMes||__res.refMon)===ym)pintarDiasActivas();
      }).catch(function(){caja.innerHTML='<div class="cl-spark-vacio">No se pudo cargar '+escHTML(_mesLargo(ym))+'</div>';});
      return;
    }
    const y=+ym.slice(0,4),m=+ym.slice(5,7),nDias=new Date(y,m,0).getDate(),hoy=_ymd(new Date());
    pintarTablaDias(fuente,ym,nDias,hoy);
    const cuenta=new Array(nDias+1).fill(0);
    fuente.forEach(function(l){
      if(grupoStatus(l)!=='active')return;
      const f=String(l.dia_instalacion||l.dia_venta||'').slice(0,10);
      if(f.slice(0,7)===ym)cuenta[+f.slice(8,10)]++;
    });
    let total=0,max=0,diaMax=0;
    for(let d=1;d<=nDias;d++){total+=cuenta[d];if(cuenta[d]>max){max=cuenta[d];diaMax=d;}}
    const t=document.getElementById('cl-dias-total');if(t)t.textContent=_fmtN(total);
    const sub=document.getElementById('cl-dias-sub');if(sub)sub.textContent='Status Active · por fecha de instalación · '+_mesLargo(ym);
    if(!total){caja.innerHTML='<div class="cl-spark-vacio">Sin ventas activas en este mes</div>';return;}
    const ymd=function(d){return ym+'-'+String(d).padStart(2,'0');};
    let barras='',eje='';
    for(let d=1;d<=nDias;d++){
      const f=ymd(d),esHoy=f===hoy,n=cuenta[d];
      const etiqueta=n>0;   // número encima de cada barra con ventas (pedido del 8-dic-2026)
      barras+='<span class="cl-dia'+(esHoy?' es-hoy':'')+'" data-dia="'+f+'" data-n="'+n+'" style="--h:'+(max?n/max*100:0).toFixed(1)+'%">'+
        (etiqueta?'<b>'+n+'</b>':'')+'<i></i></span>';
      const dow=new Date(y,m-1,d).getDay();
      eje+='<span class="'+(esHoy?'es-hoy':'')+(dow===0||dow===6?' es-finde':'')+'"'+(esHoy?' title="Hoy"':'')+'><em>'+_DIAS_SEM[dow]+'</em>'+d+'</span>';
    }
    caja.style.setProperty('--n',nDias);
    caja.innerHTML='<div class="cl-dias-barras" role="img" aria-label="'+escHTML('Ventas activas por día de instalación, '+_mesLargo(ym)+': '+_fmtN(total)+' en total, máximo '+max+' el día '+diaMax)+'">'+barras+'</div>'+
      '<div class="cl-dias-eje" aria-hidden="true">'+eje+'</div>';
    if(!caja._hoverOk){
      caja._hoverOk=true;
      caja.addEventListener('mousemove',function(e){
        const b=e.target.closest('.cl-dia');if(!b){_tip(null);return;}
        const fl=_fechaLarga(b.dataset.dia);_tip('<span class="cl-tip-tit">'+escHTML(fl.charAt(0).toUpperCase()+fl.slice(1))+'</span>'+_tipFila(COLOR_ACTIVE,'Activas',_fmtN(+b.dataset.n)),e.clientX,e.clientY);
      });
      caja.addEventListener('mouseleave',function(){_tip(null);});
    }
  }
  // Tabla «Ventas por día» (admins, en lugar de la ficha): una fila por día del mes (fecha de
  // instalación) y columnas por Status de la venta. PENDING incluye Reprogramada pendiente.
  // TOTAL = todas las del día; las de otros status (Reasignada, Oficina…) solo suman en TOTAL.
  const COLS_TDIAS=[
    {k:'pending',lbl:'PENDING',color:'#eab308'},
    {k:'active',lbl:'ACTIVE',color:'#16a34a'},
    {k:'cancelled',lbl:'CANCEL',color:'#dc2626'},
    {k:'hold',lbl:'HOLD',color:'#8f9ca6'}
  ];
  function _colTdias(lead){const g=grupoStatus(lead);return g==='reprog_pend'?'pending':g;}
  let _tdias={fuente:[],ym:''};
  // Interruptor «Sumar colchón»: apagado, la tabla cuenta solo lo vendido en el mes; encendido,
  // suma también las colchón (vendidas en un mes anterior, instaladas en este). Se recuerda.
  let __tdiasColchon=false;
  try{__tdiasColchon=localStorage.getItem('cl-tdias-colchon')==='1';}catch(_){}
  document.addEventListener('change',function(e){
    if(!e.target||e.target.id!=='cl-tdias-colchon')return;
    __tdiasColchon=e.target.checked;
    try{localStorage.setItem('cl-tdias-colchon',__tdiasColchon?'1':'0');}catch(_){}
    pintarDiasActivas();
  });
  function pintarTablaDias(fuenteTodas,ym,nDias,hoy){
    const caja=document.getElementById('cl-tdias');if(!caja)return;
    const enMes=function(l){return String(l.dia_instalacion||l.dia_venta||'').slice(0,7)===ym;};
    const nCol=fuenteTodas.filter(function(l){return enMes(l)&&_esColchon(l);}).length;
    const fuente=__tdiasColchon?fuenteTodas:fuenteTodas.filter(function(l){return !_esColchon(l);});
    const sw=document.getElementById('cl-tdias-colchon');if(sw)sw.checked=__tdiasColchon;
    const swN=document.getElementById('cl-tdias-col-n');if(swN)swN.textContent=_fmtN(nCol);
    _tdias={fuente:fuente,ym:ym};
    // Doble clic (o Enter) en un día: desglose de sus clientes; en una celda de status, abre en ese status.
    if(!caja._desgOk){
      caja._desgOk=true;
      const abrir=function(e){const tr=e.target.closest('tr[data-dia]');if(!tr)return;const td=e.target.closest('td[data-col]');abrirDesgloseDia(tr.dataset.dia,td?td.dataset.col:null);};
      caja.addEventListener('dblclick',abrir);
      caja.addEventListener('keydown',function(e){if(e.key==='Enter')abrir(e);});
    }
    const filas=[];for(let d=0;d<=nDias;d++)filas.push({pending:0,active:0,cancelled:0,hold:0,total:0});
    let otros=0;
    fuente.forEach(function(l){
      const f=String(l.dia_instalacion||l.dia_venta||'').slice(0,10);
      if(f.slice(0,7)!==ym)return;
      const fila=filas[+f.slice(8,10)];if(!fila)return;
      const c=_colTdias(l);fila.total++;
      if(Object.prototype.hasOwnProperty.call(fila,c)&&c!=='total')fila[c]++;else otros++;
    });
    const tot={pending:0,active:0,cancelled:0,hold:0,total:0};
    const celda=function(n,cls,col){return'<td class="'+(cls||'')+(n?'':' cl-td-cero')+'"'+(col?' data-col="'+col+'"':'')+'>'+_fmtN(n)+'</td>';};
    let cuerpo='';
    for(let d=1;d<=nDias;d++){
      const f=ym+'-'+String(d).padStart(2,'0'),dow=new Date(y_(ym),m_(ym)-1,d).getDay(),r=filas[d];
      COLS_TDIAS.forEach(function(c){tot[c.k]+=r[c.k];});tot.total+=r.total;
      cuerpo+='<tr data-dia="'+f+'"'+(r.total?' tabindex="0" title="Doble clic para ver los clientes del día"':'')+' class="'+(r.total?'cl-td-con':'')+(f===hoy?' es-hoy':'')+(dow===0||dow===6?' es-finde':'')+'">'+
        '<th scope="row"><span class="cl-td-dow">'+_DIAS_SEM[dow]+'</span> '+d+(f===hoy?' <span class="cl-td-hoy">Hoy</span>':'')+'</th>'+
        COLS_TDIAS.map(function(c){return celda(r[c.k],'',c.k);}).join('')+celda(r.total,'cl-td-total')+'</tr>';
    }
    caja.innerHTML='<table class="cl-tdias-tabla"><thead><tr><th scope="col">Día</th>'+
      COLS_TDIAS.map(function(c){return'<th scope="col"><i style="background:'+c.color+'" aria-hidden="true"></i>'+c.lbl+'</th>';}).join('')+
      '<th scope="col" class="cl-td-total">TOTAL</th></tr></thead><tbody>'+cuerpo+'</tbody>'+
      '<tfoot><tr><th scope="row">Total</th>'+COLS_TDIAS.map(function(c){return'<td>'+_fmtN(tot[c.k])+'</td>';}).join('')+
      '<td class="cl-td-total">'+_fmtN(tot.total)+'</td></tr></tfoot></table>'+
      (otros?'<p class="cl-tdias-nota">TOTAL incluye '+_fmtN(otros)+(otros===1?' venta':' ventas')+' con otro status (Reasignada, Oficina, Reserva o Repro).</p>':'')+
      (nCol?'<p class="cl-tdias-nota">'+(__tdiasColchon?'Incluye ':'No incluye ')+_fmtN(nCol)+(nCol===1?' venta colchón':' ventas colchón')+' (vendidas en un mes anterior).</p>':'');
    const mes=document.getElementById('cl-tdias-mes');if(mes)mes.textContent=_mesLargo(ym);
  }
  // Ventana con el desglose de un día de la tabla «Ventas por día»: clientes por status.
  function abrirDesgloseDia(dia,col){
    const leads=_tdias.fuente.filter(function(l){return String(l.dia_instalacion||l.dia_venta||'').slice(0,10)===dia;});
    if(!leads.length)return;
    const GRUPOS=COLS_TDIAS.concat([{k:'otros',lbl:'OTROS',color:'#64748b'}]);
    const por={};GRUPOS.forEach(function(g){por[g.k]=[];});
    leads.forEach(function(l){const c=_colTdias(l);(por[c]||por.otros).push(l);});
    const nom=function(l){return String(l.nombre_cliente||'').toLowerCase();};
    GRUPOS.forEach(function(g){por[g.k].sort(function(a,b){return nom(a)<nom(b)?-1:nom(a)>nom(b)?1:0;});});
    const tel=function(l){const t=l.telefono?normalizePhoneNumber(l.telefono):'';return t.length===10?t.slice(0,3)+'-'+t.slice(3,6)+'-'+t.slice(6):t;};
    let filtro=(col&&por[col]&&por[col].length)?col:'todos';
    const viejo=document.getElementById('cl-desg-dlg');if(viejo)viejo.remove();
    const dlg=document.createElement('dialog');
    dlg.id='cl-desg-dlg';dlg.className='cl-desg-dlg';dlg.setAttribute('aria-labelledby','cl-desg-tit');
    const fl=_fechaLarga(dia);
    dlg.innerHTML='<header class="cl-desg-cab"><div><h3 id="cl-desg-tit"><i class="ph ph-calendar-check" aria-hidden="true"></i>'+escHTML(fl.charAt(0).toUpperCase()+fl.slice(1))+'</h3>'+
        '<p>'+_fmtN(leads.length)+(leads.length===1?' venta':' ventas')+' con instalación este día · doble clic en un cliente para abrir su ficha</p></div>'+
        '<button type="button" class="cl-desg-x" data-desg="cerrar" aria-label="Cerrar"><i class="ph ph-x" aria-hidden="true"></i></button></header>'+
      '<nav class="cl-desg-chips" aria-label="Filtrar por status"></nav><div class="cl-desg-cuerpo"></div>';
    const chips=dlg.querySelector('.cl-desg-chips'),cuerpo=dlg.querySelector('.cl-desg-cuerpo');
    function pintar(){
      chips.innerHTML='<button type="button" data-desg-f="todos" aria-pressed="'+(filtro==='todos')+'">Todos <b>'+_fmtN(leads.length)+'</b></button>'+
        GRUPOS.filter(function(g){return por[g.k].length;}).map(function(g){
          return'<button type="button" data-desg-f="'+g.k+'" aria-pressed="'+(filtro===g.k)+'"><i style="background:'+g.color+'" aria-hidden="true"></i>'+g.lbl+' <b>'+_fmtN(por[g.k].length)+'</b></button>';
        }).join('');
      cuerpo.innerHTML=GRUPOS.filter(function(g){return por[g.k].length&&(filtro==='todos'||filtro===g.k);}).map(function(g){
        return'<section class="cl-desg-grupo"><h4><i style="background:'+g.color+'" aria-hidden="true"></i>'+g.lbl+' <span>'+_fmtN(por[g.k].length)+'</span></h4>'+
          '<table class="cl-desg-tabla"><thead><tr><th scope="col">Nombre</th><th scope="col">Servicio</th><th scope="col">Teléfono</th></tr></thead><tbody>'+
          por[g.k].map(function(l){
            const serv=_servArr(l).join(', ');
            return'<tr data-desg-lid="'+escHTML(String(l._id))+'" tabindex="0"><td>'+escHTML(l.nombre_cliente||'—')+
              (g.k==='otros'?' <span class="cl-desg-st">'+escHTML(_LBL_STATUS[grupoStatus(l)]||l.status||'')+'</span>':'')+'</td>'+
              '<td>'+(serv?escHTML(serv):'<span class="cl-nada">—</span>')+'</td>'+
              '<td class="cl-desg-tel">'+(tel(l)?escHTML(tel(l)):'<span class="cl-nada">—</span>')+'</td></tr>';
          }).join('')+'</tbody></table></section>';
      }).join('');
    }
    pintar();
    const cerrar=function(){if(dlg.open)dlg.close();dlg.remove();};
    const abrirFicha=function(tr){
      const lid=tr.dataset.desgLid;
      if(!__allLeadsData.some(function(l){return String(l._id)===lid;})){showToast('Para editar esta venta, abre su mes en la lista de clientes','error');return;}
      cerrar();window.toggleRowExpand(lid);
    };
    dlg.addEventListener('click',function(e){
      if(e.target===dlg||e.target.closest('[data-desg="cerrar"]')){cerrar();return;}
      const b=e.target.closest('[data-desg-f]');if(b){filtro=b.dataset.desgF;pintar();}
    });
    dlg.addEventListener('dblclick',function(e){const tr=e.target.closest('tr[data-desg-lid]');if(tr)abrirFicha(tr);});
    dlg.addEventListener('keydown',function(e){if(e.key==='Enter'){const tr=e.target.closest('tr[data-desg-lid]');if(tr)abrirFicha(tr);}});
    dlg.addEventListener('cancel',function(ev){ev.preventDefault();cerrar();});
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function y_(ym){return+ym.slice(0,4);}
  function m_(ym){return+ym.slice(5,7);}
  function pintarActivasHoy(n,hoyYmd,nInstalan){
    // Tarjeta y pestaña «Active Hoy»: todas las ventas con fecha de instalación hoy (cualquier status).
    // n (Status Active + hoy) solo lo usa la gráfica por día, que mide las activas.
    const num=document.getElementById('cl-ah-num');if(num)num.textContent=_fmtN(nInstalan);
    // «Ventas que se instalan hoy» (tabla Ventas por día): ventas con fecha de instalación hoy.
    const vh=document.getElementById('cl-tdias-hoy-n');if(vh)vh.textContent=_fmtN(nInstalan);
    const f=document.getElementById('cl-ah-fecha');if(f)f.textContent='Hoy · '+_fechaCorta(hoyYmd);
    const t=document.getElementById('cl-tab-ahoy-n');if(t){t.textContent=nInstalan;t.hidden=!nInstalan;}
  }
  // Muestra u oculta lo que es solo de administradores. conDatos: repintar si ya hay datos.
  function aplicarVistaAdmin(conDatos){
    const adm=esVistaAdmin();
    document.querySelectorAll('[data-solo-admin]').forEach(function(e){e.hidden=!adm;});
    const dist=document.getElementById('cl-card-dist');if(dist)dist.hidden=adm;
    document.body.classList.toggle('cl-vista-admin',adm);
    if(adm)__mesPorVenta=false;
    // La altura sigue al contenido de la columna derecha (cambia al elegir otro cliente o mes).
    if(adm&&window.ResizeObserver&&!aplicarVistaAdmin._obs){
      aplicarVistaAdmin._obs=new ResizeObserver(function(){if(window._clAjustarAlto)window._clAjustarAlto();});
      ['cl-detalle','cl-card-dias'].forEach(function(id){const e=document.getElementById(id);if(e)aplicarVistaAdmin._obs.observe(e);});
      const rg=document.querySelector('.cl-resumen-graf');if(rg)aplicarVistaAdmin._obs.observe(rg);
    }
    if(window._clAjustarAlto)window._clAjustarAlto();
    if(conDatos&&__allLeadsData.length)applyFilters();
  }
  function _fechaLarga(ymd){const p=String(ymd).split('-');return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long',year:'numeric'});}
  // Opciones del desplegable Status de la ficha para administradores.
  // Valor de la opción del desplegable Status para el status guardado: la base trae ACTIVE /
  // COMPLETED / CANCELLED…, y sin esto el desplegable caía en la primera opción (Pending).
  function _claveStatus(cur){
    const raw=String(cur||'').trim().toLowerCase();
    if(raw===STATUS_REPROG)return raw;
    const g=normalizeStatus(cur);
    return g==='active'||g==='completed'?'completed':(g||raw);
  }
  function _opcStatusAdmin(cur){
    const o=[['pending','Pending'],['completed','Active'],['hold','Hold'],['reasignada','Reasignada'],['reprogramada','Reprogramada'],['oficina','Oficina'],['reserva','En Reserva'],['cancelled','Cancelled']];
    if(String(cur||'').toLowerCase()===STATUS_REPROG)o.splice(1,0,[STATUS_REPROG,'Reprogramada pendiente']);
    if(normalizeStatus(cur)==='rescheduled')o.push([cur,'Rescheduled']);
    return o;
  }
  // «Reprogramada» no se guarda: abre el calendario, cambia la fecha de instalación y la
  // venta queda «Reprogramada pendiente» (pending_rp) hasta que se instale y pase a Active.
  document.addEventListener('change',function(e){
    const t=e.target;
    if(t&&t.id&&t.id.indexOf('ile-status-')===0&&t.value==='reprogramada')abrirReprogramar(t);
  });
  function abrirReprogramar(sel,lidOpt){
    const lid=lidOpt||sel.id.slice('ile-status-'.length);
    const lead=__allLeadsData.find(function(l){return String(l._id)===lid;});
    if(!lead){sel.value='pending';return;}
    // Valor a devolver al desplegable si se cancela («active» es la opción «completed»).
    const previo=normalizeStatus(lead.status)==='active'?'completed':lead.status;
    const viejo=document.getElementById('cl-repro-dlg');if(viejo)viejo.remove();
    const hoy=_ymd(new Date()),actual=String(lead.dia_instalacion||'').slice(0,10);
    const dlg=document.createElement('dialog');
    dlg.id='cl-repro-dlg';dlg.className='cl-repro-dlg';dlg.setAttribute('aria-labelledby','cl-repro-tit');
    dlg.innerHTML='<form class="cl-repro-form" novalidate>'+
      '<h3 id="cl-repro-tit"><i class="ph ph-calendar-plus" aria-hidden="true"></i>Reprogramar instalación</h3>'+
      '<p class="cl-repro-cli">'+escHTML(lead.nombre_cliente||'')+'</p>'+
      '<p class="cl-repro-act">Instalación actual: <b>'+(actual?escHTML(_fechaLarga(actual)):'sin fecha')+'</b></p>'+
      '<label for="cl-repro-fecha">Nueva fecha de instalación</label>'+
      '<input type="date" id="cl-repro-fecha" required min="'+hoy+'"'+(actual&&actual>hoy?' value="'+escHTML(actual)+'"':'')+'>'+
      '<p class="cl-repro-nota">Al guardar, la venta queda como <b>Reprogramada pendiente</b> con la nueva fecha. Cuando se instale, cámbiala a <b>Active</b>.</p>'+
      '<p class="cl-repro-err" id="cl-repro-err" role="alert" hidden></p>'+
      '<div class="cl-repro-btns"><button type="button" class="cl-repro-no" id="cl-repro-no">Cancelar</button>'+
      '<button type="submit" class="cl-repro-si" id="cl-repro-si">Reprogramar</button></div>'+
    '</form>';
    document.body.appendChild(dlg);
    let hecho=false;
    const cerrar=function(){if(!hecho)sel.value=previo||'pending';if(dlg.open)dlg.close();dlg.remove();sel.focus();};
    dlg.querySelector('#cl-repro-no').addEventListener('click',cerrar);
    dlg.addEventListener('cancel',function(ev){ev.preventDefault();cerrar();});
    dlg.querySelector('form').addEventListener('submit',async function(ev){
      ev.preventDefault();
      const f=dlg.querySelector('#cl-repro-fecha').value,err=dlg.querySelector('#cl-repro-err'),btn=dlg.querySelector('#cl-repro-si');
      const aviso=function(t){err.textContent=t;err.hidden=false;};
      if(!f)return aviso('Elige la nueva fecha de instalación.');
      if(f<hoy)return aviso('La nueva fecha no puede ser anterior a hoy.');
      if(f===actual)return aviso('Elige una fecha distinta a la actual.');
      btn.disabled=true;btn.textContent='Guardando…';
      const res=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(lid),{method:'PUT',body:JSON.stringify({status:STATUS_REPROG,dia_instalacion:f})});
      if(res&&res.ok){
        hecho=true;lead.status=STATUS_REPROG;lead.dia_instalacion=f;
        if(![].some.call(sel.options,function(o){return o.value===STATUS_REPROG;})){const op=document.createElement('option');op.value=STATUS_REPROG;op.textContent='Reprogramada pendiente';sel.insertBefore(op,sel.options[1]||null);}
        sel.value=STATUS_REPROG;
        const di=document.getElementById('ile-di-'+lid);if(di)di.value=f;
        showToast('Instalación reprogramada al '+_fechaLarga(f)+' · Reprogramada pendiente ✓','ok');
        cerrar();applyFilters();
      }else{
        btn.disabled=false;btn.textContent='Reprogramar';
        const e2=res?await res.json().catch(function(){return{};}):{};
        aviso(e2.detail||'No se pudo reprogramar. Intenta de nuevo.');
      }
    });
    dlg.showModal();
    dlg.querySelector('#cl-repro-fecha').focus();
  }

  function _seriePuntos(){
    const r=__res.rango,hoy=new Date();hoy.setHours(0,0,0,0);
    let desde,hasta,leads;
    if(r==='mes'){
      leads=__res.mes;
      const p=(__res.refMon||_ymd(hoy).slice(0,7)).split('-');
      desde=new Date(+p[0],+p[1]-1,1);hasta=new Date(+p[0],+p[1],0);if(hasta>hoy&&desde<=hoy)hasta=hoy;
    }else if(r==='todo'){
      leads=__res.todos;
      const fs=leads.map(function(l){return String(l.dia_venta||'').slice(0,10);}).filter(function(s){return/^\d{4}-\d{2}-\d{2}$/.test(s);}).sort();
      desde=fs.length?new Date(fs[0]+'T00:00:00'):new Date(hoy);hasta=fs.length?new Date(fs[fs.length-1]+'T00:00:00'):new Date(hoy);
    }else{
      const n=parseInt(r,10)||7;hasta=new Date(hoy);desde=new Date(hoy);desde.setDate(desde.getDate()-(n-1));
      const d0=_ymd(desde),d1=_ymd(hasta);
      leads=__res.todos.filter(function(l){const dv=String(l.dia_venta||'').slice(0,10);return dv>=d0&&dv<=d1;});
    }
    const porDia={};
    leads.forEach(function(l){const dv=String(l.dia_venta||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(dv))return;porDia[dv]=(porDia[dv]||0)+_ptsDe(l);});
    const dias=[];let acum=0;
    for(let d=new Date(desde),i=0;d<=hasta&&i<800;d.setDate(d.getDate()+1),i++){const k=_ymd(d);acum+=porDia[k]||0;dias.push({k:k,dia:porDia[k]||0,acum:acum});}
    return{leads:leads,dias:dias,total:leads.reduce(function(s,l){return s+_ptsDe(l);},0)};
  }

  function pintarPuntos(){
    const totEl=document.getElementById('cl-fin-total'),box=document.getElementById('cl-spark');if(!totEl||!box)return;
    const s=_seriePuntos();
    totEl.textContent=_fmtPts(s.total);
    const act=s.leads.filter(function(l){return _grupoRes(l.status_grupo)==='activas';}).reduce(function(a,l){return a+_ptsDe(l);},0);
    const sub=document.getElementById('cl-fin-sub');
    if(sub)sub.textContent=_fmtN(s.leads.length)+(s.leads.length===1?' venta':' ventas')+' · '+_fmtPts(act)+' pts activas';
    document.querySelectorAll('#cl-rangos [data-rango]').forEach(function(b){const on=b.dataset.rango===__res.rango;b.classList.toggle('is-active',on);b.setAttribute('aria-pressed',on?'true':'false');});

    // Área de puntos acumulados (una sola serie: el título la nombra, sin leyenda)
    const W=300,H=90,pad=4,d=s.dias,max=Math.max(1,d.length?d[d.length-1].acum:0);
    const x=function(i){return d.length>1?pad+i*(W-2*pad)/(d.length-1):W/2;};
    const y=function(v){return H-pad-(v/max)*(H-2*pad);};
    if(!d.length||s.total<=0){box.innerHTML='<div class="cl-spark-vacio">Sin puntos en este periodo</div>';return;}
    const linea=d.map(function(p,i){return(i?'L':'M')+x(i).toFixed(1)+' '+y(p.acum).toFixed(1);}).join(' ');
    box.innerHTML='<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="Puntos acumulados: '+_fmtPts(s.total)+' en '+d.length+' días">'+
      '<defs><linearGradient id="clSparkG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#007098" stop-opacity=".22"/><stop offset="1" stop-color="#007098" stop-opacity="0"/></linearGradient></defs>'+
      '<line class="cl-spark-base" x1="0" y1="'+(H-pad)+'" x2="'+W+'" y2="'+(H-pad)+'"/>'+
      '<path d="'+linea+' L'+x(d.length-1).toFixed(1)+' '+(H-pad)+' L'+x(0).toFixed(1)+' '+(H-pad)+' Z" fill="url(#clSparkG)"/>'+
      '<path class="cl-spark-linea" d="'+linea+'"/>'+
      '<line class="cl-spark-cruz" id="cl-spark-cruz" x1="0" y1="0" x2="0" y2="'+H+'" visibility="hidden"/>'+
    '</svg><span class="cl-spark-punto" id="cl-spark-punto" hidden></span>';
    box._serie=d;box._geo={W:W,H:H,x:x,y:y};
    if(!box._hoverOk){
      box._hoverOk=true;
      box.addEventListener('mousemove',function(e){
        const dd=box._serie,g=box._geo;if(!dd||!dd.length)return;
        const rc=box.getBoundingClientRect(),fx=(e.clientX-rc.left)/rc.width*g.W;
        let i=dd.length>1?Math.round((fx-4)/((g.W-8)/(dd.length-1))):0;i=Math.max(0,Math.min(dd.length-1,i));
        const p=dd[i],px=g.x(i)/g.W*rc.width,py=g.y(p.acum)/g.H*rc.height;
        const cruz=document.getElementById('cl-spark-cruz');if(cruz){cruz.setAttribute('x1',g.x(i));cruz.setAttribute('x2',g.x(i));cruz.setAttribute('visibility','visible');}
        const pt=document.getElementById('cl-spark-punto');if(pt){pt.hidden=false;pt.style.left=px+'px';pt.style.top=py+'px';}
        _tip('<strong class="cl-tip-tit">'+_fechaCorta(p.k)+'</strong>'+_tipFila('','Ese día',_fmtPts(p.dia)+' pts')+_tipFila('','Acumulado',_fmtPts(p.acum)+' pts'),rc.left+px,rc.top+py);
      });
      box.addEventListener('mouseleave',function(){_tip(null);const c=document.getElementById('cl-spark-cruz');if(c)c.setAttribute('visibility','hidden');const pt=document.getElementById('cl-spark-punto');if(pt)pt.hidden=true;});
    }
  }

  // «Ver ventas de hoy» abre la pestaña Hoy de la lista.
  document.addEventListener('click',function(e){
    const b=e.target.closest('#cl-vd-ver,#cl-ah-ver');if(!b)return;
    const t=document.querySelector('#quickStatusChips [data-status="'+(b.id==='cl-ah-ver'?'active_hoy':'hoy')+'"]');if(t){t.click();t.scrollIntoView({block:'nearest',inline:'nearest'});}
  });
  document.addEventListener('click',function(e){
    const b=e.target.closest('#cl-rangos [data-rango]');if(!b)return;
    __res.rango=b.dataset.rango;pintarPuntos();
  });

  function updateKPIs(){
    const d=new Date(),pad=function(n){return String(n).padStart(2,'0');};
    const today=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
    const selectedMonth=(document.getElementById('monthFilter')&&document.getElementById('monthFilter').value)||'';
    const realMon=d.getFullYear()+'-'+pad(d.getMonth()+1);
    const refMon=selectedMonth||realMon;
    const fVenta=getVal('fechaVentaFilter'),fInst=getVal('fechaInstFilter');
    let kpi={hoy:0,mes:0,activas:0,colchon:0,pend:0,cancel:0,oficina:0,reserva:0,hold:0};
    const delMes=[],filtrados=[];   // para el resumen de arriba de la ficha (pintarResumen)
    let vendidasHoy=0;              // pestaña «Hoy»: todas las de hoy, se instalen cuando se instalen
    // Tarjeta «Ventas del día»: mismas reglas que Estadísticas (routers/estadisticas/estadisticas.py): día de
    // venta = hoy, sin canceladas ni repro según el STATUS DE COMISIÓN y sin excluir_de_reporte.
    const vDia={ventas:0,icon:0,bamo:0,pts:0,fuera:0};
    const toYM=function(v){if(!v)return'';const s=String(v).trim();return/^\d{4}-\d{2}/.test(s)?s.slice(0,7):'';};

    // Filtros activos (sin pestaña de status)
    const fTeam=getVal('teamFilter');
    const fAgent=getVal('agentFilter');
    const fSvc=getVal('serviceFilter');
    const fMercado=getVal('mercadoFilter');
    const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();
    const userName=String(ud.nombre||ud.name||ud.username||'').trim();
    const userUsername=String(ud.username||'').trim();
    const isAdm=isAdminOrBackoffice(role),isAgt=isAgent(role),isSup=isSupervisor(role);
    const vistaAdm=isAdminPuro(role);
    let activasHoy=0;               // KPI «Activas Hoy» (admins): Status Active + instalación hoy
    let instalanHoy=0;              // pestaña «Active Hoy»: todas las que se instalan hoy
    const normName=function(s){return String(s||'').replace(/[._]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().split(' ').filter(Boolean).slice(0,2).join(' ');};

    const _kpiSrc=__kpiLeadsData.length?__kpiLeadsData:__allLeadsData;
    _kpiSrc.forEach(function(l){
      if(!l)return;
      // Filtro rol agente
      if(isAgt){
        const norm=function(s){return String(s||'').replace(/\./g,' ').trim().toLowerCase();};
        if(norm(l.agente)!==norm(userName)&&norm(l.agente)!==norm(userUsername))return;
      } else if(isSup){
        const leadSup=String(l.supervisor||'').trim().toUpperCase();
        const userNomUpper=userName.replace(/\./g,' ').trim().toUpperCase();
        const kws=userNomUpper.split(/\s+/).filter(function(w){return w.length>=4;});
        const teamKws=String(ud.team||'').trim().toUpperCase().replace(/\bTEAM\b/g,'').trim().split(/\s+/).filter(function(w){return w.length>=4;});
        if(!kws.concat(teamKws).some(function(kw){return leadSup.includes(kw);}))return;
      }
      // Filtros de selects
      if(fTeam && !_teamMatches(l, fTeam)) return;
      if(fAgent&&normName(l.agente)!==normName(fAgent)&&normName(l.agenteNombre||'')!==normName(fAgent))return;
      if(fMercado&&l.mercado!==fMercado)return;
      if(fSvc){const su=fSvc.toUpperCase();if(String(l.servicios||'').toUpperCase().indexOf(su)===-1&&String(l.tipo_servicio||'').toUpperCase().indexOf(su)===-1)return;}
      filtrados.push(l);
      if(esActiveHoy(l,today))activasHoy++;
      if(esInstalaHoy(l,today))instalanHoy++;
      if(String(l.dia_venta||'').slice(0,10)===today){
        vendidasHoy++;
        const excl=(l._raw||{}).excluir_de_reporte;
        if(l.status_grupo==='cancelled'||l.status_grupo==='rescheduled'||excl===true||excl===1||excl==='1'){vDia.fuera++;}
        else{const m=String(l.mercado||'').toUpperCase();vDia.ventas++;vDia.pts+=_ptsDe(l);if(m.indexOf('ICON')>=0)vDia.icon++;if(m.indexOf('BAMO')>=0)vDia.bamo++;}
      }

      const dv=String(l.dia_venta||'').slice(0,10);
      const st=l.status_grupo;
      // Hoy: ventas del día. REPRO no cuenta: reprocesa una venta de días atrás (estado_comision.py);
      // aquí su grupo se llama 'rescheduled' (grupoComision).
      if(dv===today&&refMon===realMon&&st!=='oficina'&&st!=='reserva'&&st!=='hold'&&st!=='rescheduled')kpi.hoy++;
      if(fVenta||fInst){
        // Con un día elegido los KPIs cuentan ese día, no el mes.
        if(fVenta&&dv!==fVenta)return;
        if(fInst&&String(l.dia_instalacion||'').slice(0,10)!==fInst)return;
      // KPIs, tarjetas y gráficas: por DÍA DE VENTA (solo las filas de la lista van por instalación).
      // Administradores: también los KPIs y la tabla de % van por mes de INSTALACIÓN.
      } else if((vistaAdm?mesRef(l):(_ym(l.dia_venta)||_ym(l.createdAt||l.created_at)))!==refMon)return;
      delMes.push(l);
      const dvYM=toYM(l.dia_venta),diYM=toYM(l.dia_instalacion);
      if(dvYM&&diYM&&dvYM<diYM)kpi.colchon++;
      if(st==='oficina'){kpi.oficina++;return;}
      if(st==='reserva'){kpi.reserva++;return;}
      if(st==='hold'){kpi.hold++;return;}
      if(st==='completed'||st==='active'){kpi.mes++;kpi.activas++;}
      else if(st==='pending'){kpi.mes++;kpi.pend++;}
      else if(st==='cancelled')kpi.cancel++;
    });

    animateCount('costumer-ventas-hoy',kpi.hoy);
    animateCount('costumer-ventas-mes',kpi.mes);
    animateCount('costumer-ventas-activas',kpi.activas);
    animateCount('costumer-pendientes',kpi.pend);
    animateCount('costumer-cancelados',kpi.cancel);
    animateCount('costumer-oficina',kpi.oficina);
    animateCount('costumer-hold',kpi.hold);
    animateCount('costumer-colchon',kpi.colchon);
    pintarResumen(delMes,filtrados,refMon);
    pintarVentasDia(vDia,today);
    pintarActivasHoy(activasHoy,today,instalanHoy);
    const nHoy=document.getElementById('cl-tab-hoy-n');if(nHoy){nHoy.textContent=vendidasHoy;nHoy.hidden=!vendidasHoy;}
  }
  function animateCount(id,to){const el=document.getElementById(id);if(!el)return;const from=parseInt(el.textContent,10)||0;const dur=500,start=performance.now();function step(now){const p=Math.min((now-start)/dur,1);el.textContent=Math.round(from+(to-from)*p);if(p<1)requestAnimationFrame(step);}requestAnimationFrame(step);}
  window.updateKPIsWithColchon=function(){updateKPIs();};

  /* ── INLINE STATUS ── */
  window.inlineStatusChange=async function(selectEl){
    const leadId=selectEl.dataset.leadId,newStatus=selectEl.value;
    const lead=__allLeadsData.find(function(l){return String(l._id)===leadId;});
    if(!lead){showToast('Lead no encontrado','error');return;}
    if(String(leadId).startsWith('tmp-')){showToast('Este lead no tiene ID válido — recarga la página','error');return;}
    if(newStatus==='reprogramada'){abrirReprogramar(selectEl,leadId);return;}
    const oldStatus=lead.status;
    const oldCls=(STATUS_CFG[oldStatus]||{cls:'badge-hold'}).cls;
    const newCls=(STATUS_CFG[newStatus]||{cls:'badge-hold'}).cls;
    lead.status=newStatus;
    selectEl.classList.remove(oldCls);selectEl.classList.add(newCls);
    updateKPIs();
    const res=await AUTH.secureFetch('/api/leads/'+leadId,{method:'PUT',body:JSON.stringify({status:newStatus})});
    if(res&&res.ok){showToast('Status actualizado ✓','ok');showCRMNotif('status',{cliente:lead.nombre_cliente||leadId,actor:getUserData().name||getUserData().username||'Tú',detalle:'Cambió el status del lead',extra:'Nuevo status: '+newStatus});applyFilters();}
    else if(res){lead.status=oldStatus;selectEl.value=oldStatus;selectEl.classList.remove(newCls);selectEl.classList.add(oldCls);showToast('No se pudo guardar el status','error');}
  };

  /* ── STATUS COMISIÓN: guardar ── */
  window.inlineStatusComisionChange=async function(selectEl){
    const leadId=selectEl.dataset.leadId,newStatus=selectEl.value;
    const lead=__allLeadsData.find(function(l){return String(l._id)===leadId;});
    if(!lead){showToast('Lead no encontrado','error');return;}
    if(String(leadId).startsWith('tmp-')){showToast('Este lead no tiene ID válido — recarga la página','error');return;}
    const oldStatus=lead.status_comision||'';
    selectEl.disabled=true;
    const res=await AUTH.secureFetch('/api/leads/'+leadId+'/status-comision',{method:'PUT',body:JSON.stringify({status_comision:newStatus})});
    selectEl.disabled=false;
    if(res&&res.ok){
      lead.status_comision=newStatus;lead.status_grupo=grupoComision(newStatus);
      lead._es_colchon=isColchonLead(lead)&&lead.status_grupo==='completed';
      showToast('Status de comisión: '+newStatus+' ✓','ok');
      applyFilters();
    }else if(res){
      selectEl.value=oldStatus;
      const e=await res.json().catch(function(){return{};});
      showToast(e.detail||'No se pudo guardar el status de comisión','error');
    }
  };

  /* ── EDIT MODAL ── */
  window.editLead=function(leadId){
    const lead=__allLeadsData.find(function(l){return String(l._id)===String(leadId);});
    if(!lead){showToast('Lead no encontrado','error');return;}
    const raw=lead._raw||{},pick=function(keys){return pickField(lead,keys)||pickField(raw,keys)||'';};
    setVal('edit-lead-id',leadId);setVal('edit-id',leadId);
    setVal('edit-nombre',pick(['nombre_cliente','clientName','nombre']));
    setVal('edit-telefono',pick(['telefono','telefono_principal','phone']));
    setVal('edit-telefono-alt',pick(['telefono_alt','telefono_alterno','altPhone']));
    setVal('edit-cuenta',pick(['numero_cuenta','no_cuenta','accountNumber']));
    setVal('edit-direccion',pick(['direccion','address']));
    setVal('edit-zip',pick(['zip_code','zip','zipcode']));
    setSelectSafe('edit-autopago',lead.autopago);setSelectSafe('edit-riesgo',lead.riesgo);
    setSelectSafe('edit-tipo-servicio',pick(['tipo_servicio','serviceType']));
    setSelectSafe('edit-sistema',pick(['sistema','system']));
    setSelectSafe('edit-mercado',pick(['mercado','market']));
    if(window.Productos) window.Productos.fillSelect(document.getElementById('edit-servicios'), pick(['servicios']));
    else setSelectSafe('edit-servicios',pick(['servicios']));
    setVal('edit-dia-venta',String(pick(['dia_venta','saleDate','fecha_venta'])).slice(0,10));
    setVal('edit-dia-instalacion',String(pick(['dia_instalacion','installDate'])).slice(0,10));
    setVal('edit-puntaje',lead.puntaje!==''?lead.puntaje:'');
    setSelectSafe('edit-status',lead.status);
    (function(){const ud=getUserData(),bo=isBackoffice(ud.role||ud.rol),sel=document.getElementById('edit-status');if(sel){sel.disabled=bo;sel.title=bo?'Backoffice no puede cambiar el status (solo el status de comisión)':'';}})();
    setVal('edit-supervisor',pick(['supervisor','team']));
    setVal('edit-motivo',pick(['motivo_llamada','motivo','reason']));

    // ── Campo Agente: poblar con usuarios + pre-seleccionar el actual ──
    (function(){
      const ud=getUserData();
      const myRole=String(ud.role||ud.rol||'').toLowerCase();
      const canEdit=isAdminOrBackoffice(myRole)||isSupervisor(myRole);
      const sel=document.getElementById('edit-agente');
      if(!sel)return;
      sel.disabled=!canEdit;

      // Construir opciones: agentes de la API + agentes únicos en leads cargados
      const names=new Set();
      if(Array.isArray(__usersFromAPI)){
        __usersFromAPI.forEach(function(u){
          const r=String(u.role||'').toLowerCase();
          if(r.includes('agente')||r.includes('vendedor')||r.includes('agent')||r.includes('lineas')){
            const n=u.name||u.username||'';
            if(n.trim())names.add(n.trim());
          }
        });
      }
      // Completar con agentes únicos de la tabla actual
      if(Array.isArray(__allLeadsData)){
        __allLeadsData.forEach(function(l){
          const a=l.agente||l.agenteNombre||'';
          if(a.trim())names.add(a.trim());
        });
      }

      const currentAgent=pick(['agenteNombre','agente','createdBy','creadoPor'])||'';
      sel.innerHTML='<option value="">— Sin asignar —</option>';
      Array.from(names).sort().forEach(function(n){
        const opt=document.createElement('option');
        opt.value=n;
        opt.textContent=n;
        if(n.toLowerCase()===currentAgent.toLowerCase())opt.selected=true;
        sel.appendChild(opt);
      });
      // Si el agente actual no está en la lista, añadirlo
      if(currentAgent&&!Array.from(names).some(function(n){return n.toLowerCase()===currentAgent.toLowerCase();})){
        const opt=document.createElement('option');
        opt.value=currentAgent;
        opt.textContent=currentAgent+' (actual)';
        opt.selected=true;
        sel.insertBefore(opt,sel.options[1]);
      }
    })();
    const idSpan=document.getElementById('modal-lead-id');if(idSpan)idSpan.textContent='#'+String(leadId).slice(-4).toUpperCase();
    const isCol=!!lead._es_colchon;
    const container=document.getElementById('liberar-reserva-container');
    if(container){const showBanner=(lead.status_grupo==='reserva'||lead.was_reserva)&&!isCol;container.style.display=showBanner?'block':'none';if(showBanner){const sel=document.getElementById('liberar-agente-select');if(sel){const agentSet=new Set();__allLeadsData.forEach(function(l){const a=l.agente||'';if(a.trim())agentSet.add(a.trim());});sel.innerHTML='<option value="">-- Selecciona agente --</option>';Array.from(agentSet).sort().forEach(function(a){const opt=document.createElement('option');opt.value=a;opt.textContent=a;sel.appendChild(opt);});}}}

    // ── Permisos de edición: solo Admin y Backoffice pueden modificar ──
    (function(){
      const ud=getUserData();
      const myRole=String(ud.role||ud.rol||'').toLowerCase();
      const canEdit=isAdminOrBackoffice(myRole);
      const modal=document.getElementById('editarModal');
      if(!modal)return;
      // Habilitar/deshabilitar todos los campos editables
      modal.querySelectorAll('input,select,textarea').forEach(function(el){
        if(el.id==='edit-lead-id'||el.id==='edit-id')return; // campos ocultos siempre activos
        el.disabled=!canEdit;
        el.style.opacity=canEdit?'':'0.6';
        el.style.cursor=canEdit?'':'not-allowed';
      });
      // Botón guardar
      const saveBtn=modal.querySelector('.btn-save');
      if(saveBtn){
        saveBtn.disabled=!canEdit;
        saveBtn.style.opacity=canEdit?'':'0.45';
        saveBtn.style.cursor=canEdit?'':'not-allowed';
        saveBtn.title=canEdit?'':'Solo administradores y backoffice pueden guardar cambios';
      }
      // Banner informativo si no puede editar
      let noEditBanner=modal.querySelector('.no-edit-banner');
      if(!canEdit){
        if(!noEditBanner){
          noEditBanner=document.createElement('div');
          noEditBanner.className='no-edit-banner';
          noEditBanner.style.cssText='background:var(--warn-bg);border:1px solid var(--warn-ln);border-radius:8px;padding:8px 14px;font-size:.74rem;color:var(--warn);font-weight:600;margin-bottom:12px;display:flex;align-items:center;gap:8px;';
          noEditBanner.innerHTML='<span>🔒</span> Solo Administradores y Backoffice pueden editar esta información.';
          const body=modal.querySelector('.modal-body');
          if(body)body.insertBefore(noEditBanner,body.firstChild);
        }
        noEditBanner.style.display='flex';
      } else {
        if(noEditBanner)noEditBanner.style.display='none';
      }
    })();

    document.getElementById('editarModal-wrapper').style.display='flex';
    setTimeout(function(){const m=document.getElementById('editarModal');if(m)m.scrollTop=0;},50);
    renderNotesPanel(leadId);
  };
  window.cerrarModal=function(){document.getElementById('editarModal-wrapper').style.display='none';};

  // Auto-fill tipo-servicio y sistema al cambiar servicios en el modal
  (function(){
    async function updateEditScore(){
      var svc=getVal('edit-servicios'); if(!svc) return;
      var sc = window.Productos ? await window.Productos.scoreFor(svc, getVal('edit-riesgo')||'', getVal('edit-tipo-servicio')||'') : 0;
      setVal('edit-puntaje', sc);
    }
    document.addEventListener('change',function(e){
      if(!e.target) return;
      if(e.target.id==='edit-servicios'){
        var svc=e.target.value;
        var meta = window.Productos && window.Productos.metaFor(svc);
        if(meta){ if(meta.tipo) setSelectSafe('edit-tipo-servicio',meta.tipo); if(meta.sistema) setSelectSafe('edit-sistema',meta.sistema); }
        updateEditScore();
      } else if(e.target.id==='edit-riesgo'||e.target.id==='edit-tipo-servicio'){
        updateEditScore();
      }
    });
  })();

  /* ── MODAL EDICIÓN CLIENTE ── */
  var _expandedRowId=null;
  var _inlineImgFile=null;
  var _inlineImgRemoved=false;

  window.closeEditModal=function(){
    var m=document.getElementById('editClienteModal');
    if(m)m.style.display='none';
    document.body.style.overflow='';
    _expandedRowId=null;_inlineImgFile=null;_inlineImgRemoved=false;
  };

  window.toggleRowExpand=function(lid){
    var modal=document.getElementById('editClienteModal');
    if(modal&&modal.style.display==='flex'&&_expandedRowId===String(lid)){window.closeEditModal();return;}
    if(modal&&modal.style.display==='flex'){window.closeEditModal();}
    _expandedRowId=String(lid);
    _inlineImgFile=null;
    _inlineImgRemoved=false;

    var lead=__allLeadsData.find(function(l){return String(l._id)===String(lid);});
    if(!lead)return;
    var row=document.querySelector('#costumer-tbody [data-id="'+lid+'"]');

    // Marcar notas como vistas y quitar el puntito de la fila
    _setNoteSeen(lid);
    var _dot=row&&row.querySelector('.unread-note-dot');
    if(_dot)_dot.remove();

    var ud=getUserData();
    var myRole=String(ud.role||ud.rol||'').toLowerCase();
    var canEdit=isAdminOrBackoffice(myRole);
    var dis=canEdit?'':'disabled';
    var opacity=canEdit?'':'opacity:.6;pointer-events:none;';

    var imgSrc=_safeImgUrl(lead.imagen_url);
    var imgZoneHtml=
      '<div id="ile-img-zone-'+lid+'" class="em-drop" style="border:1.5px dashed var(--line-2);border-radius:10px;background:var(--sheet-2);height:180px;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;cursor:pointer;" data-act="ile-click" data-lid="'+lid+'">'+
        (imgSrc
          ?'<img id="ile-img-preview-'+lid+'" src="'+escHTML(imgSrc)+'" style="width:100%;height:100%;object-fit:cover;position:absolute;inset:0;" data-act="lb-img" data-img="'+escHTML(imgSrc)+'" title="Click para ampliar">'+
           '<div style="position:absolute;bottom:3px;right:5px;background:rgba(0,0,0,.4);color:#fff;font-size:.6rem;padding:1px 5px;border-radius:2px;pointer-events:none;">🔍 Ver</div>'+
           (canEdit?'<button type="button" data-act="ile-remove" data-lid="'+lid+'" style="position:absolute;top:3px;right:4px;background:rgba(239,68,68,.85);border:none;border-radius:3px;color:#fff;font-size:.6rem;padding:1px 5px;cursor:pointer;font-weight:700;">✕</button>':'')
          :'<div style="display:flex;flex-direction:column;align-items:center;gap:3px;pointer-events:none;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9488" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><span style="font-size:.6rem;color:#5a7a8a;font-weight:700;text-transform:uppercase;letter-spacing:.05em;">Subir imagen</span></div>'
        )+
      '</div>'+
      '<input type="file" id="ile-file-'+lid+'" accept="image/*" style="display:none" data-act="ile-file-sel" data-lid="'+lid+'">';


    function _fieldIcon(ic){if(ic==='person')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';if(ic==='phone')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.77 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.5a16 16 0 0 0 5.59 5.59l1.06-1.06a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 16.92z"/></svg>';if(ic==='card')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>';if(ic==='location')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';if(ic==='calendar')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';if(ic==='tag')return'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>';return'';}
    function iField(lbl,id,val,type,ic){type=type||'text';return'<div><label style="font-size:.63rem;font-weight:700;text-transform:uppercase;color:var(--ink-3);letter-spacing:.06em;display:block;margin-bottom:4px;">'+lbl+'</label><div style="position:relative;"><input type="'+type+'" id="ile-'+id+'-'+lid+'" value="'+escHTML(String(val||''))+'" '+dis+' style="width:100%;padding:7px '+(ic?'30':'10')+'px 7px 10px;border:1px solid var(--line-1);border-radius:8px;font-size:.82rem;color:var(--ink-1);background:var(--sheet);box-sizing:border-box;'+opacity+'">'+(ic?'<span style="position:absolute;right:9px;top:50%;transform:translateY(-50%);color:var(--ink-4);pointer-events:none;display:inline-flex;align-items:center;">'+_fieldIcon(ic)+'</span>':'')+'</div></div>';}
    function sField(lbl,id,opts){return'<div><label style="font-size:.63rem;font-weight:700;text-transform:uppercase;color:var(--ink-3);letter-spacing:.06em;display:block;margin-bottom:4px;">'+lbl+'</label><select id="ile-'+id+'-'+lid+'" '+dis+' style="width:100%;padding:7px 10px;border:1px solid var(--line-1);border-radius:8px;font-size:.82rem;color:var(--ink-1);background:var(--sheet);'+opacity+'">'+opts+'</select></div>';}
    function selOpt(vals,cur){return vals.map(function(v){var vv=Array.isArray(v)?v[0]:v,lbl=Array.isArray(v)?v[1]:v;return'<option value="'+escHTML(vv)+'"'+(String(cur||'').toLowerCase()===String(vv).toLowerCase()?' selected':'')+'>'+escHTML(lbl)+'</option>';}).join('');}
    function _sec(icon,title,body){return'<div style="background:var(--sheet);border:1px solid var(--line-1);border-radius:12px;padding:14px 16px;"><div style="display:flex;align-items:center;gap:7px;font-size:.8rem;font-weight:700;color:var(--ink-2);margin-bottom:12px;">'+icon+' '+title+'</div>'+body+'</div>';}

    var svcCurrent=Array.isArray(lead.servicios)?lead.servicios[0]:lead.servicios||'';

    // ── Helpers modal ──
    var phoneIcon='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.77 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.5a16 16 0 0 0 5.59 5.59l1.06-1.06a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 16.92z"/></svg>';
    function _mSec(icon,title,body,accent){return'<div class="em-sec" style="background:var(--sheet);border:1px solid var(--line-1);border-radius:12px;padding:18px 22px;'+(accent?'border-left:3px solid '+accent+';padding-left:19px;':'')+'">'+'<div class="em-sec-head" style="display:flex;align-items:center;gap:9px;margin-bottom:16px;"><span class="em-sec-ico" style="width:28px;height:28px;background:var(--a-bg);border-radius:8px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">'+icon+'</span><span class="em-sec-title" style="font-size:.73rem;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:var(--ink-1);">'+title+'</span></div>'+body+'</div>';}
    function _mField(lbl,id,val,type,lIcon){return'<div class="em-field"><label class="em-lbl" style="font-size:.65rem;font-weight:600;text-transform:uppercase;color:var(--ink-3);letter-spacing:.05em;display:block;margin-bottom:5px;">'+lbl+'</label><div style="position:relative;">'+(lIcon?'<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--ink-4);pointer-events:none;display:inline-flex;">'+lIcon+'</span>':'')+'<input class="em-input'+(lIcon?' em-has-ico':'')+'" type="'+type+'" id="ile-'+id+'-'+lid+'" value="'+escHTML(String(val||''))+'" '+dis+' style="width:100%;padding:9px '+(lIcon?'10px 9px 32px':'12px')+';border:1px solid var(--line-1);border-radius:8px;font-size:.85rem;color:var(--ink-1);background:var(--sheet);box-sizing:border-box;'+opacity+'"></div></div>';}
    function _mSel(lbl,id,opts){return'<div class="em-field"><label class="em-lbl" style="font-size:.65rem;font-weight:600;text-transform:uppercase;color:var(--ink-3);letter-spacing:.05em;display:block;margin-bottom:5px;">'+lbl+'</label><select class="em-input" id="ile-'+id+'-'+lid+'" '+dis+' style="width:100%;padding:9px 12px;border:1px solid var(--line-1);border-radius:8px;font-size:.85rem;color:var(--ink-1);background:var(--sheet);'+opacity+'">'+opts+'</select></div>';}
    function selOpt(vals,cur){return vals.map(function(v){var vv=Array.isArray(v)?v[0]:v,lbl=Array.isArray(v)?v[1]:v;return'<option value="'+escHTML(vv)+'"'+(String(cur||'').toLowerCase()===String(vv).toLowerCase()?' selected':'')+'>'+escHTML(lbl)+'</option>';}).join('');}

    // Imagen: thumbnail si existe, zona upload si no
    var imgDisplayHtml;
    if(imgSrc){
      var _fn=escHTML(imgSrc.split('/').pop().split('?')[0])||'imagen.png';
      imgDisplayHtml=
        '<div class="em-file" style="display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line-1);border-radius:8px;background:var(--sheet-2);">'+
          '<div style="width:46px;height:46px;border-radius:6px;overflow:hidden;flex-shrink:0;border:1px solid var(--line-1);display:flex;align-items:center;justify-content:center;background:var(--sheet);">'+
            '<img src="'+escHTML(imgSrc)+'" style="width:100%;height:100%;object-fit:cover;cursor:zoom-in;" data-act="lb-img" data-img="'+escHTML(imgSrc)+'" title="Ver imagen">'+
          '</div>'+
          '<div style="flex:1;min-width:0;">'+
            '<div style="font-size:.82rem;font-weight:600;color:var(--ink-1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+_fn+'</div>'+
            '<div style="font-size:.72rem;color:var(--a);cursor:pointer;margin-top:2px;" data-act="lb-img" data-img="'+escHTML(imgSrc)+'">Click para ampliar</div>'+
          '</div>'+
          (canEdit?'<button class="em-btn em-btn-ghost em-btn-sm" type="button" data-act="ile-click" data-lid="'+lid+'" style="padding:6px 14px;border:1px solid var(--line-1);border-radius:6px;background:var(--sheet);font-size:.78rem;font-weight:600;cursor:pointer;color:var(--ink-2);flex-shrink:0;white-space:nowrap;">Cambiar</button>':'')+
        '</div>'+
        '<input type="file" id="ile-file-'+lid+'" accept="image/*" style="display:none" data-act="ile-file-sel" data-lid="'+lid+'">';
    } else {
      imgDisplayHtml=imgZoneHtml;
    }

    // ── Vista de perfil: izquierda = ficha del cliente, derecha = formulario ──
    var _stCfg=STATUS_CFG[lead.status]||{label:lead.status||'—',cls:'badge-hold'};
    var _ptsNum=lead.puntaje!==''&&lead.puntaje!==null&&lead.puntaje!==undefined?parseFloat(String(lead.puntaje).replace(',','.')):null;
    var _ptsCls=_ptsNum===null?'pts-none':_ptsNum>=1?'pts-high':_ptsNum>=0.5?'pts-mid':'pts-low';
    var _nmP=String(lead.nombre_cliente||'').trim();
    var _iniP=(_nmP.split(/\s+/).filter(Boolean).slice(0,2).map(function(w){return w.charAt(0);}).join('')||'?').toUpperCase();
    var _svcP=(Array.isArray(lead.servicios)?lead.servicios:[lead.servicios]).filter(Boolean).map(function(x){return escHTML(String(x));}).join(' · ');
    function _pGroup(title,body){return'<section class="ep-group"><h3 class="ep-group-title">'+title+'</h3>'+body+'</section>';}
    function _pRow(cols,body){return'<div class="ep-row ep-cols-'+cols+'">'+body+'</div>';}

    var html=
      '<div class="ep-shell">'+

        // ═══ Columna izquierda: perfil ═══
        '<aside class="ep-profile">'+
          '<div class="ep-avatar" aria-hidden="true">'+escHTML(_iniP)+'</div>'+
          '<div class="ep-name">'+escHTML(lead.nombre_cliente||'Sin nombre')+'</div>'+
          '<div class="ep-agent">'+escHTML(lead.agente||'Sin agente')+'</div>'+
          '<div class="ep-chips">'+
            '<span class="ep-status '+_stCfg.cls+'">'+escHTML(_stCfg.label)+'</span>'+
            '<span class="ep-pts '+_ptsCls+'">'+(_ptsNum!==null?escHTML(String(lead.puntaje)):'—')+' <small>pts</small></span>'+
          '</div>'+
          (_svcP?'<div class="ep-svc">'+_svcP+(lead.mercado?' · '+escHTML(lead.mercado):'')+'</div>':'')+

          '<div class="ep-divider"></div>'+

          '<dl class="ep-facts">'+
            '<div><dt>Teléfono</dt><dd class="ep-mono">'+escHTML(lead.telefono?normalizePhoneNumber(lead.telefono):'—')+'</dd></div>'+
            '<div><dt>Supervisor</dt><dd>'+escHTML(fmtSupervisor(lead.supervisor)||'—')+'</dd></div>'+
            '<div><dt>Motivo</dt><dd>'+escHTML(lead.motivo_llamada||'—')+'</dd></div>'+
          '</dl>'+

          '<div class="ep-divider"></div>'+

          '<div class="ep-mini-fields">'+
            _mField('Día venta','dv',lead.dia_venta,'date','')+
            _mField('Día instalación','di',lead.dia_instalacion,'date','')+
            '<div class="em-field"><label class="em-lbl">Puntaje</label>'+
              '<input class="em-input em-pts" type="number" step="0.05" id="ile-pts-'+lid+'" value="'+escHTML(String(lead.puntaje||''))+'" '+dis+' style="'+opacity+'">'+
            '</div>'+
          '</div>'+

          '<div class="ep-divider"></div>'+

          '<div class="ep-capture">'+
            '<div class="ep-capture-head"><span class="ep-label">Captura o contrato</span>'+
              (imgSrc?'<span class="em-verified">Verificado</span>':'')+
            '</div>'+
            imgDisplayHtml+
            '<div id="ile-caps-row-'+lid+'" class="ep-caps-row"></div>'+
            '<div id="ile-llamada-reg-'+lid+'"></div>'+
          '</div>'+
        '</aside>'+

        // ═══ Columna derecha: formulario ═══
        '<div class="ep-main">'+
          '<header class="ep-head">'+
            '<div>'+
              '<div class="ep-eyebrow">Ficha del cliente</div>'+
              '<h2 class="ep-title">Editar información</h2>'+
            '</div>'+
            '<button type="button" class="ep-close" data-act="close-edit" aria-label="Cerrar">'+
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>'+
            '</button>'+
          '</header>'+
          (!canEdit?'<div class="ep-lock">🔒 Solo Administradores y Backoffice pueden editar.</div>':'')+

          '<div class="ep-form">'+
            _pGroup('Personal',
              _pRow(1,_mField('Nombre cliente','nombre',lead.nombre_cliente,'text',''))+
              _pRow(2,_mField('Teléfono principal','tel',lead.telefono,'tel',phoneIcon)+_mField('Teléfono alterno','tel-alt',lead.telefono_alt,'tel',phoneIcon))
            )+
            _pGroup('Cuenta',
              _pRow(2,_mField('No. cuenta','cuenta',lead.numero_cuenta,'text','')+_mSel('Autopago','autopago','<option value="">—</option>'))+
              _pRow('3-1',_mField('Dirección','dir',lead.direccion,'text','')+_mField('ZIP code','zip',lead.zip_code,'text',''))
            )+
            _pGroup('Servicio',
              _pRow(2,_mSel('Tipo servicio','tipo','<option value="">Elige</option>')+
                '<div class="em-field"><label class="em-lbl">Servicio</label><select class="em-input" id="ile-svc-'+lid+'" '+dis+' style="'+opacity+'"></select></div>')+
              _pRow(2,_mSel('Sistema','sistema','<option value="">Elige</option>')+
                _mSel('Riesgo','riesgo','<option value="">—</option>'+selOpt([['Alto','Alto'],['Medio','Medio'],['Bajo','Bajo'],['N/A','N/A']],lead.riesgo)))
            )+
            _pGroup('Gestión',
              _pRow(2,_mSel('Status','status',selOpt(esVistaAdmin()?_opcStatusAdmin(lead.status):[['pending','Pending'],['completed','Active/Completed'],['oficina','Oficina'],['reserva','En Reserva'],['cancelled','Cancelled'],['hold','Hold'],['rescheduled','Rescheduled']],_claveStatus(lead.status)))+
                _mSel('Mercado','mercado','<option value="">Elige</option>'))+
              _pRow(2,_mSel('Supervisor','sup','<option value="">—</option>')+_mSel('Agente','agente','<option value="">— Agente —</option>'))+
              _pRow(1,_mSel('Motivo llamada','motivo','<option value="">—</option>'))
            )+
            // Caso a solventar (semáforo de clientes) — lo rellena _loadCasoUI()
            '<section class="ep-group ec-caso" id="ile-caso-'+escHTML(lid)+'" aria-live="polite">'+
              '<h3 class="ep-group-title">Caso a solventar</h3>'+
              '<div class="ec-cargando">Cargando…</div>'+
            '</section>'+
            // Notas
            '<section class="ep-group">'+
              '<div class="ep-group-bar">'+
                '<h3 class="ep-group-title">Notas <span id="notes-count-badge" class="em-count">0</span></h3>'+
                '<button type="button" class="ep-link" data-act="toggle-note" data-lid="'+lid+'">+ Agregar nota</button>'+
              '</div>'+
              '<div id="ile-note-wrap-'+lid+'" class="em-note-wrap" style="display:none;">'+
                '<input type="hidden" id="edit-lead-id" value="'+escHTML(String(lid))+'">'+
                '<textarea class="em-input" id="new-note-input" rows="3" placeholder="Escribe una nota… (Ctrl+Enter para guardar)"></textarea>'+
                '<div class="ep-note-actions">'+
                  '<select class="em-input" id="note-type-select"><option value="general">💬 General</option><option value="llamada">📞 Llamada</option><option value="visita">🏠 Visita</option><option value="alerta">⚠️ Alerta</option><option value="seguimiento">📌 Seguimiento</option></select>'+
                  '<button id="btn-add-note" class="em-btn em-btn-primary em-btn-sm" type="button" data-act="add-note">Guardar nota</button>'+
                '</div>'+
              '</div>'+
              '<div id="notes-list" class="ep-notes"></div>'+
            '</section>'+
          '</div>'+

          '<footer class="ep-foot">'+
            (canEdit?'<button class="em-btn em-btn-borrar" type="button" data-act="del-lead-modal" data-lid="'+lid+'" title="Eliminar esta venta"><i class="ph ph-trash" aria-hidden="true"></i> Eliminar venta</button>':'')+
            '<button class="em-btn em-btn-ghost" type="button" data-act="close-edit">Cancelar</button>'+
            (canEdit
              ?'<button class="em-btn em-btn-primary" type="button" data-act="guardar-inline" data-lid="'+lid+'" id="ile-save-'+lid+'">'+
                 '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Guardar cambios</button>'
              :'<button class="em-btn em-btn-primary" type="button" data-act="guardar-img" data-lid="'+lid+'" id="ile-save-img-'+lid+'">📷 Subir imagen</button>')+
          '</footer>'+
        '</div>'+
      '</div>';

    // Mostrar modal
    var content=document.getElementById('editClienteContent');
    if(content)content.innerHTML=html;
    var modalEl=document.getElementById('editClienteModal');
    if(modalEl){modalEl.style.display='flex';document.body.style.overflow='hidden';}

    // ── Poblar selects del modal desde el BACKEND (sin hardcode) ──
    // Servicios/tipo/sistema ← /api/productos ; mercado/autopago/motivo ← /api/catalogos ;
    // supervisor ← /api/teams/supervisors-list (guarda el NOMBRE completo, como la BD).
    (function(){
      var byId=function(p){return document.getElementById('ile-'+p+'-'+lid);};
      if(window.Productos){
        Promise.all([window.Productos.load(), window.Catalogos?window.Catalogos.load():Promise.resolve()]).then(function(){
          window.Productos.fillSelect(byId('svc'), (svcCurrent||lead.servicios||''), 'Elige');
          window.Productos.fillEnum(byId('tipo'), window.Productos.tiposConExtra(), lead.tipo_servicio||'', 'Elige');
          window.Productos.fillEnum(byId('sistema'), window.Productos.sistemas(), lead.sistema||'', 'Elige');
        });
      }
      if(window.Catalogos){
        window.Catalogos.fillSelect(byId('mercado'), 'mercado', lead.mercado||'', 'Elige');
        window.Catalogos.fillSelect(byId('autopago'), 'autopago', lead.autopago||'', '—');
        window.Catalogos.fillSelect(byId('motivo'), 'motivo', lead.motivo_llamada||'', '—');
      }
      // Supervisores desde el backend — el value es el NOMBRE completo (lo que guarda la BD)
      var supSel=byId('sup');
      if(supSel){
        var cur=String(lead.supervisor||'');
        fetch('/api/teams/supervisors-list?seccion=residencial',{credentials:'include'})
          .then(function(r){return r&&r.ok?r.json():null;})
          .then(function(d){
            if(!d)return;
            (d.supervisors||[]).forEach(function(sv){
              var n=String(sv.name||sv.username||'').trim(); if(!n)return;
              var o=document.createElement('option'); o.value=n;
              o.textContent=n+(sv.team?(' — '+sv.team):'');
              if(n.toLowerCase()===cur.toLowerCase())o.selected=true;
              supSel.appendChild(o);
            });
            if(cur && !Array.prototype.some.call(supSel.options,function(o){return o.value.toLowerCase()===cur.toLowerCase();})){
              var oo=document.createElement('option');oo.value=cur;oo.textContent=cur+' (actual)';oo.selected=true;supSel.appendChild(oo);
            }
          }).catch(function(){
            if(cur){var o=document.createElement('option');o.value=cur;o.textContent=cur;o.selected=true;supSel.appendChild(o);}
          });
      }
    })();

    // Poblar select de Agente desde la API
    (function(){
      var agenteSel=document.getElementById('ile-agente-'+lid);
      if(!agenteSel)return;
      var currentAgente=lead.agente||lead.agente_nombre||'';
      AUTH.secureFetch('/api/users/agents?seccion=residencial').then(function(r){return r&&r.ok?r.json():null;}).then(function(data){
        if(!data)return;
        var users=data.agents||data.data||data.users||[];
        var getName=function(u){return(u.name||u.fullName||u.nombre||u.username||'').trim();};
        var agentes=users.filter(function(u){var r=String(u.role||'').toLowerCase();return r.includes('agente')||r.includes('vendedor')||r.includes('agent');}).sort(function(a,b){return getName(a).localeCompare(getName(b));});
        agentes.forEach(function(u){
          var n=getName(u);if(!n)return;
          var o=document.createElement('option');o.value=n;o.textContent=n;
          if(n.toLowerCase()===currentAgente.toLowerCase())o.selected=true;
          agenteSel.appendChild(o);
        });
        // Si el agente actual no está en la lista, agregarlo como opción
        if(currentAgente&&!agentes.some(function(u){return getName(u).toLowerCase()===currentAgente.toLowerCase();})){
          var o=document.createElement('option');o.value=currentAgente;o.textContent=currentAgente;o.selected=true;
          agenteSel.insertBefore(o,agenteSel.options[1]||null);
        }
      }).catch(function(){
        // Fallback: poner el agente actual si no carga la API
        if(currentAgente){var o=document.createElement('option');o.value=currentAgente;o.textContent=currentAgente;o.selected=true;agenteSel.appendChild(o);}
      });
    })();

    renderNotesPanel(lid);
    _loadLlamadasUI(lid);
    _loadCasoUI(lid);
    var _noteTA=document.getElementById('new-note-input');
    if(_noteTA){_noteTA.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();window.addNoteToLead();}});}
  };

  window._ileFileSelect=function(e,lid){
    var file=e.target.files&&e.target.files[0];
    if(!file)return;
    _inlineImgFile=file;
    var reader=new FileReader();
    reader.onload=function(ev){
      var zone=document.getElementById('ile-img-zone-'+lid);
      if(!zone)return;
      zone.innerHTML=
        '<img id="ile-img-preview-'+lid+'" src="'+ev.target.result+'" style="width:100%;height:100%;object-fit:cover;position:absolute;inset:0;" data-act="lb-img" data-img="'+ev.target.result+'" title="Click para ampliar">'+
        '<div style="position:absolute;bottom:3px;right:5px;background:rgba(0,0,0,.4);color:#fff;font-size:.6rem;padding:1px 5px;border-radius:2px;pointer-events:none;">🔍 Ver</div>'+
        '<button type="button" data-act="ile-remove" data-lid="'+lid+'" style="position:absolute;top:3px;right:4px;background:rgba(239,68,68,.85);border:none;border-radius:3px;color:#fff;font-size:.6rem;padding:1px 5px;cursor:pointer;font-weight:700;">✕</button>'+
        '<input type="file" id="ile-file-'+lid+'" accept="image/*" style="display:none" data-act="ile-file-sel" data-lid="'+lid+'">';
    };
    reader.readAsDataURL(file);
  };

  window._ileRemoveImg=function(lid){
    _inlineImgFile=null;
    _inlineImgRemoved=true;
    var zone=document.getElementById('ile-img-zone-'+lid);
    if(!zone)return;
    zone.innerHTML=
      '<div style="display:flex;flex-direction:column;align-items:center;gap:3px;pointer-events:none;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9488" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><span style="font-size:.6rem;color:#5a7a8a;font-weight:700;text-transform:uppercase;letter-spacing:.05em;">Subir imagen</span></div>'+
      '<input type="file" id="ile-file-'+lid+'" accept="image/*" style="display:none" data-act="ile-file-sel" data-lid="'+lid+'">';
    zone.onclick=function(){var fi=document.getElementById('ile-file-'+lid);if(fi)fi.click();};
  };

  window.guardarInlineEdit=async function(lid){
    var lead=__allLeadsData.find(function(l){return String(l._id)===String(lid);});
    if(!lead)return;
    var g=function(sfx){var el=document.getElementById('ile-'+sfx+'-'+lid);return el?el.value.trim():'';};
    var btn=document.getElementById('ile-save-'+lid);
    if(btn){btn.disabled=true;btn.textContent='⏳ Guardando…';}

    var imgUrl=_inlineImgRemoved?'':( lead.imagen_url||'');
    if(_inlineImgFile){
      try{
        if(btn)btn.textContent='⏳ Subiendo imagen…';
        var fd=new FormData();fd.append('file',_inlineImgFile);
        var token='';
        var upRes=await fetch('/api/files/upload',{method:'POST',credentials:'include',headers:{},body:fd});
        if(upRes.ok){var upData=await upRes.json();var newUrl=(upData.data&&upData.data.url)||'';if(newUrl)imgUrl=newUrl;}
      }catch(_){}
    }

    var updates={
      nombre_cliente:      g('nombre'),
      telefono_principal:  g('tel'),
      telefono:            g('tel'),
      telefono_alterno:    g('tel-alt'),
      telefono_alt:        g('tel-alt'),
      numero_cuenta:   g('cuenta'),
      direccion:       g('dir'),
      zip_code:        g('zip'),
      autopago:        g('autopago'),
      riesgo:          g('riesgo'),
      status:          g('status'),
      tipo_servicio:   g('tipo'),
      sistema:         g('sistema'),
      mercado:         g('mercado'),
      servicios:       g('svc'),
      dia_venta:       g('dv'),
      dia_instalacion: g('di'),
      puntaje:         g('pts')?parseFloat(g('pts'))||0:'',
      supervisor:      g('sup'),
      agente:          g('agente'),
      // En todo el CRM manda agente_nombre (COALESCE(agente_nombre, agente)): hay que cambiar ambos.
      agenteNombre:    g('agente'),
      motivo_llamada:  g('motivo'),
      imagen_url:      imgUrl,
    };
    if(btn)btn.textContent='⏳ Guardando…';
    var res=await AUTH.secureFetch('/api/leads/'+lid,{method:'PUT',body:JSON.stringify(updates)});
    if(res&&res.ok){
      Object.assign(lead,updates);
      lead.imagen_url=imgUrl;
      showToast('Guardado ✓','ok');
      window.closeEditModal();
      applyFilters();
    }else{
      showToast('No se pudo guardar','error');
      if(btn){btn.disabled=false;btn.textContent='💾 Guardar cambios';}
    }
  };

  /* Subir solo imagen — disponible para todos los roles */
  window._guardarSoloImagen=async function(lid, tipo){
    if(!_inlineImgFile){ showToast('Selecciona una imagen primero','error'); return; }
    var btn=document.getElementById('ile-save-img-'+lid);
    if(btn){btn.disabled=true;btn.textContent='⏳ Subiendo…';}
    try{
      var fd=new FormData(); fd.append('file',_inlineImgFile);
      var token='';
      var upRes=await fetch('/api/files/upload',{method:'POST',credentials:'include',headers:{},body:fd});
      if(!upRes.ok) throw new Error('Error al subir archivo');
      var upData=await upRes.json();
      var imgUrl=(upData.data&&upData.data.url)||upData.file_path||upData.url||'';
      if(!imgUrl) throw new Error('No se obtuvo URL');
      // Actualizar solo imagen_url en el lead
      var endpoint = tipo==='lineas' ? '/api/lineas-team/update' : '/api/leads/'+lid;
      var body = tipo==='lineas' ? JSON.stringify({id:lid,imagen_url:imgUrl}) : JSON.stringify({imagen_url:imgUrl});
      var res=await fetch(endpoint,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:body});
      if(!res.ok) throw new Error('Error al guardar');
      // Actualizar dato local
      var lead=__allLeadsData.find(function(l){return String(l._id)===String(lid);});
      if(lead) lead.imagen_url=imgUrl;
      showToast('Imagen guardada ✓','ok');
      window.closeEditModal();
      applyFilters();
    }catch(e){
      showToast('Error: '+e.message,'error');
      if(btn){btn.disabled=false;btn.textContent='📷 Subir imagen';}
    }
  };

  window.guardarCambiosLead=async function(){
    const leadId=getVal('edit-lead-id');
    const lead=__allLeadsData.find(function(l){return String(l._id)===String(leadId);});
    if(!lead)return;
    if(String(leadId).startsWith('tmp-')){showToast('Este lead no tiene ID válido en BD — recarga la tabla','error');return;}
    const _v=function(id){var v=getVal(id);return(v===null||v===undefined)?'':String(v).trim();};
    const _all={
      nombre_cliente:     _v('edit-nombre'),
      telefono_principal: _v('edit-telefono'),
      telefono:           _v('edit-telefono'),
      telefono_alt:       _v('edit-telefono-alt'),
      telefono_alterno:   _v('edit-telefono-alt'),
      numero_cuenta:   _v('edit-cuenta'),
      direccion:       _v('edit-direccion'),
      zip_code:        _v('edit-zip'),
      zip:             _v('edit-zip'),
      autopago:        _v('edit-autopago'),
      riesgo:          _v('edit-riesgo'),
      tipo_servicio:   _v('edit-tipo-servicio'),
      sistema:         _v('edit-sistema'),
      mercado:         _v('edit-mercado'),
      servicios:       _v('edit-servicios'),
      dia_venta:       _v('edit-dia-venta'),
      dia_instalacion: _v('edit-dia-instalacion'),
      puntaje:         _v('edit-puntaje')?parseFloat(_v('edit-puntaje'))||0:undefined,
      status:          isBackoffice(getUserData().role||getUserData().rol)?'':_v('edit-status'),
      supervisor:      _v('edit-supervisor'),
      motivo_llamada:  _v('edit-motivo'),
      agente:          _v('edit-agente'),
      agenteNombre:    _v('edit-agente'),
      createdBy:       _v('edit-agente'),
    };
    // No enviar campos vacíos para no sobreescribir datos existentes en BD
    const updates={};
    Object.keys(_all).forEach(function(k){if(_all[k]!==''&&_all[k]!==undefined&&_all[k]!==null)updates[k]=_all[k];});
    Object.assign(lead, updates);
    lead._es_colchon=isColchonLead(lead);
    const saveBtn=document.querySelector('#editarModal .btn-save');
    if(saveBtn){saveBtn.disabled=true;saveBtn.textContent='⏳ Guardando…';}
    const res=await AUTH.secureFetch('/api/leads/'+leadId,{method:'PUT',body:JSON.stringify(updates)});
    if(res&&res.ok){showToast('Guardado ✓','ok');showCRMNotif('edicion',{cliente:getVal('edit-nombre'),actor:getUserData().name||getUserData().username||'Tú',detalle:'Información del lead actualizada'});}else if(res){showToast('No se pudo guardar en servidor','warn');}
    if(saveBtn){saveBtn.disabled=false;saveBtn.innerHTML='💾 Guardar cambios';}
    window.cerrarModal();applyFilters();
  };

  /* ── DELETE ── */
  window.deleteLead=async function(leadId){
    const lead=__allLeadsData.find(function(l){return String(l._id)===String(leadId);});
    if(!lead){showToast('Lead no encontrado','error');return false;}
    if(!await window.confirmAsync('¿Eliminar la venta de '+(lead.nombre_cliente||'este cliente')+'?','Esta acción no se puede deshacer.'))return false;
    const res=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(leadId),{method:'DELETE'});
    if(res&&res.ok){showToast('Venta eliminada ✓','ok');const idx=__allLeadsData.findIndex(function(l){return String(l._id)===String(leadId);});if(idx!==-1)__allLeadsData.splice(idx,1);applyFilters();return true;}
    if(res){res.json().then(function(d){showToast(d.detail||d.message||'No se pudo eliminar','error');}).catch(function(){showToast('No se pudo eliminar','error');});}
    return false;
  };

  /* ── LIBERAR RESERVA ── */
  window.liberarDeReservaConAsignacion=async function(){
    const leadId=getVal('edit-lead-id');
    const lead=__allLeadsData.find(function(l){return String(l._id)===String(leadId);});
    if(!lead){showToast('Lead no encontrado','error');return;}
    const agente=document.getElementById('liberar-agente-select')&&document.getElementById('liberar-agente-select').value;
    if(!agente){showToast('⚠️ Selecciona el agente que envió el lead','error');return;}
    if(!await window.confirmAsync('¿Liberar venta?','¿Confirmas asignarla a '+agente+'?'))return;
    lead.was_reserva=false;lead.agente=agente;lead.agenteNombre=agente;
    const container=document.getElementById('liberar-reserva-container');if(container)container.style.display='none';
    const res=await AUTH.secureFetch('/api/leads/'+leadId,{method:'PUT',body:JSON.stringify({was_reserva:false,agente:agente,agenteNombre:agente})});
    if(res&&res.ok){showToast('✅ Venta liberada y asignada a '+agente,'ok');updateKPIs();}
    else{showToast('Liberada localmente, error al sincronizar','warn');}
  };
  window.liberarDeReserva=window.liberarDeReservaConAsignacion;

  /* ── BULK STATUS ── */
  function canUseBulkStatus(){const ud=getUserData(),role=String(ud.role||ud.rol||'').toLowerCase();return !isAgent(role)&&!isSupervisor(role)&&!isBackoffice(role);}
  var _bulkMode='phone';
  window.openBulkStatusPhoneModal=function(){if(!canUseBulkStatus()){showToast('No tienes permisos para esta herramienta','error');return;}const modal=document.getElementById('bulkStatusPhoneModal');if(modal){modal.style.display='flex';modal.setAttribute('aria-hidden','false');}};
  window.closeBulkStatusPhoneModal=function(){const modal=document.getElementById('bulkStatusPhoneModal');if(modal){modal.style.display='none';modal.setAttribute('aria-hidden','true');}const pr=document.getElementById('bulkStatusPreview');if(pr)pr.style.display='none';const ta1=document.getElementById('bulkPhoneNumbers');if(ta1)ta1.value='';const ta2=document.getElementById('bulkNamesList');if(ta2)ta2.value='';_updateBulkCount();};
  function _switchBulkTab(mode){_bulkMode=mode;const phonePanel=document.getElementById('bulkPanelPhone');const namePanel=document.getElementById('bulkPanelName');const tabPhone=document.getElementById('bulkTabPhone');const tabName=document.getElementById('bulkTabName');if(phonePanel)phonePanel.style.display=mode==='phone'?'block':'none';if(namePanel)namePanel.style.display=mode==='name'?'block':'none';if(tabPhone){tabPhone.style.background=mode==='phone'?'var(--a)':'var(--sheet)';tabPhone.style.color=mode==='phone'?'#fff':'var(--ink-2)';}if(tabName){tabName.style.background=mode==='name'?'var(--a)':'var(--sheet)';tabName.style.color=mode==='name'?'#fff':'var(--ink-2)';}  _updateBulkCount();}
  window.switchBulkTab=_switchBulkTab;
  function _updateBulkCount(){const execBtn=document.getElementById('btnExecuteBulkStatus');const selSt=document.getElementById('bulkNewStatus');const countEl=document.getElementById('phoneCount');if(_bulkMode==='phone'){const ta=document.getElementById('bulkPhoneNumbers');const nums=ta?(ta.value.split('\n').map(function(s){const d=String(s||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):'';}).filter(function(s){return s.length===10;})):[];if(countEl)countEl.textContent=nums.length+' números';if(execBtn&&selSt)execBtn.disabled=!(nums.length>0&&selSt.value);}else{const ta=document.getElementById('bulkNamesList');const names=ta?(ta.value.split('\n').map(function(s){return s.trim();}).filter(function(s){return s.length>=3;})):[];if(countEl)countEl.textContent=names.length+' nombres';if(execBtn&&selSt)execBtn.disabled=!(names.length>0&&selSt.value);}}
  window.executeBulkStatus=async function(){if(!canUseBulkStatus()){showToast('No tienes permisos','error');return;}const newStatus=document.getElementById('bulkNewStatus')&&document.getElementById('bulkNewStatus').value;if(!newStatus){showToast('Selecciona un status','error');return;}const btn=document.getElementById('btnExecuteBulkStatus');const preview=document.getElementById('bulkStatusPreview');const content=document.getElementById('bulkStatusPreviewContent');if(btn){btn.disabled=true;btn.textContent='⏳ Actualizando…';}if(preview)preview.style.display='block';if(content)content.textContent='Procesando…';try{let res,data,normalizedStatus=normalizeStatus(newStatus);if(_bulkMode==='phone'){const ta=document.getElementById('bulkPhoneNumbers');const nums=(ta?ta.value:'').split('\n').map(function(s){const d=String(s||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):'';}).filter(function(s){return s.length===10;});if(!nums.length){showToast('Sin números válidos','error');return;}res=await AUTH.secureFetch('/api/leads/bulk-status-by-phone',{method:'POST',body:JSON.stringify({phones:nums,newStatus:normalizeStatus(newStatus)})});if(!res)throw new Error('Sin conexión');data=await res.json().catch(function(){return{};});if(!res.ok||!data.success){showToast((data&&data.message)||('Error: '+res.status),'error');if(content)content.textContent=(data&&data.message)||'Error';return;}const src=(Array.isArray(data.updatedLeads)&&data.updatedLeads.length)?data.updatedLeads.map(function(x){return x&&x.telefono;}):(Array.isArray(data.foundPhones)?data.foundPhones:[]);const fSet=new Set((src||[]).map(function(p){const d=String(p||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):d;}).filter(Boolean));__allLeadsData.forEach(function(l){const d=String(l.telefono||'').replace(/\D/g,'');const c=d.length>=10?d.slice(-10):d;if(fSet.has(c))l.status=normalizedStatus;});}else{const ta=document.getElementById('bulkNamesList');const names=(ta?ta.value:'').split('\n').map(function(s){return s.trim();}).filter(function(s){return s.length>=3;});if(!names.length){showToast('Sin nombres válidos','error');return;}res=await AUTH.secureFetch('/api/leads/bulk-status-by-name',{method:'POST',body:JSON.stringify({names:names,newStatus:normalizeStatus(newStatus)})});if(!res)throw new Error('Sin conexión');data=await res.json().catch(function(){return{};});if(!res.ok||!data.success){showToast((data&&data.message)||('Error: '+res.status),'error');if(content)content.textContent=(data&&data.message)||'Error';return;}const updatedLeads=Array.isArray(data.updatedLeads)?data.updatedLeads:[];const nameSet=new Set(updatedLeads.map(function(x){return String(x&&x.nombre_cliente||'').trim().toLowerCase();}).filter(Boolean));__allLeadsData.forEach(function(l){if(nameSet.has(String(l.nombre_cliente||'').trim().toLowerCase()))l.status=normalizedStatus;});}applyFilters();if(content)content.innerHTML='<div style="color:var(--go);font-weight:700;">✅ Actualizado: '+(data.updated||0)+' leads</div>';showToast('Status masivo aplicado ✓','ok');}catch(e){if(content)content.textContent=e&&e.message?e.message:'Error inesperado';showToast(e&&e.message?e.message:'Error inesperado','error');}finally{if(btn){btn.disabled=false;btn.textContent='🔄 Actualizar status';}}};

  /* ── CASO A SOLVENTAR (semáforo de clientes) ──
     Reglas en CRM_PYTHON/casos.py. El comprobante (captura, audio o documento)
     se sube a /api/files/upload y se asocia al caso: con el primero, el caso
     queda solventado. Todo lo que viene del servidor se pinta con textContent. */
  var _CASO_TXT={
    verde:{t:'Verde',d:'en plazo'},amarillo:{t:'Amarillo',d:'fuera del primer plazo'},
    rojo:{t:'Rojo',d:'último día'},negro:{t:'Negro',d:'pasó a oficina'}
  };
  function _el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=String(txt);return n;}
  function _fmtHoras(h){if(h==null)return'';var t=Math.round(h),d=Math.floor(t/24),r=t%24;return d>0?(d+' d'+(r?' '+r+' h':'')):(t+' h');}
  function _fmtFechaHora(v){if(!v)return'';var d=new Date(String(v).replace(' ','T')+(String(v).indexOf('Z')===-1&&String(v).indexOf('+')===-1?'Z':''));if(isNaN(d))return String(v);return d.toLocaleString('es-MX',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});}

  function _casoChip(c){
    var chip=_el('span','ec-chip');
    var color=c.solventado?'verde':(c.color||'');
    if(!c.caso_estado){chip.classList.add('ec-gris');chip.textContent='Sin caso registrado';return chip;}
    if(c.caso_estado==='sin_caso'){chip.classList.add('ec-gris');chip.textContent='Sin caso pendiente';return chip;}
    chip.classList.add('ec-'+color);
    chip.appendChild(_el('span','ec-dot'));
    if(c.solventado){chip.appendChild(document.createTextNode('Solventado'));return chip;}
    var t=_CASO_TXT[color]||{t:color,d:''};
    var txt=t.t;
    if(!c.en_semaforo&&c.caso_estado==='pendiente') txt='Pendiente · el reloj empieza al completarse';
    else if(c.color==='negro') txt=c.caso_estado==='vencido'?'Negro · pasó a oficina':'Negro · plazo vencido, falta la llamada';
    else if(c.horas_restantes_color!=null) txt=t.t+' · quedan '+_fmtHoras(c.horas_restantes_color)+(color==='rojo'?' para negro':' para el siguiente color');
    chip.appendChild(document.createTextNode(txt));
    return chip;
  }

  function _casoComprobante(lid,cp,puedeBorrar){
    var li=_el('li','ec-comp');
    var url=String(cp.url||'');
    if(cp.tipo==='imagen'){
      var safe=_safeImgUrl(url);
      var b=_el('button','ec-comp-img');b.type='button';b.title='Ver comprobante';
      var im=document.createElement('img');im.alt='Comprobante';im.loading='lazy';if(safe)im.src=safe;
      b.appendChild(im);b.addEventListener('click',function(){if(safe)window._openCostumerImgLightbox(safe);});
      li.appendChild(b);
    }else if(cp.tipo==='audio'){
      var au=document.createElement('audio');au.controls=true;au.preload='none';au.src=encodeURI(url);au.className='ec-comp-audio';
      li.appendChild(au);
    }else{
      var a=document.createElement('a');a.className='ec-comp-doc';a.href=encodeURI(url);a.target='_blank';a.rel='noopener';
      a.textContent='📄 '+(cp.nombre||'Documento');li.appendChild(a);
    }
    li.insertBefore(_el('div','ec-comp-llamada',cp.llamada==='seguimiento'?('Seguimiento '+(cp.numero||'')):'Llamada del caso'),li.firstChild);
    var meta=_el('div','ec-comp-meta');
    meta.appendChild(_el('span','ec-comp-autor',cp.created_by||'—'));
    meta.appendChild(_el('span','ec-comp-fecha',_fmtFechaHora(cp.created_at)));
    li.appendChild(meta);
    if(cp.nota)li.appendChild(_el('div','ec-comp-nota',cp.nota));
    if(puedeBorrar){
      var del=_el('button','ec-comp-del','Quitar');del.type='button';
      del.addEventListener('click',async function(){
        if(!await window.confirmAsync('¿Quitar este comprobante?','Si era el único, el caso vuelve a pendiente.'))return;
        var r=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(lid)+'/caso/comprobante/'+encodeURIComponent(cp.id),{method:'DELETE'});
        if(r&&r.ok){showToast('Comprobante quitado','ok');_loadCasoUI(lid);}
        else showToast('No se pudo quitar el comprobante','error');
      });
      li.appendChild(del);
    }
    return li;
  }

  async function _loadCasoUI(lid){
    var box=document.getElementById('ile-caso-'+lid);if(!box)return;
    var res=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(lid)+'/caso');
    if(!box.isConnected)return;
    while(box.children.length>1)box.removeChild(box.lastChild);
    if(!res||!res.ok){box.appendChild(_el('div','ec-cargando','No se pudo cargar el caso.'));return;}
    var j=await res.json().catch(function(){return{};});
    var c=j.data||{},comps=j.comprobantes_lista||[];

    box.appendChild(_casoChip(c));

    // Texto del caso
    var tieneCaso=c.caso_estado==='pendiente'||c.caso_estado==='solventado'||c.caso_estado==='vencido';
    if(c.puede_editar&&(tieneCaso||!c.caso_estado||c.caso_estado==='sin_caso')){
      var ta=_el('textarea','em-input ec-texto');ta.id='ile-caso-txt-'+lid;ta.rows=3;ta.maxLength=2000;
      ta.placeholder='Qué hay que solventar: desconectar servicio anterior, cancelar servicio, reducir precio…';
      ta.value=c.caso_solventar||'';
      ta.setAttribute('aria-label','Caso a solventar');
      box.appendChild(ta);
      var fila=_el('div','ec-acciones');
      var g=_el('button','em-btn em-btn-ghost em-btn-sm',tieneCaso?'Guardar caso':'Registrar caso');g.type='button';
      g.addEventListener('click',async function(){
        var v=ta.value.trim();if(!v){showToast('Escribe el caso a solventar','error');ta.focus();return;}
        g.disabled=true;
        var r=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(lid)+'/caso',{method:'PUT',body:JSON.stringify({caso_solventar:v})});
        g.disabled=false;
        if(r&&r.ok){showToast('Caso guardado ✓','ok');_loadCasoUI(lid);}
        else{var e=r?await r.json().catch(function(){return{};}):{};showToast(e.detail||'No se pudo guardar el caso','error');}
      });
      fila.appendChild(g);
      if(c.puede_sin_caso&&c.caso_estado!=='sin_caso'&&c.caso_estado!=='solventado'&&c.caso_estado!=='vencido'){
        var sc=_el('button','ep-link','Marcar sin caso pendiente');sc.type='button';
        sc.addEventListener('click',async function(){
          if(!await window.confirmAsync('¿Marcar sin caso pendiente?','El cliente sale del semáforo de clientes.'))return;
          var r=await AUTH.secureFetch('/api/leads/'+encodeURIComponent(lid)+'/caso',{method:'PUT',body:JSON.stringify({sin_caso:true})});
          if(r&&r.ok){showToast('Marcado sin caso','ok');_loadCasoUI(lid);}else showToast('No se pudo cambiar','error');
        });
        fila.appendChild(sc);
      }
      box.appendChild(fila);
    }else if(tieneCaso){
      box.appendChild(_el('p','ec-texto-ro',c.caso_solventar||'—'));
    }

    if(!tieneCaso)return;

    // Comprobantes
    var cab=_el('div','ec-sub');cab.appendChild(_el('span',null,'Comprobantes'));
    cab.appendChild(_el('span','em-count',String(comps.length)));box.appendChild(cab);
    if(!comps.length){
      box.appendChild(_el('p','ec-vacio',c.caso_estado==='vencido'?'Sin comprobante: el caso venció.':'Aún no hay comprobante. Sube la captura o el audio de la llamada donde se solventó el caso.'));
    }else{
      var ul=_el('ul','ec-comps');
      comps.forEach(function(cp){ul.appendChild(_casoComprobante(lid,cp,c.puede_borrar));});
      box.appendChild(ul);
    }

    // Seguimiento (tras la llamada del caso: 14 d, 14 d y luego cada 30 d)
    if(c.proximo_seguimiento){
      var seg=_el('p','ec-seg'+(c.seguimiento_vencido?' ec-seg-vencido':''),
        c.seguimiento_vencido
          ?('Toca la llamada de seguimiento '+(c.seg_llamadas+1)+' (desde el '+_fmtFechaHora(c.proximo_seguimiento)+'). Súbela en los próximos 3 días.')
          :('Próxima llamada de seguimiento: '+_fmtFechaHora(c.proximo_seguimiento)+' · llamadas de seguimiento hechas: '+c.seg_llamadas));
      box.appendChild(seg);
    }

    // Subir comprobante: el del caso mientras esté pendiente; si toca un
    // seguimiento, la llamada de seguimiento.
    var modoSeg=!!c.puede_subir_seguimiento;
    if(c.puede_subir&&(c.caso_estado==='pendiente'||modoSeg||c.caso_estado==='vencido'||c.caso_estado==='solventado')){
      var up=_el('div','ec-subir');
      var fid='ile-caso-file-'+lid;
      var fi=document.createElement('input');fi.type='file';fi.id=fid;fi.accept='image/*,audio/*,.pdf';fi.className='ec-file';
      var lbl=document.createElement('label');lbl.htmlFor=fid;lbl.className='em-btn em-btn-ghost em-btn-sm ec-file-btn';lbl.textContent=modoSeg?'📎 Captura o audio del seguimiento':'📎 Elegir captura o audio';
      var nom=_el('span','ec-file-nom','Ningún archivo');
      var nota=_el('input','em-input ec-nota');nota.type='text';nota.maxLength=1000;nota.placeholder='Nota (opcional): qué se resolvió';nota.setAttribute('aria-label','Nota del comprobante');
      var bs=_el('button','em-btn em-btn-primary em-btn-sm',modoSeg?'Registrar llamada de seguimiento':'Subir comprobante');bs.type='button';bs.disabled=true;
      fi.addEventListener('change',function(){var f=fi.files&&fi.files[0];nom.textContent=f?f.name:'Ningún archivo';bs.disabled=!f;});
      bs.addEventListener('click',async function(){
        var f=fi.files&&fi.files[0];if(!f)return;
        bs.disabled=true;bs.textContent='Subiendo…';
        try{
          var fd=new FormData();fd.append('file',f);fd.append('leadId',lid);
          var upr=await fetch('/api/files/upload',{method:'POST',credentials:'include',body:fd});
          var upj=await upr.json().catch(function(){return{};});
          if(!upr.ok)throw new Error(upj.detail||'No se pudo subir el archivo');
          var url=(upj.data&&upj.data.url)||'';if(!url)throw new Error('El servidor no devolvió la URL del archivo');
          var mt=String(f.type||'');
          var tipo=mt.indexOf('image/')===0?'imagen':(mt.indexOf('audio/')===0?'audio':'documento');
          var ruta=modoSeg?('/api/leads/'+encodeURIComponent(lid)+'/seguimiento'):('/api/leads/'+encodeURIComponent(lid)+'/caso/comprobante');
          var r=await AUTH.secureFetch(ruta,{method:'POST',body:JSON.stringify({url:url,tipo:tipo,nombre:f.name,nota:nota.value.trim()})});
          if(!r)return;
          var rj=await r.json().catch(function(){return{};});
          if(!r.ok)throw new Error(rj.detail||'No se pudo guardar el comprobante');
          showToast(modoSeg?'Llamada de seguimiento registrada ✓':(c.caso_estado==='pendiente'?'Caso solventado ✓':'Comprobante guardado ✓'),'ok');
          _loadCasoUI(lid);
        }catch(e){showToast(e.message||'Error subiendo el comprobante','error');bs.disabled=false;bs.textContent=modoSeg?'Registrar llamada de seguimiento':'Subir comprobante';}
      });
      up.appendChild(fi);up.appendChild(lbl);up.appendChild(nom);up.appendChild(nota);up.appendChild(bs);
      box.appendChild(up);
    }
  }

  /* ── LLAMADAS DE VERIFICACIÓN / SEGUIMIENTO ── */
  var _llamadaFiles={};

  async function _loadLlamadasUI(lid){
    var row=document.getElementById('ile-caps-row-'+lid);
    var regWrap=document.getElementById('ile-llamada-reg-'+lid);
    if(!row&&!regWrap)return;
    if(!document.getElementById('ile-caps-style')){
      var st=document.createElement('style');st.id='ile-caps-style';
      st.textContent='[id^="ile-caps-row-"]::-webkit-scrollbar{display:none}';
      document.head.appendChild(st);
    }
    var llamadas=[];
    try{
      var res=await AUTH.secureFetch('/api/leads/'+lid+'/llamadas');
      if(res&&res.ok){var d=await res.json();llamadas=d.data||[];}
    }catch(_){}
    if(row){
      row.innerHTML=llamadas.map(function(c){
        var tipo=c.tipo==='seguimiento'?'Seguimiento':'Verificación';
        var capUrl=_safeImgUrl(c.imagen_url);
        return '<div style="flex-shrink:0;width:84px;">'+
          '<div style="width:84px;height:64px;border:1px solid var(--line-1);border-radius:8px;overflow:hidden;cursor:zoom-in;background:var(--sheet-2);" data-act="lb-cap" data-img="'+capUrl+'" title="Llamada '+Number(c.numero_llamada||0)+'/2 — click para ampliar">'+
            '<img src="'+capUrl+'" style="width:100%;height:100%;object-fit:cover;">'+
          '</div>'+
          '<div style="font-size:.58rem;font-weight:700;color:var(--ink-3);text-align:center;margin-top:3px;white-space:nowrap;">📞 '+c.numero_llamada+'/2 · '+tipo+'</div>'+
        '</div>';
      }).join('');
    }
    // Formulario solo si este lead tiene llamada vencida (lista del bloqueo)
    var pend=(window.__llamadasPendientes&&window.__llamadasPendientes.leads)||[];
    var isDue=pend.some(function(p){return String(p._id||p.id)===String(lid);});
    var nDone=llamadas.length;
    if(regWrap&&isDue&&nDone<2){
      var nNext=nDone+1;
      var tipoNext=nDone===0?'verificación':'seguimiento';
      regWrap.innerHTML=
        '<div style="margin-top:12px;border:1.5px solid rgba(239,68,68,.4);border-radius:10px;padding:12px;background:rgba(239,68,68,.05);">'+
          '<div style="font-size:.72rem;font-weight:800;color:#ef4444;margin-bottom:8px;">📞 Llamada '+nNext+'/2 ('+tipoNext+') pendiente — sube la captura de Xencall y la nota</div>'+
          '<div id="ile-ll-imgname-'+lid+'" style="font-size:.7rem;color:var(--ink-3);margin-bottom:6px;display:none;"></div>'+
          '<div style="display:flex;gap:7px;margin-bottom:8px;">'+
            '<button type="button" data-act="ile-ll-click" data-lid="'+lid+'" style="flex-shrink:0;padding:7px 12px;border:1px solid var(--line-1);border-radius:7px;background:var(--sheet);font-size:.74rem;font-weight:700;cursor:pointer;color:var(--ink-2);">📷 Captura</button>'+
            '<input type="file" id="ile-ll-file-'+lid+'" accept="image/*" style="display:none" data-act="llam-file-sel" data-lid="'+lid+'">'+
            '<textarea id="ile-ll-nota-'+lid+'" rows="2" placeholder="La llamada se realizó. Respuesta del cliente…" style="flex:1;padding:7px 9px;border:1px solid var(--line-1);border-radius:7px;font-size:.76rem;resize:none;font-family:var(--f);color:var(--ink-1);background:var(--sheet-2);"></textarea>'+
          '</div>'+
          '<button type="button" id="ile-ll-btn-'+lid+'" data-act="reg-llamada" data-lid="'+lid+'" style="width:100%;padding:9px;border:none;border-radius:8px;background:#ef4444;color:#fff;font-size:.78rem;font-weight:800;cursor:pointer;">Registrar llamada '+nNext+'/2</button>'+
        '</div>';
    } else if(regWrap){
      regWrap.innerHTML='';
    }
  }

  window._llamadaFileSelect=function(ev,lid){
    var f=ev.target.files[0];if(!f)return;
    _llamadaFiles[lid]=f;
    var lbl=document.getElementById('ile-ll-imgname-'+lid);
    if(lbl){lbl.style.display='block';lbl.textContent='📎 '+f.name;}
  };

  window._registrarLlamada=async function(lid){
    var f=_llamadaFiles[lid];
    var notaEl=document.getElementById('ile-ll-nota-'+lid);
    var nota=(notaEl&&notaEl.value||'').trim();
    if(!f){showToast('Sube la captura de Xencall','error');return;}
    if(!nota){showToast('Escribe la nota de la llamada','error');return;}
    var btn=document.getElementById('ile-ll-btn-'+lid);
    if(btn){btn.disabled=true;btn.textContent='Registrando…';}
    try{
      var fd=new FormData();fd.append('file',f);fd.append('leadId',lid);
      var up=await fetch('/api/files/upload',{method:'POST',credentials:'include',body:fd});
      if(!up.ok)throw new Error('No se pudo subir la imagen');
      var upd=await up.json();
      var url=(upd.data&&upd.data.url)||'';
      if(!url)throw new Error('No se obtuvo URL de la imagen');
      var res=await AUTH.secureFetch('/api/leads/'+lid+'/llamada',{method:'POST',body:JSON.stringify({imagen_url:url,nota:nota})});
      if(!res||!res.ok){
        var msg='No se pudo registrar la llamada';
        try{var j=await res.json();msg=j.detail||j.message||msg;}catch(_){}
        throw new Error(msg);
      }
      delete _llamadaFiles[lid];
      showToast('Llamada registrada ✓','ok');
      // Refrescar pendientes: si ya no queda ninguna, levantar el bloqueo
      try{
        var pres=await fetch('/api/leads/llamadas-pendientes',{credentials:'include'});
        var pd=pres.ok?await pres.json():null;
        if(pd)window.__llamadasPendientes=pd;
        if(pd&&!pd.blocked){
          showToast('✅ Todas las llamadas registradas. Bloqueo levantado.','ok');
          setTimeout(function(){window.location.href='/ventas/costumer.html';},1400);
          return;
        }
      }catch(_){}
      _loadLlamadasUI(lid);
    }catch(e){
      showToast(e.message||'Error registrando la llamada','error');
    }finally{
      if(btn&&!btn.dataset.done){btn.disabled=false;btn.textContent='Registrar llamada';}
    }
  };

  /* ── NOTES ENGINE ── */
  function getCurrentUserName(){
    var keys=['crm_user','user'];
    for(var i=0;i<keys.length;i++){
      try{
        var raw=localStorage.getItem(keys[i])||sessionStorage.getItem(keys[i]);
        if(raw){
          var u=JSON.parse(raw);
          var name=u.nombre||u.name||u.username||u.full_name||u.fullName||(u.email?u.email.split('@')[0]:'');
          if(name&&name.trim())return name.trim();
        }
      }catch(_){}
    }
    return'Usuario';
  }
  function getInitials(name){return String(name||'U').split(' ').slice(0,2).map(function(w){return w[0]||'';}).join('').toUpperCase()||'U';}

  /* ── UNREAD NOTES DOT ── */
  function _getNotesSeenKey(){
    var u=getCurrentUserName();
    return'crm_notes_seen_'+u.replace(/\s+/g,'_').toLowerCase();
  }
  function _getNotesSeen(){
    try{return JSON.parse(localStorage.getItem(_getNotesSeenKey())||'{}');}catch(_){return{};}
  }
  function _setNoteSeen(leadId){
    try{var seen=_getNotesSeen();seen[String(leadId)]=new Date().toISOString();localStorage.setItem(_getNotesSeenKey(),JSON.stringify(seen));}catch(_){}
  }
  function _hasUnreadNotes(lead){
    try{
      var notas=lead.notas||lead.notas_cliente||lead.notes;
      if(!Array.isArray(notas)||!notas.length)return false;
      var currentUser=getCurrentUserName();
      var seen=_getNotesSeen();
      var lastSeen=seen[String(lead._id)];
      var unread=notas.filter(function(n){
        if(n.author&&n.author===currentUser)return false;
        if(!lastSeen)return true;
        return n.createdAt&&new Date(n.createdAt).getTime()>new Date(lastSeen).getTime();
      });
      return unread.length>0;
    }catch(_){return false;}
  }
  async function loadNotes(leadId){const key=String(leadId);if(NOTES_STORE[key])return NOTES_STORE[key];const lead=__allLeadsData.find(function(l){return String(l._id)===key;});if(lead){const notas=lead.notas||lead.notas_cliente||lead.notes;if(Array.isArray(notas)&&notas.length){NOTES_STORE[key]=notas;return NOTES_STORE[key];}}const res=await AUTH.secureFetch('/api/leads/'+leadId);if(res&&res.ok){const data=await res.json().catch(function(){return{};});const src=data.data||data.lead||data;const notas=src&&(src.notas||src.notas_cliente||src.notes);NOTES_STORE[key]=Array.isArray(notas)?notas:[];}else{NOTES_STORE[key]=[];}return NOTES_STORE[key];}
  var _NOTE_DELETE_WINDOW_MS = 5 * 60 * 1000; // 5 minutos
  async function renderNotesPanel(leadId){
    const key=String(leadId),list=document.getElementById('notes-list'),badge=document.getElementById('notes-count-badge');
    if(!list)return;
    list.innerHTML='<div class="notes-empty"><div style="width:20px;height:20px;border:2px solid var(--a-line);border-top-color:var(--a);border-radius:50%;animation:spin .6s linear infinite;"></div></div>';
    const notes=await loadNotes(leadId);
    if(badge)badge.textContent=notes.length;
    if(!notes.length){list.innerHTML='<div class="notes-empty" id="notes-empty"><span style="font-size:1.6rem">📋</span><span>Sin notas aún.</span></div>';return;}
    const currentUser=getCurrentUserName();
    const now=Date.now();
    list.innerHTML=notes.slice().reverse().map(function(n){
      const type=NOTE_TYPE_META[n.type]||NOTE_TYPE_META.general;
      const initials=getInitials(n.author||'U');
      const dateStr=n.createdAt?new Date(n.createdAt).toLocaleString('es-MX',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
      const noteAge=n.createdAt?(now-new Date(n.createdAt).getTime()):Infinity;
      const canDelete=(n.author&&n.author===currentUser)&&(noteAge<_NOTE_DELETE_WINDOW_MS);
      const minsLeft=canDelete?Math.ceil((_NOTE_DELETE_WINDOW_MS-noteAge)/60000):0;
      const deleteBtn=canDelete
        ?'<button class="note-card-delete" data-act="del-note" data-key="'+key+'" data-nid="'+escHTML(n.id)+'" title="Puedes eliminar por '+minsLeft+' min más" aria-label="Eliminar nota">✕</button>'
        :'';
      return'<div class="note-card" data-note-id="'+escHTML(n.id)+'" role="listitem">'+
        '<div class="note-card-avatar">'+escHTML(initials)+'</div>'+
        '<div class="note-card-body">'+
          '<div class="note-card-meta">'+
            '<span class="note-card-author">'+escHTML(n.author||'Desconocido')+'</span>'+
            '<span class="note-card-time">'+escHTML(dateStr)+'</span>'+
            '<span class="note-type-chip '+type.cls+'">'+type.emoji+' '+type.label+'</span>'+
          '</div>'+
          '<div class="note-card-text">'+escHTML(n.text)+'</div>'+
        '</div>'+
        deleteBtn+
      '</div>';
    }).join('');
  }
  window.addNoteToLead=async function(){const leadId=_expandedRowId||getVal('edit-lead-id'),text=(document.getElementById('new-note-input')?document.getElementById('new-note-input').value:'').trim(),type=getVal('note-type-select')||'general',author=getCurrentUserName(),btn=document.getElementById('btn-add-note');if(!leadId){showToast('No hay cliente seleccionado','error');return;}if(!text){showToast('Escribe algo antes de guardar','error');return;}const note={id:'n_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),text,type,author,createdAt:new Date().toISOString(),attachments:[]};const key=String(leadId);if(!NOTES_STORE[key])NOTES_STORE[key]=[];NOTES_STORE[key].push(note);const ta=document.getElementById('new-note-input');if(ta){ta.value='';ta.dispatchEvent(new Event('input'));}await renderNotesPanel(leadId);showToast('Nota agregada ✓','ok');showCRMNotif('nota',{cliente:getVal('edit-nombre')||leadId,actor:author,detalle:text.slice(0,90)+(text.length>90?'…':'')});if(btn)btn.disabled=true;await AUTH.secureFetch('/api/leads/'+leadId,{method:'PUT',body:JSON.stringify({notas:NOTES_STORE[key]})}).catch(function(){});if(btn)btn.disabled=false;};
  window.deleteNote=async function(leadId,noteId){
    const key=String(leadId);
    if(!NOTES_STORE[key])return;
    const note=NOTES_STORE[key].find(function(n){return n.id===noteId;});
    if(!note)return;
    const currentUser=getCurrentUserName();
    if(!note.author||note.author!==currentUser){
      showToast('Solo el autor puede eliminar su nota','error');return;
    }
    const noteAge=note.createdAt?(Date.now()-new Date(note.createdAt).getTime()):Infinity;
    if(noteAge>=_NOTE_DELETE_WINDOW_MS){
      showToast('Solo se puede eliminar dentro de los primeros 5 minutos','error');return;
    }
    NOTES_STORE[key]=NOTES_STORE[key].filter(function(n){return n.id!==noteId;});
    await renderNotesPanel(leadId);
    showToast('Nota eliminada','ok');
    await AUTH.secureFetch('/api/leads/'+leadId,{method:'PUT',body:JSON.stringify({notas:NOTES_STORE[key]})}).catch(function(){});
  };
  function renderNoteFilesPreview(){const preview=document.getElementById('note-files-preview');if(!preview)return;preview.innerHTML='';preview.style.display='none';}
  window.handleNoteImageSelect=function(){};
  window.handleNoteAudioSelect=function(){};
  window.removeNoteAttachment=function(){};

  /* ── EXPORT CSV ── */
  function exportToCSV(){
    if(!__filteredLeads.length){showToast('Sin datos para exportar','error');return;}
    const cols=[{label:'Agente',fn:function(l){return l.agente||'';}},{label:'Nombre cliente',fn:function(l){return l.nombre_cliente||'';}},{label:'Teléfono',fn:function(l){return l.telefono||'';}},{label:'Tel. alterno',fn:function(l){return l.telefono_alt||'';}},{label:'No. cuenta',fn:function(l){return l.numero_cuenta||'';}},{label:'Autopago',fn:function(l){return l.autopago||'';}},{label:'Dirección',fn:function(l){return l.direccion||'';}},{label:'Tipo servicio',fn:function(l){return l.tipo_servicio||'';}},{label:'Sistema',fn:function(l){return l.sistema||'';}},{label:'Riesgo',fn:function(l){return l.riesgo||'';}},{label:'Día venta',fn:function(l){return l.dia_venta||'';}},{label:'Día instalación',fn:function(l){return l.dia_instalacion||'';}},{label:'Status',fn:function(l){return l.status||'';}},{label:'Status comisión',fn:function(l){return l.status_comision||'';}},{label:'Colchón',fn:function(l){return l._es_colchon?'Sí':'No';}},{label:'Servicios',fn:function(l){return l.servicios||'';}},{label:'Mercado',fn:function(l){return l.mercado||'';}},{label:'Supervisor',fn:function(l){return l.supervisor||'';}},{label:'Motivo llamada',fn:function(l){return l.motivo_llamada||'';}},{label:'ZIP',fn:function(l){return l.zip_code||'';}},{label:'Puntaje',fn:function(l){return l.puntaje!==''&&l.puntaje!=null?l.puntaje:'';}}];
    function escCSV(v){const s=String(v==null?'':v).replace(/"/g,'""');return(s.includes(',')||s.includes('"')||s.includes('\n'))?'"'+s+'"':s;}
    const header=cols.map(function(c){return escCSV(c.label);}).join(',');
    const rows=__filteredLeads.map(function(lead){return cols.map(function(c){return escCSV(c.fn(lead));}).join(',');});
    const totalPuntaje=__filteredLeads.reduce(function(s,l){return s+(parseFloat(l.puntaje)||0);},0);
    const csv='\uFEFF'+[header].concat(rows).concat(['TOTAL,,,,,,,,,,,,,,,,,,,,'+totalPuntaje.toFixed(2)]).join('\r\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');
    const now=new Date();const fecha=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
    a.href=url;a.download='CRM_'+fecha+'.csv';document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);
    showToast('Exportado ✓','ok');
  }

  /* ── CUADRATURA ── */
  var _cuadData={all:[],currentTab:'diff'};
  function normForCuad(s){return String(s||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();}
  window.openCuadraturaModal=function(){const modal=document.getElementById('cuadraturaModal');if(modal){modal.style.display='flex';modal.setAttribute('aria-hidden','false');}updateCuadraturaFilterInfo();limpiarCuadratura();};
  window.closeCuadraturaModal=function(){const modal=document.getElementById('cuadraturaModal');if(modal){modal.style.display='none';modal.setAttribute('aria-hidden','true');}};
  function updateCuadraturaFilterInfo(){const el=document.getElementById('cuadratura-filter-info');if(!el)return;const agent=getVal('agentFilter');const month=getVal('monthFilter');const status=document.querySelector('#quickStatusChips .stab.is-active');const parts=[];if(agent)parts.push('Agente: '+agent);if(month)parts.push('Mes: '+month);if(status&&status.dataset.status!=='all')parts.push('Status: '+status.textContent.trim());const n=__filteredLeads.length;parts.push(n+' leads');el.textContent=parts.join(' · ')||'Todos los leads ('+n+')';const warn=document.getElementById('cuadratura-filter-warn');if(warn){const hasStatus=status&&status.dataset.status!=='all';warn.style.display=hasStatus?'none':'block';}}
  window.limpiarCuadratura=function(){const inp=document.getElementById('cuadraturaInput');const res=document.getElementById('cuadratura-result');const inpP=document.getElementById('cuadratura-input-panel');const lim=document.getElementById('btn-cuadratura-limpiar');const btn=document.getElementById('btnEjecutarCuadratura');if(inp)inp.value='';if(res)res.style.display='none';if(inpP)inpP.style.display='block';if(lim)lim.style.display='none';if(btn){btn.style.display='';btn.disabled=true;}_cuadData={all:[],currentTab:'diff'};updateCuadraturaFilterInfo();};
  window.switchCuadTab=function(btn){document.querySelectorAll('.cuad-tab').forEach(function(t){t.classList.remove('is-active');});btn.classList.add('is-active');_cuadData.currentTab=btn.dataset.tab;renderCuadTable();};
  window.ejecutarCuadratura=function(){const ta=document.getElementById('cuadraturaInput');if(!ta||!ta.value.trim()){showToast('Pega tu lista primero','error');return;}const lineas=ta.value.split('\n').map(function(l){return l.trim();}).filter(Boolean);const manual=lineas.map(function(l){var nombre='',puntajeStr='',hasPuntaje=false;if(l.indexOf('\t')!==-1){var p=l.split('\t');nombre=p[0].trim();puntajeStr=p[p.length-1].trim();hasPuntaje=true;}else{var m=l.match(/^(.+?)\s+([0-9]+[.,][0-9]+)\s*$/);if(m){nombre=m[1].trim();puntajeStr=m[2].trim();hasPuntaje=true;}else{var lc=l.lastIndexOf(',');if(lc!==-1){var after=l.slice(lc+1).trim();if(/^[0-9]+([.,][0-9]+)?$/.test(after)){nombre=l.slice(0,lc).trim();puntajeStr=after;hasPuntaje=true;}else{nombre=l;}}else{nombre=l;}}}var puntaje=null;if(hasPuntaje&&puntajeStr){var pN=puntajeStr.replace(',','.');puntaje=parseFloat(pN);if(isNaN(puntaje)){puntaje=null;hasPuntaje=false;}}return{nombre:nombre||l,puntaje:puntaje,hasPuntaje:hasPuntaje};});const leads=__filteredLeads.filter(function(l){const st=l.status_grupo;if(st==='cancelled'||st==='canceled')return false;if(st==='hold')return false;if(st==='rescheduled')return false;if(st==='reserva')return false;if(st==='oficina')return false;return st==='completed'||st==='active';});const crmMap={};leads.forEach(function(lead){const norm=normForCuad(lead.nombre_cliente);if(!crmMap[norm])crmMap[norm]=[];crmMap[norm].push(lead);});const manualNormSet=new Set(manual.map(function(m){return normForCuad(m.nombre);}));const results=[];const crmUsedIndex={};manual.forEach(function(m){const norm=normForCuad(m.nombre);const crmLeads=crmMap[norm];if(!crmLeads||!crmLeads.length){var found=null;Object.keys(crmMap).forEach(function(k){if(!found&&(k.includes(norm.split(' ')[0])||norm.includes(k.split(' ')[0]))){if(norm.split(' ')[0].length>=4)found={key:k,leads:crmMap[k]};}});if(found){const idx=crmUsedIndex[found.key]||0;const lead=found.leads[idx]||found.leads[0];crmUsedIndex[found.key]=idx+1;const crmPts=parseFloat(lead.puntaje)||0;const diff=m.hasPuntaje?parseFloat((m.puntaje-crmPts).toFixed(2)):null;results.push({tipo:diff===0?'ok':(diff!==null?'diff':'miss-partial'),nombre:m.nombre,nombreCRM:lead.nombre_cliente,puntajeManual:m.puntaje,puntajeCRM:crmPts,diff:diff,parcial:true});}else{results.push({tipo:'miss',nombre:m.nombre,nombreCRM:null,puntajeManual:m.puntaje,puntajeCRM:null,diff:null});}}else{const idx=crmUsedIndex[norm]||0;const lead=crmLeads[idx]||crmLeads[crmLeads.length-1];crmUsedIndex[norm]=idx+1;const crmPts=parseFloat(lead.puntaje)||0;const diff=m.hasPuntaje?parseFloat((m.puntaje-crmPts).toFixed(2)):null;const tipo=diff===null?'ok':(diff===0?'ok':'diff');results.push({tipo:tipo,nombre:m.nombre,nombreCRM:lead.nombre_cliente,puntajeManual:m.puntaje,puntajeCRM:crmPts,diff:diff,parcial:false});}});const sobrantesMap={};leads.forEach(function(lead){const norm=normForCuad(lead.nombre_cliente);if(!manualNormSet.has(norm)){const yaIncluido=results.some(function(r){return normForCuad(r.nombreCRM||'')===norm;});if(!yaIncluido){if(!sobrantesMap[norm])sobrantesMap[norm]={nombre:lead.nombre_cliente,pts:0,count:0};sobrantesMap[norm].pts+=parseFloat(lead.puntaje)||0;sobrantesMap[norm].count++;}}});Object.values(sobrantesMap).forEach(function(s){const nota=s.count>1?' ('+s.count+' registros)':'';results.push({tipo:'extra',nombre:s.nombre+nota,nombreCRM:s.nombre,puntajeManual:null,puntajeCRM:parseFloat(s.pts.toFixed(2)),diff:null});});_cuadData.all=results;_cuadData.currentTab='diff';document.querySelectorAll('.cuad-tab').forEach(function(t){t.classList.remove('is-active');});const diffTab=document.querySelector('.cuad-tab[data-tab="diff"]');if(diffTab)diffTab.classList.add('is-active');document.getElementById('cuadratura-input-panel').style.display='none';document.getElementById('cuadratura-result').style.display='block';document.getElementById('btn-cuadratura-limpiar').style.display='';document.getElementById('btnEjecutarCuadratura').style.display='none';renderCuadKPIs();renderCuadTable();renderCuadTotales();};
  function renderCuadKPIs(){const all=_cuadData.all;const ok=all.filter(function(r){return r.tipo==='ok';}).length;const diff=all.filter(function(r){return r.tipo==='diff'||r.tipo==='miss-partial';}).length;const miss=all.filter(function(r){return r.tipo==='miss';}).length;const extra=all.filter(function(r){return r.tipo==='extra';}).length;const kpiEl=document.getElementById('cuadratura-kpis');if(!kpiEl)return;function kpi(icon,label,val,color){return'<div style="background:var(--sheet);border:1px solid var(--line-1);border-radius:var(--r2);padding:10px 12px;text-align:center;"><div style="font-size:1.1rem;">'+icon+'</div><div style="font-family:var(--f-mono);font-size:1.1rem;font-weight:800;color:'+color+';">'+val+'</div><div style="font-size:.63rem;color:var(--ink-4);text-transform:uppercase;letter-spacing:.06em;">'+label+'</div></div>';}kpiEl.innerHTML=kpi('✅','Coinciden',ok,'var(--go)')+kpi('⚠️','Diferencias',diff,'var(--warn)')+kpi('❌','No en CRM',miss,'var(--stop)')+kpi('🔍','Sobrantes CRM',extra,'var(--info)');}
  function renderCuadTable(){const tab=_cuadData.currentTab;const all=_cuadData.all;const tbody=document.getElementById('cuadratura-tbody');if(!tbody)return;const filtered=all.filter(function(r){if(tab==='ok')return r.tipo==='ok';if(tab==='diff')return r.tipo==='diff'||r.tipo==='miss-partial';if(tab==='miss')return r.tipo==='miss';if(tab==='extra')return r.tipo==='extra';return true;});if(!filtered.length){tbody.innerHTML='<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--ink-4);">Sin registros en esta categoría</td></tr>';return;}tbody.innerHTML=filtered.map(function(r){var icon='',rowCls='';if(r.tipo==='ok'){icon='✅';rowCls='cuad-row-ok';}else if(r.tipo==='diff'){icon='⚠️';rowCls='cuad-row-diff';}else if(r.tipo==='miss-partial'){icon='⚠️~';rowCls='cuad-row-diff';}else if(r.tipo==='miss'){icon='❌';rowCls='cuad-row-miss';}else if(r.tipo==='extra'){icon='🔍';rowCls='cuad-row-extra';}var ptsManual=r.puntajeManual!=null?r.puntajeManual.toFixed(2):'—';var ptsCRM=r.puntajeCRM!=null?r.puntajeCRM.toFixed(2):'—';var diffStr='—';var diffColor='';if(r.diff!=null){diffStr=(r.diff>0?'+':'')+r.diff.toFixed(2);diffColor=r.diff>0?'color:var(--warn)':r.diff<0?'color:var(--stop)':'color:var(--go)';}var nombre=escHTML(r.nombre||(r.tipo==='extra'?r.nombreCRM:''));if(r.parcial)nombre+=' <span style="font-size:.6rem;color:var(--ink-4);">(parcial)</span>';return'<tr class="'+rowCls+'"><td>'+icon+'</td><td>'+nombre+'</td><td style="text-align:right;font-family:var(--f-mono);">'+escHTML(ptsManual)+'</td><td style="text-align:right;font-family:var(--f-mono);">'+escHTML(ptsCRM)+'</td><td style="text-align:right;font-family:var(--f-mono);'+diffColor+'">'+escHTML(diffStr)+'</td></tr>';}).join('');}
  function renderCuadTotales(){const el=document.getElementById('cuadratura-totales');if(!el)return;const all=_cuadData.all;const totManual=all.filter(function(r){return r.tipo!=='extra';}).reduce(function(s,r){return s+(r.puntajeManual||0);},0);const totCRMMatchados=all.filter(function(r){return r.tipo!=='extra'&&r.puntajeCRM!=null;}).reduce(function(s,r){return s+(r.puntajeCRM||0);},0);const totCRMReal=all.filter(function(r){return r.puntajeCRM!=null;}).reduce(function(s,r){return s+(r.puntajeCRM||0);},0);const diff=parseFloat((totManual-totCRMMatchados).toFixed(2));const diffColor=diff===0?'var(--go)':diff>0?'var(--warn)':'var(--stop)';el.innerHTML='<span>Manual: <b>'+totManual.toFixed(2)+' pts</b></span><span>CRM (matchados): <b>'+totCRMMatchados.toFixed(2)+' pts</b></span>'+(totCRMReal!==totCRMMatchados?'<span style="color:var(--info)">CRM total: <b>'+totCRMReal.toFixed(2)+' pts</b></span>':'')+'<span style="color:'+diffColor+'">Diferencia: <b>'+(diff>0?'+':'')+diff.toFixed(2)+' pts</b></span>';}

  // ── PHONE NUMBERS CUADRATURA ──
  function normalizePhoneNumber(phone){var cleaned=String(phone||'').replace(/\D/g,'');if(cleaned.length>10){cleaned=cleaned.slice(-10);}if(/^0+$/.test(cleaned))return '';return cleaned;}
  window.switchCuadMode=function(mode){document.querySelectorAll('[id^="cuad-mode-"]').forEach(function(el){el.style.display='none';});document.querySelectorAll('.cuad-mode-tab').forEach(function(btn){btn.classList.remove('is-active');});const modeEl=document.getElementById('cuad-mode-'+mode);if(modeEl)modeEl.style.display='block';const modeBtn=document.getElementById('cuad-tab-'+mode);if(modeBtn)modeBtn.classList.add('is-active');if(mode==='telefonos'){limpiarCuadraturaTelefonos();updateCuadraturaPhonesFilterInfo();document.getElementById('btnEjecutarCuadratura').style.display='none';document.getElementById('btnEjecutarCuadraturaTelefonos').style.display='';document.getElementById('btn-cuadratura-limpiar').style.display='none';document.getElementById('btn-cuadratura-limpiar-phones').style.display='none';}else{limpiarCuadratura();document.getElementById('btnEjecutarCuadratura').style.display='';document.getElementById('btnEjecutarCuadraturaTelefonos').style.display='none';document.getElementById('btn-cuadratura-limpiar').style.display='none';document.getElementById('btn-cuadratura-limpiar-phones').style.display='none';}};
  window.ejecutarCuadraturaTelefonos=function(){
    const ta=document.getElementById('cuadraturaPhoneInput');
    if(!ta||!ta.value.trim()){showToast('Pega tu lista de teléfonos primero','error');return;}
    const lineas=ta.value.split('\n').map(function(l){return l.trim();}).filter(Boolean);
    const inputPhones=new Set();
    lineas.forEach(function(line){const n=normalizePhoneNumber(line);if(n)inputPhones.add(n);});
    if(!inputPhones.size){showToast('No se encontraron números válidos','error');return;}
    const monthInput=document.getElementById('cuadratura-phone-month').value;
    const sourceEl=document.querySelector('input[name="cuad-phone-source"]:checked');
    const source=sourceEl?sourceEl.value:'residencial';
    let query='/api/phones-unified?source='+source;
    if(monthInput){const parts=monthInput.split('-');query+='&month='+parts[1]+'&year='+parts[0];}
    AUTH.secureFetch(query).then(function(r){return r.json();}).then(function(data){
      if(!data.success||!data.phones){showToast('Error cargando teléfonos de servidor','error');return;}
      // CRM phones NOT in input list (registros únicos del CRM ausentes de tu lista)
      const crmNotInInput=[];
      const crmPhoneSet=new Set();
      const crmRawTotal=data.phones.length;
      const crmNoPhone=data.phones.filter(function(l){return !normalizePhoneNumber(l.telefono_principal);}).length;
      data.phones.forEach(function(lead){
        const phone=normalizePhoneNumber(lead.telefono_principal);
        if(!phone)return;
        if(!crmPhoneSet.has(phone)){
          crmPhoneSet.add(phone);
          if(!inputPhones.has(phone)){
            crmNotInInput.push({phone:phone,cliente:lead.nombre_cliente||'—',status:lead.status_comision||'—'});
          }
        }
      });
      // Input phones NOT in CRM (tu lista que no existe en CRM)
      const inputNotInCRM=[];
      inputPhones.forEach(function(phone){
        if(!crmPhoneSet.has(phone))inputNotInCRM.push(phone);
      });
      const duplicadosCRM=crmRawTotal - crmNoPhone - crmPhoneSet.size;
      _cuadData.phones={
        inputCount:inputPhones.size,
        crmUniqueCount:crmPhoneSet.size,
        crmRawTotal:crmRawTotal,
        crmNoPhone:crmNoPhone,
        duplicadosCRM:duplicadosCRM,
        crmNotInInput:crmNotInInput,
        inputNotInCRM:inputNotInCRM
      };
      document.getElementById('cuadratura-telefonos-input-panel').style.display='none';
      document.getElementById('cuadratura-phone-result').style.display='block';
      document.getElementById('btn-cuadratura-limpiar-phones').style.display='';
      document.getElementById('btnEjecutarCuadraturaTelefonos').style.display='none';
      renderCuadPhoneKPIs();renderCuadPhoneTable();
    }).catch(function(e){console.error('[Cuadratura Phones]',e);showToast('Error consultando teléfonos','error');});
  };
  function renderCuadPhoneKPIs(){
    const data=_cuadData.phones;const kpiEl=document.getElementById('cuadratura-phone-kpis');if(!kpiEl||!data)return;
    function kpi(icon,label,val,color){return'<div style="background:var(--sheet);border:1px solid var(--line-1);border-radius:var(--r2);padding:10px 12px;text-align:center;"><div style="font-size:1.1rem;">'+icon+'</div><div style="font-family:var(--f-mono);font-size:1.1rem;font-weight:800;color:'+color+';">'+val+'</div><div style="font-size:.63rem;color:var(--ink-4);text-transform:uppercase;letter-spacing:.06em;line-height:1.3;">'+label+'</div></div>';}
    kpiEl.innerHTML=
      kpi('📋','Tu lista',data.inputCount||0,'var(--ink-1)')+
      kpi('🗄️','CRM únicos',data.crmUniqueCount||0,'var(--info)')+
      kpi('🔴','CRM no en lista',(data.crmNotInInput||[]).length,'var(--stop)')+
      kpi('⚠️','Lista no en CRM',(data.inputNotInCRM||[]).length,'var(--warn)');
    // Info line
    const infoEl=document.getElementById('cuadratura-phone-info');if(!infoEl)return;
    const parts=[];
    parts.push('Registros totales en CRM: <b>'+(data.crmRawTotal||0)+'</b>');
    if(data.crmNoPhone)parts.push('Sin teléfono: <b>'+data.crmNoPhone+'</b>');
    if(data.duplicadosCRM>0)parts.push('Teléfonos duplicados (mismo número, varios registros): <b>'+data.duplicadosCRM+'</b>');
    infoEl.innerHTML=parts.join(' &nbsp;·&nbsp; ');
  }
  function renderCuadPhoneTable(){
    const data=_cuadData.phones;
    // Table 1: CRM not in input
    const tbody=document.getElementById('cuadratura-phone-tbody');
    if(tbody){
      if(!(data.crmNotInInput||[]).length){
        tbody.innerHTML='<tr><td colspan="3" style="text-align:center;padding:20px;color:var(--ink-4);">✅ Todos los teléfonos únicos del CRM están en tu lista</td></tr>';
      }else{
        tbody.innerHTML=(data.crmNotInInput||[]).map(function(row){return'<tr style="border-bottom:1px solid var(--line-1);"><td style="padding:7px 12px;">'+escHTML(row.cliente)+'</td><td style="padding:7px 12px;font-family:var(--f-mono);font-weight:600;">'+escHTML(row.phone)+'</td><td style="padding:7px 12px;font-size:.7rem;color:var(--ink-3);">'+escHTML(row.status)+'</td></tr>';}).join('');
      }
    }
    // Table 2: input not in CRM
    const tbody2=document.getElementById('cuadratura-phone-tbody-2');
    if(tbody2){
      if(!(data.inputNotInCRM||[]).length){
        tbody2.innerHTML='<tr><td style="text-align:center;padding:20px;color:var(--ink-4);">✅ Todos tus números fueron encontrados en CRM</td></tr>';
      }else{
        tbody2.innerHTML=(data.inputNotInCRM||[]).map(function(phone){return'<tr style="border-bottom:1px solid var(--line-1);"><td style="padding:7px 12px;font-family:var(--f-mono);font-weight:600;">'+escHTML(phone)+'</td></tr>';}).join('');
      }
    }
  }
  window.limpiarCuadraturaTelefonos=function(){const inp=document.getElementById('cuadraturaPhoneInput');const res=document.getElementById('cuadratura-phone-result');const inpP=document.getElementById('cuadratura-telefonos-input-panel');const monthInput=document.getElementById('cuadratura-phone-month');if(inp)inp.value='';if(res)res.style.display='none';if(inpP)inpP.style.display='block';if(monthInput)monthInput.value='';_cuadData.phones={inputCount:0,crmUniqueCount:0,crmRawTotal:0,crmNoPhone:0,duplicadosCRM:0,crmNotInInput:[],inputNotInCRM:[]};updateCuadraturaPhonesFilterInfo();};
  function updateCuadraturaPhonesFilterInfo(){const monthInput=document.getElementById('cuadratura-phone-month');const infoEl=document.getElementById('cuadratura-phone-filter-info');if(!infoEl||!monthInput)return;if(monthInput.value){const parts=monthInput.value.split('-');const month=parseInt(parts[1],10);const meses=['','enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];const monthName=meses[month]||parts[1];infoEl.innerHTML='📅 '+monthName+' '+parts[0];}else{infoEl.innerHTML='Sin mes seleccionado';}}

  /* ── SCROLLBAR MIRROR ── */
  function initScrollMirror(){const scroll=document.querySelector('.tscroll'),mirror=document.getElementById('scrollbarMirror'),inner=document.getElementById('scrollbarMirrorInner');if(!scroll||!mirror||!inner)return;function syncWidth(){inner.style.width=scroll.scrollWidth+'px';}scroll.addEventListener('scroll',function(){mirror.scrollLeft=scroll.scrollLeft;});mirror.addEventListener('scroll',function(){scroll.scrollLeft=mirror.scrollLeft;});if(window.ResizeObserver)new ResizeObserver(syncWidth).observe(scroll);syncWidth();}

  function getLoaderTR(){
    return '<tr><td colspan="9" style="padding:48px 0;text-align:center;">'
      + '<div style="display:inline-flex;gap:7px;align-items:center;">'
      + '<span style="width:7px;height:7px;border-radius:50%;background:var(--a);opacity:.9;animation:dotBounce .9s ease-in-out infinite;animation-delay:0s;"></span>'
      + '<span style="width:7px;height:7px;border-radius:50%;background:var(--a);opacity:.9;animation:dotBounce .9s ease-in-out infinite;animation-delay:.18s;"></span>'
      + '<span style="width:7px;height:7px;border-radius:50%;background:var(--a);opacity:.9;animation:dotBounce .9s ease-in-out infinite;animation-delay:.36s;"></span>'
      + '</div></td></tr>';
  }

  /* ── BOOTSTRAP CACHE (stale-while-revalidate) ── */
  var _BS_KEY='crm_bs_v1';
  var _BS_TTL=2*60*1000; // 2 minutos — suficiente para que sea "fresco"
  function _bsSave(data){try{localStorage.setItem(_BS_KEY,JSON.stringify({ts:Date.now(),data:data}));}catch(_){}}
  function _bsLoad(){try{var r=localStorage.getItem(_BS_KEY);if(!r)return null;var p=JSON.parse(r);if(Date.now()-p.ts>_BS_TTL)return null;return p.data;}catch(_){return null;}}

  /* ── BOOTSTRAP (1 llamada = leads + teams + agents + months) ── */
  async function fetchBootstrap(monthParam){
    var m=monthParam!==undefined?monthParam:getVal('monthFilter');
    var qs='';
    // «Todos» pide el tope del backend: con las 5000 filas por defecto solo llegaban las más
    // recientes y la pestaña Active perdía más de la mitad de las ventas.
    if(m==='__all')qs='?allData=true&limit=20000';
    else if(m)qs='?month='+encodeURIComponent(m);
    // Solo equipos de VENTA residencial en los filtros (el backend clasifica la sección)
    qs += (qs?'&':'?')+'seccion=residencial&salesTeams=1&por='+(__mesPorVenta?'venta':'instalacion');
    var res=await AUTH.secureFetch('/api/leads/bootstrap'+qs);
    if(!res||!res.ok)return null;
    try{return await res.json();}catch(_){return null;}
  }

  function _applyBootstrapFilters(data){
    // Inicializar variables internas que el JS usa para normalización
    _teams = data.teams||[];
    __usersFromAPI = data.agents||[];
    // Mapa supervisor -> equipo (para filtrar por equipo aunque el nombre del
    // supervisor no coincida con el del equipo, ej. Eduardo Nuñez -> TEAM MIGUEL NUÑEZ).
    _supTeamMap = {};
    (__usersFromAPI||[]).forEach(function(u){
      if(u && /supervisor/i.test(String(u.role||'')) && u.team){
        var nm = String(u.name||u.username||'').trim();
        if(nm) _supTeamMap[normalizeStringForCompare(nm)] = u.team;
      }
    });
    // Poblar liberar-agente-select
    var liberarSel=document.getElementById('liberar-agente-select');
    if(liberarSel&&__usersFromAPI.length){
      var getName=function(u){return(u.name||u.username||'').trim();};
      var prev=liberarSel.value;
      liberarSel.innerHTML='<option value="">-- Selecciona agente --</option>';
      __usersFromAPI.filter(function(u){var r=String(u.role||'').toLowerCase();return r.includes('agente')||r.includes('vendedor')||r.includes('agent');})
        .sort(function(a,b){return getName(a).localeCompare(getName(b));})
        .forEach(function(u){var n=getName(u);if(!n)return;var o=document.createElement('option');o.value=n;o.textContent=n;liberarSel.appendChild(o);});
      if(prev)liberarSel.value=prev;
    }
    // Teams
    var teams=data.teams||[];
    var tSel=document.getElementById('teamFilter');
    if(tSel&&teams.length){
      var cur=tSel.value;
      tSel.innerHTML='<option value="">Todos</option>';
      teams.forEach(function(t){var o=document.createElement('option');o.value=t;o.textContent=t;if(t===cur)o.selected=true;tSel.appendChild(o);});
    }
    // Agents
    var agents=(data.agents||[]).filter(function(a){var r=String(a.role||'').toLowerCase();return r.includes('agente')||r.includes('agent')||r.includes('vendedor');});
    var aSel=document.getElementById('agentFilter');
    if(aSel&&agents.length){
      var cur=aSel.value;
      aSel.innerHTML='<option value="">Todos</option>';
      agents.forEach(function(a){var n=a.name||a.username||'';var o=document.createElement('option');o.value=n;o.textContent=n;if(n===cur)o.selected=true;aSel.appendChild(o);});
    }
    // Months
    var months=data.months||[];
    if(months.length){
      months.forEach(function(m){if(m&&/^\d{4}-\d{2}$/.test(m))__allAvailableMonths.add(m);});
      var mEl=document.getElementById('monthFilter');
      if(mEl){
        var _mn=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
        var cur=mEl.value;
        // En la primera carga el selector viene vacío, pero el servidor sólo manda el
        // mes en curso. Dejarlo en "Todos" haría creer que están todos los clientes
        // cargados y que los meses anteriores no tienen ventas. Se marca el mes actual
        // para que el filtro diga la verdad de lo que hay en la tabla; elegir otro mes
        // (o "Todos") vuelve a pedir los datos al servidor.
        if(!cur&&!__allDataLoaded){
          var _hoy=new Date();
          cur=_hoy.getFullYear()+'-'+String(_hoy.getMonth()+1).padStart(2,'0');
          __allAvailableMonths.add(cur);
        }
        mEl.innerHTML='<option value="">Todos</option>';
        Array.from(__allAvailableMonths).sort().reverse().forEach(function(m){
          var o=document.createElement('option');var p=m.split('-');
          o.value=m;o.textContent=_mn[parseInt(p[1],10)-1]+' '+p[0];if(m===cur)o.selected=true;mEl.appendChild(o);
        });
      }
    }
  }

  /* ── INIT ── */
  // Modo llamadas pendientes: ?llamadas=1 → solo los leads que el usuario debe llamar
  const __llamadasMode=/[?&]llamadas=1/.test(window.location.search||'');
  // Modo "mis casos": ?casos=1 → solo los clientes con caso a solventar pendiente
  // (lo abre el aviso de js/componentes/llamadas-bloqueo.js).
  const __casosMode=/[?&]casos=1/.test(window.location.search||'');

  function _avisoModoCasos(n){
    var zona=document.querySelector('.command-zone');if(!zona||document.getElementById('casos-modo-aviso'))return;
    var d=document.createElement('div');d.id='casos-modo-aviso';d.className='casos-modo-aviso';d.setAttribute('role','status');
    var t=document.createElement('span');
    t.textContent=n?('Mostrando tus '+n+' cliente(s) con caso por solventar. Abre Editar y sube la captura o el audio donde lo solventaste.'):'No tienes casos por solventar.';
    var a=document.createElement('a');a.href='/ventas/costumer.html';a.textContent='Ver todos los clientes';
    d.appendChild(t);d.appendChild(a);zona.appendChild(d);
  }

  async function loadInitialData(){
    if(!AUTH.check())return;
    aplicarVistaAdmin(false);

    if(__casosMode){
      var resCa=await AUTH.secureFetch('/api/casos/pendientes?full=1');
      if(resCa&&resCa.ok){
        try{
          var dCa=await resCa.json();
          __allDataLoaded=true; // el buscador filtra en local, sin pedir el mes al servidor
          window.renderCostumerTable(dCa.leads||[]);
          _avisoModoCasos((dCa.leads||[]).length);
        }catch(_){}
      }
      return;
    }

    if(__llamadasMode){
      var resLl=await AUTH.secureFetch('/api/leads/llamadas-pendientes?full=1');
      if(resLl&&resLl.ok){
        try{
          var dLl=await resLl.json();
          __allDataLoaded=true; // evita que el buscador dispare fetch de búsqueda
          window.renderCostumerTable(dLl.leads||[]);
        }catch(_){}
      }
      return;
    }

    // ── Paso 1: mostrar caché al instante (0 ms) ──
    var cached=_bsLoad();
    if(cached&&cached.success){
      _applyBootstrapFilters(cached);
      window.renderCostumerTable(cached.leads||[]);
    }

    // ── Paso 2: fetch fresco en background ──
    var data=await fetchBootstrap();
    if(data&&data.success){
      _bsSave(data);
      // Solo re-renderizar si los datos cambiaron respecto al caché. Se compara el contenido
      // completo: mirar solo cantidad e IDs de los extremos dejaba en pantalla la versión
      // vieja de un cliente recién editado (mismo número de leads, mismos IDs).
      var freshLeads=data.leads||[];
      var cachedLeads=cached&&cached.leads||[];
      var changed=JSON.stringify(freshLeads)!==JSON.stringify(cachedLeads);
      if(changed||!cached){
        _applyBootstrapFilters(data);
        window.renderCostumerTable(freshLeads);
      }
    }else if(!cached){
      // Solo si NO hay caché y bootstrap falló: fallback individual
      console.warn('[CRM] bootstrap falló, fallback a llamadas individuales');
      await Promise.all([loadTeams(),fetchUsersForFilters().catch(function(){})]);
      var leads=await fetchLeads();
      window.renderCostumerTable(leads);
    }

    setInterval(async function(){const ok=await AUTH.verifySession();if(!ok){showToast('Tu sesión ha expirado','error');setTimeout(function(){AUTH.redirectToLogin('session_timeout');},1500);}},30*60*1000);
  }

  function initSocketNotifications(){
    if(__socket||typeof io!=='function')return;
    try{
      __socket=io({transports:['websocket','polling'],withCredentials:true});
      // Intentar todas las claves posibles donde se guarda el usuario
      const raw=localStorage.getItem('user')||sessionStorage.getItem('user')||localStorage.getItem('crm_user')||sessionStorage.getItem('crm_user');
      let userData={};try{userData=raw?JSON.parse(raw):{};}catch(_){}
      const userRole=String(userData.role||userData.rol||userData.rol_nombre||'').toLowerCase();
      __socket.emit('register',{username:userData.username||userData.name,role:userRole});
      __socket.on('connect',function(){ document.dispatchEvent(new Event('crm-socket-ready')); });
      document.dispatchEvent(new Event('crm-socket-ready'));
      // Las notificaciones (note-added, lead-updated, lead-deleted, force-logout)
      // son manejadas por crm-notifications.js (cargado via sidebar-loader).
      // No registrar listeners duplicados aquí.
    }catch(e){console.warn('[SOCKET]',e);}
  }

  // ── SISTEMA DE NOTIFICACIONES ───────────────────────────────
  (function(){
    // Contenedor de notificaciones apiladas
    var _container = null;
    function getContainer(){
      if(!_container){
        _container = document.createElement('div');
        _container.id = 'crm-notif-stack';
        _container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
        document.body.appendChild(_container);
      }
      return _container;
    }

    var TYPE_CFG = {
      status:  { color:'#a855f7', bg:'rgba(168, 85, 247, 0.15)', icon:'🔄', label:'Cambio de Status'  },
      edicion: { color:'#f59e0b', bg:'rgba(245, 158, 11, 0.15)', icon:'✏️',  label:'Lead Editado'      },
      nota:    { color:'#10b981', bg:'rgba(16, 185, 129, 0.15)', icon:'📝',  label:'Nota Agregada'     },
      deleted: { color:'#ef4444', bg:'rgba(239, 68, 68, 0.15)',  icon:'🗑️',  label:'Lead Eliminado'    },
      info:    { color:'#3b82f6', bg:'rgba(59, 130, 246, 0.15)',  icon:'ℹ️',  label:'Info'              },
    };

    function fmtTime(){ return new Date().toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}); }

    window.showCRMNotif = function(tipo, data){
      // data: { cliente, actor, detalle, extra }
      var cfg = TYPE_CFG[tipo] || TYPE_CFG.info;
      var card = document.createElement('div');
      card.style.cssText = [
        'pointer-events:all;width:320px;background:rgba(30, 41, 59, 0.7);border-radius:14px;',
        'box-shadow:0 8px 32px rgba(0,0,0,.3);overflow:hidden;',
        'display:flex;flex-direction:column;',
        'border:1px solid rgba(255, 255, 255, 0.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);',
        'transform:translateX(360px);transition:transform .35s cubic-bezier(.16,1,.3,1),opacity .35s;opacity:0;',
        'font-family:system-ui,sans-serif;color:#fff;'
      ].join('');

      var actor = data.actor || 'Usuario';
      var cliente = data.cliente || '';
      var detalle = data.detalle || '';
      var extra = data.extra || '';
      var hora = fmtTime();

      card.innerHTML = [
        '<div style="height:4px;background:'+cfg.color+'"></div>',
        '<div style="padding:14px 16px;display:flex;gap:12px;align-items:flex-start;">',
          '<div style="width:38px;height:38px;border-radius:10px;background:'+cfg.bg+';display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0;">'+cfg.icon+'</div>',
          '<div style="flex:1;min-width:0;">',
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:3px;">',
              '<span style="font-size:.72rem;font-weight:700;color:'+cfg.color+';text-transform:uppercase;letter-spacing:.04em;">'+cfg.label+'</span>',
              '<span style="font-size:.68rem;color:#9ca3af;">'+hora+'</span>',
            '</div>',
            (cliente ? '<div style="font-size:.85rem;font-weight:700;color:#f3f4f6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px;">'+escHTML(cliente)+'</div>' : ''),
            '<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">',
              '<div style="width:20px;height:20px;border-radius:50%;background:'+cfg.color+';color:#fff;font-size:.62rem;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;">'+escHTML(actor.charAt(0).toUpperCase())+'</div>',
              '<span style="font-size:.78rem;color:#e5e7eb;font-weight:600;">'+escHTML(actor)+'</span>',
            '</div>',
            (detalle ? '<div style="font-size:.76rem;color:#9ca3af;margin-top:2px;">'+escHTML(detalle)+'</div>' : ''),
            (extra   ? '<div style="font-size:.74rem;color:'+cfg.color+';font-weight:600;margin-top:4px;padding:3px 8px;background:'+cfg.bg+';border-radius:6px;display:inline-block;">'+escHTML(extra)+'</div>' : ''),
          '</div>',
          '<button style="background:none;border:none;color:#9ca3af;cursor:pointer;font-size:1rem;padding:0;line-height:1;flex-shrink:0;" data-act="notif-remove">✕</button>',
        '</div>',
        '<div class="crm-notif-bar" style="height:3px;background:'+cfg.color+';transform-origin:left;animation:crm-shrink 6s linear forwards;"></div>'
      ].join('');
      card.classList.add('crm-notif-card');

      if(!document.getElementById('crm-notif-kf')){
        var s=document.createElement('style');
        s.id='crm-notif-kf';
        s.textContent='@keyframes crm-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}';
        document.head.appendChild(s);
      }

      getContainer().appendChild(card);
      requestAnimationFrame(function(){ requestAnimationFrame(function(){
        card.style.transform='translateX(0)'; card.style.opacity='1';
      });});

      var timer = setTimeout(function(){ dismissCard(card); }, 6000);
      card.addEventListener('mouseenter', function(){ clearTimeout(timer); });
      card.addEventListener('mouseleave', function(){ timer=setTimeout(function(){ dismissCard(card); },3000); });

      // Notif nativa (cuando la pestaña está en background)
      if('Notification' in window && Notification.permission==='granted' && document.hidden){
        try{ new Notification(cfg.label+(cliente?' — '+cliente:''), { body: (actor?actor+': ':'')+detalle, icon:'/favicon.ico' }); }catch(_){}
      }
    };

    function dismissCard(card){
      card.style.opacity='0'; card.style.transform='translateX(360px)';
      setTimeout(function(){ if(card.parentNode) card.parentNode.removeChild(card); }, 380);
    }

    // Wrapper retrocompatible
    window.showWinNotif = function(title, body){
      window.showCRMNotif('info', { cliente: title, detalle: body, actor: '' });
    };
  })();

  function initNotifBanner() {
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    var banner = document.createElement('div');
    banner.id = 'notif-banner';
    banner.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;background:rgba(30, 27, 75, 0.85);color:#fff;border-radius:12px;padding:14px 18px;display:flex;align-items:center;gap:12px;box-shadow:0 4px 20px rgba(0,0,0,.3);font-size:.82rem;max-width:320px;border:1px solid rgba(255,255,255,0.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);';
    banner.innerHTML = '<span style="font-size:1.3rem">🔔</span><span style="flex:1;line-height:1.4">Activa las notificaciones para recibir alertas en tiempo real</span><button id="notif-allow-btn" style="background:#6C47FF;color:#fff;border:none;border-radius:8px;padding:6px 14px;font-size:.78rem;font-weight:600;cursor:pointer;white-space:nowrap;">Activar</button><button id="notif-dismiss-btn" style="background:transparent;color:#aaa;border:none;cursor:pointer;font-size:1rem;padding:0 2px;">✕</button>';
    document.body.appendChild(banner);
    document.getElementById('notif-allow-btn').addEventListener('click', function() {
      Notification.requestPermission().then(function(p) {
        banner.remove();
        if (p === 'granted') showCRMNotif('info', { cliente:'Notificaciones activadas', detalle:'Recibirás alertas de cambios en tiempo real', actor:'' });
      });
    });
    document.getElementById('notif-dismiss-btn').addEventListener('click', function() { banner.remove(); });
  }

  document.addEventListener('DOMContentLoaded',function(){
    initNotifBanner();
    initSocketNotifications();initScrollMirror();
    const ud=getUserData(),role=String(ud.role||'').toLowerCase();

    // Sincronizar onlyTwoMonths con el estado inicial del monthFilter
    // Si arranca en "Todos" (vacío), mostrar todos los meses sin límite de 2 meses
    const isSup=isSupervisor(role);
    const isAgtRole=isAgent(role);

    // Supervisor y agente no ven el filtro de Team
    if(isSup||isAgtRole){
      const tokenTeam=document.getElementById('token-team');
      if(tokenTeam)tokenTeam.style.display='none';
    }

    const initMonth=(document.getElementById('monthFilter')||{}).value||'';
    onlyTwoMonths=!initMonth; // true si Todos, false si hay mes específico
    const tmBtn=document.getElementById('toggleMonthsBtn');
    if(tmBtn){
      tmBtn.textContent=onlyTwoMonths?'Todos los meses':'Solo 2 meses';
      tmBtn.classList.toggle('active',onlyTwoMonths);
    }

    const searchEl=document.getElementById('costumer-search');if(searchEl)searchEl.addEventListener('input',applyFiltersDebounced);
    // Actualizar va dentro de la ficha, que se repinta: el clic se escucha en el documento.
    document.addEventListener('click',async function(e){const refreshBtn=e.target.closest('#refresh-table');if(!refreshBtn||refreshBtn.disabled)return;refreshBtn.disabled=true;const _rbTxt=refreshBtn.querySelector('span')||refreshBtn;_rbTxt.textContent='Cargando…';__allDataLoaded=false;const data=await fetchBootstrap();if(data){_applyBootstrapFilters(data);window.renderCostumerTable(data.leads||[]);}refreshBtn.disabled=false;_rbTxt.textContent='Actualizar';});
    document.querySelectorAll('#quickStatusChips .stab').forEach(function(btn){btn.addEventListener('click',function(){document.querySelectorAll('#quickStatusChips .stab').forEach(function(b){b.classList.remove('is-active');});btn.classList.add('is-active');activeStatusTab=btn.dataset.status||'all';currentPage=1;applyFiltersDebounced();});});
    const pagePrev=document.getElementById('pagePrev'),pageNext=document.getElementById('pageNext');
    if(pagePrev)pagePrev.addEventListener('click',function(){if(currentPage>1){currentPage--;renderTableRows();}});
    const pageFirst=document.getElementById('pageFirst'),pageLast=document.getElementById('pageLast');
    if(pageFirst)pageFirst.addEventListener('click',function(){if(currentPage>1){currentPage=1;renderTableRows();}});
    if(pageLast)pageLast.addEventListener('click',function(){const ps=pageSize===99999?__filteredLeads.length:pageSize;const pages=Math.ceil(__filteredLeads.length/(ps||1))||1;if(currentPage<pages){currentPage=pages;renderTableRows();}});
    document.querySelectorAll('.cl-table th[data-orden]').forEach(function(th){
      th.addEventListener('click',function(){window.ordenarPor(th.dataset.orden);});
      th.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();window.ordenarPor(th.dataset.orden);}});
    });
    if(pageNext)pageNext.addEventListener('click',function(){const ps=pageSize===99999?__filteredLeads.length:pageSize;const pages=Math.ceil(__filteredLeads.length/(ps||1))||1;if(currentPage<pages){currentPage++;renderTableRows();}});
    const psSelect=document.getElementById('pageSizeSelect');if(psSelect)psSelect.addEventListener('change',function(){pageSize=parseInt(this.value,10)||100;currentPage=1;renderTableRows();});
    if(tmBtn)tmBtn.addEventListener('click',function(){onlyTwoMonths=!onlyTwoMonths;tmBtn.textContent=onlyTwoMonths?'Todos los meses':'Solo 2 meses';tmBtn.classList.toggle('active',onlyTwoMonths);currentPage=1;applyFiltersDebounced();});
    const btnClear=document.getElementById('btnClearDates');if(btnClear)btnClear.addEventListener('click',function(){setVal('dateFrom','');setVal('dateTo','');applyFiltersDebounced();});
    ['dateFrom','dateTo'].forEach(function(id){const el=document.getElementById(id);if(el)el.addEventListener('change',applyFiltersDebounced);});
    // Add event listeners for all filter selects
    // monthFilter → re-fetch desde servidor con el mes seleccionado
    const monthFilterEl=document.getElementById('monthFilter');
    if(monthFilterEl)monthFilterEl.addEventListener('change',async function(){
      const m=this.value;
      __mesPorVenta=!!m&&!esVistaAdmin(); // mes elegido → por día de venta (administradores: siempre por instalación)
      // Todos → onlyTwoMonths=true (sin colchones); mes específico → false (incluye colchones)
      if(!m){onlyTwoMonths=true;if(tmBtn){tmBtn.textContent='Todos los meses';tmBtn.classList.add('active');}}
      else{onlyTwoMonths=false;__allDataLoaded=false;if(tmBtn){tmBtn.textContent='Solo 2 meses';tmBtn.classList.remove('active');}
        ['fechaVentaFilter','fechaInstFilter'].forEach(function(id){setVal(id,'');const x=document.querySelector('.cl-fecha-x[data-limpia="'+id+'"]');if(x)x.hidden=true;});}
      const data=await fetchBootstrap(m===''?'__all':m);
      if(data){if(!m)__allDataLoaded=true;_applyBootstrapFilters(data);window.renderCostumerTable(data.leads||[]);}
    });
    ['serviceFilter','teamFilter','agentFilter','mercadoFilter'].forEach(function(id){const el=document.getElementById(id);if(el)el.addEventListener('change',applyFiltersDebounced);});
    // Día de venta / Día de instalación: un día puede caer en cualquier mes de carga (una venta
    // de hoy se instala el mes que viene), así que al elegir uno se pasa el Mes a «Todos».
    ['fechaVentaFilter','fechaInstFilter'].forEach(function(id){
      const el=document.getElementById(id);if(!el)return;
      const x=document.querySelector('.cl-fecha-x[data-limpia="'+id+'"]');
      el.addEventListener('change',function(){
        if(x)x.hidden=!el.value;
        const mEl=document.getElementById('monthFilter');
        if(el.value&&mEl&&mEl.value){mEl.value='';mEl.dispatchEvent(new Event('change'));}
        else applyFiltersDebounced();
      });
      if(x)x.addEventListener('click',function(){el.value='';x.hidden=true;applyFiltersDebounced();el.focus();});
    });
    const compactBtn=document.getElementById('toggle-compact'),table=document.querySelector('.costumer-table');if(compactBtn&&table)compactBtn.addEventListener('click',function(){table.classList.toggle('compact-mode');});
    document.querySelectorAll('.token select').forEach(function(sel){sel.addEventListener('change',function(){const token=sel.closest('.token');if(!token)return;const tvId=token.querySelector('[id^="tv-"]');if(tvId){const chosen=sel.options[sel.selectedIndex];tvId.textContent=chosen.text;token.classList.toggle('active',!!sel.value);}applyFiltersDebounced();});});
    const cuadBtn=document.getElementById('btn-cuadratura');if(cuadBtn)cuadBtn.addEventListener('click',window.openCuadraturaModal);

    // ── Botón 🔔 activa notificaciones manualmente ──
    const enBtn=document.getElementById('enable-notifications-btn');
    if(enBtn){
      enBtn.addEventListener('click',function(){
        if(!('Notification' in window)){showToast('Tu navegador no soporta notificaciones','warn');return;}
        if(Notification.permission==='granted'){showCRMNotif('info',{cliente:'Notificaciones activas',detalle:'Ya tienes las notificaciones activadas',actor:''});return;}
        Notification.requestPermission().then(function(p){
          if(p==='granted'){showCRMNotif('info',{cliente:'Notificaciones activadas',detalle:'Recibirás alertas de cambios en tiempo real',actor:''});}
          else{showToast('Permiso denegado — actívalo desde la configuración del navegador','warn');}
        });
      });
    }

    // ── Botón force-logout (solo admins) ──
    const flBtn=document.getElementById('btn-force-logout');
    if(flBtn){
      if(isAdminOrBackoffice(role)) flBtn.style.display='';
      flBtn.addEventListener('click',async function(){
        if(!await window.confirmAsync('¿Cerrar sesión global?','Todos los usuarios tendrán que iniciar sesión nuevamente.'))return;
        flBtn.disabled=true; flBtn.textContent='⏳ Cerrando sesiones…';
        try{
          const res=await AUTH.secureFetch('/api/admin/force-logout-all',{method:'POST'});
          if(res&&res.ok){showToast('Todas las sesiones cerradas ✓','ok');}
          else{showToast('Error al cerrar sesiones','error');}
        }catch(e){showToast('Error: '+e.message,'error');}
        flBtn.disabled=false; flBtn.innerHTML='⏏ Cerrar todas las sesiones';
      });
    }

    // ── Popup anuncio único: sistema de notificaciones ──
    if(!localStorage.getItem('crm_notif_announcement_v1')){
      setTimeout(function(){
        var overlay=document.createElement('div');
        overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:blur(4px);';
        overlay.innerHTML=[
          '<div style="background:var(--sheet);border-radius:20px;max-width:420px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.3);font-family:system-ui,sans-serif;">',
            '<div style="background:linear-gradient(135deg,#007098,#30a0c8);padding:28px 28px 20px;color:#fff;text-align:center;">',
              '<div style="font-size:2.5rem;margin-bottom:8px;">🔔</div>',
              '<div style="font-size:1.2rem;font-weight:700;margin-bottom:4px;">Sistema de Notificaciones</div>',
              '<div style="font-size:.82rem;opacity:.85;">Ya está activo en el CRM</div>',
            '</div>',
            '<div style="padding:24px 28px;">',
              '<ul style="list-style:none;padding:0;margin:0 0 20px;display:flex;flex-direction:column;gap:12px;">',
                '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">🔄</span><div><strong style="display:block;font-size:.85rem;color:#111;">Cambio de status</strong><span style="font-size:.78rem;color:#6b7280;">Recibirás alerta cuando se modifique el status de un lead</span></div></li>',
                '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">✏️</span><div><strong style="display:block;font-size:.85rem;color:#111;">Edición de leads</strong><span style="font-size:.78rem;color:#6b7280;">Notificación cuando un agente edita información</span></div></li>',
                '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">📝</span><div><strong style="display:block;font-size:.85rem;color:#111;">Notas nuevas</strong><span style="font-size:.78rem;color:#6b7280;">Alerta cuando se agrega una nota a tu cliente</span></div></li>',
                '<li style="display:flex;gap:12px;align-items:flex-start;"><span style="font-size:1.2rem">🗑️</span><div><strong style="display:block;font-size:.85rem;color:#111;">Lead eliminado</strong><span style="font-size:.78rem;color:#111;background:#fef2f2;padding:1px 6px;border-radius:4px;font-size:.75rem;">(Solo admins)</span></div></li>',
              '</ul>',
              '<button id="crm-notif-ann-btn" style="width:100%;background:#007098;color:#fff;border:none;border-radius:0;padding:13px;font-size:.9rem;font-weight:700;cursor:pointer;">Activar notificaciones ahora</button>',
              '<button id="crm-notif-ann-skip" style="width:100%;background:none;border:none;color:#9ca3af;font-size:.78rem;cursor:pointer;margin-top:8px;padding:6px;">Quizás más tarde</button>',
            '</div>',
          '</div>'
        ].join('');
        document.body.appendChild(overlay);

        document.getElementById('crm-notif-ann-btn').addEventListener('click',function(){
          if('Notification' in window && Notification.permission==='default'){
            Notification.requestPermission().then(function(p){
              if(p==='granted') showCRMNotif('info',{cliente:'Notificaciones activadas',detalle:'Recibirás alertas en tiempo real',actor:''});
            });
          }
          localStorage.setItem('crm_notif_announcement_v1','1');
          overlay.remove();
        });
        document.getElementById('crm-notif-ann-skip').addEventListener('click',function(){
          localStorage.setItem('crm_notif_announcement_v1','1');
          overlay.remove();
        });
      }, 1200);
    }

    // ── Socket: force-logout ──
    if(typeof io==='function'&&!window.__forceLogoutListening){
      window.__forceLogoutListening=true;
      document.addEventListener('crm-socket-ready',function(){
        if(window.__socket){
          window.__socket.on('force-logout',function(){
            showToast('El administrador cerró todas las sesiones','warn');
            setTimeout(function(){AUTH.redirectToLogin('force_logout');},2000);
          });
        }
      });
    }
    const getScroll=function(){return document.querySelector('.tscroll');};
    const slBtn=document.getElementById('scroll-left'),srBtn=document.getElementById('scroll-right');
    if(slBtn)slBtn.addEventListener('click',function(){const s=getScroll();if(s)s.scrollLeft-=300;});
    if(srBtn)srBtn.addEventListener('click',function(){const s=getScroll();if(s)s.scrollLeft+=300;});
    const noteTA=document.getElementById('new-note-input'),charCount=document.getElementById('note-char-count');
    if(noteTA&&charCount){noteTA.addEventListener('input',function(){const len=noteTA.value.length;charCount.textContent=len+' / '+NOTE_MAX_CHARS;charCount.classList.toggle('over-limit',len>NOTE_MAX_CHARS);});noteTA.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();window.addNoteToLead();}});}
    const addNoteBtn=document.getElementById('btn-add-note');if(addNoteBtn)addNoteBtn.addEventListener('click',window.addNoteToLead);
    const avatar=document.getElementById('compose-avatar');if(avatar)avatar.textContent=getInitials(getCurrentUserName());
    const wrapper=document.getElementById('editarModal-wrapper');if(wrapper)wrapper.addEventListener('click',function(e){if(e.target===wrapper)window.cerrarModal();});
    document.addEventListener('keydown',function(e){if(e.key!=='Escape')return;if(document.getElementById('editarModal-wrapper').style.display!=='none')window.cerrarModal();if(document.getElementById('bulkStatusPhoneModal').getAttribute('aria-hidden')==='false')window.closeBulkStatusPhoneModal();if(document.getElementById('cuadraturaModal')&&document.getElementById('cuadraturaModal').getAttribute('aria-hidden')==='false')window.closeCuadraturaModal();});
    const cuadTA=document.getElementById('cuadraturaInput');
    if(cuadTA)cuadTA.addEventListener('input',function(){const lines=cuadTA.value.split('\n').map(function(l){return l.trim();}).filter(Boolean);const cnt=document.getElementById('cuadratura-count');if(cnt)cnt.textContent=lines.length+' líneas';const btn=document.getElementById('btnEjecutarCuadratura');if(btn)btn.disabled=lines.length===0;});
    const cuadPhoneTA=document.getElementById('cuadraturaPhoneInput');
    if(cuadPhoneTA)cuadPhoneTA.addEventListener('input',function(){const lines=cuadPhoneTA.value.split('\n').map(function(l){return l.trim();}).filter(Boolean);const cnt=document.getElementById('cuadratura-phone-count');if(cnt)cnt.textContent=lines.length+' números';const btn=document.getElementById('btnEjecutarCuadraturaTelefonos');if(btn)btn.disabled=lines.length===0;});
    const cuadPhoneMonth=document.getElementById('cuadratura-phone-month');
    if(cuadPhoneMonth)cuadPhoneMonth.addEventListener('change',updateCuadraturaPhonesFilterInfo);
    // Update hint text when source radio changes
    document.querySelectorAll('input[name="cuad-phone-source"]').forEach(function(radio){
      radio.addEventListener('change',function(){
        const hint=document.getElementById('cuad-phone-source-hint');
        if(!hint)return;
        if(radio.value==='residencial'){hint.innerHTML='Un número por línea. Compara contra <b>costumers_unified</b> (Servicios Residenciales). Formato: <b>1234567890</b>';}
        else{hint.innerHTML='Un número por línea. Compara contra <b>TEAM_LINEAS</b>. Formato: <b>1234567890</b>';}
      });
    });

    const canUse=canUseBulkStatus();
    const bspBtn=document.getElementById('btn-bulk-status-phone');
    if(bspBtn){bspBtn.style.display=canUse?'':'none';if(canUse)bspBtn.addEventListener('click',window.openBulkStatusPhoneModal);}
    const selSt=document.getElementById('bulkNewStatus');
    const ta1=document.getElementById('bulkPhoneNumbers');const ta2=document.getElementById('bulkNamesList');
    if(ta1)ta1.addEventListener('input',_updateBulkCount);
    if(ta2)ta2.addEventListener('input',_updateBulkCount);
    if(selSt)selSt.addEventListener('change',_updateBulkCount);

    loadInitialData();

    // ── Tiempo real (SSE): refresca la lista de clientes sin recargar la página ──
    // No re-registra el setInterval de loadInitialData(); replica la acción del
    // botón "Refrescar" (respeta el modo llamadas y el filtro de mes activo).
    (function(){
      var _reloadRetry=null;
      async function reloadData(){
        // No refrescar en vivo mientras el usuario está usando un control dentro de la
        // lista o la ficha: elegir en el <select> de status, escribir una nota, etc.
        // Reemplazar el DOM (lista.innerHTML) cierra de golpe el desplegable nativo
        // abierto y no deja seleccionar. Se reintenta al soltar el control.
        var ae=document.activeElement;
        if(ae&&/^(SELECT|INPUT|TEXTAREA)$/.test(ae.tagName)&&ae.closest&&ae.closest('#costumer-tbody,#cl-detalle')){
          clearTimeout(_reloadRetry); _reloadRetry=setTimeout(reloadData,1500); return;
        }
        try{
          if(__casosMode){
            var resCa=await AUTH.secureFetch('/api/casos/pendientes?full=1');
            if(resCa&&resCa.ok){var dCa=await resCa.json();__allDataLoaded=true;window.renderCostumerTable(dCa.leads||[]);}
            return;
          }
          if(__llamadasMode){
            var resLl=await AUTH.secureFetch('/api/leads/llamadas-pendientes?full=1');
            if(resLl&&resLl.ok){var dLl=await resLl.json();__allDataLoaded=true;window.renderCostumerTable(dLl.leads||[]);}
            return;
          }
          __allDataLoaded=false;
          var data=await fetchBootstrap();
          if(data){_applyBootstrapFilters(data);window.renderCostumerTable(data.leads||[]);}
        }catch(_){}
      }
      if(window.CRMRealtime) CRMRealtime.connect('residencial', reloadData);
    })();
  });

})();

// === Delegacion de los on*= migrados (CSP sin unsafe-inline) ===
document.addEventListener('click', _cmDelegKey.bind(null, 'click'));
document.addEventListener('change', _cmDelegKey.bind(null, 'change'));
function _cmDelegKey(_tipo, event) {
  var el = event.target.closest ? event.target.closest('[data-act]') : null;
  if (!el) return;
  // Un <select> (status, status comisión, riesgo…) y los inputs file/checkbox/radio
  // actúan en 'change', NO en 'click': el despachador se registra para ambos eventos,
  // y si el handler corriera al hacer clic para ABRIR el desplegable, lo cerraría antes
  // de poder elegir (bug del selector de status tras migrar los on*= a delegación, CSP).
  if (_tipo === 'click' && (el.tagName === 'SELECT' ||
      (el.tagName === 'INPUT' && /^(file|checkbox|radio)$/i.test(el.type || '')))) return;
  switch (el.getAttribute('data-act')) {
    case 'inline-status': { inlineStatusChange(el); break; }
    case 'inline-stcom': { inlineStatusComisionChange(el); break; }
    case 'inline-riesgo': { inlineRiesgoCxChange(el); break; }
    case 'auditoria': { event.stopPropagation();abrirAuditoriaCliente(el.dataset.lid); break; }
    case 'toggle-row': { toggleRowExpand(el.dataset.lid); break; }
    case 'del-lead': { deleteLead(el.dataset.lid); break; }
    case 'lb-src': { _openCostumerImgLightbox(el.dataset.src); break; }
    case 'ile-click': { var f=document.getElementById('ile-file-'+el.dataset.lid);if(f)f.click(); break; }
    case 'lb-img': { event.stopPropagation();_openCostumerImgLightbox(el.dataset.img); break; }
    case 'ile-remove': { event.stopPropagation();_ileRemoveImg(el.dataset.lid); break; }
    case 'ile-file-sel': { _ileFileSelect(event, el.dataset.lid); break; }
    case 'close-edit': { window.closeEditModal(); break; }
    case 'del-lead-modal': { deleteLead(el.dataset.lid).then(function(ok){if(ok)window.closeEditModal();}); break; }
    case 'toggle-note': { var w=document.getElementById('ile-note-wrap-'+el.dataset.lid);if(w)w.style.display=w.style.display==='none'?'block':'none';; break; }
    case 'add-note': { addNoteToLead(); break; }
    case 'guardar-inline': { guardarInlineEdit(el.dataset.lid); break; }
    case 'guardar-img': { _guardarSoloImagen(el.dataset.lid,'leads'); break; }
    case 'lb-cap': { _openCostumerImgLightbox(el.dataset.img); break; }
    case 'ile-ll-click': { var f=document.getElementById('ile-ll-file-'+el.dataset.lid);if(f)f.click(); break; }
    case 'llam-file-sel': { _llamadaFileSelect(event, el.dataset.lid); break; }
    case 'reg-llamada': { _registrarLlamada(el.dataset.lid); break; }
    case 'del-note': { deleteNote(el.dataset.key, el.dataset.nid); break; }
    case 'notif-remove': { var c=el.closest('.crm-notif-card');if(c)c.remove(); break; }
  }
}
