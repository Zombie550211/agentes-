"""Cambia los on*= restantes por CRMAcciones.attr. Uso: python migrar_resto.py <frontend>"""
import re, sys, os
os.chdir(sys.argv[1])
Q = '"'
def T(call): return "${" + call + "}"
def C(call): return "'+" + call + "+'"
def CS(call): return "' + " + call + " + '"

CAB = ("// Eventos de los elementos generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).\n"
       "var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;\n")

REGLAS = {
"js/inline/residencial-comisiones-2.js": dict(cab=True, reglas=[
 (500, "onclick=" + Q + "changeMonth(-1)" + Q, T("_acc('click','changeMonth',[-1])")),
 (502, "onclick=" + Q + "changeMonth(1)" + Q, T("_acc('click','changeMonth',[1])")),
 (509, "onclick=" + Q + "switchView('admin')" + Q, T("_acc('click','switchView',['admin'])")),
 (510, "onclick=" + Q + "switchView('agent')" + Q, T("_acc('click','switchView',['agent'])")),
 (550, "onclick=" + Q + "cycleAgentTipo('${agKey}')" + Q, T("_acc('click','cycleAgentTipo',[agKey])")),
 (713, "onclick=" + Q + "navAgent(-1)" + Q, T("_acc('click','navAgent',[-1])")),
 (717, "onclick=" + Q + "navAgent(1)" + Q, T("_acc('click','navAgent',[1])")),
 (722, "onchange=" + Q + "toggleExcluido('${payKey}',${agentData.comision})" + Q, T("_acc('change','toggleExcluido',[payKey,agentData.comision])")),
 (754, "oninput=" + Q + "updatePayKPIs('${payKey}',${agentData.comision})" + Q, T("_acc('input','updatePayKPIs',[payKey,agentData.comision])")),
 (758, "oninput=" + Q + "updatePayKPIs('${payKey}',${agentData.comision})" + Q, T("_acc('input','updatePayKPIs',[payKey,agentData.comision])")),
 (974, "onmouseenter=" + Q + "dcbProdHover(${i})" + Q, T("_acc('mouseenter','dcbProdHover',[i])")),
 (974, "onmouseleave=" + Q + "dcbProdLeave()" + Q, T("_acc('mouseleave','dcbProdLeave')")),
 (979, "onclick=" + Q + "dcbToggleOtros(event)" + Q, T("_acc('click','dcbToggleOtros',[_accEV])")),
 (981, "onmouseenter=" + Q + "dcbProdHover(${i})" + Q, T("_acc('mouseenter','dcbProdHover',[i])")),
 (981, "onmouseleave=" + Q + "dcbProdLeave()" + Q, T("_acc('mouseleave','dcbProdLeave')")),
 (981, "'onclick=" + Q + "dcbToggleOtros(event)" + Q + "'", "_acc('click','dcbToggleOtros',[_accEV])"),
 (1115, "onclick=" + Q + "dcbGoMonth(${yms[i].y},${yms[i].m})" + Q, T("_acc('click','dcbGoMonth',[yms[i].y,yms[i].m])")),
 (1137, "onclick=" + Q + "dcbToggleTop();return false;" + Q, T("_acc('click','dcbToggleTop',null,{prevent:true})")),
], fin="""
CRMAcciones.registrar(['changeMonth','switchView','cycleAgentTipo','navAgent','toggleExcluido','updatePayKPIs',
  'dcbProdHover','dcbProdLeave','dcbToggleOtros','dcbGoMonth','dcbToggleTop']);
"""),
"js/inline/lineas-costumer-3.js": dict(cab=True, reglas=[
 (901, " onclick=" + Q + "event.stopPropagation();" + Q, ""),
 (919, "onclick=" + Q + "fcDescartar(${idx})" + Q, T("_acc('click','fcDescartar',[idx])")),
 (945, "onclick=" + Q + "fcVerPin(this)" + Q, T("_acc('click','fcVerPin',[_accEL])")),
 (961, "onchange=" + Q + "fcCambioEstado(this)" + Q, T("_acc('change','fcCambioEstado',[_accEL])")),
 (973, "onclick=" + Q + "fcLineas(${idx},-1)" + Q, T("_acc('click','fcLineas',[idx,-1])")),
 (973, "onclick=" + Q + "fcLineas(${idx},1)" + Q, T("_acc('click','fcLineas',[idx,1])")),
 (1004, "ondragover=" + Q + "event.preventDefault();event.stopPropagation();this.classList.add('fc-over');" + Q +
        " ondragleave=" + Q + "this.classList.remove('fc-over');" + Q +
        " ondrop=" + Q + "this.classList.remove('fc-over');_clImgDrop(event,this)" + Q,
        T("_acc('dragover','_fcZonaSobre',[_accEL],{prevent:true,stop:true})") +
        T("_acc('dragleave','_fcZonaFuera',[_accEL])") + T("_acc('drop','_fcZonaSoltar',[_accEV,_accEL])")),
 (1010, "onclick=" + Q + "event.stopPropagation();event.preventDefault();_clImgLightbox(this.src)" + Q,
        T("_acc('click','_fcImgVer',[_accEL],{stop:true,prevent:true})")),
 (1010, "onerror=" + Q + "this.style.display='none';var ph=this.parentElement.querySelector('.ile-img-ph');if(ph)ph.style.display='';" + Q,
        T("_acc('error','_fcImgRota',[_accEL])")),
 (1012, "onclick=" + Q + "event.stopPropagation();event.preventDefault();_clImgRemove(this)" + Q,
        T("_acc('click','_clImgRemove',[_accEL],{stop:true,prevent:true})")),
 (1013, "onchange=" + Q + "_clImgSelect(event,this)" + Q, T("_acc('change','_clImgSelect',[_accEV,_accEL])")),
 (1024, "onchange=" + Q + "fcFechas(${idx})" + Q, T("_acc('change','fcFechas',[idx])")),
 (1030, "onchange=" + Q + "fcFechas(${idx})" + Q, T("_acc('change','fcFechas',[idx])")),
 (1043, "oninput=" + Q + "fcNotaEscrita(this)" + Q, T("_acc('input','fcNotaEscrita',[_accEL])")),
 (1043, "onkeydown=" + Q + "if(event.key==='Enter'){event.preventDefault();saveLeadNote('${docId}');}" + Q,
        T("_acc('keydown','_fcNotaTecla',[_accEV,docId])")),
 (1044, "onclick=" + Q + "saveLeadNote('${docId}')" + Q, T("_acc('click','saveLeadNote',[docId])")),
 (1096, "onchange=" + Q + "fcEstadoLinea(this)" + Q, T("_acc('change','fcEstadoLinea',[_accEL])")),
 (1183, "        // Agregar event listeners para expandir/colapsar",
        "        // El detalle frena sus clics para que no lleguen a otros listeners (antes onclick=\"event.stopPropagation()\"\n"
        "        // en .fc). Los botones de dentro siguen andando: js/core/acciones.js escucha en captura.\n"
        "        document.querySelectorAll('.details-row .fc').forEach(fc => fc.addEventListener('click', e => e.stopPropagation()));\n"
        "\n"
        "        // Agregar event listeners para expandir/colapsar"),
], fin="""
// ── Acciones de la ficha (js/core/acciones.js) ──
function _fcZonaSobre(el){ el.classList.add('fc-over'); }
function _fcZonaFuera(el){ el.classList.remove('fc-over'); }
function _fcZonaSoltar(ev, el){ el.classList.remove('fc-over'); _clImgDrop(ev, el); }
function _fcImgVer(el){ _clImgLightbox(el.src); }
function _fcImgRota(el){ el.style.display = 'none'; var ph = el.parentElement.querySelector('.ile-img-ph'); if (ph) ph.style.display = ''; }
function _fcNotaTecla(ev, docId){ if (ev.key === 'Enter') { ev.preventDefault(); saveLeadNote(docId); } }
CRMAcciones.registrar(['fcDescartar','fcVerPin','fcCambioEstado','fcLineas','_fcZonaSobre','_fcZonaFuera',
  '_fcZonaSoltar','_fcImgVer','_fcImgRota','_clImgRemove','_clImgSelect','fcFechas','fcNotaEscrita','_fcNotaTecla',
  'saveLeadNote','fcEstadoLinea','_clImgLightbox','_llamadaLineasFileSelect','_registrarLlamadaLineas',
  'openNoteModal','deleteLeadNote','_cerrarNotaModal']);
"""),
"js/inline/lineas-costumer-4.js": dict(cab=True, reglas=[
 (285, r"onclick=" + Q + r"_clImgLightbox(\'' + capUrl + '\')" + Q, CS("_acc('click','_clImgLightbox',[capUrl])")),
 (302, "onclick=" + Q + "this.nextElementSibling.click()" + Q, CS("_acc('click','_accClicSiguiente',[_accEL])")),
 (303, r"onchange=" + Q + r"_llamadaLineasFileSelect(event,\'' + leadId + '\')" + Q, CS("_acc('change','_llamadaLineasFileSelect',[_accEV,String(leadId)])")),
 (305, r"onclick=" + Q + r"_registrarLlamadaLineas(\'' + leadId + '\')" + Q, CS("_acc('click','_registrarLlamadaLineas',[String(leadId)])")),
 (398, r"onclick=" + Q + r"openNoteModal(\''+autorEscAttr+'\',\''+fechaEscAttr+'\',\''+textoEscAttr+'\')" + Q, C("_acc('click','openNoteModal',[autor,fecha,texto])")),
 (399, r"onclick=" + Q + r"event.stopPropagation();deleteLeadNote(\''+nid+'\',this)" + Q, C("_acc('click','deleteLeadNote',[String(nid),_accEL],{stop:true})")),
 (420, r"onclick=" + Q + r"var o=document.getElementById(\'_noteModalOverlay\');if(o)o.remove();document.removeEventListener(\'keydown\',window._noteKeyClose);" + Q,
       C("_acc('click','_cerrarNotaModal')")),
], fin="""
function _cerrarNotaModal(){ var o = document.getElementById('_noteModalOverlay'); if (o) o.remove(); document.removeEventListener('keydown', window._noteKeyClose); }
"""),
"js/inline/residencial-formulario-registro-8.js": dict(cab=True, reglas=[
 (91, "onclick=" + Q + "toggleChip(this)" + Q, CS("_acc('click','toggleChip',[_accEL])")),
 (102, r"onclick=" + Q + r"selectRadio(\'' + low + '\')" + Q, CS("_acc('click','selectRadio',[low])")),
], fin="""
CRMAcciones.registrar(['toggleChip','selectRadio']);
"""),
"js/ranking/ranking-page.js": dict(cab=False, reglas=[
 (164, "onerror=" + Q + "this.onerror=null;this.src='data:image/svg+xml;utf8,${fallbackSvg}'" + Q,
       T("CRMAcciones.attr('error','_accImgRespaldo',[CRMAcciones.EL,'data:image/svg+xml;utf8,'+fallbackSvg])")),
], fin=""),
"js/inline/residencial-ranking-agente-2.js": dict(cab=False, reglas=[
 (100, r"onerror=" + Q + r"this.parentNode.textContent=\''+esc(ini)+'\'" + Q, C("CRMAcciones.attr('error','_accImgTexto',[CRMAcciones.EL,ini])")),
], fin=""),
"js/estadisticas/semaforo-main.js": dict(cab=False, reglas=[
 (177, "onerror=" + Q + "this.onerror=null;this.remove();this.parentNode.textContent='${escapeAttr(initials)}'" + Q,
       T("CRMAcciones.attr('error','_accImgTexto',[CRMAcciones.EL,initials])")),
], fin=""),
"js/componentes/crm-notifications.js": dict(cab=False, reglas=[
 (102, r"onclick=" + Q + r"this.closest(\'.crm-notif-card\').remove()" + Q, "data-notif-cerrar=" + Q + "1" + Q),
], fin=""),
}

salida = {}
for path, cfg in REGLAS.items():
    raw = open(path, encoding="utf-8", newline="").read()
    lines = raw.split("\n")
    for n, old, new in cfg["reglas"]:
        l = lines[n - 1]
        assert l.count(old) == 1, f"{path}:{n} no coincide ({l.count(old)}): {old[:80]}\n  línea: {l.strip()[:220]}"
        lines[n - 1] = l.replace(old, new)
    txt = "\n".join(lines)
    if cfg["cab"]:
        i = 0
        while txt.startswith("//", i):
            i = txt.index("\n", i) + 1
        txt = txt[:i] + CAB + txt[i:]
    if cfg["fin"]:
        txt = txt.rstrip("\n") + "\n" + cfg["fin"]
    quedan = [m.group(0) for m in re.finditer(r"""\bon[a-z]+=(\\?'|")""", txt)
              if not txt[:m.start()].rsplit("\n", 1)[-1].lstrip().startswith("//")]
    assert not quedan, f"{path}: quedan {quedan}"
    salida[path] = txt

# Notificaciones: el botón ✕ se engancha directo (este script se carga en muchas páginas).
p = "js/componentes/crm-notifications.js"
ancla = "    getContainer().appendChild(card);"
assert salida[p].count(ancla) == 1
salida[p] = salida[p].replace(ancla,
    "    var cerrar = card.querySelector('[data-notif-cerrar]');\n"
    "    if (cerrar) cerrar.addEventListener('click', function () { card.remove(); });\n\n" + ancla)

for path, txt in salida.items():
    open(path, "w", encoding="utf-8", newline="").write(txt)
print("OK:", len(salida), "archivos sin on*=")
