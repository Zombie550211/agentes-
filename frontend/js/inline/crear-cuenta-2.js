// crear-cuenta-2.js — extraído del <script> en línea de crear-cuenta.html.
// Eventos de los botones generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).
var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* ── AUTH ── */
const AUTH=(function(){
  function getUser(){ try{ return JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}'); }catch(_){ return {}; } }
  function redirectLogin(){ window.location.replace('/login.html'); }
  function check(){ return true; } // auth por cookie httpOnly — el servidor valida
  async function sf(url,opts){
    const headers=Object.assign({'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},(opts&&opts.headers)||{});
    try{
      const res=await fetch(url,Object.assign({credentials:'include'},opts,{headers}));
      if(res.status===401){ redirectLogin(); return null; }
      return res;
    }catch(e){ return null; }
  }
  return { getUser, check, sf, redirectLogin };
})();

function isAdminRole(role){ const r=String(role||'').toLowerCase(); return ['admin','administrador','administrator','administrativo'].some(x=>r===x||r.includes(x)); }

/* ── Constants ── */
const ROLE_PERMS = {
  'Administrador':          ['read:all','write:all','delete:all','manage:users','manage:employees'],
  'Backoffice':             ['read:all','write:all','export:data'],
  'Supervisor':             ['read:team','write:team','view:reports'],
  'Agente':                 ['read:own','write:own'],
  'Supervisor Team Lineas': ['read:team:lineas','write:team:lineas','manage:lineas'],
  'Lineas-Agentes':         ['read:own:lineas','write:own:lineas','form:lineas'],
};
const ALL_PERMS = [
  { key:'read:all',          label:'Leer todos los leads',     group:'General' },
  { key:'write:all',         label:'Editar todos los leads',   group:'General' },
  { key:'delete:all',        label:'Eliminar leads',           group:'General' },
  { key:'read:own',          label:'Leer propios',             group:'General' },
  { key:'write:own',         label:'Editar propios',           group:'General' },
  { key:'read:team',         label:'Leer equipo',              group:'Equipo' },
  { key:'write:team',        label:'Editar equipo',            group:'Equipo' },
  { key:'view:reports',      label:'Ver reportes',             group:'Equipo' },
  { key:'read:team:lineas',  label:'Leer equipo Líneas',       group:'Líneas' },
  { key:'write:team:lineas', label:'Editar equipo Líneas',     group:'Líneas' },
  { key:'read:own:lineas',   label:'Leer propios Líneas',      group:'Líneas' },
  { key:'write:own:lineas',  label:'Editar propios Líneas',    group:'Líneas' },
  { key:'form:lineas',       label:'Formulario Líneas',        group:'Líneas' },
  { key:'manage:lineas',     label:'Gestionar Líneas',         group:'Líneas' },
  { key:'export:data',       label:'Exportar datos',           group:'Admin' },
  { key:'manage:users',      label:'Gestionar usuarios',       group:'Admin' },
  { key:'manage:employees',  label:'Gestionar empleados',      group:'Admin' },
  // Entra como Administrador sin cambiar su rol (ver deps.rol_efectivo). Fuera de "Seleccionar todo".
  { key:'admin:full',        label:'Permisos de administrador (conserva su rol)', group:'Acceso total', critico:true },
];

/* ── State ── */
let _users=[], _editingId=null, _editingUsername=null;
let _teams=[], _supervisors=[];
let _addAgentTeam='', _renamingTeam='';
let _customTeams=[];
let _currentView='list';
var _teamMap={};      // mapa global equipo → {supervisor, agents}
var _activeTeam='';   // equipo seleccionado en el panel maestro
var _navMode='teams'; // 'teams' | 'assign'  (toggle del botón izquierdo)

/* ── Color helpers ── */
var _PALETTE=['#6366f1','#8b5cf6','#ec4899','#f59e0b','#10b981','#3b82f6','#ef4444','#06b6d4','#84cc16','#f97316','#14b8a6','#a855f7'];
function _hashColor(s){
  var h=0;
  for(var i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))|0;
  return _PALETTE[Math.abs(h)%_PALETTE.length];
}
function teamColor(name){ return _hashColor(String(name||'team')); }
function userColor(name){ return _hashColor(String(name||'user')); }

/* ── Helpers ── */
function toast(msg,type='ok'){ document.querySelectorAll('.toast').forEach(t=>t.remove()); const t=document.createElement('div'); t.className='toast '+type; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),3000); }
function initials(s){ return String(s||'').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase()||'??'; }
function capFirst(s){ return String(s||'').trim().split(/\s+/).map(w=>w?w[0].toUpperCase()+w.slice(1).toLowerCase():'').join(' '); }
function getRoleClass(role){ const r=String(role||'').toLowerCase(); if(r.includes('admin'))return 'role-admin'; if(r.includes('backoffice')||r.includes('back'))return 'role-backoffice'; if(r.includes('supervisor'))return 'role-supervisor'; if(r.includes('agente')||r.includes('vendedor')||r.includes('agent'))return 'role-agente'; if(r.includes('lineas'))return 'role-lineas'; return 'role-other'; }
function getRoleLabel(role){ const r=String(role||'').trim(); const map={'Administrador':'Administrador','administrador':'Administrador','admin':'Admin','Backoffice':'Backoffice','backoffice':'Backoffice','Rol_icon':'Rol Icon','rol_icon':'Rol Icon','ROL_ICON':'Rol Icon','Rol-icon':'Rol Icon','Supervisor':'Supervisor','supervisor':'Supervisor','Agente':'Agente','agente':'Agente','vendedor':'Agente','Supervisor Team Lineas':'Sup. Líneas','Lineas-Agentes':'Líneas Agente'}; return map[r]||r||'—'; }
function getPermLabel(key){ const p=ALL_PERMS.find(x=>x.key===key); return p?p.label:key; }
function openModal(id){ document.getElementById(id).classList.add('open'); }
function closeModal(id){ document.getElementById(id).classList.remove('open'); }
function roleAvatarBg(role){ const r=String(role||'').toLowerCase(); if(r.includes('admin'))return 'rgba(245,158,11,.15)'; if(r.includes('back'))return 'rgba(124,58,237,.12)'; if(r.includes('supervisor'))return 'rgba(79,70,229,.12)'; if(r.includes('lineas'))return 'rgba(8,145,178,.12)'; return '#e5e7eb'; }
function timeAgo(d){ if(!d)return '—'; const parsed=new Date(String(d).replace(' ','T')); const diff=Date.now()-parsed.getTime(); if(isNaN(diff)||diff<0)return '—'; const mins=Math.floor(diff/60000); if(mins<60)return mins<=1?'Hace 1 min':`Hace ${mins} min`; const hrs=Math.floor(mins/60); if(hrs<24)return hrs===1?'Hace 1 hora':`Hace ${hrs} horas`; const days=Math.floor(hrs/24); if(days<30)return days===1?'Hace 1 día':`Hace ${days} días`; const months=Math.floor(days/30); if(months<12)return months===1?'Hace 1 mes':`Hace ${months} meses`; return Math.floor(months/12)===1?'Hace 1 año':`Hace ${Math.floor(months/12)} años`; }
document.querySelectorAll('.modal-overlay').forEach(ov=>{ ov.addEventListener('click',e=>{ if(e.target===ov)ov.classList.remove('open'); }); });

/* ── View toggle ── */
function switchView(v){
  _currentView=v;
  document.getElementById('view-teams').style.display=v==='teams'?'block':'none';
  document.getElementById('view-list').style.display=v==='list'?'block':'none';
  document.getElementById('tab-equipos').classList.toggle('active',v==='teams');
  document.getElementById('tab-personas').classList.toggle('active',v==='list');
  if(v==='list'&&_users.length) renderTable(_users);
}

/* ── Secciones: Personas · Equipos · Accesos · Ajustes de ventas (servicios, catálogos, fines de semana) ── */
const _AJUSTES=['servicios','catalogos','finesemana'];
var _ultimoAjuste='servicios';
function switchSection(s){
  ['usuarios','servicios','catalogos','finesemana','permisos','matriz','registro','rendimiento'].forEach(function(name){
    var sec=document.getElementById('section-'+name);
    var tab=document.getElementById('tab-'+name);
    if(sec) sec.style.display = (name===s)?'block':'none';
    if(tab) tab.classList.toggle('active', name===s);
  });
  var enAjustes=_AJUSTES.indexOf(s)>=0;
  if(enAjustes) _ultimoAjuste=s;
  document.getElementById('ajustes-subtabs').style.display = enAjustes?'block':'none';
  document.getElementById('tab-ajustes').classList.toggle('active', enAjustes);
  if(s!=='usuarios'){ document.getElementById('tab-personas').classList.remove('active'); document.getElementById('tab-equipos').classList.remove('active'); }
  if(s==='servicios'){ resetProdForm(); loadProductos(); }
  else if(s==='catalogos'){ resetCatForm(); loadCatalogos(); }
  else if(s==='finesemana'){ loadRotation(); }
  else if(s==='permisos'){ resetPermDefForm(); loadPermissionDefs(); renderPermSuggestions(); loadAccesos(); }
  else if(s==='matriz'){ pmPermisos(); pmMatriz(); renderAcRoles(); }
  else if(s==='registro'){ rgCargar(); }
  else if(s==='rendimiento'){ rdCargar(); }
}

function irUsuarios(v){ switchSection('usuarios'); switchView(v); }

/* ── Filter teams view ── */
function filterTeamsView(q){
  filterNavTeams(q);
  q=(q||'').toLowerCase().trim();
  document.querySelectorAll('.tcard[data-team-search]').forEach(function(card){
    var s=card.getAttribute('data-team-search')||'';
    card.style.display=(!q||s.includes(q))?'':'none';
  });
}

/* ── Load users ── */
async function loadUsers(){
  const res=await AUTH.sf('/api/users/admin-list');
  if(!res||!res.ok){
    var navList=document.getElementById('md-nav-list');
    if(navList) navList.innerHTML='<div style="padding:28px 12px;text-align:center;color:var(--ink4);font-size:.72rem"><i class="fas fa-exclamation-triangle" style="font-size:1.5rem;display:block;margin-bottom:10px;opacity:.5;color:#ef4444"></i>Error al cargar equipos<br><span style="font-size:.65rem">Verifica tu sesión y recarga</span></div>';
    document.getElementById('teams-container').innerHTML='<div class="empty"><div class="empty-icon">⚠️</div><span>Error al cargar usuarios</span></div>';
    return;
  }
  const data=await res.json();
  _users=Array.isArray(data)?data:(data.users||data.data||[]);
  // Empleados dados de alta desde Horarios (acceso_crm = 0): su username es un relleno
  // técnico ("sin-usuario-…"); en toda la pantalla se muestra su nombre.
  _users.forEach(function(u){ if(Number(u.acceso_crm)===0){ u.sinUsuario=true; u.username=u.name||u.username; } });
  renderTeams();
  if(_currentView==='list') renderTable(_users);
  if(_psSel) psPanel();
}

// Teams que NO deben mostrarse como tarjeta (eliminados del UI)
const _HIDDEN_TEAMS = ['backoffice'];

/* ── Render Teams ── */
function renderTeams(){
  _teamMap={};
  var unassigned=[];
  _users.forEach(function(u){
    var roleLc=String(u.role||'').toLowerCase();
    var team=String(u.team||u.equipo||'').trim();
    if(!team){ unassigned.push(u); return; }
    if(_HIDDEN_TEAMS.includes(team.toLowerCase())){ unassigned.push(u); return; }
    if(!_teamMap[team]) _teamMap[team]={ supervisor:null, agents:[] };
    if(roleLc.includes('supervisor')) _teamMap[team].supervisor=u;
    else _teamMap[team].agents.push(u);
  });

  _customTeams.forEach(function(t){ if(!_teamMap[t]) _teamMap[t]={ supervisor:null, agents:[] }; });

  renderUnassigned(unassigned); // actualiza _unassignedAll y up-count

  /* Actualiza teams-container oculto (drag-drop compat) */
  _updateHiddenTeamsContainer();

  /* Render según modo actual */
  if(_navMode==='assign'){
    _renderUnassignedInNav();
    _showAllTeamsDetail();
    return;
  }

  /* ── Modo normal: lista de equipos ── */
  var teamNames=Object.keys(_teamMap).sort();
  var navList=document.getElementById('md-nav-list');

  if(!teamNames.length){
    if(navList) navList.innerHTML='<div style="padding:28px 12px;text-align:center;color:var(--ink4);font-size:.72rem"><i class="fas fa-layer-group" style="font-size:1.5rem;display:block;margin-bottom:10px;opacity:.3"></i>Sin equipos configurados<br><span style="font-size:.65rem">Crea uno con &quot;+ Nuevo equipo&quot;</span></div>';
    return;
  }

  var navHtml=teamNames.map(function(teamName){
    var td=_teamMap[teamName];
    var tCol=teamColor(teamName);
    var agentCount=td.agents.length;
    var isActive=(teamName===_activeTeam);
    return '<div class="md-nav-item'+(isActive?' active':'')+'" data-team="'+teamName.replace(/"/g,'&quot;')+'" '+_acc('click','showTeamDetail',[teamName])+'>'
      +'<div class="md-nav-icon" style="background:'+tCol+'"><i class="fas fa-users"></i></div>'
      +'<div class="md-nav-info">'
        +'<div class="md-nav-name">'+_escP(teamName)+'</div>'
        +'<div class="md-nav-count">'+agentCount+' agente'+(agentCount!==1?'s':'')+(td.supervisor?' · sup':'')+'</div>'
      +'</div>'
      +'<span class="md-status-badge md-status-activo">Activo</span>'
    +'</div>';
  }).join('');
  if(navList) navList.innerHTML=navHtml;

  /* Si hay equipo previamente activo, refrescarlo con animación.
     Si no (primera carga), seleccionar automáticamente el primer equipo sin animación. */
  if(_activeTeam && _teamMap[_activeTeam]){
    showTeamDetail(_activeTeam);
  } else {
    var firstTeam=teamNames[0];
    if(firstTeam){
      _activeTeam=firstTeam;
      /* Marcar activo en el nav */
      var firstEl=navList&&navList.querySelector('[data-team="'+firstTeam.replace(/"/g,'&quot;')+'"]');
      if(firstEl) firstEl.classList.add('active');
      /* Renderizar detalle directo (sin transición de salida — aún está el empty-state) */
      _renderDetailRaw(firstTeam);
    }
  }
}

/* ── Actualizar teams-container oculto ── */
function _updateHiddenTeamsContainer(){
  var teamNames=Object.keys(_teamMap).sort();
  var html='<div class="teams-grid">';
  teamNames.forEach(function(teamName){
    var td=_teamMap[teamName];
    html+=buildTeamCard(teamName, td.supervisor, td.agents);
  });
  html+='</div>';
  var cont=document.getElementById('teams-container');
  if(cont) cont.innerHTML=html;
}

/* ── Render Unassigned panel ── */
var _unassignedAll = []; // copia completa para el buscador

function renderUnassigned(unassigned){
  var countEl=document.getElementById('up-count');
  var listEl=document.getElementById('up-list');
  var searchIn=document.getElementById('up-search-input');
  if(!countEl||!listEl) return;

  _unassignedAll = unassigned;
  countEl.textContent=unassigned.length;
  // Limpiar buscador al recargar
  if(searchIn) searchIn.value='';

  _renderUnassignedItems(unassigned);
}

function _renderUnassignedItems(list){
  var listEl=document.getElementById('up-list');
  if(!listEl) return;
  if(!list.length){
    listEl.innerHTML='<div class="up-empty"><i class="fas fa-check-circle"></i>Todos asignados</div>';
    return;
  }
  listEl.innerHTML=list.map(function(u){
    var uid=u.id||u._id;
    var name=u.username||u.name||'—';
    var uCol=userColor(name);
    return `<div class="up-item" draggable="true"
      ${_acc('dragstart','_dragStart',[_accEV,String(uid)])}
      ${_acc('dragend','_dragEnd',[_accEV])}>
      <div class="agent-av" style="background:${uCol};width:28px;height:28px;font-size:.6rem;flex-shrink:0">${initials(name)}</div>
      <div class="up-item-info">
        <div class="up-item-name" title="${_escP(capFirst(name))}">${_escP(capFirst(name))}</div>
        <div class="up-item-role">${getRoleLabel(u.role)}</div>
      </div>
      <button class="up-item-btn" ${_acc('click','openRoleModal',[String(uid)])}><i class="fas fa-user-tag"></i></button>
    </div>`;
  }).join('');
}

function filterUnassigned(q){
  if(!q.trim()){
    _renderUnassignedItems(_unassignedAll);
    return;
  }
  var ql=q.toLowerCase().trim();
  var filtered=_unassignedAll.filter(function(u){
    var name=(u.username||u.name||'').toLowerCase();
    var role=(u.role||'').toLowerCase();
    return name.includes(ql)||role.includes(ql);
  });
  _renderUnassignedItems(filtered);
}

/* ── Backup helpers (localStorage, no toca la BD) ── */
function _backupKey(teamName){ return 'team_backup__'+teamName; }
function getTeamBackup(teamName){ return localStorage.getItem(_backupKey(teamName))||''; }
function setTeamBackup(teamName, name){ if(name) localStorage.setItem(_backupKey(teamName),name); else localStorage.removeItem(_backupKey(teamName)); }

var _backupTeamTarget='';
function openBackupModal(teamName, agents){
  _backupTeamTarget=teamName;
  var sel=document.getElementById('backup-agent-select');
  var cur=getTeamBackup(teamName);
  sel.innerHTML='<option value="">— Sin backup —</option>';
  agents.forEach(function(a){
    var n=a.username||a.name||'';
    var opt=document.createElement('option');
    opt.value=n; opt.textContent=capFirst(n);
    if(n===cur) opt.selected=true;
    sel.appendChild(opt);
  });
  document.getElementById('modal-backup').style.display='flex';
}
function closeBackupModal(){ document.getElementById('modal-backup').style.display='none'; }
function saveBackup(){
  var val=document.getElementById('backup-agent-select').value;
  setTeamBackup(_backupTeamTarget, val);
  closeBackupModal();
  loadUsers();
}

/* ── Build team card ── */
function buildTeamCard(teamName, supervisor, agents){
  const tid='tc_'+teamName.replace(/[^a-zA-Z0-9]/g,'_');
  const tCol=teamColor(teamName);
  const supId=supervisor?(supervisor.id||supervisor._id):'';
  const supName=supervisor?(supervisor.username||supervisor.name||'—'):'';
  const agentCount=agents.length;
  const backupName=getTeamBackup(teamName);

  const supHtml=supervisor
    ?`<div class="sup-row">
        <span class="sup-text">Supervisor: <strong>${_escP(capFirst(supName))}</strong></span>
        <button class="sup-link" ${_acc('click','openRoleModal',[String(supId)])}><i class="fas fa-user-circle"></i> Ver perfil</button>
      </div>`
    :`<div class="sup-row">
        <span class="sup-text no-sup">Sin supervisor asignado</span>
        <button class="sup-link" ${_acc('click','openAddSupervisorModal',[teamName])}><i class="fas fa-user-plus"></i> Asignar supervisor</button>
      </div>`;

  const agentsLista=agents.map(function(a){ return {name:a.username||a.name||''}; });
  const backupHtml=backupName
    ?`<div class="backup-row">
        <span class="sup-text">🔁 Backup: <strong>${_escP(capFirst(backupName))}</strong></span>
        <button class="sup-link" style="color:#b45309" ${_acc('click','openBackupModal',[teamName,agentsLista])}><i class="fas fa-exchange-alt"></i> Cambiar</button>
      </div>`
    :`<div class="backup-row">
        <span class="sup-text" style="color:#b45309;opacity:.75">Sin backup asignado</span>
        <button class="sup-link" style="color:#b45309" ${_acc('click','openBackupModal',[teamName,agentsLista])}><i class="fas fa-user-plus"></i> Asignar backup</button>
      </div>`;

  function agentRow(a){
    const aId=a.id||a._id;
    const aName=a.username||a.name||'—';
    const aCol=userColor(aName);
    return `<div class="agent-row" draggable="true"
      ${_acc('dragstart','_dragStart',[_accEV,String(aId)])}
      ${_acc('dragend','_dragEnd',[_accEV])}>
      <div class="agent-av" style="background:${aCol}">${initials(aName)}</div>
      <span class="agent-name-lbl" title="${_escP(capFirst(aName))}">${_escP(capFirst(aName))}</span>
      <div class="agent-acts">
        <button class="mbtn mbtn-reset" ${_acc('click','openPwdModal',[String(aId)])}><i class="fas fa-redo-alt"></i> Reset</button>
        <button class="mbtn mbtn-quit" ${_acc('click','removeFromTeam',[String(aId)])}><i class="fas fa-times"></i> Quitar</button>
      </div>
    </div>`;
  }

  let agentsHtml='';
  if(!agents.length){
    agentsHtml='<div class="no-agents"><i class="fas fa-user-slash"></i>Sin agentes asignados</div>';
  } else {
    agentsHtml=agents.map(agentRow).join('');
  }

  // Build search index string for filtering
  const searchStr=(teamName+' '+(supervisor?supName:'')+' '+agents.map(a=>a.username||a.name||'').join(' ')).toLowerCase();

  return `<div class="tcard" data-team-search="${searchStr}"
    ${_acc('dragover','_dragOver',[_accEV,_accEL])}
    ${_acc('dragleave','_dragLeave',[_accEV,_accEL])}
    ${_acc('drop','_dragDrop',[_accEV,_accEL,teamName])}>
    <div class="tcard-head">
      <div class="tcard-icon" style="background:${tCol}"><i class="fas fa-users"></i></div>
      <div class="tcard-info">
        <div class="tcard-name">${_escP(teamName)}</div>
        <div class="tcard-count">${agentCount} agente${agentCount!==1?'s':''}</div>
      </div>
      <div style="position:relative;flex-shrink:0">
        <button class="tcard-menu-btn" title="Opciones" ${_acc('click','_openTeamMenu',[_accEV,tid])}>
          <i class="fas fa-ellipsis-v"></i>
        </button>
        <div class="team-dropdown" id="menu_${tid}">
          <button class="team-dropdown-item" ${_acc('click','_menuRenombrarTeam',[teamName])}><i class="fas fa-pencil-alt" style="width:14px"></i> Renombrar equipo</button>
          <div class="team-dropdown-sep"></div>
          <button class="team-dropdown-item danger" ${_acc('click','_menuEliminarTeam',[teamName])}><i class="fas fa-trash" style="width:14px"></i> Eliminar equipo</button>
        </div>
      </div>
    </div>
    ${supHtml}
    ${backupHtml}
    <div class="agents-header">Agentes asignados (${agentCount})</div>
    <div class="agents-list-wrap">
      <div class="agents-list">${agentsHtml}</div>
    </div>
    <div class="drop-hint"><i class="fas fa-arrows-alt"></i> Suelta aquí para mover al equipo</div>
  </div>`;
}

function toggleMore(tid, hiddenCount){
  var el=document.getElementById(tid+'_hidden');
  var btn=document.getElementById(tid+'_seebtn');
  if(!el)return;
  var open=el.style.display!=='none';
  el.style.display=open?'none':'block';
  if(btn) btn.innerHTML=open
    ?'Ver '+hiddenCount+' más <i class="fas fa-chevron-down"></i>'
    :'Ver menos <i class="fas fa-chevron-up"></i>';
}

/* ══════════════════════════════════════════
   MASTER-DETAIL: FUNCIONES JAVASCRIPT
══════════════════════════════════════════ */

/* ── Filtrar nav de equipos ── */
function filterNavTeams(q){
  q=(q||'').toLowerCase().trim();
  document.querySelectorAll('#md-nav-list .md-nav-item').forEach(function(item){
    var name=(item.dataset.team||'').toLowerCase();
    item.style.display=(!q||name.includes(q))?'':'none';
  });
}

/* ══════════════════════════════════════════
   TOGGLE NAV: EQUIPOS ↔ SIN EQUIPO
══════════════════════════════════════════ */

/**
 * Orquesta la transición animada entre vistas.
 * goingForward=true → ítems entran desde la derecha (→ assign)
 * goingForward=false → ítems entran desde la izquierda (← teams)
 */
function _withTransition(fn, goingForward){
  var navList=document.getElementById('md-nav-list');
  var detail =document.getElementById('md-detail');
  var FORWARD=goingForward!==false;

  /* ── FASE 1: salida ──
     Stagger acotado a 10 ítems máx para que nunca se sienta congelado.
     Duración total capeada a 320ms. */
  var items=Array.from(navList.querySelectorAll('.md-nav-item, .md-anim-nav'));
  items.forEach(function(el,i){
    var delay=Math.min(i,9)*20;          /* máx 180ms de delay en ítem 9 */
    el.style.animation='navItemOut 140ms cubic-bezier(.4,0,.6,1) '+delay+'ms forwards';
  });

  /* Detail: blur+scale out directo en style (sin clases, sin conflictos) */
  detail.style.pointerEvents='none';
  detail.style.animation='detailFadeOut 190ms cubic-bezier(.4,0,.6,1) forwards';

  var exitDuration=Math.min(items.length*20+100, 320); /* cap duro: 320ms */

  setTimeout(function(){
    /* ── FASE 2: cambio de contenido ── */
    fn();

    /* ── FASE 3: entrada ── */
    /* Detail panel: reset y fade-in */
    detail.style.pointerEvents='';
    detail.style.animation='none';
    void detail.offsetWidth; /* reflow forzado */
    detail.style.animation='detailFadeIn 260ms cubic-bezier(.0,0,.2,1) forwards';
    setTimeout(function(){ detail.style.animation=''; }, 270);

    /* Nav items nuevos: entran desde el lado opuesto, stagger suave */
    var enterAnim=FORWARD?'navItemIn':'navItemInBack';
    var newItems=Array.from(navList.querySelectorAll('.md-nav-item, .md-anim-nav'));
    newItems.forEach(function(el,i){
      /* Solo sobreescribir si el elemento no trae ya su propia animación de entrada
         (p.ej. _renderUnassignedInNav ya la pone en el inline style). */
      var currentAnim=el.style.animation||'';
      if(!currentAnim || currentAnim.indexOf('navItem')===0 || currentAnim==='none'){
        el.style.opacity='0';
        el.style.animation=enterAnim+' 220ms cubic-bezier(.0,0,.2,1) '+(Math.min(i,11)*28)+'ms forwards';
      }
    });
  }, exitDuration);
}

function toggleNavView(){
  _navMode=(_navMode==='teams')?'assign':'teams';
  var btn    =document.getElementById('md-toggle-btn');
  var titleEl=document.getElementById('md-nav-title-text');
  var goFwd  =(_navMode==='assign');

  /* Actualizar botón e icono inmediatamente (antes de la transición) */
  if(goFwd){
    if(btn){ btn.classList.add('active'); btn.title='Volver a lista de equipos'; btn.querySelector('i').className='fas fa-layer-group'; }
    if(titleEl) titleEl.textContent='Sin Equipo';
  } else {
    if(btn){ btn.classList.remove('active'); btn.title='Ver usuarios sin equipo'; btn.querySelector('i').className='fas fa-exchange-alt'; }
    if(titleEl) titleEl.textContent='Equipos';
  }

  _withTransition(function(){
    if(goFwd){
      _renderUnassignedInNav();
      _showAllTeamsDetail();
    } else {
      /* Reconstruir lista de equipos en el nav */
      _renderTeamsNav(false); /* false = sin animar (ya lo hace _withTransition) */
      /* Restaurar panel derecho */
      if(_activeTeam && _teamMap[_activeTeam]){
        _renderDetailRaw(_activeTeam);
      } else {
        document.getElementById('md-detail').innerHTML=''
          +'<div class="md-empty-state">'
            +'<div class="md-empty-icon"><i class="fas fa-layer-group"></i></div>'
            +'<p class="md-empty-title">Selecciona un equipo</p>'
            +'<p class="md-empty-sub">Haz clic en cualquier equipo de la lista para ver su detalle</p>'
          +'</div>';
      }
    }
  }, goFwd);
}

/* Construye y pone los ítems de equipo en el nav sin animación interna */
function _renderTeamsNav(animated){
  var teamNames=Object.keys(_teamMap).sort();
  var navList=document.getElementById('md-nav-list');
  if(!teamNames.length){
    if(navList) navList.innerHTML='<div style="padding:24px 12px;text-align:center;color:var(--ink4);font-size:.72rem">Sin equipos</div>';
    return;
  }
  var navHtml=teamNames.map(function(teamName,i){
    var td=_teamMap[teamName];
    var tCol=teamColor(teamName);
    var agentCount=td.agents.length;
    var isActive=(teamName===_activeTeam);
    var animStyle=animated?'style="opacity:0;animation:navItemIn 220ms cubic-bezier(.0,0,.2,1) '+(i*30)+'ms forwards"':'';
    return '<div class="md-nav-item'+(isActive?' active':'')+'" data-team="'+teamName.replace(/"/g,'&quot;')+'" '+_acc('click','showTeamDetail',[teamName])+' '+animStyle+'>'
      +'<div class="md-nav-icon" style="background:'+tCol+'"><i class="fas fa-users"></i></div>'
      +'<div class="md-nav-info"><div class="md-nav-name">'+_escP(teamName)+'</div>'
      +'<div class="md-nav-count">'+agentCount+' agente'+(agentCount!==1?'s':'')+(td.supervisor?' · sup':'')+'</div></div>'
      +'<span class="md-status-badge md-status-activo">Activo</span>'
    +'</div>';
  }).join('');
  if(navList) navList.innerHTML=navHtml;
}

/* Renderiza el detalle sin animación extra (la animación ya la maneja _withTransition) */
function _renderDetailRaw(teamName){
  /* Reutiliza toda la lógica de showTeamDetail pero sin animar el panel */
  _activeTeam=teamName;
  document.querySelectorAll('#md-nav-list .md-nav-item').forEach(function(item){
    item.classList.toggle('active', item.dataset.team===teamName);
  });
  var td=_teamMap[teamName];
  if(!td) return;
  var agents=td.agents;
  var backupName=getTeamBackup(teamName);
  var tnSafe=teamName.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  var agentsHtml=agents.length
    ? agents.map(function(a){ return buildMdAgentRow(a,teamName); }).join('')
    : '<div class="md-no-agents"><i class="fas fa-user-slash"></i><span>Sin agentes asignados</span></div>';
  document.getElementById('md-detail').innerHTML=''
    +'<div class="md-detail-inner">'
      +'<div class="md-detail-head">'
        +'<div><div class="md-detail-title-label">Equipo activo</div><div class="md-detail-team-name">'+_escP(teamName)+'</div></div>'
        +'<div class="md-detail-options">'
          +'<button class="md-detail-option-btn" '+_acc('click','openTeamPermsModal',[teamName])+'><i class="fas fa-shield-alt"></i> Permisos</button>'
          +'<button class="md-detail-option-btn" '+_acc('click','openRenameTeamModal',[teamName])+'><i class="fas fa-pencil-alt"></i> Renombrar</button>'
          +'<button class="md-detail-option-btn danger" '+_acc('click','deleteTeam',[teamName])+'><i class="fas fa-trash"></i> Eliminar</button>'
        +'</div>'
      +'</div>'
      +buildHeroSide(td.supervisor, backupName, teamName, agents)
      +'<div class="md-agents-head"><div class="md-agents-title"><i class="fas fa-users"></i> Agentes <span class="md-agents-count">'+agents.length+'</span></div>'
      +'<button class="md-add-btn" '+_acc('click','openAddAgentModal',[teamName])+'><i class="fas fa-plus"></i> Agregar agente</button></div>'
      +'<div>'+agentsHtml+'</div>'
      +'<div class="md-add-section"><input type="text" placeholder="Agregar agente rápido..." autocomplete="off" '+_acc('focus','openAddAgentModal',[teamName])+' readonly/>'
      +'<button class="md-add-section-btn" '+_acc('click','openAddAgentModal',[teamName])+'><i class="fas fa-plus"></i> Agregar</button></div>'
    +'</div>';
}

/* ── Renderizar usuarios sin equipo en el nav ── */
function _renderUnassignedInNav(){
  var navList=document.getElementById('md-nav-list');
  if(!navList) return;
  if(!_unassignedAll.length){
    navList.innerHTML=''
      +'<div style="padding:28px 12px;text-align:center;color:var(--ink4);font-size:.72rem">'
        +'<i class="fas fa-check-circle" style="font-size:1.6rem;display:block;margin-bottom:10px;color:var(--green);opacity:.7"></i>'
        +'<strong style="color:var(--ink2)">¡Todo asignado!</strong><br>'
        +'<span style="font-size:.65rem">Todos los usuarios tienen equipo</span>'
      +'</div>';
    return;
  }
  navList.innerHTML=_unassignedAll.map(function(u,i){
    var uid=u.id||u._id;
    var name=u.username||u.name||'—';
    var uCol=userColor(name);
    var delay=i*30;
    return ''
      +'<div class="md-nav-item" draggable="true"'
        +' '+_acc('dragstart','_dragStart',[_accEV,String(uid)])+''
        +' '+_acc('dragend','_dragEnd',[_accEV])+''
        +' style="opacity:0;cursor:grab;border:1px solid transparent;animation:navItemIn 230ms cubic-bezier(.0,0,.2,1) '+delay+'ms forwards">'
        +'<div class="md-agent-av" style="background:'+uCol+';width:32px;height:32px;font-size:.6rem;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-weight:800;color:#fff">'+initials(name)+'</div>'
        +'<div class="md-nav-info">'
          +'<div class="md-nav-name">'+_escP(capFirst(name))+'</div>'
          +'<div class="md-nav-count">'+getRoleLabel(u.role)+'</div>'
        +'</div>'
        +'<button class="md-icon-btn" style="width:24px;height:24px;font-size:.6rem" '+_acc('click','openRoleModal',[String(uid)],{stop:true})+' title="Editar perfil"><i class="fas fa-user-tag"></i></button>'
      +'</div>';
  }).join('');
}

/* ── Mostrar todos los equipos en el panel derecho (modo asignación) ── */
function _showAllTeamsDetail(){
  var teamNames=Object.keys(_teamMap).sort();
  var detail=document.getElementById('md-detail');
  if(!teamNames.length){
    detail.innerHTML='<div class="md-empty-state"><div class="md-empty-icon"><i class="fas fa-layer-group"></i></div><p class="md-empty-title">Sin equipos</p><p class="md-empty-sub">Crea un equipo con el botón "+" del panel izquierdo</p></div>';
    return;
  }
  var cardsHtml=teamNames.map(function(teamName,i){
    return buildAssignCard(teamName, _teamMap[teamName].supervisor, _teamMap[teamName].agents, i);
  }).join('');

  detail.innerHTML=''
    +'<div style="padding:20px 24px 60px">'
      +'<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;gap:12px">'
        +'<div>'
          +'<div style="font-size:.6rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--ink3);margin-bottom:3px">Vista de asignación</div>'
          +'<div style="font-size:1.05rem;font-weight:800;color:var(--ink)">Arrastra usuarios del panel izquierdo a un equipo</div>'
        +'</div>'
        +'<button class="btn btn-ghost btn-sm" '+_acc('click','openCreateTeamModal')+'><i class="fas fa-plus"></i> Nuevo equipo</button>'
      +'</div>'
      +'<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">'
        +cardsHtml
      +'</div>'
    +'</div>';
}

/* ── Card simplificada para modo asignación (sin kebab menu para evitar conflictos de ID) ── */
function buildAssignCard(teamName, supervisor, agents, animIndex){
  var tCol=teamColor(teamName);
  var tnSafe=teamName.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  var supName=supervisor?capFirst(supervisor.username||supervisor.name||'—'):null;
  /* Animación escalonada: cada card entra 55ms después de la anterior */
  var cardAnim=(typeof animIndex==='number')
    ? 'opacity:0;animation:cardFadeIn 320ms cubic-bezier(.0,0,.2,1) '+(animIndex*55)+'ms forwards;'
    : '';

  var agentsHtml=agents.length
    ? agents.map(function(a){
        var aId=a.id||a._id;
        var aName=a.username||a.name||'—';
        var aCol=userColor(aName);
        return ''
          +'<div class="agent-row" draggable="true"'
            +' '+_acc('dragstart','_dragStart',[_accEV,String(aId)])+''
            +' '+_acc('dragend','_dragEnd',[_accEV])+'>'
            +'<div class="agent-av" style="background:'+aCol+';width:26px;height:26px;font-size:.55rem">'+initials(aName)+'</div>'
            +'<span class="agent-name-lbl" style="font-size:.74rem" title="'+_escP(capFirst(aName))+'">'+_escP(capFirst(aName))+'</span>'
            +'<button class="mbtn mbtn-quit" '+_acc('click','removeFromTeam',[String(aId)])+' title="Quitar del equipo"><i class="fas fa-times"></i></button>'
          +'</div>';
      }).join('')
    : '<div class="no-agents"><i class="fas fa-user-plus"></i>Suelta aquí</div>';

  return ''
    +'<div class="tcard" style="'+cardAnim+'"'
      +' '+_acc('dragover','_dragOver',[_accEV,_accEL])+''
      +' '+_acc('dragleave','_dragLeave',[_accEV,_accEL])+''
      +' '+_acc('drop','_dragDrop',[_accEV,_accEL,teamName])+'>'
      +'<div class="tcard-head">'
        +'<div class="tcard-icon" style="background:'+tCol+'"><i class="fas fa-users"></i></div>'
        +'<div class="tcard-info">'
          +'<div class="tcard-name">'+_escP(teamName)+'</div>'
          +'<div class="tcard-count">'+(supName?'Sup: '+supName+' · ':'')+agents.length+' agente'+(agents.length!==1?'s':'')+'</div>'
        +'</div>'
        +'<button class="tcard-menu-btn" title="Agregar agente" '+_acc('click','openAddAgentModal',[teamName])+' style="color:var(--blue)">'
          +'<i class="fas fa-user-plus"></i>'
        +'</button>'
      +'</div>'
      +'<div class="agents-list-wrap"><div class="agents-list">'+agentsHtml+'</div></div>'
      +'<div class="drop-hint"><i class="fas fa-arrows-alt"></i> Suelta aquí para mover</div>'
    +'</div>';
}

/* ── Mostrar detalle de equipo (con animación suave) ── */
function showTeamDetail(teamName){
  _activeTeam=teamName;

  /* Marcar activo en el nav de inmediato */
  document.querySelectorAll('#md-nav-list .md-nav-item').forEach(function(item){
    item.classList.toggle('active', item.dataset.team===teamName);
  });

  var td=_teamMap[teamName];
  if(!td) return;

  var detail=document.getElementById('md-detail');

  /* ── Fase 1: salida del panel ── */
  detail.classList.remove('md-panel-enter');
  void detail.offsetWidth;
  detail.classList.add('md-panel-exit');

  setTimeout(function(){
    /* ── Fase 2: inyectar nuevo contenido ── */
    var agents=td.agents;
    var backupName=getTeamBackup(teamName);
    var tnSafe=teamName.replace(/\\/g,'\\\\').replace(/'/g,"\\'");

    var agentsHtml=agents.length
      ? agents.map(function(a){ return buildMdAgentRow(a,teamName); }).join('')
      : '<div class="md-no-agents"><i class="fas fa-user-slash"></i><span>Sin agentes asignados</span></div>';

    detail.innerHTML=''
      +'<div class="md-detail-inner">'
        +'<div class="md-detail-head">'
          +'<div>'
            +'<div class="md-detail-title-label">Equipo activo</div>'
            +'<div class="md-detail-team-name">'+_escP(teamName)+'</div>'
          +'</div>'
          +'<div class="md-detail-options">'
            +'<button class="md-detail-option-btn" '+_acc('click','openTeamPermsModal',[teamName])+'><i class="fas fa-shield-alt"></i> Permisos</button>'
            +'<button class="md-detail-option-btn" '+_acc('click','openRenameTeamModal',[teamName])+'><i class="fas fa-pencil-alt"></i> Renombrar</button>'
            +'<button class="md-detail-option-btn danger" '+_acc('click','deleteTeam',[teamName])+'><i class="fas fa-trash"></i> Eliminar</button>'
          +'</div>'
        +'</div>'
        +buildHeroSide(td.supervisor, backupName, teamName, agents)
        +'<div class="md-agents-head">'
          +'<div class="md-agents-title"><i class="fas fa-users"></i> Agentes <span class="md-agents-count">'+agents.length+'</span></div>'
          +'<button class="md-add-btn" '+_acc('click','openAddAgentModal',[teamName])+'><i class="fas fa-plus"></i> Agregar agente</button>'
        +'</div>'
        +'<div>'+agentsHtml+'</div>'
        +'<div class="md-add-section">'
          +'<input type="text" placeholder="Agregar agente rápido..." autocomplete="off" '+_acc('focus','openAddAgentModal',[teamName])+' readonly/>'
          +'<button class="md-add-section-btn" '+_acc('click','openAddAgentModal',[teamName])+'><i class="fas fa-plus"></i> Agregar</button>'
        +'</div>'
      +'</div>';

    /* ── Fase 3: entrada del panel ── */
    detail.classList.remove('md-panel-exit');
    void detail.offsetWidth;
    detail.classList.add('md-panel-enter');
    setTimeout(function(){ detail.classList.remove('md-panel-enter'); }, 280);

  }, 200);
}

/* ── Hero card: Supervisor + Backup ── */
function buildHeroSide(supervisor, backupName, teamName, agents){
  var tnSafe=teamName.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  var tnAttr=teamName.replace(/"/g,'&quot;');
  var agentsLista=agents.map(function(a){ return {name:a.username||a.name||''}; });

  /* Supervisor */
  var supSide;
  if(supervisor){
    var supId=supervisor.id||supervisor._id;
    var supName=supervisor.username||supervisor.name||'—';
    supSide=''
      +'<div class="md-hero-side">'
        +'<div class="md-hero-avatar">'
          +(supervisor.avatar_url?'<img src="'+supervisor.avatar_url+'" alt=""/>':initials(supName))
          +'<div class="md-hero-badge"><i class="fas fa-star" style="font-size:.4rem"></i></div>'
        +'</div>'
        +'<div class="md-hero-info">'
          +'<div class="md-hero-role">Supervisor</div>'
          +'<div class="md-hero-name">'+_escP(capFirst(supName))+'</div>'
          +'<div class="md-hero-sub">@'+(supervisor.username||'—')+'</div>'
        +'</div>'
        +'<button class="md-btn-reset" '+_acc('click','openRoleModal',[String(supId)])+' style="flex-shrink:0"><i class="fas fa-id-badge"></i> Perfil</button>'
      +'</div>';
  } else {
    supSide=''
      +'<div class="md-hero-side">'
        +'<div class="md-hero-avatar" style="background:var(--bg);border:1.5px dashed var(--border2)">'
          +'<i class="fas fa-user-slash" style="color:var(--ink4);font-size:.85rem"></i>'
        +'</div>'
        +'<div class="md-hero-info">'
          +'<div class="md-hero-role">Supervisor</div>'
          +'<div class="md-hero-name" style="color:#484f58;font-style:italic">Sin asignar</div>'
          +'<div class="md-hero-sub">—</div>'
        +'</div>'
        +'<button class="md-btn-reset" '+_acc('click','openAddSupervisorModal',[teamName])+' style="flex-shrink:0"><i class="fas fa-user-plus"></i> Asignar</button>'
      +'</div>';
  }

  /* Backup */
  var backupSide;
  if(backupName){
    backupSide=''
      +'<div class="md-hero-side">'
        +'<div class="md-hero-avatar md-hero-avatar-backup">'+initials(backupName)+'</div>'
        +'<div class="md-hero-info">'
          +'<div class="md-hero-role">Backup</div>'
          +'<div class="md-hero-name">'+capFirst(backupName)+'</div>'
          +'<div class="md-hero-sub">Cubre al supervisor</div>'
        +'</div>'
        +'<button class="md-btn-reset" '+_acc('click','openBackupModal',[teamName,agentsLista])+' style="flex-shrink:0;background:rgba(124,58,237,.1);color:#a78bfa;border-color:rgba(124,58,237,.22)"><i class="fas fa-exchange-alt"></i> Cambiar</button>'
      +'</div>';
  } else {
    backupSide=''
      +'<div class="md-hero-side">'
        +'<div class="md-hero-avatar md-hero-avatar-backup" style="background:var(--bg);border:1.5px dashed rgba(124,58,237,.3)">'
          +'<i class="fas fa-user-clock" style="color:var(--ink4);font-size:.85rem"></i>'
        +'</div>'
        +'<div class="md-hero-info">'
          +'<div class="md-hero-role">Backup</div>'
          +'<div class="md-hero-name" style="color:#484f58;font-style:italic">Sin backup</div>'
          +'<div class="md-hero-sub">—</div>'
        +'</div>'
        +'<button class="md-btn-reset" '+_acc('click','openBackupModal',[teamName,agentsLista])+' style="flex-shrink:0;background:rgba(124,58,237,.1);color:#a78bfa;border-color:rgba(124,58,237,.22)"><i class="fas fa-user-plus"></i> Asignar</button>'
      +'</div>';
  }

  return ''
    +'<div class="md-hero">'
      +supSide
      +'<div class="md-hero-sep"><div class="md-hero-arrow"><i class="fas fa-arrows-alt-h"></i></div></div>'
      +backupSide
    +'</div>';
}

/* ── Fila de agente (panel oscuro) ── */
function buildMdAgentRow(a, teamName){
  var aId=a.id||a._id;
  var aName=a.username||a.name||'—';
  var aCol=userColor(aName);
  var tnSafe=teamName.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  return ''
    +'<div class="md-agent-row">'
      +'<div class="md-agent-av" style="background:'+aCol+'">'
        +(a.avatar_url?'<img src="'+a.avatar_url+'" alt=""/>':initials(aName))
      +'</div>'
      +'<div class="md-agent-info">'
        +'<div class="md-agent-name">'+_escP(capFirst(aName))+'</div>'
        +'<div class="md-agent-role">'+getRoleLabel(a.role)+' · '+(a.sinUsuario?'Sin acceso al CRM':'@'+(a.username||'—'))+'</div>'
      +'</div>'
      +(a.sinUsuario
        ? '<span class="md-agent-status" style="background:#fef3c7;color:#92400e">Sin usuario</span>'
        : '<span class="md-agent-status activo">Activo</span>')
      +'<div class="md-agent-acts">'
        +'<button class="md-btn-reset" '+_acc('click','openRoleModal',[String(aId)])+'><i class="fas fa-id-badge"></i> Perfil</button>'
        +(a.sinUsuario
          ? '<button class="md-btn-reset" style="color:#059669" '+_acc('click','openActivarModal',[String(aId)])+'><i class="fas fa-user-check"></i> Activar acceso</button>'
          : '<button class="md-btn-reset" '+_acc('click','openPwdModal',[String(aId)])+'><i class="fas fa-redo-alt"></i> Reset</button>')
        +'<button class="md-btn-quit" '+_acc('click','removeFromTeam',[String(aId)])+'><i class="fas fa-times"></i> Quitar</button>'
      +'</div>'
      +'<div class="md-tooltip">'
        +'<div class="md-tooltip-row"><span class="md-tooltip-label">Nombre:</span><span>'+_escP(capFirst(aName))+'</span></div>'
        +'<div class="md-tooltip-row"><span class="md-tooltip-label">Usuario:</span><span>@'+(a.username||'—')+'</span></div>'
        +'<div class="md-tooltip-row"><span class="md-tooltip-label">Rol:</span><span>'+getRoleLabel(a.role)+'</span></div>'
        +'<div class="md-tooltip-row"><span class="md-tooltip-label">Equipo:</span><span>'+(a.team||teamName||'—')+'</span></div>'
      +'</div>'
    +'</div>';
}

/* ── Assign supervisor to team ── */
var _assigningSupTeam='';
function openAddSupervisorModal(teamName){
  _assigningSupTeam=teamName;
  document.getElementById('as-team-display').innerHTML='Asignar supervisor al equipo <strong>'+_escP(teamName)+'</strong>';
  var available=_users.filter(function(u){ return String(u.role||'').toLowerCase().includes('supervisor'); })
    .sort(function(a,b){ return (a.username||a.name||'').localeCompare(b.name||b.username||''); });
  var sel=document.getElementById('as-supervisor');
  sel.innerHTML='<option value="">— Selecciona supervisor —</option>'+available.map(function(u){
    return '<option value="'+(u.id||u._id)+'">'+capFirst(u.username||u.name)+' ('+(u.team||'sin equipo')+')</option>';
  }).join('');
  openModal('modal-add-supervisor');
}
async function saveAddSupervisor(){
  var userId=document.getElementById('as-supervisor').value;
  if(!userId){ toast('Selecciona un supervisor','err'); return; }
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u) return;
  var res=await AUTH.sf('/api/users/'+userId+'/role',{ method:'PUT', body:JSON.stringify({ role:u.role||'Supervisor', team:_assigningSupTeam, supervisor:'' }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(res.ok&&data.success!==false){ toast(capFirst(u.username||u.name)+' asignado como supervisor de '+_assigningSupTeam,'ok'); closeModal('modal-add-supervisor'); loadUsers(); }
  else toast(data.message||'Error al asignar','err');
}

/* ── Remove from team ── */
async function removeFromTeam(userId){
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u) return;
  if(!confirm('¿Quitar a '+capFirst(u.username||u.name)+' de su equipo?')) return;
  var res=await AUTH.sf('/api/users/'+userId+'/role',{ method:'PUT', body:JSON.stringify({ role:u.role||'Agente', team:'', supervisor:'' }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(res.ok&&data.success!==false){ toast('Agente quitado del equipo','ok'); loadUsers(); }
  else toast(data.message||'Error','err');
}

/* ── Add agent to team ── */
function openAddAgentModal(teamName){
  _addAgentTeam=teamName;
  document.getElementById('aa-team-display').innerHTML='Agregar agente al equipo <strong>'+_escP(teamName)+'</strong>';
  var available=_users.filter(function(u){
    var r=String(u.role||'').toLowerCase();
    return (r.includes('agente')||r.includes('agent')||r.includes('vendedor')||r.includes('lineas'))&&String(u.team||'').trim()!==teamName;
  }).sort(function(a,b){ return (a.username||a.name||'').localeCompare(b.name||b.username||''); });
  var sel=document.getElementById('aa-agent');
  sel.innerHTML='<option value="">— Selecciona agente —</option>'+available.map(function(u){
    return '<option value="'+(u.id||u._id)+'">'+capFirst(u.username||u.name)+' ('+getRoleLabel(u.role)+' — '+(u.team||'sin equipo')+')</option>';
  }).join('');
  openModal('modal-add-agent');
}
async function saveAddAgent(){
  var userId=document.getElementById('aa-agent').value;
  if(!userId){ toast('Selecciona un agente','err'); return; }
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u) return;
  var res=await AUTH.sf('/api/users/'+userId+'/role',{ method:'PUT', body:JSON.stringify({ role:u.role||'Agente', team:_addAgentTeam, supervisor:u.supervisor||'' }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(res.ok&&data.success!==false){ toast(capFirst(u.username||u.name)+' agregado a '+_addAgentTeam,'ok'); closeModal('modal-add-agent'); loadUsers(); }
  else toast(data.message||'Error al agregar','err');
}

/* ── Create / Rename team ── */
function _buildSupervisorOptions(selectEl, selectedVal){
  // Filtra usuarios con rol Supervisor de la lista cargada
  var supervisorRoles = ['supervisor','supervisor team lineas'];
  var sups = (_users||[]).filter(function(u){
    return supervisorRoles.includes(String(u.role||'').toLowerCase().trim());
  });
  // Limpia y reconstruye las opciones
  selectEl.innerHTML = '<option value="">— Sin supervisor asignado —</option>';
  sups.forEach(function(u){
    var display = (u.username||'').trim() || (u.name||'').trim();   // nombre visible = username
    var val     = u.username || u.id || u._id;
    var opt = document.createElement('option');
    opt.value = val;
    opt.textContent = display + ' (' + (u.role||'') + ')';
    if(selectedVal && (val===selectedVal || display===selectedVal)) opt.selected=true;
    selectEl.appendChild(opt);
  });
}

function openCreateTeamModal(){
  _renamingTeam='';
  document.getElementById('team-name-modal-title').innerHTML='<i class="fas fa-users" style="color:var(--blue);margin-right:8px"></i>Crear Nuevo Equipo';
  document.getElementById('team-name-input').value='';
  // Mostrar y poblar selector de supervisor
  var supRow = document.getElementById('team-supervisor-row');
  var supSel = document.getElementById('team-supervisor-input');
  supRow.style.display = 'block';
  _buildSupervisorOptions(supSel, '');
  // Mostrar selector de sección y resetear
  document.getElementById('team-section-row').style.display = 'block';
  document.getElementById('team-section-input').value = '';
  openModal('modal-team-name');
}
function openRenameTeamModal(currentName){
  _renamingTeam=currentName;
  document.getElementById('team-name-modal-title').innerHTML='<i class="fas fa-pencil-alt" style="color:var(--amber);margin-right:8px"></i>Renombrar Equipo';
  document.getElementById('team-name-input').value=currentName;
  // Ocultar campos extra al renombrar
  document.getElementById('team-supervisor-row').style.display='none';
  document.getElementById('team-section-row').style.display='none';
  openModal('modal-team-name');
}
async function saveTeamName(){
  var newName=document.getElementById('team-name-input').value.trim().toUpperCase();
  if(!newName){ toast('Escribe un nombre de equipo','err'); return; }
  if(_renamingTeam){
    var usersInTeam=_users.filter(function(u){ return String(u.team||'').trim()===_renamingTeam; });
    var ok=0;
    for(var i=0;i<usersInTeam.length;i++){
      var u=usersInTeam[i];
      var res=await AUTH.sf('/api/users/'+(u.id||u._id)+'/role',{ method:'PUT', body:JSON.stringify({ role:u.role||'Agente', team:newName, supervisor:u.supervisor||'' }) });
      if(res&&res.ok) ok++;
    }
    toast('Equipo renombrado a '+newName+' ('+ok+' usuarios)','ok');
  } else {
    var selSup     = document.getElementById('team-supervisor-input');
    var selSection = document.getElementById('team-section-input');
    var supUsername = selSup     ? selSup.value.trim()     : '';
    var sectionVal  = selSection ? selSection.value.trim() : '';
    // El team real que se guarda en la BD es el valor de la sección (si se eligió),
    // o el nombre escrito en mayúsculas como fallback
    var teamDbVal = sectionVal || newName;
    // Registrar el equipo localmente
    if(!_customTeams.includes(teamDbVal)) _customTeams.push(teamDbVal);
    // Si se eligió supervisor, asignarle este team
    if(supUsername){
      var supUser = (_users||[]).find(function(u){ return (u.username||u.id||u._id)===supUsername; });
      if(supUser){
        var res=await AUTH.sf('/api/users/'+(supUser.id||supUser._id)+'/role',{
          method:'PUT',
          body:JSON.stringify({ role:supUser.role||'Supervisor', team:teamDbVal, supervisor:supUser.supervisor||'' })
        });
        var supDisplay=(supUser.username||supUser.name||supUsername);
        var secLabel = sectionVal ? (' · '+sectionVal) : '';
        if(res&&res.ok) toast('Equipo "'+newName+'"'+secLabel+' creado · Supervisor: '+supDisplay,'ok');
        else toast('Equipo "'+newName+'" creado (error al asignar supervisor)','warn');
      } else {
        toast('Equipo "'+newName+'" creado. Agrega agentes.','ok');
      }
    } else {
      toast('Equipo "'+newName+'" creado. Agrega agentes.','ok');
    }
  }
  closeModal('modal-team-name');
  loadUsers();
}

/* ── Teams & Supervisors (selects) ── */
async function loadTeams(){
  try{
    const [resT, resS]=await Promise.all([
      AUTH.sf('/api/teams'),
      AUTH.sf('/api/teams/supervisors-list').catch(function(){ return null; })
    ]);
    if(resS&&resS.ok){ try{ const d=await resS.json(); _supervisors=Array.isArray(d.supervisors)?d.supervisors:[]; }catch(e){} }

    // Teams vienen exclusivamente de la BD (página de permisos es la fuente de verdad)
    _teams=[];
    if(resT&&resT.ok){
      try{
        const d=await resT.json();
        _teams=Array.isArray(d.teams)?d.teams:[];
      }catch(e){}
    }

    ['c-supervisor','r-supervisor'].forEach(function(id){
      var sel=document.getElementById(id); if(!sel)return;
      sel.innerHTML='<option value="">— Selecciona supervisor —</option>';
      _supervisors.forEach(function(s){ var opt=document.createElement('option'); opt.value=s.key; opt.textContent=s.name; sel.appendChild(opt); });
      var none=document.createElement('option'); none.value='__none__'; none.textContent='Sin supervisor (Backoffice / Admin)'; sel.appendChild(none);
    });
    ['c','r'].forEach(function(p){ onSupervisorChange(p); });
    fillEncargadoSelects();
    // Select del modal de equipo (todos los equipos, plano) — dinámico, sin hardcode
    var tsi=document.getElementById('team-section-input');
    if(tsi){
      var cur=tsi.value;
      tsi.innerHTML='<option value="">— Selecciona el equipo —</option>'+_teams.map(function(t){
        return '<option value="'+String(t.value).replace(/"/g,'&quot;')+'">'+(t.label||t.value)+'</option>';
      }).join('');
      if(cur) tsi.value=cur;
    }
  }catch(e){ console.error('[loadTeams]',e); }
}

/* Selects "Team encargado" — poblados desde /api/teams, agrupados por sección
   (residencial / líneas). Sin equipos hardcodeados. */
function fillEncargadoSelects(){
  ['c-team-encargado','r-team-encargado'].forEach(function(id){
    var sel=document.getElementById(id); if(!sel)return;
    var cur=sel.value;
    var res=_teams.filter(function(t){ return t.seccion!=='lineas'; });
    var lin=_teams.filter(function(t){ return t.seccion==='lineas'; });
    var html='<option value="">— Selecciona el team que supervisa —</option>';
    function grp(label, arr){
      if(!arr.length) return '';
      return '<optgroup label="'+label+'">'+arr.map(function(t){
        return '<option value="'+String(t.value).replace(/"/g,'&quot;')+'">'+ (t.label||t.value) +'</option>';
      }).join('')+'</optgroup>';
    }
    html += grp('Servicios Residenciales', res) + grp('Líneas Móviles', lin);
    sel.innerHTML=html;
    if(cur) sel.value=cur;
  });
}

function onSupervisorChange(prefix){
  var teamSel=document.getElementById(prefix+'-team'); if(!teamSel)return;
  if(!_teams.length){ teamSel.innerHTML='<option value="">Sin equipos disponibles</option>'; return; }
  var cur=teamSel.value;
  teamSel.innerHTML='<option value="">— Selecciona equipo —</option>';
  _teams.forEach(function(t){ var opt=document.createElement('option'); opt.value=t.value; opt.textContent=t.label; teamSel.appendChild(opt); });
  if(cur) teamSel.value=cur;
}

/* ── Personas: tabla + panel lateral ── */
var _psSel=null;
function _psActivo(u){ return !(u.active===0||u.active==='0'||u.active===false); }
function _psSin(u){ return Number(u.acceso_crm)===0; }
function _psRolKey(role){
  var r=String(role||'').toLowerCase().replace(/[-_\s]+/g,' ').trim();
  if(r.indexOf('admin')>=0) return 'admin';
  if(r.indexOf('back')>=0) return 'backoffice';
  if(r==='rol icon'||r==='rolicon') return 'rol_icon';
  if(r==='supervisor team lineas') return 'supervisor_lineas';
  if(r.indexOf('supervisor')>=0) return 'supervisor';
  if(r.indexOf('lineas')>=0) return 'lineas';
  if(r.indexOf('agente')>=0||r.indexOf('vendedor')>=0) return 'agente';
  return 'otro';
}
function _psNombre(u){ return _psSin(u)?(u.name||'—'):(u.username||u.name||'—'); }
function _psPuede(role){
  var r=String(role||'').toLowerCase().trim();
  var info=(typeof ROLES_INFO!=='undefined'?ROLES_INFO:[]).filter(function(x){ return x.match.some(function(m){ return r===m||r.indexOf(m)>=0; }); });
  info.sort(function(a,b){ return Math.max.apply(null,b.match.map(function(m){return m.length;}))-Math.max.apply(null,a.match.map(function(m){return m.length;})); });
  return info.length?info[0].puede:'';
}
function _psLlenarEquipos(){
  var sel=document.getElementById('filter-team'); if(!sel) return;
  var prev=sel.value;
  var teams={}; _users.forEach(function(u){ var t=String(u.team||'').trim(); if(t) teams[t]=1; });
  sel.innerHTML='<option value="">Todos los equipos</option><option value="__sin__">Sin equipo</option>'+
    Object.keys(teams).sort().map(function(t){ return '<option value="'+_escP(t)+'">'+_escP(t)+'</option>'; }).join('');
  sel.value=prev;
}
function renderTable(users){
  _psLlenarEquipos();
  pmPintarRoles();
  var q=(document.getElementById('search-input').value||'').toLowerCase().trim();
  var ft=document.getElementById('filter-team').value;
  var fr=document.getElementById('filter-role').value;
  var fe=document.getElementById('filter-estado').value;
  var lista=users.filter(function(u){
    var team=String(u.team||'').trim();
    if(ft==='__sin__'&&team) return false;
    if(ft&&ft!=='__sin__'&&team!==ft) return false;
    if(_pmRolSel&&!_pmCoincide(u.role)) return false;
    if(fe==='activo'&&(!_psActivo(u)||_psSin(u))) return false;
    if(fe==='suspendido'&&_psActivo(u)) return false;
    if(fe==='sin'&&!_psSin(u)) return false;
    if(q){ var t=(_psNombre(u)+' '+(u.username||'')+' '+(u.nombre_completo||'')+' '+team).toLowerCase(); if(t.indexOf(q)<0) return false; }
    return true;
  }).sort(function(a,b){ return _psNombre(a).localeCompare(_psNombre(b),'es',{sensitivity:'base'}); });
  document.getElementById('ps-meta').textContent=lista.length===1?'1 persona':lista.length+' personas';
  var cont=document.getElementById('table-container');
  if(!lista.length){
    cont.innerHTML='<div class="ps-vacio">Nadie coincide con la búsqueda. Prueba con otro nombre o quita algún filtro.</div>';
    return;
  }
  cont.innerHTML='<table class="ps-table"><thead><tr><th scope="col">Persona</th><th scope="col">Rol</th><th scope="col" class="ps-col-equipo">Equipo</th><th scope="col">Estado</th></tr></thead><tbody>'+
    lista.map(function(u){
      var uid=String(u.id||u._id), nombre=_psNombre(u), sin=_psSin(u), act=_psActivo(u);
      var estado=sin?'<span class="ps-estado sin">Sin acceso</span>':(act?'<span class="ps-estado on">Activo</span>':'<span class="ps-estado off">Suspendido</span>');
      return '<tr tabindex="0" data-id="'+_escP(uid)+'" aria-selected="'+(uid===_psSel)+'" '+_acc('click','psElegir',[uid],{teclado:true})+'>'+
        '<td><div class="ps-quien"><span class="ps-av" style="background:'+(act?roleAvatarBg(u.role):'var(--bg)')+'" aria-hidden="true">'+_escP(initials(nombre))+'</span><div style="min-width:0"><div class="ps-nombre">'+_escP(capFirst(nombre))+'</div><div class="ps-user">'+(sin?'Sin usuario':'@'+_escP(u.username||'—'))+'</div></div></div></td>'+
        '<td><span class="role-badge '+getRoleClass(u.role)+'">'+_escP(getRoleLabel(u.role))+'</span></td>'+
        '<td class="ps-equipo ps-col-equipo">'+_escP(u.team||'Sin equipo')+'</td>'+
        '<td>'+estado+'</td></tr>';
    }).join('')+'</tbody></table>';
}
function filterTable(){ renderTable(_users); }
function psElegir(uid){
  _psSel=String(uid);
  document.querySelectorAll('.ps-table tbody tr').forEach(function(tr){ tr.setAttribute('aria-selected', String(tr.dataset.id===_psSel)); });
  psPanel();
  var pn=document.getElementById('ps-panel'); pn.classList.add('abierto');
  if(window.matchMedia('(max-width:960px)').matches){ var c=pn.querySelector('.ps-cerrar'); if(c) c.focus(); }
}
function psCerrar(){
  var pn=document.getElementById('ps-panel'); pn.classList.remove('abierto');
  var tr=document.querySelector('.ps-table tr[data-id="'+(_psSel||'')+'"]'); if(tr) tr.focus();
}
function psPanel(){
  var pn=document.getElementById('ps-panel');
  var u=_users.find(function(x){ return String(x.id||x._id)===_psSel; });
  if(!u){ _psSel=null; pn.classList.remove('abierto'); pn.innerHTML='<p class="ps-panel-vacio">Elige una persona de la lista para ver su rol, su equipo y lo que puede hacer en el CRM.</p>'; return; }
  var uid=String(u.id||u._id), nombre=_psNombre(u), sin=_psSin(u), act=_psActivo(u);
  var puede=_psPuede(u.role);
  var permsExtra=_acPerms(u).indexOf('admin:full')>=0?'<dt>Permiso extra</dt><dd>Acceso total (admin:full)</dd>':'';
  var b=function(fn,ico,txt,cls){ return '<button class="btn btn-ghost btn-sm'+(cls?' '+cls:'')+'" '+_acc('click',fn,[uid])+'><i class="fas '+ico+'" aria-hidden="true"></i> '+txt+'</button>'; };
  pn.innerHTML=
    '<div class="ps-panel-head"><span class="ps-av" style="background:'+(act?roleAvatarBg(u.role):'var(--bg)')+'" aria-hidden="true">'+_escP(initials(nombre))+'</span>'+
      '<div style="min-width:0"><h2>'+_escP(capFirst(nombre))+'</h2><div class="ps-user">'+(sin?'Sin acceso al CRM':'@'+_escP(u.username||'—'))+'</div></div>'+
      '<button class="ps-cerrar" '+_acc('click','psCerrar')+' aria-label="Cerrar detalle"><i class="fas fa-times" aria-hidden="true"></i></button></div>'+
    '<dl class="ps-datos">'+
      '<dt>Rol</dt><dd><span class="role-badge '+getRoleClass(u.role)+'">'+_escP(getRoleLabel(u.role))+'</span></dd>'+
      '<dt>Equipo</dt><dd>'+_escP(u.team||'Sin equipo')+'</dd>'+
      '<dt>Estado</dt><dd>'+(sin?'Sin acceso al CRM':(act?'Activo':'Suspendido'))+'</dd>'+
      (u.nombre_completo?'<dt>Nombre legal</dt><dd>'+_escP(u.nombre_completo)+'</dd>':'')+
      (u.fecha_ingreso?'<dt>Ingreso</dt><dd>'+_escP(String(u.fecha_ingreso).slice(0,10))+'</dd>':'')+
      permsExtra+
    '</dl>'+
    (puede?'<p class="ps-puede"><b>Qué puede hacer:</b> '+_escP(puede)+'</p>':'')+
    '<div class="ps-acciones">'+
      (sin?b('openActivarModal','fa-user-check','Activar acceso al CRM'):'')+
      b('openRoleModal','fa-id-badge','Editar perfil, rol y estado')+
      (sin?'':b('openPwdModal','fa-key','Cambiar contraseña'))+
      b('openPermsModal','fa-sliders-h','Permisos individuales')+
      b('openMergeModal','fa-code-merge','Unificar con otro usuario')+
      '<div class="sep"></div>'+
      b('openDeleteModal','fa-trash','Eliminar','peligro')+
    '</div>';
}
document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&document.getElementById('ps-panel').classList.contains('abierto')&&!document.querySelector('.modal-overlay.open')) psCerrar(); });

var _activarId=null;
function openActivarModal(uid){
  var u=_users.find(function(x){ return String(x.id||x._id)===String(uid); });
  if(!u) return;
  _activarId=uid;
  document.getElementById('act-nombre').textContent=u.name||'Este empleado';
  document.getElementById('act-username').value='';
  document.getElementById('act-pwd').value='';
  document.getElementById('act-pwd2').value='';
  openModal('modal-activar');
  setTimeout(function(){ document.getElementById('act-username').focus(); },50);
}
async function guardarActivacion(){
  var username=document.getElementById('act-username').value.trim();
  var pwd=document.getElementById('act-pwd').value, pwd2=document.getElementById('act-pwd2').value;
  if(username.length<3){ toast('El usuario debe tener al menos 3 caracteres','err'); return; }
  if(pwd.length<10){ toast('La contraseña debe tener al menos 10 caracteres, con letras y números','err'); return; }
  if(pwd!==pwd2){ toast('Las contraseñas no coinciden','err'); return; }
  var btn=document.getElementById('act-btn'); btn.disabled=true;
  try{
    var res=await AUTH.sf('/api/users/'+_activarId+'/activar-acceso',{ method:'PUT', body:JSON.stringify({ username:username, password:pwd }) });
    if(!res){ toast('Error de conexión','err'); return; }
    var data=await res.json().catch(function(){ return {}; });
    if(!res.ok||data.success===false){ toast((typeof data.detail==='string'?data.detail:data.message)||'No se pudo activar','err'); return; }
    closeModal('modal-activar');
    toast('✓ Acceso activado: ya puede entrar como '+username,'ok');
    loadUsers();
  } finally { btn.disabled=false; }
}

function _toggleUCardMenu(e,id){
  e.stopPropagation();
  var el=document.getElementById(id); if(!el)return;
  var wasOpen=el.classList.contains('open');
  _closeUCardMenus();
  if(!wasOpen) el.classList.add('open');
}
function _closeUCardMenus(){ document.querySelectorAll('.ucard-dropdown.open').forEach(function(d){ d.classList.remove('open'); }); }


/* ── Perms grid ── */
// Lo que cada persona puede hacer lo decide su ROL (ver Accesos → «Qué puede hacer cada
// rol»). El único permiso individual que el CRM aplica es admin:full (deps.rol_efectivo);
// las demás claves de ALL_PERMS se guardan por compatibilidad pero ninguna pantalla las lee.
function _permRolTxt(role){
  var t=_psPuede(role);
  return t ? _escP(t) : (role ? 'Este rol no tiene una descripción en Accesos.' : 'Elige un rol para ver qué podrá hacer.');
}
function _permAdminHtml(id,on){
  return '<label class="perm-item'+(on?' checked':'')+'" style="margin-top:10px"><input type="checkbox" id="'+id+'" value="admin:full"'+(on?' checked':'')+
    ' '+_acc('change','_permItemMarcar',[_accEL])+'/>'+
    '<span class="perm-item-label">Permisos de administrador (conserva su rol)</span></label>'+
    '<div class="form-hint" style="margin-top:6px">Entra al CRM como administrador pero sigue siendo supervisor o agente de su equipo en Permisos, Horarios y Cuadratura.</div>';
}
function buildPermsGrid(containerId, checkedKeys){
  var role=(document.getElementById('c-role')||{}).value||'';
  document.getElementById(containerId).innerHTML=
    '<p class="form-hint" id="c-perms-rol" style="margin:0">'+_permRolTxt(role)+'</p>'+
    _permAdminHtml('c-admin-full',(checkedKeys||[]).indexOf('admin:full')>=0);
}
function onRoleChange(prefix){
  const role=document.getElementById(prefix+'-role').value;
  const perms=ROLE_PERMS[role]||[];
  if(prefix==='r') document.getElementById('r-perms-preview').innerHTML=_permRolTxt(role);
  if(prefix==='c'){
    var adm=document.getElementById('c-admin-full');
    buildPermsGrid('c-perms-grid',adm&&adm.checked?['admin:full']:[]);
  }

  const isSup = role==='Supervisor'||role==='Supervisor Team Lineas';

  // Formulario crear usuario
  if(prefix==='c'){
    const agentRow=document.getElementById('c-agent-row');
    const supRow=document.getElementById('c-supervisor-row');
    if(agentRow) agentRow.style.display=isSup?'none':'';
    if(supRow)   supRow.style.display=isSup?'':'none';
    if(isSup){
      // Pre-seleccionar la sección de líneas si el rol es Supervisor Team Lineas
      const sel=document.getElementById('c-team-encargado');
      if(sel&&role==='Supervisor Team Lineas'&&!sel.value){
        // Dejar que el usuario elija, solo hacer scroll al optgroup de Líneas
      }
    }
  }

  // Modal editar perfil
  if(prefix==='r'){
    const supWrap=document.getElementById('r-supervisor-wrap');
    const teamWrap=document.getElementById('r-team-wrap');
    const supTeamWrap=document.getElementById('r-supervisor-team-wrap');
    if(supWrap)    supWrap.style.display=isSup?'none':'';
    if(teamWrap)   teamWrap.style.display=isSup?'none':'';
    if(supTeamWrap) supTeamWrap.style.display=isSup?'':'none';
  }
}

/* ── Create user ── */
async function createUser(){
  const username=document.getElementById('c-username').value.trim();
  const password=document.getElementById('c-password').value;
  const passwordConfirm = (document.getElementById('c-password-confirm') && document.getElementById('c-password-confirm').value) || '';
  const role=document.getElementById('c-role').value;
  const name=document.getElementById('c-name').value.trim();
  const isSup=role==='Supervisor'||role==='Supervisor Team Lineas';
  // Si es supervisor, el team viene del campo "team encargado"; si es agente, del dropdown normal
  const team=isSup
    ? document.getElementById('c-team-encargado').value.trim()
    : document.getElementById('c-team').value.trim();
  const supervisorKey=isSup?'':document.getElementById('c-supervisor').value.trim();
  const fechaIngreso=document.getElementById('c-fecha-ingreso').value;
  if(!username||!password||!role){ toast('Usuario, contraseña y rol son requeridos','err'); return; }
  if(password.length<10){ toast('La contraseña debe tener al menos 10 caracteres, con letras y números','err'); return; }
  if(password!==passwordConfirm){ toast('Las contraseñas no coinciden','err'); return; }
  // Chequeo rápido de unicidad en cliente (el servidor valida definitivamente)
  try{ if(typeof _users!=='undefined' && Array.isArray(_users) && _users.some(u=>String(u.username||'').toLowerCase()===String(username).toLowerCase())){ toast('El usuario ya existe','err'); return; } }catch(e){}
  if(isSup&&!team){ toast('Selecciona el team que supervisará','err'); return; }
  // Claves base del rol (compatibilidad) + admin:full si se marcó.
  const permissions=(ROLE_PERMS[role]||[]).slice();
  const adm=document.getElementById('c-admin-full'); if(adm&&adm.checked) permissions.push('admin:full');
  const res=await AUTH.sf('/api/auth/register',{ method:'POST', body:JSON.stringify({ username, password, role, name, team, supervisor:supervisorKey&&supervisorKey!=='__none__'?supervisorKey:'', permissions, fecha_ingreso:fechaIngreso }) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data=await res.json();
  if(res.ok&&data.success!==false){
    toast('Usuario creado correctamente','ok');
    closeModal('modal-create');
    ['c-username','c-password','c-password-confirm','c-name'].forEach(id=>{ document.getElementById(id).value=''; });
    document.getElementById('c-fecha-ingreso').value='';
    document.getElementById('c-role').value='';
    document.getElementById('c-team-encargado').value='';
    buildPermsGrid('c-perms-grid',[]);
    onRoleChange('c');
    loadUsers();
  } else toast(data.message||'Error al crear usuario','err');
}

/* ── Edit role modal ── */
function openRoleModal(userId){
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u)return;
  _editingId=String(userId); _editingUsername=u.username;
  document.getElementById('r-name').value=u.nombre_completo||'';
  document.getElementById('r-username').value=u.username||'';
  document.getElementById('r-fecha-ingreso').value=(u.fecha_ingreso||'').slice(0,10);
  // Botón suspender/activar
  var isActive=u.active===undefined||u.active===null||u.active===1||u.active===true||u.active==='1';
  var suspendBtn=document.getElementById('r-suspend-btn');
  var suspendLabel=document.getElementById('r-suspend-label');
  if(suspendBtn&&suspendLabel){
    if(isActive){ suspendLabel.textContent='Suspender'; suspendBtn.style.background='var(--warning,#f59e0b)'; }
    else { suspendLabel.textContent='Activar'; suspendBtn.style.background='var(--success,#22c55e)'; }
  }
  // Normalizar rol al valor exacto del dropdown (especialmente Rol_icon con distintas capitalizaciones)
  var _normalizeRoleVal = function(r){
    var rL=(r||'').toLowerCase().replace(/[-_ ]/g,'');
    if(rL==='rolicon'||rL==='rol_icon'||rL==='rolicon') return 'Rol_icon';
    if(rL==='administrador'||rL==='admin') return 'Administrador';
    if(rL==='backoffice'||rL==='bo')       return 'Backoffice';
    if(rL==='supervisor')                  return 'Supervisor';
    if(rL==='supervisorteamlineas')        return 'Supervisor Team Lineas';
    if(rL==='lineasagentes')               return 'Lineas-Agentes';
    if(rL==='agente'||rL==='agente'||rL==='vendedor') return 'Agente';
    return r; // devolver tal cual si no coincide con nada
  };
  document.getElementById('r-role').value=_normalizeRoleVal(u.role)||'Agente';
  var supSel=document.getElementById('r-supervisor');
  if(supSel){
    // Coincidencia exacta (clave, usuario o nombre). Antes se buscaba por subcadena y
    // un supervisor vacío casaba con el primero de la lista (''.includes siempre es true):
    // el modal mostraba un supervisor que el agente no tenía y Guardar se lo asignaba.
    var userSup=String(u.supervisor||u.supervisorKey||'').trim().toUpperCase();
    var matched=userSup?_supervisors.find(function(s){
      return [s.key,s.username,s.name].some(function(v){ return String(v||'').trim().toUpperCase()===userSup; });
    }):null;
    supSel.querySelectorAll('option[data-extra]').forEach(function(o){ o.remove(); });
    if(matched){ supSel.value=matched.key; }
    else if(userSup){
      // Supervisor guardado que ya no está en la lista: se muestra tal cual para no perderlo.
      var extraSup=document.createElement('option'); extraSup.value=u.supervisor; extraSup.textContent=u.supervisor+' (actual)'; extraSup.dataset.extra='1';
      supSel.appendChild(extraSup); supSel.value=u.supervisor;
    } else { supSel.value=''; }
    var opt0=supSel.querySelector('option[value=""]'); if(opt0) opt0.textContent=userSup?'— Selecciona supervisor —':'— Sin supervisor asignado —';
    onSupervisorChange('r');
    var teamSel=document.getElementById('r-team');
    if(teamSel){
      var currentTeam=u.team||u.equipo||'';
      setTimeout(function(){
        // Sin team se deja vacío: si no, onSupervisorChange conserva el del último perfil abierto.
        var t0=teamSel.querySelector('option[value=""]'); if(t0) t0.textContent=currentTeam?'— Selecciona equipo —':'— Sin equipo asignado —';
        if(currentTeam){
          if(!Array.from(teamSel.options).some(function(o){ return o.value===currentTeam; })){ var extra=document.createElement('option'); extra.value=currentTeam; extra.textContent=currentTeam; teamSel.appendChild(extra); }
          teamSel.value=currentTeam;
        } else { teamSel.value=''; }
      },60);
    }
  }
  onRoleChange('r');

  // Para supervisores: pre-seleccionar el team encargado actual del usuario
  var isSup = (u.role==='Supervisor'||u.role==='Supervisor Team Lineas');
  if(isSup){
    var teamEncSel = document.getElementById('r-team-encargado');
    if(teamEncSel){
      var currentTeam = u.team||u.equipo||'';
      // Intentar seleccionar el valor exacto; si no existe como opción, agregar una temporal
      if(currentTeam){
        if(!teamEncSel.querySelector('option[value="'+currentTeam+'"]')){
          var opt=document.createElement('option');
          opt.value=currentTeam; opt.textContent=currentTeam;
          teamEncSel.appendChild(opt);
        }
        teamEncSel.value=currentTeam;
      } else {
        teamEncSel.value='';
      }
    }
  }

  // Limpiar campos de contraseña al abrir
  document.getElementById('r-new-pwd').value='';
  document.getElementById('r-confirm-pwd').value='';

  openModal('modal-role');
}
async function saveRole(){
  var role=document.getElementById('r-role').value;
  var isSup=(role==='Supervisor'||role==='Supervisor Team Lineas');
  // Para supervisores usar r-team-encargado; para agentes/otros usar r-team
  var team=isSup
    ? document.getElementById('r-team-encargado').value.trim()
    : document.getElementById('r-team').value.trim();
  var supEl=document.getElementById('r-supervisor');
  var supervisorKey=supEl?supEl.value.trim():'';
  var usernameEl=document.getElementById('r-username');
  var newUsername=usernameEl?(usernameEl.value.trim()):'';
  var newName=(document.getElementById('r-name').value||'').trim();
  var newPwd=(document.getElementById('r-new-pwd').value||'').trim();
  var confirmPwd=(document.getElementById('r-confirm-pwd').value||'').trim();

  if(!role){ toast('Selecciona un rol','err'); return; }
  if(newUsername&&newUsername.length<3){ toast('El usuario debe tener al menos 3 caracteres','err'); return; }

  // Validar contraseña si se llenó
  if(newPwd){
    if(newPwd.length<10){ toast('La contraseña debe tener al menos 10 caracteres, con letras y números','err'); return; }
    if(newPwd!==confirmPwd){ toast('Las contraseñas no coinciden','err'); return; }
  }

  var supervisor=supervisorKey&&supervisorKey!=='__none__'?supervisorKey:'';
  var res=await AUTH.sf('/api/users/'+_editingId+'/role',{ method:'PUT', body:JSON.stringify({ role, team, supervisor }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(!res.ok||data.success===false){ toast(data.message||'Error al actualizar rol','err'); return; }

  // Cambiar nombre o username si se modificaron
  var _origUser=_users.find(function(x){ return String(x.id||x._id)===String(_editingId); });
  var _origName=_origUser?((_origUser.nombre_completo||'').trim()):'';
  if((newUsername&&newUsername!==_editingUsername)||newName!==_origName){
    var credPayload={};
    if(newUsername&&newUsername!==_editingUsername) credPayload.username=newUsername;
    if(newName!==_origName) credPayload.nombre_completo=newName;   // "" lo borra
    var res2=await AUTH.sf('/api/users/'+_editingId+'/credentials',{ method:'PUT', body:JSON.stringify(credPayload) });
    if(!res2){ toast('Perfil guardado, error al actualizar credenciales','warn'); closeModal('modal-role'); loadUsers(); return; }
    var data2=await res2.json();
    if(!res2.ok||data2.success===false){ toast(data2.message||(typeof data2.detail==='string'?data2.detail:'')||'Error al actualizar credenciales','err'); return; }
    if(credPayload.username) _editingUsername=newUsername;
  }

  // Fecha de ingreso, si cambió
  var newFecha=(document.getElementById('r-fecha-ingreso').value||'').trim();
  var origFecha=(_origUser?(_origUser.fecha_ingreso||''):'').slice(0,10);
  if(newFecha!==origFecha){
    var resF=await AUTH.sf('/api/users/'+_editingId+'/fecha-ingreso',{ method:'PUT', body:JSON.stringify({ fecha_ingreso:newFecha }) });
    if(resF){ var dataF=await resF.json(); if(!resF.ok||dataF.success===false){ toast(dataF.message||'Error al guardar fecha de ingreso','warn'); } }
  }

  // Cambiar contraseña si se llenó
  if(newPwd){
    var res3=await AUTH.sf('/api/auth/reset-password',{ method:'POST', body:JSON.stringify({ username:_editingUsername, newPassword:newPwd }) });
    if(!res3){ toast('Perfil guardado, error al cambiar contraseña','warn'); closeModal('modal-role'); loadUsers(); return; }
    var data3=await res3.json();
    if(!res3.ok||data3.success===false){ toast(data3.message||'Error al cambiar contraseña','err'); closeModal('modal-role'); loadUsers(); return; }
    toast('Usuario y contraseña actualizados correctamente','ok');
  } else {
    toast('Usuario actualizado correctamente','ok');
  }

  // Limpiar campos de contraseña
  document.getElementById('r-new-pwd').value='';
  document.getElementById('r-confirm-pwd').value='';
  closeModal('modal-role');
  loadUsers();
}

/* ── Delete / Suspend ── */
async function deleteUser(){
  var u=_users.find(function(x){ return String(x.id||x._id)===String(_editingId); });
  var nombre=(u&&(u.username||u.name))||'este usuario';
  if(!confirm('¿Eliminar permanentemente a '+nombre+'?\n\nEsta acción no se puede deshacer.')) return;
  var res=await AUTH.sf('/api/users/'+_editingId,{ method:'DELETE' });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(!res.ok||data.success===false){ toast(data.message||'Error al eliminar','err'); return; }
  toast('Usuario eliminado','ok');
  closeModal('modal-role');
  loadUsers();
}
async function toggleSuspend(){
  var u=_users.find(function(x){ return String(x.id||x._id)===String(_editingId); });
  var isActive=!u||u.active===undefined||u.active===null||u.active===1||u.active===true||u.active==='1';
  var nombre=(u&&(u.username||u.name))||'este usuario';
  var accion=isActive?'suspender':'activar';
  if(!confirm('¿Deseas '+accion+' a '+nombre+'?')) return;
  var res=await AUTH.sf('/api/users/'+_editingId+'/suspend',{ method:'PUT', body:JSON.stringify({ active:!isActive }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(!res.ok||data.success===false){ toast(data.message||'Error al '+accion,'err'); return; }
  toast(data.message||'Usuario '+accion+'do','ok');
  closeModal('modal-role');
  loadUsers();
}

/* ── Perms modal ── */
function openPermsModal(userId){
  const u=_users.find(x=>String(x.id||x._id)===String(userId)); if(!u)return;
  _editingId=String(userId); _editingUsername=u.username;
  const saved=Array.isArray(u.permissions)?u.permissions:[];
  document.getElementById('modal-perms-body').innerHTML=
    '<p style="font-size:.78rem;color:var(--ink2);margin:0 0 12px">Usuario: <strong>'+_escP(u.username||u.name)+'</strong> · rol <strong>'+_escP(getRoleLabel(u.role))+'</strong></p>'+
    '<div class="perm-section-title">Lo que le da su rol</div>'+
    '<p class="form-hint" style="margin:0 0 4px">'+_permRolTxt(u.role)+'</p>'+
    '<p class="form-hint" style="margin:0 0 14px">Para cambiarlo, cambia su rol en «Editar perfil, rol y estado».</p>'+
    '<div class="perm-section-title">Permiso extra</div>'+
    _permAdminHtml('p-admin-full',saved.indexOf('admin:full')>=0);
  openModal('modal-perms');
}
async function savePerms(){
  const u=_users.find(x=>String(x.id||x._id)===String(_editingId));
  // Conserva las demás claves guardadas y solo pone o quita admin:full.
  const perms=((u&&Array.isArray(u.permissions))?u.permissions:[]).filter(k=>k!=='admin:full');
  if(document.getElementById('p-admin-full').checked) perms.push('admin:full');
  const res=await AUTH.sf(`/api/users/${_editingId}/permissions`,{ method:'PUT', body:JSON.stringify({ permissions:perms }) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data=await res.json();
  if(res.ok&&data.success!==false){ toast('Permisos actualizados','ok'); closeModal('modal-perms'); loadUsers(); } else toast(data.message||'Error','err');
}

/* ── Password modal ── */
function openPwdModal(userId){ const u=_users.find(x=>String(x.id||x._id)===String(userId)); if(!u)return; _editingId=String(userId); _editingUsername=u.username; document.getElementById('p-user-display').textContent=`${u.username||u.name} (@${u.username})`; document.getElementById('p-password').value=''; document.getElementById('p-confirm').value=''; openModal('modal-pwd'); }
async function savePwd(){ const pwd=document.getElementById('p-password').value; const conf=document.getElementById('p-confirm').value; if(!pwd){ toast('Ingresa la nueva contraseña','err'); return; } if(pwd.length<10){ toast('Mínimo 10 caracteres, con letras y números','err'); return; } if(pwd!==conf){ toast('Las contraseñas no coinciden','err'); return; } const res=await AUTH.sf('/api/auth/reset-password',{ method:'POST', body:JSON.stringify({ username:_editingUsername, newPassword:pwd }) }); if(!res){ toast('Error de conexión','err'); return; } const data=await res.json(); if(res.ok&&data.success!==false){ toast('Contraseña actualizada','ok'); closeModal('modal-pwd'); } else toast(data.message||'Error','err'); }

/* ── Delete modal ── */
function openDeleteModal(userId){ const u=_users.find(x=>String(x.id||x._id)===String(userId)); if(!u)return; _editingId=String(userId); document.getElementById('d-user-display').textContent=`${u.username||u.name} (@${u.username})`; openModal('modal-delete'); }
async function confirmDelete(){ const res=await AUTH.sf(`/api/users/${_editingId}`,{ method:'DELETE' }); if(!res){ toast('Error de conexión','err'); return; } const data=await res.json(); if(res.ok&&data.success!==false){ toast('Usuario eliminado','ok'); closeModal('modal-delete'); loadUsers(); } else toast(data.message||'Error','err'); }

/* ══════════════════════════════════════════
   UNIFICAR USUARIO
══════════════════════════════════════════ */
var _mergePrimaryId = null;
var _mergeSecondaryId = null;

function openMergeModal(userId){
  var u = _users.find(function(x){ return String(x.id||x._id) === String(userId); });
  if(!u) return;
  _mergePrimaryId = String(userId);
  _mergeSecondaryId = null;

  // Rellenar caja principal
  var dname = u.username||u.name||'—';
  document.getElementById('merge-primary-av').textContent = initials(dname);
  document.getElementById('merge-primary-name').textContent = capFirst(dname);
  document.getElementById('merge-primary-meta').textContent = '@'+u.username+' · '+getRoleLabel(u.role)+(u.team?' · '+u.team:'');

  // Limpiar estado
  document.getElementById('merge-search').value = '';
  document.getElementById('merge-results').innerHTML = '';
  document.getElementById('merge-secondary-box').style.display = 'none';
  document.getElementById('merge-warning').style.display = 'none';
  document.getElementById('merge-confirm-btn').disabled = true;

  openModal('modal-merge');
  setTimeout(function(){ document.getElementById('merge-search').focus(); }, 120);
}

function _mergeSearchInput(q){
  var ql = q.trim().toLowerCase();
  var res = document.getElementById('merge-results');
  if(!ql){ res.innerHTML=''; return; }
  var matches = _users.filter(function(u){
    if(String(u.id||u._id) === _mergePrimaryId) return false;
    var name = (u.username||u.name||'').toLowerCase();
    return name.includes(ql);
  }).slice(0, 8);
  if(!matches.length){
    res.innerHTML = '<div style="padding:10px 12px;font-size:.73rem;color:var(--ink4)">Sin resultados</div>';
    return;
  }
  res.innerHTML = matches.map(function(u){
    var uid = u.id||u._id;
    var dname = u.username||u.name||'—';
    var uCol = userColor(dname);
    return '<div class="ucard-dd-item" style="border-radius:8px;padding:8px 10px" '+_acc('click','_selectMergeSecondary',[String(uid)])+'>'
      +'<div style="width:28px;height:28px;border-radius:50%;background:'+uCol+';color:#fff;display:flex;align-items:center;justify-content:center;font-size:.6rem;font-weight:800;flex-shrink:0">'+initials(dname)+'</div>'
      +'<div><div style="font-size:.78rem;font-weight:700;color:var(--ink)">'+capFirst(dname)+'</div>'
      +'<div style="font-size:.64rem;color:var(--ink3)">'+getRoleLabel(u.role)+(u.team?' · '+u.team:'')+'</div></div>'
      +'</div>';
  }).join('');
}

function _selectMergeSecondary(userId){
  var u = _users.find(function(x){ return String(x.id||x._id) === String(userId); });
  if(!u) return;
  _mergeSecondaryId = String(userId);

  var dname = u.username||u.name||'—';
  document.getElementById('merge-secondary-av').textContent = initials(dname);
  document.getElementById('merge-secondary-name').textContent = capFirst(dname);
  document.getElementById('merge-secondary-meta').textContent = '@'+u.username+' · '+getRoleLabel(u.role)+(u.team?' · '+u.team:'');
  document.getElementById('merge-secondary-box').style.display = 'flex';
  document.getElementById('merge-results').innerHTML = '';
  document.getElementById('merge-search').value = '';
  document.getElementById('merge-warning').style.display = 'block';
  document.getElementById('merge-confirm-btn').disabled = false;
}

function _clearMergeSecondary(){
  _mergeSecondaryId = null;
  document.getElementById('merge-secondary-box').style.display = 'none';
  document.getElementById('merge-warning').style.display = 'none';
  document.getElementById('merge-confirm-btn').disabled = true;
}

async function confirmMerge(){
  if(!_mergePrimaryId || !_mergeSecondaryId){ toast('Selecciona ambos usuarios','warn'); return; }
  var btn = document.getElementById('merge-confirm-btn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Unificando...';
  var res = await AUTH.sf('/api/users/merge', {
    method: 'POST',
    body: JSON.stringify({ primary_id: _mergePrimaryId, secondary_id: _mergeSecondaryId })
  });
  btn.innerHTML = '<i class="fas fa-code-merge"></i> Unificar';
  if(!res){ toast('Error de conexión','err'); btn.disabled = false; return; }
  var data = await res.json();
  if(res.ok && data.success !== false){
    toast(data.message||'Usuarios unificados correctamente','ok');
    closeModal('modal-merge');
    loadUsers();
  } else {
    toast(data.detail||data.message||'Error al unificar','err');
    btn.disabled = false;
  }
}

/* ══ Menú lateral por rol (propuesta B) ══════════════════════════════
   El rol es el punto de partida: eliges uno y ves qué permite y quién lo tiene.
   Debajo, el resto de la página (matriz, acceso total, equipos, ajustes, registro). */
// Escapa texto para innerHTML (va aquí: el arranque de la página ya la usa).
function _escP(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
const PM_ROLES=[
  ['admin','Administrador','Administrador'],
  ['backoffice','Backoffice','Backoffice'],
  ['rol_icon','Rol Icon','Rol_icon'],
  ['supervisor','Supervisor','Supervisor'],
  ['supervisor_lineas','Supervisor Líneas','Supervisor Team Lineas'],
  ['agente','Agente','Agente'],
  ['lineas','Líneas Agente','Lineas-Agentes'],
];
var _pmActual='rol:';
// Roles y permisos desde el servidor (GET /api/rbac). Mientras no llega, PM_ROLES.
var _rbac=null, _pmRolSel='';
const _PM_ALIAS={'admin':'administrador','back office':'backoffice','bo':'backoffice','rolicon':'rol icon','supervisora':'supervisor','agent':'agente'};
function _pmNorm(x){ return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim(); }
function _pmRolDe(role){ var n=_pmNorm(role); return _PM_ALIAS[n]||n; }
function pmRoles(todos){
  var lista=_rbac?_rbac.roles:PM_ROLES.map(function(r){ return {clave:r[2],nombre:r[1],descripcion:'',activo:1,sistema:1}; });
  return todos?lista:lista.filter(function(r){ return Number(r.activo)!==0; });
}
function _pmRolPorClave(c){ return pmRoles(true).find(function(r){ return r.clave===c; }); }
function _pmCoincide(role){
  if(_pmRolSel==='__otro'){ var k=_pmRolDe(role); return !pmRoles(true).some(function(r){ return _pmNorm(r.clave)===k; }); }
  return _pmRolDe(role)===_pmNorm(_pmRolSel);
}
function _pmDescRol(r){ return (r&&r.sistema&&_psPuede(r.clave))||(r&&r.descripcion)||''; }
function pmPintarRoles(){
  var ul=document.getElementById('pm-roles'); if(!ul) return;
  var activos=_users.filter(function(u){ return _psActivo(u)&&!_psSin(u); });
  var n={}, otros=0, claves={};
  pmRoles(true).forEach(function(r){ claves[_pmNorm(r.clave)]=r.clave; });
  activos.forEach(function(u){ var c=claves[_pmRolDe(u.role)]; if(c) n[c]=(n[c]||0)+1; else otros++; });
  var filas=[['','Todas las personas',activos.length]].concat(pmRoles().map(function(r){ return [r.clave,r.nombre,n[r.clave]||0]; }));
  if(otros) filas.push(['__otro','Otros roles',otros]);
  ul.innerHTML=filas.map(function(f){
    var k='rol:'+f[0];
    return '<li><button type="button" class="pm-item" data-pm="'+_escP(k)+'" '+_acc('click','pmIr',[k])+''+(k===_pmActual?' aria-current="true"':'')+'>'+
      '<span>'+_escP(f[1])+'</span><span class="pm-n">'+f[2]+'</span></button></li>';
  }).join('');
}
async function pmCargarRbac(){
  var res=await AUTH.sf('/api/rbac');
  if(!res||!res.ok) return;
  _rbac=await res.json();
  pmPintarRoles(); pmLlenarSelectRoles();
  if(document.getElementById('section-matriz').style.display==='block'){ pmPermisos(); pmMatriz(); }
}
function pmLlenarSelectRoles(){
  ['c-role','r-role'].forEach(function(id){
    var sel=document.getElementById(id); if(!sel) return;
    var actual=sel.value;
    var opts=pmRoles().map(function(r){ return '<option value="'+_escP(r.clave)+'">'+_escP(r.nombre)+'</option>'; }).join('');
    var primera=sel.querySelector('option[value=""]');
    sel.innerHTML=(primera?primera.outerHTML:'')+opts;
    if(actual&&!sel.querySelector('option[value="'+CSS.escape(actual)+'"]')){
      sel.insertAdjacentHTML('beforeend','<option value="'+_escP(actual)+'">'+_escP(actual)+'</option>');
    }
    sel.value=actual;
  });
}
function _pmMarcar(){
  document.querySelectorAll('.pm-side .pm-item').forEach(function(b){
    if(b.dataset.pm===_pmActual) b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current');
  });
}
function pmIr(k){
  _pmActual=k;
  if(k.indexOf('rol:')===0){
    var key=k.slice(4), r=_pmRolPorClave(key);
    irUsuarios('list');
    _pmRolSel=key;
    document.getElementById('pm-rol-nombre').textContent=r?r.nombre:(key==='__otro'?'Otros roles':'Todas las personas');
    document.getElementById('pm-rol-puede').textContent=r?_pmDescRol(r):(key==='__otro'?'Personas con un rol que no está en la lista de roles: cámbiales el rol.':'Todas las cuentas del CRM. Elige una para ver su ficha.');
    filterTable();
  }
  else if(k==='equipos') irUsuarios('teams');
  else if(k==='acceso') switchSection('permisos');
  else if(k==='ajustes') switchSection(_ultimoAjuste);
  else switchSection(k);   // matriz, registro
  _pmMarcar();
  var cuerpo=document.querySelector('.pm-cuerpo'); if(cuerpo&&cuerpo.getBoundingClientRect().top<0) cuerpo.scrollIntoView({block:'start'});
}

// Qué puede hacer cada rol: matriz de pantallas sacada del menú real (js/layout/topnav.js).
function pmMatriz(){
  var t=document.getElementById('pm-matriz');
  var M=window.CRMMenu;
  if(!M){ t.innerHTML='<tbody><tr><td class="ac-vacio">No se pudo leer el menú del CRM. Recarga la página.</td></tr></tbody>'; return; }
  // Columnas = roles activos; cada uno con SUS acciones (Permisos por rol), así esta tabla
  // es lo que verá en el menú. Sin acciones cargadas aún, el menú usa la regla por rol.
  var cols=pmRoles().map(function(r){
    var u={ role:r.clave, team:'' };
    if(_rbac) u.acciones=(_rbac.permisos[r.clave]||[]).slice();
    return { k:r.clave, nombre:r.nombre, u:u };
  });
  var si='<td class="pm-si"><i class="fas fa-check" aria-hidden="true"></i><span class="sr-only">Sí</span></td>';
  var no='<td class="pm-no"><span aria-hidden="true">·</span><span class="sr-only">No</span></td>';
  var html='<thead><tr><th scope="col">Pantalla</th>'+cols.map(function(c){ return '<th scope="col">'+_escP(c.nombre)+'</th>'; }).join('')+'</tr></thead><tbody>';
  M.grupos.forEach(function(g){
    html+='<tr class="pm-grupo"><th scope="rowgroup" colspan="'+(cols.length+1)+'">'+_escP(g.label)+'</th></tr>';
    g.items.forEach(function(it){
      html+='<tr><th scope="row">'+_escP(it.label)+'</th>'+cols.map(function(c){ return M.visible(it,c.u)?si:no; }).join('')+'</tr>';
    });
  });
  t.innerHTML=html+'</tbody>';
}

// Permisos por rol (editable): filas = acciones del catálogo (rbac.py), columnas = roles.
function pmPermisos(){
  var t=document.getElementById('pm-permisos');
  if(!_rbac){ t.innerHTML='<tbody><tr><td class="ac-vacio">Cargando…</td></tr></tbody>'; return; }
  var roles=pmRoles(true), ed=!!_rbac.puede_editar, prot=_rbac.protegidas_admin||[];
  document.getElementById('pm-nuevo-rol').hidden=!ed;
  document.getElementById('pm-perm-sub').textContent=ed
    ?'Marca lo que puede hacer cada rol. Cada casilla se guarda al momento, se aplica sin que nadie vuelva a entrar y queda en el Registro de cambios.'
    :'Lo que puede hacer cada rol. Solo quien tiene «Gestionar roles y permisos» puede cambiarlo.';
  var html='<thead><tr><th scope="col">Acción</th>'+roles.map(function(r){
    var off=Number(r.activo)===0;
    return '<th scope="col" class="pm-rol-col'+(off?' pm-rol-off':'')+'">'+(ed
      ?'<button type="button" class="pm-rol-btn" '+_acc('click','openRolModal',[r.clave])+' data-rol="'+_escP(r.clave)+'" title="Editar el rol">'+_escP(r.nombre)+'</button>'
      :_escP(r.nombre))+'<small>'+(off?'desactivado':(r.usuarios||0)+' pers.')+'</small></th>';
  }).join('')+'</tr></thead><tbody>';
  var grupo='';
  _rbac.acciones.forEach(function(a){
    if(a.modulo!==grupo){ grupo=a.modulo; html+='<tr class="pm-grupo"><th scope="rowgroup" colspan="'+(roles.length+1)+'">'+_escP(grupo)+'</th></tr>'; }
    html+='<tr><th scope="row"><span class="pm-acc">'+_escP(a.etiqueta)+'</span>'+(a.descripcion?'<small class="pm-acc-d">'+_escP(a.descripcion)+'</small>':'')+'</th>'+
      roles.map(function(r){
        var on=(_rbac.permisos[r.clave]||[]).indexOf(a.clave)>=0;
        var fijo=r.clave===_rbac.rol_admin&&prot.indexOf(a.clave)>=0;
        return '<td><input type="checkbox" class="pm-chk" data-rol="'+_escP(r.clave)+'" data-acc="'+_escP(a.clave)+'"'+(on?' checked':'')+
          ((!ed||fijo)?' disabled':'')+' aria-label="'+_escP(r.nombre+': '+a.etiqueta)+'"'+(fijo?' title="Siempre activo para el Administrador"':'')+'></td>';
      }).join('')+'</tr>';
  });
  t.innerHTML=html+'</tbody>';
}
document.addEventListener('change',async function(e){
  var c=e.target; if(!c.classList||!c.classList.contains('pm-chk')) return;
  var rol=c.dataset.rol, acc=c.dataset.acc, actual=(_rbac.permisos[rol]||[]).slice();
  var nuevas=c.checked?actual.concat([acc]):actual.filter(function(x){ return x!==acc; });
  c.disabled=true;
  var res=await AUTH.sf('/api/rbac/roles/'+encodeURIComponent(rol)+'/permisos',{method:'PUT',body:JSON.stringify({acciones:nuevas})});
  c.disabled=false;
  var d=res?await res.json().catch(function(){ return {}; }):{};
  if(res&&res.ok){ _rbac.permisos[rol]=nuevas; pmMatriz(); toast((c.checked?'Permiso dado a ':'Permiso quitado a ')+((_pmRolPorClave(rol)||{}).nombre||rol),'ok'); }
  else { c.checked=!c.checked; toast(d.detail||'No se guardó. Revisa la conexión y vuelve a intentarlo.','err'); }
});

// Modal de rol: crear (sin clave) o editar (con clave)
var _rolEdit=null;
function openRolModal(clave){
  var r=clave?_pmRolPorClave(clave):null; _rolEdit=r;
  document.getElementById('rol-titulo').textContent=r?('Rol: '+r.nombre):'Nuevo rol';
  document.getElementById('rol-nombre').value=r?r.nombre:'';
  document.getElementById('rol-desc').value=r?(r.descripcion||''):'';
  document.getElementById('rol-copiar-g').hidden=!!r;
  document.getElementById('rol-copiar').innerHTML='<option value="">Ninguno (sin permisos)</option>'+pmRoles().map(function(x){ return '<option value="'+_escP(x.clave)+'">'+_escP(x.nombre)+'</option>'; }).join('');
  var act=document.getElementById('rol-activo'), bor=document.getElementById('rol-borrar');
  act.hidden=!r||(r&&r.clave===_rbac.rol_admin);
  if(r) act.innerHTML=Number(r.activo)===0?'<i class="fas fa-check"></i> Activar':'<i class="fas fa-ban"></i> Desactivar';
  bor.hidden=!r||!!Number(r.sistema);
  document.getElementById('rol-info').textContent=r
    ?((r.usuarios||0)+' persona(s) activas lo tienen.'+(Number(r.sistema)?' Es un rol de los de siempre: se puede desactivar pero no borrar.':''))
    :'El rol nuevo aparece en el menú de la izquierda y al crear o editar personas. Después marca sus permisos en la tabla.';
  openModal('modal-rol');
  setTimeout(function(){ document.getElementById('rol-nombre').focus(); },50);
}
async function _rolEnviar(url,metodo,cuerpo,okMsg){
  var res=await AUTH.sf(url,{method:metodo,body:cuerpo?JSON.stringify(cuerpo):undefined});
  var d=res?await res.json().catch(function(){ return {}; }):{};
  if(res&&res.ok){ toast(okMsg,'ok'); closeModal('modal-rol'); await pmCargarRbac(); pmPermisos(); return true; }
  toast(d.detail||'No se guardó. Revisa la conexión y vuelve a intentarlo.','err'); return false;
}
function rolGuardar(){
  var nombre=document.getElementById('rol-nombre').value.trim(), desc=document.getElementById('rol-desc').value.trim();
  if(nombre.length<3){ toast('El nombre del rol debe tener al menos 3 caracteres','err'); return; }
  if(_rolEdit) _rolEnviar('/api/rbac/roles/'+encodeURIComponent(_rolEdit.clave),'PUT',{nombre:nombre,descripcion:desc},'Rol guardado');
  else _rolEnviar('/api/rbac/roles','POST',{nombre:nombre,descripcion:desc,copiar_de:document.getElementById('rol-copiar').value||null},'Rol creado: '+nombre);
}
function rolActivar(){
  if(!_rolEdit) return;
  var activar=Number(_rolEdit.activo)===0;
  _rolEnviar('/api/rbac/roles/'+encodeURIComponent(_rolEdit.clave),'PUT',{activo:activar},activar?'Rol activado':'Rol desactivado');
}
function rolBorrar(){
  if(!_rolEdit) return;
  _rolEnviar('/api/rbac/roles/'+encodeURIComponent(_rolEdit.clave),'DELETE',null,'Rol borrado');
}

// Rendimiento de usuarios (GET /api/rendimiento/resumen)
var _rdDias=7;
function _rdSeg(ms){ if(ms==null) return '—'; return ms<1000?ms+' ms':(ms/1000).toFixed(ms<10000?1:0).replace('.',',')+' s'; }
function _rdNivel(ms){ return ms==null?'':(ms>5000?'lenta':(ms>2500?'media':'buena')); }
function _rdChip(ms){
  var n=_rdNivel(ms), txt={lenta:'Lenta',media:'Regular',buena:'Rápida'}[n]||'';
  return n?'<span class="rd-nivel rd-'+n+'"><i class="fas '+(n==='lenta'?'fa-exclamation-triangle':(n==='media'?'fa-minus-circle':'fa-check-circle'))+'" aria-hidden="true"></i> '+txt+'</span>':'';
}
function _rdPagina(p){ return String(p||'').replace(/^\//,'').replace(/\.html$/,'').replace(/^residencial\//,'').replace(/^lineas\//,'Líneas · ').replace(/-/g,' ')||'inicio'; }
function _rdPc(f){
  var t=[]; if(f.cores) t.push(f.cores+' núcleos'); if(f.memoria_gb) t.push((+f.memoria_gb)+' GB+'); if(f.conexion) t.push(String(f.conexion).toUpperCase());
  return t.join(' · ')||'—';
}
async function rdCargar(){
  var cont=document.getElementById('rd-cuerpo');
  var res=await AUTH.sf('/api/rendimiento/resumen?dias='+_rdDias);
  if(!res||!res.ok){ cont.innerHTML='<p class="ac-vacio">No se pudieron cargar las mediciones. Recarga la página.</p>'; return; }
  var d=await res.json(), g=d.general;
  if(!g.cargas){ cont.innerHTML='<p class="ac-vacio">Todavía no hay mediciones en este periodo. Aparecen solas a medida que la gente abre pantallas del CRM.</p>'; return; }
  var html='<div class="rd-tiles">'+
    '<div class="rd-tile"><span class="rd-v">'+_rdSeg(g.mediana_ms)+'</span><span class="rd-l">Carga típica de una pantalla</span></div>'+
    '<div class="rd-tile"><span class="rd-v">'+_rdSeg(g.p90_ms)+'</span><span class="rd-l">El 10% más lento tarda más de esto</span></div>'+
    '<div class="rd-tile"><span class="rd-v">'+_rdSeg(g.servidor_ms)+'</span><span class="rd-l">De eso, esperando al servidor</span></div>'+
    '<div class="rd-tile"><span class="rd-v">'+g.lentas_pct+'%</span><span class="rd-l">Cargas de más de 5 s · '+g.cargas.toLocaleString('es')+' medidas</span></div>'+
  '</div>';
  // Por hora: una serie (el 10% más lento), barras del azul del CRM, valor al pasar el mouse.
  var mx=Math.max.apply(null,d.por_hora.map(function(h){ return h.p90_ms||0; }))||1;
  html+='<div class="ac-bloque"><h3 class="rd-h3">El 10% más lento, por hora del día</h3>'+
    '<div class="rd-barras" role="img" aria-label="Tiempo de carga del 10% más lento por hora; los valores están en la tabla de abajo">'+
    d.por_hora.map(function(h){
      var alto=Math.max(2,Math.round((h.p90_ms||0)*100/mx));
      return '<div class="rd-col" tabindex="0" data-tip="'+_escP(h.hora+':00 · '+_rdSeg(h.p90_ms)+' · '+h.cargas+' cargas')+'"><span class="rd-bar" style="height:'+alto+'%"></span><span class="rd-x">'+h.hora+'</span></div>';
    }).join('')+'</div><div class="rd-tip" id="rd-tip" hidden></div></div>';
  // Por pantalla
  html+='<div class="ac-bloque"><h3 class="rd-h3">Por pantalla</h3><div class="table-wrap"><table class="ptable"><thead><tr><th>Pantalla</th><th style="text-align:right">Cargas</th><th style="text-align:right">Típica</th><th style="text-align:right">10% más lento</th><th style="text-align:right">Servidor</th><th style="text-align:right">PC congelada</th><th></th></tr></thead><tbody>'+
    d.por_pagina.map(function(p){
      return '<tr><td><b>'+_escP(_rdPagina(p.pagina))+'</b></td><td class="rd-n">'+p.cargas+'</td><td class="rd-n">'+_rdSeg(p.mediana_ms)+'</td><td class="rd-n"><b>'+_rdSeg(p.p90_ms)+'</b></td><td class="rd-n">'+_rdSeg(p.servidor_ms)+'</td><td class="rd-n">'+_rdSeg(p.congelado_ms)+'</td><td>'+_rdChip(p.p90_ms)+'</td></tr>';
    }).join('')+'</tbody></table></div></div>';
  // Por equipo y persona: TODAS las personas activas del CRM agrupadas por su equipo,
  // tengan o no mediciones (así se ve a todo el mundo, no solo a los lentos).
  var stats={}; d.por_persona.forEach(function(p){ stats[String(p.username||'').toLowerCase()]=p; });
  var tstats={}; (d.por_team||[]).forEach(function(t){ tstats[t.team]=t; });
  var gente=_users.filter(function(u){ return _psActivo(u)&&!_psSin(u); }).map(function(u){ return {username:u.username, team:String(u.team||'').trim()||'Sin equipo'}; });
  d.por_persona.forEach(function(p){ if(!gente.some(function(g){ return String(g.username).toLowerCase()===String(p.username).toLowerCase(); })) gente.push({username:p.username, team:p.team||'Sin equipo'}); });
  var equipos={}; gente.forEach(function(g){ (equipos[g.team]=equipos[g.team]||[]).push(g); });
  var nombresEq=Object.keys(equipos).sort(function(a,b){ return a==='Sin equipo'?1:b==='Sin equipo'?-1:a.localeCompare(b,'es'); });
  var conDatos=gente.filter(function(g){ return stats[String(g.username).toLowerCase()]; }).length;
  html+='<div class="ac-bloque"><h3 class="rd-h3">Por equipo y persona</h3><p class="ac-sub" style="margin-bottom:10px">Todas las personas activas ('+gente.length+'; '+conDatos+' con mediciones en este periodo). «PC congelada» alto con servidor rápido = la PC está saturada (muchas ventanas o poca memoria), no el CRM.</p>'+
    '<div class="table-wrap"><table class="ptable rd-personas"><thead><tr><th>Persona</th><th>PC</th><th style="text-align:right">Cargas</th><th style="text-align:right">Típica</th><th style="text-align:right">10% más lento</th><th style="text-align:right">PC congelada</th><th></th></tr></thead><tbody>'+
    nombresEq.map(function(eq){
      var t=tstats[eq==='Sin equipo'?'Sin equipo':eq]||null;
      var filas=equipos[eq].sort(function(a,b){ return String(a.username).localeCompare(String(b.username),'es'); }).map(function(g){
        var p=stats[String(g.username).toLowerCase()];
        if(!p) return '<tr class="rd-sin"><td>'+_escP(g.username)+'</td><td class="rd-pc">—</td><td class="rd-n">0</td><td colspan="4" class="rd-pc">Sin mediciones en este periodo</td></tr>';
        return '<tr><td>'+_escP(p.username)+'</td><td class="rd-pc">'+_escP(_rdPc(p))+'</td><td class="rd-n">'+p.cargas+'</td><td class="rd-n">'+_rdSeg(p.mediana_ms)+'</td><td class="rd-n"><b>'+_rdSeg(p.p90_ms)+'</b></td><td class="rd-n">'+_rdSeg(p.congelado_ms)+'</td><td>'+_rdChip(p.p90_ms)+'</td></tr>';
      }).join('');
      return '<tr class="rd-eq"><th scope="rowgroup" colspan="2">'+_escP(eq)+' <small>'+equipos[eq].length+' pers.</small></th>'+
        (t?'<td class="rd-n">'+t.cargas+'</td><td class="rd-n">'+_rdSeg(t.mediana_ms)+'</td><td class="rd-n"><b>'+_rdSeg(t.p90_ms)+'</b></td><td class="rd-n">'+_rdSeg(t.congelado_ms)+'</td><td>'+_rdChip(t.p90_ms)+'</td>':'<td class="rd-n">0</td><td colspan="4"></td>')+'</tr>'+filas;
    }).join('')+'</tbody></table></div></div>';
  // Las cargas más lentas
  html+='<div class="ac-bloque"><h3 class="rd-h3">Las 15 cargas más lentas</h3><div class="table-wrap"><table class="ptable"><thead><tr><th>Cuándo</th><th>Persona</th><th>Pantalla</th><th style="text-align:right">Total</th><th style="text-align:right">Servidor</th><th style="text-align:right">PC congelada</th><th>Petición más lenta</th></tr></thead><tbody>'+
    d.peores.map(function(f){
      var l=(f.lentas||[])[0];
      return '<tr><td class="rg-cuando">'+_escP(f.created_at)+'</td><td>'+_escP(f.username)+'</td><td>'+_escP(_rdPagina(f.pagina))+'</td><td class="rd-n"><b>'+_rdSeg(f.total_ms)+'</b></td><td class="rd-n">'+_rdSeg(f.servidor_ms)+'</td><td class="rd-n">'+_rdSeg(f.congelado_ms)+'</td><td class="rd-pc">'+(l?_escP(l.url)+' · '+_rdSeg(l.ms):'—')+'</td></tr>';
    }).join('')+'</tbody></table></div></div>';
  cont.innerHTML=html;
}
document.addEventListener('click',function(e){
  var b=e.target.closest('#rd-dias .pm-chip'); if(!b) return;
  _rdDias=+b.dataset.dias;
  document.querySelectorAll('#rd-dias .pm-chip').forEach(function(x){ x.setAttribute('aria-pressed',String(x===b)); });
  rdCargar();
});
['mouseover','focusin'].forEach(function(ev){ document.addEventListener(ev,function(e){
  var c=e.target.closest&&e.target.closest('.rd-col'), tip=document.getElementById('rd-tip'); if(!tip) return;
  if(!c){ tip.hidden=true; return; }
  tip.textContent=c.dataset.tip; tip.hidden=false;
  var r=c.getBoundingClientRect(), pr=tip.parentElement.getBoundingClientRect();
  tip.style.left=Math.max(0,Math.min(r.left-pr.left+r.width/2-70,pr.width-140))+'px';
}); });

// Registro de cambios (GET /api/users/registro)
var _rgTipo='';
const RG_TIPOS={alta:'Alta',rol:'Rol',equipo:'Equipo',permisos:'Permisos',cuenta:'Cuenta',mercado:'Mercado'};
function _rgCuando(iso){
  if(!iso) return '—';
  var d=new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso)?iso:iso+'Z');
  if(isNaN(d)) return iso;
  var hoy=new Date(), ayer=new Date(); ayer.setDate(hoy.getDate()-1);
  var hm=d.toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit',hour12:false});
  if(d.toDateString()===hoy.toDateString()) return 'Hoy '+hm;
  if(d.toDateString()===ayer.toDateString()) return 'Ayer '+hm;
  return d.toLocaleDateString('es',{day:'numeric',month:'short'})+' '+hm;
}
async function rgCargar(){
  var body=document.getElementById('rg-lista');
  var res=await AUTH.sf('/api/users/registro'+(_rgTipo?'?tipo='+encodeURIComponent(_rgTipo):''));
  if(!res||!res.ok){ body.innerHTML='<tr><td colspan="5" class="ac-vacio">No se pudo cargar el registro. Recarga la página.</td></tr>'; return; }
  var items=((await res.json()).items)||[];
  body.innerHTML=items.map(function(x){
    return '<tr><td class="rg-cuando">'+_escP(_rgCuando(x.created_at))+'</td><td>'+_escP(x.actor)+'</td>'+
      '<td><span class="pm-tipo">'+_escP(RG_TIPOS[x.tipo]||x.tipo)+'</span></td><td><b>'+_escP(x.a_quien)+'</b></td><td>'+_escP(x.cambio)+'</td></tr>';
  }).join('')||'<tr><td colspan="5" class="ac-vacio">'+(_rgTipo?'No hay cambios de este tipo todavía.':'Todavía no hay cambios anotados. Aparecerán aquí en cuanto alguien edite una cuenta.')+'</td></tr>';
}
document.addEventListener('click',function(e){
  var b=e.target.closest('#rg-filtros .pm-chip'); if(!b) return;
  _rgTipo=b.dataset.tipo||'';
  document.querySelectorAll('#rg-filtros .pm-chip').forEach(function(x){ x.setAttribute('aria-pressed',String(x===b)); });
  rgCargar();
});

/* ── Init ── */
(async function init(){
  if(!AUTH.check())return;
  const user=AUTH.getUser();
  // Set top avatar
  var av=document.getElementById('top-user-av');
  if(av){ var n=user.name||user.username||'??'; av.textContent=n.trim().split(/\s+/).slice(0,2).map(function(w){ return w[0]||''; }).join('').toUpperCase()||'??'; }
  // Entra quien tiene «Gestionar usuarios» o «Gestionar roles y permisos» (Roles y
  // permisos). Sin acciones en la sesión, la regla anterior por rol.
  var ses=null; try{ ses=await window.__sesion; }catch(_){}
  var acc=ses&&ses.user&&ses.user.acciones;
  var permitido=Array.isArray(acc)?(acc.indexOf('usuarios.gestionar')>=0||acc.indexOf('roles.gestionar')>=0):isAdminRole(user.role);
  if(Array.isArray(acc)&&acc.indexOf('sistema.rendimiento')>=0) document.getElementById('pm-li-rendimiento').hidden=false;
  if(!permitido){
    document.querySelector('.main').innerHTML=`<div class="empty" style="height:70vh"><div class="empty-icon" style="font-size:3rem">🔒</div><span style="font-size:1rem;font-weight:700">Acceso restringido</span><span>Tu rol no tiene permiso para gestionar usuarios ni roles</span></div>`;
    return;
  }
  // Forzar búsqueda vacía al cargar (evita autofill/bfcache del browser)
  var si=document.getElementById('search-teams-input');
  if(si){ si.value=''; si.setAttribute('readonly',''); setTimeout(function(){ si.removeAttribute('readonly'); },200); }
  pmIr('rol:');
  pmCargarRbac();
  loadUsers();
  loadTeams();
})();

/* ══ TEAM KEBAB MENU ═══════════════════════════════════════════════ */
function _openTeamMenu(e, tid){
  e.stopPropagation();
  var dropdown=document.getElementById('menu_'+tid);
  if(!dropdown) return;
  var isOpen=dropdown.classList.contains('open');
  _closeAllMenus();
  if(!isOpen) dropdown.classList.add('open');
}
function _closeAllMenus(){
  document.querySelectorAll('.team-dropdown.open').forEach(function(d){ d.classList.remove('open'); });
}
document.addEventListener('click', function(){ _closeAllMenus(); });

/* ── Delete team (modal) ── */
var _deletingTeam='';
function deleteTeam(teamName){
  _deletingTeam=teamName;
  var usersInTeam=_users.filter(function(u){ return String(u.team||'').trim()===teamName; });
  document.getElementById('dt-team-name').textContent=teamName;
  document.getElementById('dt-count').textContent=usersInTeam.length+' miembro(s)';
  var inp=document.getElementById('dt-confirm-input');
  inp.value='';
  document.getElementById('dt-confirm-btn').disabled=true;
  inp.oninput=function(){
    document.getElementById('dt-confirm-btn').disabled=inp.value.trim().toUpperCase()!==teamName.toUpperCase();
  };
  openModal('modal-delete-team');
}
async function confirmDeleteTeam(){
  var inp=document.getElementById('dt-confirm-input');
  if(inp.value.trim().toUpperCase()!==_deletingTeam.toUpperCase()){ toast('El nombre no coincide','err'); return; }
  closeModal('modal-delete-team');
  var usersInTeam=_users.filter(function(u){ return String(u.team||'').trim()===_deletingTeam; });
  var ok=0;
  for(var i=0;i<usersInTeam.length;i++){
    var u=usersInTeam[i];
    var res=await AUTH.sf('/api/users/'+(u.id||u._id)+'/role',{
      method:'PUT',
      body:JSON.stringify({ role:u.role||'Agente', team:'', supervisor:'' })
    });
    if(res&&res.ok) ok++;
  }
  _customTeams=_customTeams.filter(function(t){ return t!==_deletingTeam; });
  toast('Equipo "'+_deletingTeam+'" eliminado — '+ok+' usuario(s) sin equipo','ok');
  _deletingTeam='';
  loadUsers();
}

/* ══ DRAG & DROP ══════════════════════════════════════════════════ */
var _ddUserId=null;
function _dragStart(e,userId){ _ddUserId=userId; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',String(userId)); setTimeout(function(){ e.target.classList.add('is-dragging'); },0); }
function _dragEnd(e){ e.target.classList.remove('is-dragging'); document.querySelectorAll('.tcard.drop-target').forEach(function(c){ c.classList.remove('drop-target'); }); }
function _dragOver(e,card){ e.preventDefault(); e.dataTransfer.dropEffect='move'; if(!card.classList.contains('drop-target')) card.classList.add('drop-target'); }
function _dragLeave(e,card){ if(!card.contains(e.relatedTarget)) card.classList.remove('drop-target'); }
async function _dragDrop(e,card,teamName){
  e.preventDefault();
  card.classList.remove('drop-target');
  var userId=e.dataTransfer.getData('text/plain')||_ddUserId;
  _ddUserId=null;
  if(!userId) return;
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u){ toast('Usuario no encontrado','err'); return; }
  if(String(u.team||'').trim()===teamName){ toast(capFirst(u.username||u.name)+' ya está en este equipo','warn'); return; }
  var teamData=_teams.find(function(t){ return t.value===teamName; });
  var newSupervisor=(teamData&&teamData.supervisorKey)?teamData.supervisorKey:'';
  var res=await AUTH.sf('/api/users/'+(u.id||u._id)+'/role',{ method:'PUT', body:JSON.stringify({ role:u.role||'Agente', team:teamName, supervisor:newSupervisor }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(res.ok&&data.success!==false){ toast('✓ '+capFirst(u.username||u.name)+' → '+teamName+(newSupervisor?' (Sup: '+newSupervisor+')':''),'ok'); loadUsers(); }
  else toast(data.message||'Error al mover agente','err');
}

/* ── Drop en panel Sin Equipo (quita del team) ── */
function _upDragOver(e){
  e.preventDefault();
  e.dataTransfer.dropEffect='move';
  document.getElementById('unassigned-panel').classList.add('drop-target');
}
function _upDragLeave(e){
  var panel=document.getElementById('unassigned-panel');
  if(!panel.contains(e.relatedTarget)) panel.classList.remove('drop-target');
}
async function _upDrop(e){
  e.preventDefault();
  var panel=document.getElementById('unassigned-panel');
  panel.classList.remove('drop-target');
  var userId=e.dataTransfer.getData('text/plain')||_ddUserId;
  _ddUserId=null;
  if(!userId) return;
  var u=_users.find(function(x){ return String(x.id||x._id)===String(userId); });
  if(!u){ toast('Usuario no encontrado','err'); return; }
  if(!String(u.team||'').trim()){ toast(capFirst(u.username||u.name)+' ya está sin equipo','warn'); return; }
  var res=await AUTH.sf('/api/users/'+(u.id||u._id)+'/role',{
    method:'PUT',
    body:JSON.stringify({ role:u.role||'Agente', team:'', supervisor:'' })
  });
  if(!res){ toast('Error de conexión','err'); return; }
  var data=await res.json();
  if(res.ok&&data.success!==false){ toast(capFirst(u.username||u.name)+' removido del equipo','ok'); loadUsers(); }
  else toast(data.message||'Error','err');
}

/* ── Limpiar buscador si el browser restaura desde caché ── */
window.addEventListener('pageshow', function(){
  var si=document.getElementById('search-teams-input');
  if(si&&si.value){ si.value=''; filterTeamsView(''); }
});

/* ── Keyboard shortcut ⌘K ── */
document.addEventListener('keydown',function(e){
  if((e.metaKey||e.ctrlKey)&&e.key==='k'){
    e.preventDefault();
    var inp=document.getElementById('md-search-input')||document.getElementById('search-teams-input');
    if(inp){ inp.focus(); inp.select(); }
  }
});

// ── Acciones de los botones generados (js/core/acciones.js) ──
function _menuRenombrarTeam(t){ _closeAllMenus(); openRenameTeamModal(t); }
function _menuEliminarTeam(t){ _closeAllMenus(); deleteTeam(t); }
function _permItemMarcar(el){ el.closest('.perm-item').classList.toggle('checked', el.checked); }
CRMAcciones.registrar(['showTeamDetail','_dragStart','_dragEnd','_dragOver','_dragLeave','_dragDrop',
  'openRoleModal','openAddSupervisorModal','openBackupModal','openPwdModal','removeFromTeam','_openTeamMenu',
  '_menuRenombrarTeam','_menuEliminarTeam','openTeamPermsModal','openRenameTeamModal','deleteTeam',
  'openAddAgentModal','openCreateTeamModal','openActivarModal','openDeleteModal','openMergeModal',
  'openPermsModal','psElegir','psCerrar','_permItemMarcar','_selectMergeSecondary','pmIr','openRolModal']);
