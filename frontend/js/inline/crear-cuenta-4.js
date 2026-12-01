// crear-cuenta-4.js — extraído del <script> en línea de crear-cuenta.html.
// Eventos de los botones generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).
var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
let _catData = {}, _catEditingId = null;
async function loadCatalogos(){
  const res = await AUTH.sf('/api/catalogos');
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  _catData = (data && data.catalogos) || {};
  renderCatalogos();
}
function _catTipo(){ return document.getElementById('cat-tipo').value; }
function renderCatalogos(){
  const items = _catData[_catTipo()] || [];
  document.getElementById('cat-count').textContent = items.length;
  if(!items.length){
    document.getElementById('cat-list').innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--ink3);padding:24px">Sin valores en este catálogo</td></tr>';
    return;
  }
  document.getElementById('cat-list').innerHTML = items.map(function(it){
    return '<tr>'
      +'<td style="font-weight:700;color:var(--ink)">'+_escP(it.valor)+'</td>'
      +'<td>'+_escP(it.label||'—')+'</td>'
      +'<td style="text-align:right">#'+(it.orden||0)+'</td>'
      +'<td class="actions-cell">'
      +'<button class="btn btn-icon" title="Editar" '+_acc('click','editCat',[it.id])+'><i class="fas fa-pen"></i></button>'
      +'<button class="btn btn-icon danger" title="Eliminar" '+_acc('click','deleteCat',[it.id])+'><i class="fas fa-trash"></i></button>'
      +'</td>'
      +'</tr>';
  }).join('');
}
function editCat(id){
  const items = _catData[_catTipo()] || [];
  const it = items.find(x => x.id===id); if(!it) return;
  _catEditingId = id;
  document.getElementById('cat-valor').value = it.valor||'';
  document.getElementById('cat-label').value = it.label||'';
  document.getElementById('cat-orden').value = it.orden||0;
  document.getElementById('cat-form-title').textContent = 'Editar: '+it.valor;
}
function resetCatForm(){
  _catEditingId = null;
  ['cat-valor','cat-label','cat-orden'].forEach(function(id){ document.getElementById(id).value=''; });
  document.getElementById('cat-form-title').textContent = 'Agregar valor';
}
async function saveCat(){
  const valor = document.getElementById('cat-valor').value.trim();
  if(!valor){ toast('Valor requerido','err'); return; }
  const body = { tipo:_catTipo(), valor:valor, label:document.getElementById('cat-label').value.trim()||valor, orden:parseInt(document.getElementById('cat-orden').value)||0 };
  const res = _catEditingId
    ? await AUTH.sf('/api/catalogos/'+_catEditingId,{ method:'PUT', body:JSON.stringify(body) })
    : await AUTH.sf('/api/catalogos',{ method:'POST', body:JSON.stringify(body) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Guardado','ok'); resetCatForm(); loadCatalogos(); }
  else toast(data.message||'Error al guardar','err');
}
async function deleteCat(id){
  if(!confirm('¿Eliminar este valor del catálogo?')) return;
  const res = await AUTH.sf('/api/catalogos/'+id,{ method:'DELETE' });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Eliminado','ok'); loadCatalogos(); }
  else toast(data.message||'Error al eliminar','err');
}

/* ── Accesos: administradores, roles y restricción por mercado ── */
const PERMS_QUE_SE_APLICAN=['admin:full','market:restrict_view'];
const ROLES_INFO=[
  { match:['administrador','admin'], nombre:'Administrador', puede:'Todo el CRM, incluida esta página: crea y edita usuarios, cambia roles, ve, edita y elimina todos los leads.' },
  { match:['backoffice'], nombre:'Backoffice', puede:'Ve y edita los leads de todos los equipos y exporta datos. No entra a esta página.' },
  { match:['rol_icon'], nombre:'Rol Icon', puede:'Igual que Backoffice, para el equipo ICON.' },
  { match:['supervisor'], nombre:'Supervisor', puede:'Ve y edita los leads de su equipo y sus reportes.' },
  { match:['supervisor team lineas'], nombre:'Supervisor Team Líneas', puede:'Ve, edita y gestiona las líneas de su equipo. En Transferencias maneja la cola: da prioridad, pausa, cambia el status y saca agentes de la cola.' },
  { match:['agente','vendedor'], nombre:'Agente / vendedor', puede:'Solo sus propios leads.' },
  { match:['lineas-agentes'], nombre:'Líneas Agentes', puede:'Sus propias líneas y el formulario de Líneas.' },
];
var _acAssign=[], _acMercados=[];
function _acPerms(u){ var p=u.permissions; if(typeof p==='string'){ try{ p=JSON.parse(p); }catch(_){ p=[]; } } return Array.isArray(p)?p:[]; }
function _acActivo(u){ return String(u.active)!=='0' && u.active!==false; }
function _acGenerica(u){ return /^(admin|[a-z]+\s*\d+)$/i.test(String(u.username||'').trim()); }
async function loadAccesos(){
  if(!_users.length) await loadUsers();
  const [aRes,mRes]=await Promise.all([
    AUTH.sf('/api/permission-assignments'),
    AUTH.sf('/api/catalogos/mercado'),
  ]);
  _acAssign = aRes&&aRes.ok ? (((await aRes.json()).items)||[]).filter(function(a){ return a.perm_key==='market:restrict_view'; }) : [];
  _acMercados = mRes&&mRes.ok ? (((await mRes.json()).items)||[]) : [];
  renderAcAdmins(); renderAcMarket();
  var sel=document.getElementById('ac-mk-mercado');
  sel.innerHTML=_acMercados.map(function(m){ return '<option value="'+_escP(m.valor)+'">'+_escP(m.label||m.valor)+'</option>'; }).join('');
  acFillMkDestino();
}
function renderAcAdmins(){
  const admins=_users.filter(function(u){ return _acActivo(u) && (isAdminRole(u.role) || _acPerms(u).indexOf('admin:full')>=0); })
    .sort(function(a,b){ return String(a.username).localeCompare(String(b.username)); });
  let avisos=0;
  document.getElementById('ac-admin-list').innerHTML = admins.map(function(u){
    const porRol=isAdminRole(u.role);
    const flags=[];
    if(_acGenerica(u)) flags.push('<span class="ac-flag"><i class="fas fa-user-secret" aria-hidden="true"></i> Cuenta genérica</span>');
    if(!String(u.team||'').trim()) flags.push('<span class="ac-flag"><i class="fas fa-user-slash" aria-hidden="true"></i> Sin equipo</span>');
    if(flags.length) avisos++;
    return '<tr>'
      +'<td><b>'+_escP(u.username)+'</b></td>'
      +'<td>'+_escP(u.team||'—')+'</td>'
      +'<td class="ac-via">'+(porRol?'Rol Administrador':'Permiso «admin:full» (rol '+_escP(u.role)+')')+'</td>'
      +'<td>'+(flags.join('')||'<span class="ac-ok">—</span>')+'</td>'
      +'<td style="text-align:right"><button class="btn btn-ghost btn-sm" '+_acc('click','openRoleModal',[String(u.id)])+'><i class="fas fa-id-badge"></i> Cambiar rol</button></td>'
    +'</tr>';
  }).join('') || '<tr><td colspan="5" class="ac-vacio">Nadie tiene acceso total.</td></tr>';
  document.getElementById('ac-admin-count').textContent=admins.length;
  document.querySelector('.ac-cifra').classList.toggle('alerta', avisos>0);
}
function renderAcRoles(){
  const activos=_users.filter(_acActivo);
  const usados=new Set();
  const filas=ROLES_INFO.map(function(r){
    const n=activos.filter(function(u){ const k=String(u.role||'').toLowerCase().trim(); if(r.match.indexOf(k)>=0){ usados.add(u.id); return true; } return false; }).length;
    return '<tr><td class="ac-rol">'+_escP(r.nombre)+'</td><td style="text-align:right;font-variant-numeric:tabular-nums">'+n+'</td><td class="ac-puede">'+_escP(r.puede)+'</td></tr>';
  });
  const otros=activos.filter(function(u){ return !usados.has(u.id); });
  if(otros.length){
    const nombres=[...new Set(otros.map(function(u){ return u.role||'(vacío)'; }))].join(', ');
    filas.push('<tr><td class="ac-rol">Otros roles</td><td style="text-align:right">'+otros.length+'</td><td class="ac-puede"><span class="ac-flag">Rol sin descripción: '+_escP(nombres)+'</span></td></tr>');
  }
  document.getElementById('ac-roles-list').innerHTML=filas.join('');
}
function _acNombreDestino(a){
  if(a.scope_type==='team') return a.scope_value;
  const u=_users.find(function(x){ return String(x.id)===String(a.scope_value); });
  return u?u.username:('Usuario #'+a.scope_value);
}
function renderAcMarket(){
  const activos=_acAssign.filter(function(a){ return a.enabled; });
  document.getElementById('ac-mk-list').innerHTML = activos.map(function(a){
    const mer=(a.config&&a.config.mercado)||'—';
    return '<tr><td><b>'+_escP(_acNombreDestino(a))+'</b></td><td>'+(a.scope_type==='team'?'Equipo':'Usuario')+'</td><td>'+_escP(mer)+'</td>'
      +'<td style="text-align:right"><button class="btn btn-ghost btn-sm" '+_acc('click','acDeleteMarket',[a.id])+'><i class="fas fa-times"></i> Quitar restricción</button></td></tr>';
  }).join('') || '<tr><td colspan="4" class="ac-vacio">Nadie tiene restricción: todos ven todos los mercados que les permite su rol.</td></tr>';
}
function acFillMkDestino(){
  const tipo=document.getElementById('ac-mk-tipo').value;
  const sel=document.getElementById('ac-mk-destino');
  if(tipo==='team'){
    const teams=[...new Set(_users.map(function(u){ return String(u.team||'').trim(); }).filter(Boolean))].sort();
    sel.innerHTML=teams.map(function(t){ return '<option value="'+_escP(t)+'">'+_escP(t)+'</option>'; }).join('');
  } else {
    sel.innerHTML=_users.filter(_acActivo).sort(function(a,b){ return String(a.username).localeCompare(String(b.username)); })
      .map(function(u){ return '<option value="'+u.id+'">'+_escP(u.username)+' · '+_escP(u.role)+'</option>'; }).join('');
  }
}
async function acSaveMarket(){
  const body={ perm_key:'market:restrict_view', scope_type:document.getElementById('ac-mk-tipo').value,
    scope_value:document.getElementById('ac-mk-destino').value, enabled:true,
    config:{ mercado:document.getElementById('ac-mk-mercado').value } };
  if(!body.scope_value||!body.config.mercado){ toast('Elegí a quién y qué mercado','err'); return; }
  const res=await AUTH.sf('/api/permission-assignments',{ method:'PUT', body:JSON.stringify(body) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data=await res.json();
  if(res.ok&&data.success!==false){ toast('Restricción guardada','ok'); loadAccesos(); }
  else toast(data.detail||data.message||'Error al guardar','err');
}
async function acDeleteMarket(id){
  if(!confirm('¿Quitar esta restricción? Volverá a ver todos los mercados que le permite su rol.')) return;
  const res=await AUTH.sf('/api/permission-assignments/'+id,{ method:'DELETE' });
  if(!res){ toast('Error de conexión','err'); return; }
  if(res.ok){ toast('Restricción quitada','ok'); loadAccesos(); } else toast('Error al quitar','err');
}

/* ── Catálogo técnico de permisos ── */
var _permDefs=[], _pdEditingId=null;
const PERM_SCOPE_LABEL={ user:'Por usuario', team:'Por equipo', both:'Usuario o equipo' };
async function loadPermissionDefs(){
  const res = await AUTH.sf('/api/permission-defs');
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  _permDefs = (data && data.items) || [];
  renderPermDefs();
}
function renderPermDefs(){
  const groups={};
  _permDefs.forEach(function(p){ (groups[p.group_name]=groups[p.group_name]||[]).push(p); });
  const html = Object.keys(groups).sort().map(function(g){
    return '<div class="perm-group-title" style="margin-top:16px">'+_escP(g)+'</div>'
      + groups[g].map(function(p){
        // Etiqueta honesta: la columna `enforced` marca como activas las 17 claves clásicas,
        // pero solo estas dos las revisa el código (deps.rol_efectivo y permissions.py).
        const badge = PERMS_QUE_SE_APLICAN.indexOf(p.perm_key)>=0
          ? '<span class="pd-badge on" title="El CRM revisa esta clave">Se aplica</span>'
          : p.is_system
            ? '<span class="pd-badge uso" title="Se rellena según el rol; ninguna pantalla la revisa">Sin efecto hoy</span>'
            : '<span class="pd-badge off" title="Creado desde el catálogo, aún sin lógica programada">Sin programar</span>';
        const lock = p.is_system;
        return '<div class="pd-row">'
          +'<div class="pd-row-main">'
            +'<div class="pd-row-label">'+_escP(p.label)+' <span class="form-hint">('+_escP(p.perm_key)+' · '+PERM_SCOPE_LABEL[p.scope]+')</span></div>'
            +(p.description?'<div class="pd-row-desc">'+_escP(p.description)+'</div>':'')
          +'</div>'
          + badge
          +'<label style="display:inline-flex;align-items:center;gap:5px;font-size:.68rem;color:var(--ink3);cursor:pointer">'
            +'<input type="checkbox" '+(p.active?'checked':'')+' '+_acc('change','togglePermDefActive',[p.id,_accCHK])+'/> Activo</label>'
          +'<button class="btn btn-icon" title="Editar" '+_acc('click','editPermDef',[p.id])+'><i class="fas fa-pen"></i></button>'
          +'<button class="btn btn-icon danger" title="'+(lock?'Permiso del sistema: no se puede eliminar':'Eliminar')+'" '+(lock?'disabled style="opacity:.35;cursor:not-allowed"':_acc('click','deletePermDef',[p.id]))+'><i class="fas fa-trash"></i></button>'
        +'</div>';
      }).join('');
  }).join('');
  document.getElementById('pd-list').innerHTML = html || '<div class="form-hint">Sin permisos aún</div>';
  document.getElementById('pd-count').textContent = _permDefs.length;
}
function resetPermDefForm(){
  _pdEditingId=null;
  ['pd-key','pd-label','pd-description'].forEach(function(id){ document.getElementById(id).value=''; });
  document.getElementById('pd-group').value='General';
  document.getElementById('pd-scope').value='user';
  document.getElementById('pd-key').disabled=false;
  document.getElementById('pd-form-title').textContent='Nuevo permiso';
}
function editPermDef(id){
  const p=_permDefs.find(function(x){ return x.id===id; }); if(!p) return;
  _pdEditingId=id;
  document.getElementById('pd-key').value=p.perm_key;
  document.getElementById('pd-key').disabled=true; // la key no se cambia en edición
  document.getElementById('pd-label').value=p.label||'';
  document.getElementById('pd-description').value=p.description||'';
  document.getElementById('pd-group').value=p.group_name||'General';
  document.getElementById('pd-scope').value=p.scope||'user';
  document.getElementById('pd-form-title').textContent='Editar: '+p.label;
  document.getElementById('pd-key').scrollIntoView({behavior:'smooth',block:'center'});
}
async function savePermDef(){
  const key=document.getElementById('pd-key').value.trim();
  const label=document.getElementById('pd-label').value.trim();
  if(!key||!label){ toast('Key y nombre son requeridos','err'); return; }
  const body={
    perm_key:key, label:label,
    description:document.getElementById('pd-description').value.trim(),
    group_name:document.getElementById('pd-group').value.trim()||'General',
    scope:document.getElementById('pd-scope').value,
  };
  const res = _pdEditingId
    ? await AUTH.sf('/api/permission-defs/'+_pdEditingId,{ method:'PUT', body:JSON.stringify(body) })
    : await AUTH.sf('/api/permission-defs',{ method:'POST', body:JSON.stringify(body) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Guardado','ok'); resetPermDefForm(); loadPermissionDefs(); }
  else toast(data.message||'Error al guardar','err');
}
async function togglePermDefActive(id,active){
  const res = await AUTH.sf('/api/permission-defs/'+id,{ method:'PUT', body:JSON.stringify({active:active}) });
  if(!res){ toast('Error de conexión','err'); loadPermissionDefs(); return; }
  const data = await res.json();
  if(!(res.ok && data.success!==false)){ toast(data.message||'Error','err'); loadPermissionDefs(); }
}
async function deletePermDef(id){
  if(!confirm('¿Eliminar este permiso del catálogo?')) return;
  const res = await AUTH.sf('/api/permission-defs/'+id,{ method:'DELETE' });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Eliminado','ok'); loadPermissionDefs(); }
  else toast(data.message||'Error al eliminar','err');
}

/* Ideas estáticas de futuros permisos: qué harían, dónde y a quién afectarían */
const PERM_SUGGESTIONS=[
  { key:'billing:read_only', label:'Solo lectura en Facturación', group:'Facturación', scope:'both',
    desc:'El usuario/equipo puede ver Facturación pero no editar montos ni status.',
    meta:'Actuaría en: Facturación residencial y líneas · Afectaría a: roles Agente/Backoffice que hoy pueden editar.' },
  { key:'commissions:hide', label:'Ocultar comisiones a agentes', group:'Comisiones', scope:'user',
    desc:'Oculta los montos de comisión en las pantallas de Comisiones para el usuario.',
    meta:'Actuaría en: Comisiones residencial y líneas · Afectaría a: Agentes (no a Supervisores/Admin).' },
  { key:'export:daily_limit', label:'Límite diario de exportaciones', group:'Admin', scope:'user',
    desc:'Bloquea exportar datos después de N descargas en el mismo día.',
    meta:'Actuaría en: cualquier botón de exportar (leads, ranking, líneas) · Afectaría a: usuarios con export:data.' },
  { key:'leads:date_range', label:'Restringir por rango de fechas', group:'General', scope:'both',
    desc:'El usuario/equipo solo ve leads dentro de un rango de fechas configurado (ej. últimos 30 días).',
    meta:'Actuaría en: Leads/Ventas, Estadísticas · Afectaría a: equipos temporales o de soporte externo.' },
];
function renderPermSuggestions(){
  const box=document.getElementById('pd-suggestions'); if(!box) return;
  box.innerHTML = PERM_SUGGESTIONS.map(function(s,i){
    return '<div class="pd-suggestion-card">'
      +'<div class="pd-suggestion-title">'+_escP(s.label)+'</div>'
      +'<div class="pd-suggestion-desc">'+_escP(s.desc)+'</div>'
      +'<div class="pd-suggestion-meta">'+_escP(s.meta)+'</div>'
      +'<button class="btn btn-ghost btn-sm" '+_acc('click','applyPermSuggestion',[i])+'><i class="fas fa-plus"></i> Crear este permiso</button>'
    +'</div>';
  }).join('');
}
function applyPermSuggestion(i){
  const s=PERM_SUGGESTIONS[i]; if(!s) return;
  resetPermDefForm();
  document.getElementById('pd-key').value=s.key;
  document.getElementById('pd-label').value=s.label;
  document.getElementById('pd-description').value=s.desc;
  document.getElementById('pd-group').value=s.group;
  document.getElementById('pd-scope').value=s.scope;
  document.getElementById('pd-key').scrollIntoView({behavior:'smooth',block:'center'});
  toast('Revisá los datos y guardá para crearlo (quedará "solo informativo")','ok');
}

/* ── Permisos del equipo (modal desde el panel de detalle) ── */
var _tpTeam='', _tpMercados=[];
async function openTeamPermsModal(teamName){
  _tpTeam=teamName;
  document.getElementById('tp-team-name').textContent=teamName;
  document.getElementById('tp-body').innerHTML='<div class="form-hint">Cargando…</div>';
  openModal('modal-team-perms');

  const [defsRes, assignRes, catRes] = await Promise.all([
    AUTH.sf('/api/permission-defs'),
    AUTH.sf('/api/permission-assignments?scope_type=team&scope_value='+encodeURIComponent(teamName)),
    AUTH.sf('/api/catalogos/mercado'),
  ]);
  const defs = defsRes ? ((await defsRes.json()).items||[]) : [];
  const assignments = assignRes ? ((await assignRes.json()).items||[]) : [];
  _tpMercados = catRes ? ((await catRes.json()).items||[]) : [];

  const teamDefs = defs.filter(function(d){ return d.active && (d.scope==='team'||d.scope==='both'); });
  const byKey={}; assignments.forEach(function(a){ byKey[a.perm_key]=a; });

  if(!teamDefs.length){ document.getElementById('tp-body').innerHTML='<div class="form-hint">Todavía no hay permisos con alcance "por equipo" en el catálogo.</div>'; return; }

  document.getElementById('tp-body').innerHTML = teamDefs.map(function(d){
    const a = byKey[d.perm_key];
    const on = !!(a && a.enabled);
    const mercadoVal = (a && a.config && a.config.mercado) || '';
    let extra='';
    if(d.perm_key==='market:restrict_view'){
      const opts = _tpMercados.map(function(m){ return '<option value="'+_escP(m.valor)+'" '+(m.valor===mercadoVal?'selected':'')+'>'+_escP(m.label||m.valor)+'</option>'; }).join('');
      extra = '<select class="form-input" id="tp-mercado-'+_escP(d.perm_key)+'" style="max-width:220px;margin-top:8px;'+(on?'':'display:none')+'" '+_acc('change','saveTeamPerm',[d.perm_key,true])+'><option value="">— Selecciona mercado —</option>'+opts+'</select>';
    }
    return '<div class="pd-row" style="flex-direction:column;align-items:stretch;gap:6px">'
      +'<div style="display:flex;align-items:center;gap:10px">'
        +'<div class="pd-row-main">'
          +'<div class="pd-row-label">'+_escP(d.label)+'</div>'
          +(d.description?'<div class="pd-row-desc">'+_escP(d.description)+'</div>':'')
        +'</div>'
        +'<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">'
          +'<input type="checkbox" '+(on?'checked':'')+' '+_acc('change','onToggleTeamPerm',[d.perm_key,_accCHK])+'/> Activo</label>'
      +'</div>'
      +extra
    +'</div>';
  }).join('');
}
function onToggleTeamPerm(permKey,checked){
  const sel=document.getElementById('tp-mercado-'+permKey);
  if(sel) sel.style.display = checked?'':'none';
  if(permKey==='market:restrict_view' && checked && sel && !sel.value) return; // espera a que elija mercado
  saveTeamPerm(permKey,checked);
}
async function saveTeamPerm(permKey,enabled){
  const body={ perm_key:permKey, scope_type:'team', scope_value:_tpTeam, enabled:enabled };
  const sel=document.getElementById('tp-mercado-'+permKey);
  if(sel && sel.value) body.config={ mercado:sel.value };
  const res = await AUTH.sf('/api/permission-assignments',{ method:'PUT', body:JSON.stringify(body) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false) toast('Permiso del equipo actualizado','ok');
  else toast(data.message||'Error','err');
}

/* ── Rotación de fines de semana ── */
var _wkTeams = [];   // equipos de venta residencial (checkboxes)
var _wkCycle = [];   // [{sat:[...], sun:[...]}]
async function loadRotation(){
  try{
    var tr = await AUTH.sf('/api/teams?seccion=residencial&sales=1');
    var td = tr ? await tr.json() : null;
    _wkTeams = ((td && td.teams) ? td.teams : []).map(function(t){ return t.value || t; });
    var rr = await AUTH.sf('/api/weekend-rotation');
    var rd = rr ? await rr.json() : null;
    var cfg = (rd && rd.config) || { anchor:'', cycle:[] };
    var an = document.getElementById('wk-anchor'); if(an) an.value = cfg.anchor || '';
    _wkCycle = (cfg.cycle || []).map(function(e){ return { sat:(e.sat||[]).slice(), sun:(e.sun||[]).slice() }; });
    if(!_wkCycle.length) _wkCycle = [{ sat:[], sun:[] }];
    renderCycle();
  }catch(e){ toast('Error cargando la rotación','err'); }
}
function _teamChecks(dayArr, wi, day){
  return _wkTeams.map(function(tm){
    var on = dayArr.some(function(x){ return String(x).toUpperCase() === String(tm).toUpperCase(); });
    return '<label class="wk-chip">'
      + '<input type="checkbox" class="wk-chk" data-wi="'+wi+'" data-day="'+day+'" value="'+String(tm).replace(/"/g,'&quot;')+'"'+(on?' checked':'')+'> '+tm+'</label>';
  }).join('');
}
function renderCycle(){
  var box = document.getElementById('wk-cycle'); if(!box) return;
  box.innerHTML = _wkCycle.map(function(e, i){
    return '<div class="wk-card">'
      + '<div class="wk-card-head">'
        + '<span class="wk-card-title">Finde '+(i+1)+'</span>'
        + (_wkCycle.length>1 ? '<button class="btn btn-icon danger" title="Quitar" '+_acc('click','removeWeekend',[i])+'><i class="fas fa-trash"></i></button>' : '')
      + '</div>'
      + '<div class="wk-day-block"><div class="wk-day-label"><i class="fas fa-calendar-day"></i> Sábado</div><div class="wk-chips">'+_teamChecks(e.sat,i,'sat')+'</div></div>'
      + '<div class="wk-day-block"><div class="wk-day-label"><i class="fas fa-calendar-day"></i> Domingo</div><div class="wk-chips">'+_teamChecks(e.sun,i,'sun')+'</div></div>'
    + '</div>';
  }).join('');
  var hint = document.getElementById('wk-hint');
  if(hint) hint.textContent = _wkCycle.length + ' fin(es) de semana en el ciclo — se repite en orden desde el sábado de referencia.';
}
function _readCycle(){
  var cyc = _wkCycle.map(function(){ return { sat:[], sun:[] }; });
  document.querySelectorAll('#wk-cycle .wk-chk:checked').forEach(function(chk){
    var wi = parseInt(chk.getAttribute('data-wi'),10), day = chk.getAttribute('data-day');
    if(cyc[wi]) cyc[wi][day].push(chk.value);
  });
  return cyc;
}
function addWeekend(){ _wkCycle = _readCycle(); _wkCycle.push({ sat:[], sun:[] }); renderCycle(); }
function removeWeekend(i){ _wkCycle = _readCycle(); _wkCycle.splice(i,1); if(!_wkCycle.length) _wkCycle=[{sat:[],sun:[]}]; renderCycle(); }
async function saveRotation(){
  var anchor = (document.getElementById('wk-anchor').value || '').trim();
  if(!anchor){ toast('Elegí el sábado de referencia','err'); return; }
  var cycle = _readCycle();
  var res = await AUTH.sf('/api/weekend-rotation',{ method:'PUT', body:JSON.stringify({ anchor:anchor, cycle:cycle }) });
  if(!res){ toast('Error de conexión','err'); return; }
  var data = await res.json();
  if(res.ok && data.success!==false){ toast('Rotación guardada ✓','ok'); _wkCycle = cycle; }
  else toast(data.detail || data.message || 'Error al guardar','err');
}

CRMAcciones.registrar(['editCat','deleteCat','openRoleModal','acDeleteMarket','togglePermDefActive',
  'editPermDef','deletePermDef','applyPermSuggestion','saveTeamPerm','onToggleTeamPerm','removeWeekend']);
