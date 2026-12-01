"""Cambia los on*= de crear-cuenta-2.js y -4.js por CRMAcciones.attr. Uso: python migrar_permisos.py <frontend>"""
import re, sys, os
os.chdir(sys.argv[1])
T = "template"; C = "concat"
def w(kind, call):
    return "${" + call + "}" if kind == T else "'+" + call + "+'"

Q = '"'  # comilla doble, para cerrar los atributos sin pelear con el escape de Python

R2 = [  # (línea, viejo, nuevo)
 (195, r"onclick=" + Q + r"showTeamDetail(\''+teamName.replace(/\\/g,'\\\\').replace(/'/g,'\\\'')+'\')" + Q, w(C, "_acc('click','showTeamDetail',[teamName])")),
 (265, "ondragstart=" + Q + "_dragStart(event,'${uid}')" + Q, w(T, "_acc('dragstart','_dragStart',[_accEV,String(uid)])")),
 (266, "ondragend=" + Q + "_dragEnd(event)" + Q, w(T, "_acc('dragend','_dragEnd',[_accEV])")),
 (272, "onclick=" + Q + "openRoleModal('${uid}')" + Q, w(T, "_acc('click','openRoleModal',[String(uid)])")),
 (331, "onclick=" + Q + "openRoleModal('${supId}')" + Q, w(T, "_acc('click','openRoleModal',[String(supId)])")),
 (335, "onclick=" + Q + "openAddSupervisorModal('${teamName}')" + Q, w(T, "_acc('click','openAddSupervisorModal',[teamName])")),
 (338, r"""const agentsJson=JSON.stringify(agents.map(function(a){ return {name:a.username||a.name||''}; })).replace(/'/g,"\\'");""",
       "const agentsLista=agents.map(function(a){ return {name:a.username||a.name||''}; });"),
 (342, "onclick='openBackupModal(" + Q + "${teamName.replace(/" + Q + "/g,'&quot;')}" + Q + ",${agentsJson})'", w(T, "_acc('click','openBackupModal',[teamName,agentsLista])")),
 (346, "onclick='openBackupModal(" + Q + "${teamName.replace(/" + Q + "/g,'&quot;')}" + Q + ",${agentsJson})'", w(T, "_acc('click','openBackupModal',[teamName,agentsLista])")),
 (354, "ondragstart=" + Q + "_dragStart(event,'${aId}')" + Q, w(T, "_acc('dragstart','_dragStart',[_accEV,String(aId)])")),
 (355, "ondragend=" + Q + "_dragEnd(event)" + Q, w(T, "_acc('dragend','_dragEnd',[_accEV])")),
 (359, "onclick=" + Q + "openPwdModal('${aId}')" + Q, w(T, "_acc('click','openPwdModal',[String(aId)])")),
 (360, "onclick=" + Q + "removeFromTeam('${aId}')" + Q, w(T, "_acc('click','removeFromTeam',[String(aId)])")),
 (376, "ondragover=" + Q + "_dragOver(event,this)" + Q, w(T, "_acc('dragover','_dragOver',[_accEV,_accEL])")),
 (377, "ondragleave=" + Q + "_dragLeave(event,this)" + Q, w(T, "_acc('dragleave','_dragLeave',[_accEV,_accEL])")),
 (378, "ondrop=" + Q + "_dragDrop(event,this,'${teamName.replace(/'/g," + Q + r"\\'" + Q + ")}')" + Q, w(T, "_acc('drop','_dragDrop',[_accEV,_accEL,teamName])")),
 (386, "onclick=" + Q + "_openTeamMenu(event,'${tid}')" + Q, w(T, "_acc('click','_openTeamMenu',[_accEV,tid])")),
 (390, "onclick=" + Q + "_closeAllMenus();openRenameTeamModal('${teamName.replace(/'/g," + Q + r"\\'" + Q + ")}')" + Q, w(T, "_acc('click','_menuRenombrarTeam',[teamName])")),
 (392, "onclick=" + Q + "_closeAllMenus();deleteTeam('${teamName.replace(/'/g," + Q + r"\\'" + Q + ")}')" + Q, w(T, "_acc('click','_menuEliminarTeam',[teamName])")),
 (537, r"onclick=" + Q + r"showTeamDetail(\''+teamName.replace(/\\/g,'\\\\').replace(/'/g,'\\\'')+'\')" + Q, w(C, "_acc('click','showTeamDetail',[teamName])")),
 (567, r"onclick=" + Q + r"openTeamPermsModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openTeamPermsModal',[teamName])")),
 (568, r"onclick=" + Q + r"openRenameTeamModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openRenameTeamModal',[teamName])")),
 (569, r"onclick=" + Q + r"deleteTeam(\''+tnSafe+'\')" + Q, w(C, "_acc('click','deleteTeam',[teamName])")),
 (574, r"onclick=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddAgentModal',[teamName])")),
 (576, r"onfocus=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('focus','openAddAgentModal',[teamName])")),
 (577, r"onclick=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddAgentModal',[teamName])")),
 (601, r"ondragstart=" + Q + r"_dragStart(event,\''+uid+'\')" + Q, w(C, "_acc('dragstart','_dragStart',[_accEV,String(uid)])")),
 (602, "ondragend=" + Q + "_dragEnd(event)" + Q, w(C, "_acc('dragend','_dragEnd',[_accEV])")),
 (609, r"onclick=" + Q + r"event.stopPropagation();openRoleModal(\''+uid+'\')" + Q, w(C, "_acc('click','openRoleModal',[String(uid)],{stop:true})")),
 (633, "onclick=" + Q + "openCreateTeamModal()" + Q, w(C, "_acc('click','openCreateTeamModal')")),
 (658, r"ondragstart=" + Q + r"_dragStart(event,\''+aId+'\')" + Q, w(C, "_acc('dragstart','_dragStart',[_accEV,String(aId)])")),
 (659, "ondragend=" + Q + "_dragEnd(event)" + Q, w(C, "_acc('dragend','_dragEnd',[_accEV])")),
 (662, r"onclick=" + Q + r"removeFromTeam(\''+aId+'\')" + Q, w(C, "_acc('click','removeFromTeam',[String(aId)])")),
 (669, "ondragover=" + Q + "_dragOver(event,this)" + Q, w(C, "_acc('dragover','_dragOver',[_accEV,_accEL])")),
 (670, "ondragleave=" + Q + "_dragLeave(event,this)" + Q, w(C, "_acc('dragleave','_dragLeave',[_accEV,_accEL])")),
 (671, r"ondrop=" + Q + r"_dragDrop(event,this,\''+tnSafe+'\')" + Q, w(C, "_acc('drop','_dragDrop',[_accEV,_accEL,teamName])")),
 (678, r"onclick=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddAgentModal',[teamName])")),
 (724, r"onclick=" + Q + r"openTeamPermsModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openTeamPermsModal',[teamName])")),
 (725, r"onclick=" + Q + r"openRenameTeamModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openRenameTeamModal',[teamName])")),
 (726, r"onclick=" + Q + r"deleteTeam(\''+tnSafe+'\')" + Q, w(C, "_acc('click','deleteTeam',[teamName])")),
 (732, r"onclick=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddAgentModal',[teamName])")),
 (736, r"onfocus=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('focus','openAddAgentModal',[teamName])")),
 (737, r"onclick=" + Q + r"openAddAgentModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddAgentModal',[teamName])")),
 (754, r"""var agentsJson=JSON.stringify(agents.map(function(a){ return {name:a.username||a.name||''}; })).replace(/'/g,"\\'");""",
       "var agentsLista=agents.map(function(a){ return {name:a.username||a.name||''}; });"),
 (772, r"onclick=" + Q + r"openRoleModal(\''+supId+'\')" + Q, w(C, "_acc('click','openRoleModal',[String(supId)])")),
 (785, r"onclick=" + Q + r"openAddSupervisorModal(\''+tnSafe+'\')" + Q, w(C, "_acc('click','openAddSupervisorModal',[teamName])")),
 (800, r"onclick=\'openBackupModal(" + Q + "'+tnAttr+'" + Q + r",'+agentsJson+')\'", w(C, "_acc('click','openBackupModal',[teamName,agentsLista])")),
 (813, r"onclick=\'openBackupModal(" + Q + "'+tnAttr+'" + Q + r",'+agentsJson+')\'", w(C, "_acc('click','openBackupModal',[teamName,agentsLista])")),
 (844, r"onclick=" + Q + r"openRoleModal(\''+aId+'\')" + Q, w(C, "_acc('click','openRoleModal',[String(aId)])")),
 (846, r"onclick=" + Q + r"openActivarModal(\''+aId+'\')" + Q, w(C, "_acc('click','openActivarModal',[String(aId)])")),
 (847, r"onclick=" + Q + r"openPwdModal(\''+aId+'\')" + Q, w(C, "_acc('click','openPwdModal',[String(aId)])")),
 (848, r"onclick=" + Q + r"removeFromTeam(\''+aId+'\')" + Q, w(C, "_acc('click','removeFromTeam',[String(aId)])")),
 (1136, "onclick=" + Q + "psElegir(this.dataset.id)" + Q + " onkeydown=" + Q +
        r"if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();psElegir(this.dataset.id)}" + Q,
        w(C, "_acc('click','psElegir',[uid],{teclado:true})")),
 (1162, r"onclick=" + Q + r"'+fn+'(\''+uid+'\')" + Q, w(C, "_acc('click',fn,[uid])")),
 (1166, "onclick=" + Q + "psCerrar()" + Q, w(C, "_acc('click','psCerrar')")),
 (1238, r"onchange=" + Q + r"this.closest(\'.perm-item\').classList.toggle(\'checked\',this.checked)" + Q, w(C, "_acc('change','_permItemMarcar',[_accEL])")),
 (1589, r"onclick=" + Q + r"_selectMergeSecondary(\''+uid+'\')" + Q, w(C, "_acc('click','_selectMergeSecondary',[String(uid)])")),
 (1682, "onclick=" + Q + "pmIr(this.dataset.pm)" + Q, w(C, "_acc('click','pmIr',[k])")),
 (1765, "onclick=" + Q + "openRolModal(this.dataset.rol)" + Q, w(C, "_acc('click','openRolModal',[r.clave])")),
]
R4 = [
 (25, "onclick=" + Q + "editCat('+it.id+')" + Q, w(C, "_acc('click','editCat',[it.id])")),
 (26, "onclick=" + Q + "deleteCat('+it.id+')" + Q, w(C, "_acc('click','deleteCat',[it.id])")),
 (109, r"onclick=" + Q + r"openRoleModal(\''+u.id+'\')" + Q, w(C, "_acc('click','openRoleModal',[String(u.id)])")),
 (139, "onclick=" + Q + "acDeleteMarket('+a.id+')" + Q, w(C, "_acc('click','acDeleteMarket',[a.id])")),
 (202, "onchange=" + Q + "togglePermDefActive('+p.id+',this.checked)" + Q, w(C, "_acc('change','togglePermDefActive',[p.id,_accCHK])")),
 (203, "onclick=" + Q + "editPermDef('+p.id+')" + Q, w(C, "_acc('click','editPermDef',[p.id])")),
 (204, "'onclick=" + Q + "deletePermDef('+p.id+')" + Q + "'", "_acc('click','deletePermDef',[p.id])"),
 (286, "onclick=" + Q + "applyPermSuggestion('+i+')" + Q, w(C, "_acc('click','applyPermSuggestion',[i])")),
 (331, r"onchange=" + Q + r"saveTeamPerm(\''+d.perm_key.replace(/'/g," + Q + r"\\'" + Q + r")+'\',true)" + Q, w(C, "_acc('change','saveTeamPerm',[d.perm_key,true])")),
 (340, r"onchange=" + Q + r"onToggleTeamPerm(\''+d.perm_key.replace(/'/g," + Q + r"\\'" + Q + r")+'\',this.checked)" + Q, w(C, "_acc('change','onToggleTeamPerm',[d.perm_key,_accCHK])")),
 (393, "onclick=" + Q + "removeWeekend('+i+')" + Q, w(C, "_acc('click','removeWeekend',[i])")),
]
CAB = ("// Eventos de los botones generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).\n"
       "var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;\n")

def aplicar(path, reglas, extra_fin):
    lines = open(path, encoding="utf-8", newline="").read().split("\n")
    for n, old, new in reglas:
        l = lines[n - 1]
        assert l.count(old) == 1, f"{path}:{n} no coincide ({l.count(old)}): {old[:70]}\n  línea: {l.strip()[:200]}"
        lines[n - 1] = l.replace(old, new)
    txt = "\n".join(lines)
    cab_fin = txt.index("\n") + 1 if txt.startswith("//") else 0
    return txt[:cab_fin] + CAB + txt[cab_fin:].rstrip("\n") + "\n" + extra_fin

FIN2 = """
// ── Acciones de los botones generados (js/core/acciones.js) ──
function _menuRenombrarTeam(t){ _closeAllMenus(); openRenameTeamModal(t); }
function _menuEliminarTeam(t){ _closeAllMenus(); deleteTeam(t); }
function _permItemMarcar(el){ el.closest('.perm-item').classList.toggle('checked', el.checked); }
CRMAcciones.registrar(['showTeamDetail','_dragStart','_dragEnd','_dragOver','_dragLeave','_dragDrop',
  'openRoleModal','openAddSupervisorModal','openBackupModal','openPwdModal','removeFromTeam','_openTeamMenu',
  '_menuRenombrarTeam','_menuEliminarTeam','openTeamPermsModal','openRenameTeamModal','deleteTeam',
  'openAddAgentModal','openCreateTeamModal','openActivarModal','openDeleteModal','openMergeModal',
  'openPermsModal','psElegir','psCerrar','_permItemMarcar','_selectMergeSecondary','pmIr','openRolModal']);
"""
FIN4 = """
CRMAcciones.registrar(['editCat','deleteCat','openRoleModal','acDeleteMarket','togglePermDefActive',
  'editPermDef','deletePermDef','applyPermSuggestion','saveTeamPerm','onToggleTeamPerm','removeWeekend']);
"""
salida = {}
for p, reglas, fin in [("js/inline/crear-cuenta-2.js", R2, FIN2), ("js/inline/crear-cuenta-4.js", R4, FIN4)]:
    t = aplicar(p, reglas, fin)
    quedan = re.findall(r"""\son[a-z]+=[\\'"]""", t)
    assert not quedan, f"{p}: quedan {quedan}"
    salida[p] = t
for p, t in salida.items():
    open(p, "w", encoding="utf-8", newline="").write(t)
print("OK: crear-cuenta-2 y -4 sin on*=")
