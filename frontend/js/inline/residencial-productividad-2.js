// residencial-productividad-2.js — extraído del <script> en línea de estadisticas/productividad.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function(){
  'use strict';
  var C = { credentials:'include' };
  var DIAS = ['L','M','M','J','V','S','D'];
  var DIAS_LARGO = ['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
  var MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];

  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function isSupervisor(role){ return String(role||'').toLowerCase().indexOf('supervisor')>=0; }
  function normName(s){ return String(s||'').replace(/[._]+/g,' ').replace(/\s+/g,' ').trim().toLowerCase(); }
  function ymd(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function mondayOf(date){ var d=new Date(date); d.setHours(0,0,0,0); var wd=(d.getDay()+6)%7; d.setDate(d.getDate()-wd); return d; }
  function iniciales(n){ return String(n||'').split(/\s+/).filter(Boolean).map(function(w){return w[0];}).join('').toUpperCase().slice(0,2)||'?'; }
  async function jget(u){ try{ var r=await fetch(u,C); return r.ok?await r.json():null; }catch(e){ return null; } }

  var _teams=[], _agentsByTeam={}, _sold={}, _weekMonday=mondayOf(new Date());
  var _totSec={ residencial:0, lineas:0 };
  var _mode='check';            // 'check' = vendió ese día · 'num' = cantidad de ventas
  var _sec='residencial';       // pestaña visible
  try{ var g=sessionStorage.getItem('pf-seccion'); if(g==='lineas') _sec=g; }catch(e){}

  function addSale(agente, dateStr, n){
    var d=String(dateStr||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    var k=normName(agente); if(!k) return;
    var m=(_sold[k]||(_sold[k]=Object.create(null)));
    m[d]=(m[d]||0)+(n||1);
  }
  function agentCountOn(user, day){
    var k1=normName(user.name), k2=normName(user.username);
    return ((_sold[k1]&&_sold[k1][day])||0) + (k2!==k1?((_sold[k2]&&_sold[k2][day])||0):0);
  }

  // Equipos + miembros: cambian poco, se cargan una sola vez.
  // Los miembros salen del team asignado en Permisos (users.team), sea cual sea su rol:
  // así entran los supervisores que venden y quien tiene otro rol dentro de un team de
  // venta (p. ej. un administrador que vende en Líneas). Los suspendidos no salen.
  async function loadStatic(){
    var results = await Promise.all([
      jget('/api/teams?sales=1'),     // equipos de venta (resi + líneas)
      jget('/api/users/agents')       // usuarios con acceso al CRM
    ]);
    var teamsR=results[0], agentsR=results[1];

    _teams = ((teamsR&&teamsR.teams)||[]).slice().sort(function(a,b){
      return String(a.value||a).localeCompare(String(b.value||b));
    });

    _agentsByTeam={};
    ((agentsR&&agentsR.agents)||[]).forEach(function(u){
      if(Number(u.active)===0) return;
      var t=String(u.team||'').trim(); if(!t) return;
      (_agentsByTeam[t.toUpperCase()]||(_agentsByTeam[t.toUpperCase()]=[])).push(u);
    });
  }

  // Ventas de la semana visible: agregado liviano (solo conteos por agente/día).
  async function loadWeek(){
    var days=weekDates();
    var res = await jget('/api/productividad?start='+days[0]+'&end='+days[6]);
    _sold={}; _totSec={ residencial:0, lineas:0 };
    if(res){
      (res.residencial||[]).forEach(function(r){ addSale(r.agente, r.dia, r.n); _totSec.residencial+=Number(r.n)||0; });
      (res.lineas||[]).forEach(function(r){ addSale(r.agente, r.dia, r.n); _totSec.lineas+=Number(r.n)||0; });
    }
  }

  function weekDates(){
    var arr=[]; for(var i=0;i<7;i++){ var d=new Date(_weekMonday); d.setDate(d.getDate()+i); arr.push(ymd(d)); } return arr;
  }
  function fmtRange(){
    var end=new Date(_weekMonday); end.setDate(end.getDate()+6);
    return _weekMonday.getDate()+' '+MESES[_weekMonday.getMonth()]+' – '+end.getDate()+' '+MESES[end.getMonth()]+' '+end.getFullYear();
  }
  function esSemanaActual(){ return ymd(_weekMonday)===ymd(mondayOf(new Date())); }

  function miembros(team){
    var name=team.value||team;
    // Supervisores primero; después el resto, por nombre.
    return (_agentsByTeam[String(name).toUpperCase()]||[]).slice().sort(function(a,b){
      var sa=isSupervisor(a.role)?0:1, sb=isSupervisor(b.role)?0:1;
      if(sa!==sb) return sa-sb;
      return String(a.name||a.username||'').localeCompare(String(b.name||b.username||''));
    });
  }

  function teamCard(team){
    var name = team.value||team;
    var agents = miembros(team);
    var days = weekDates();
    var hoy = ymd(new Date());
    var iHoy = days.indexOf(hoy);
    var head = '<tr><th scope="col" class="pf-ag">Agente</th>'+
      DIAS.map(function(d,i){
        var f=new Date(_weekMonday); f.setDate(f.getDate()+i);
        return '<th scope="col" class="pf-dia'+(i===iHoy?' pf-hoycol':'')+'" title="'+DIAS_LARGO[i]+' '+f.getDate()+'"><span>'+d+'</span><small>'+f.getDate()+'</small></th>';
      }).join('')+
      '<th scope="col" class="pf-tot">Total</th></tr>';
    var body, foot='', grand=0, conVenta=0;
    if(!agents.length){
      body = '<tr><td class="pf-vacio-fila" colspan="9">Sin agentes asignados en Permisos</td></tr>';
    } else {
      var dayTot=days.map(function(){return 0;});
      body = agents.map(function(a){
        var nm=a.name||a.username||'', total=0;
        var cells=days.map(function(day,i){
          var n=agentCountOn(a,day); total+=n; dayTot[i]+=n;
          var content = !n ? '' : (_mode==='num'
            ? '<span class="pf-num">'+n+'</span>'
            : '<i class="ph ph-check-circle pf-ok" aria-label="Vendió"></i>');
          return '<td class="pf-cel'+(i===iHoy?' pf-hoycol':'')+'">'+content+'</td>';
        }).join('');
        grand+=total; if(total) conVenta++;
        return '<tr><th scope="row" class="pf-ag"><div class="pf-ag-wrap">'+
            '<span class="pf-avatar" aria-hidden="true">'+esc(iniciales(nm))+'</span>'+
            '<span class="pf-ag-nom" title="'+esc(nm)+'">'+esc(nm)+'</span>'+
            (isSupervisor(a.role)?'<span class="pf-sup" title="Supervisor">SUP</span>':'')+
          '</div></th>'+cells+
          '<td class="pf-cel pf-totcel">'+(total||'<span class="pf-cero">0</span>')+'</td></tr>';
      }).join('');
      foot = '<tr class="pf-pie"><th scope="row" class="pf-ag">Total</th>'+
        dayTot.map(function(v,i){return '<td class="pf-cel'+(i===iHoy?' pf-hoycol':'')+'">'+(v||'')+'</td>';}).join('')+
        '<td class="pf-cel pf-totcel">'+grand+'</td></tr>';
    }
    return {
      ventas: grand, agentes: agents.length, conVenta: conVenta,
      html: '<section class="pf-team in-glass" aria-label="'+esc(name)+'">'+
        '<div class="pf-team-head"><span class="pf-team-nom">'+esc(name)+'</span>'+
          '<span class="pf-chips"><span class="pf-chip" title="Agentes con al menos una venta esta semana">'+conVenta+'/'+agents.length+' agentes</span>'+
          '<span class="pf-chip pf-chip-v">'+grand+(grand===1?' venta':' ventas')+'</span></span></div>'+
        '<div class="pf-team-scroll"><table class="pf-tbl"><thead>'+head+'</thead><tbody>'+body+'</tbody>'+
        (foot?'<tfoot>'+foot+'</tfoot>':'')+'</table></div></section>'
    };
  }

  function render(){
    $('wk-label').textContent = fmtRange();
    $('wk-next').disabled = esSemanaActual();
    $('wk-cur').disabled = esSemanaActual();

    var porSec = { residencial:[], lineas:[] };
    _teams.forEach(function(t){ porSec[t.seccion==='lineas'?'lineas':'residencial'].push(t); });

    // Indicadores: toda la semana (las dos secciones)
    var ag=0, agV=0;
    var cards = { residencial:porSec.residencial.map(teamCard), lineas:porSec.lineas.map(teamCard) };
    ['residencial','lineas'].forEach(function(s){ cards[s].forEach(function(c){ ag+=c.agentes; agV+=c.conVenta; }); });
    $('k-total').textContent = _totSec.residencial+_totSec.lineas;
    $('k-resi').textContent = _totSec.residencial;
    $('k-lin').textContent = _totSec.lineas;
    $('k-agentes').textContent = agV+'/'+ag;
    $('k-agentes-bar').style.width = (ag?Math.round(agV*100/ag):0)+'%';
    $('pf-n-resi').textContent = _totSec.residencial;
    $('pf-n-lin').textContent = _totSec.lineas;

    var box=$('pf-content');
    var lista=cards[_sec];
    if(!_teams.length){ box.innerHTML='<div class="pf-vacio in-glass">No hay equipos de venta.</div>'; return; }
    if(!lista.length){ box.innerHTML='<div class="pf-vacio in-glass">No hay equipos de venta en esta sección.</div>'; return; }
    box.innerHTML='<div class="pf-teams">'+lista.map(function(c){return c.html;}).join('')+'</div>';
  }

  // ── Pestañas Residencial / Líneas (con teclado: ← →) ──
  var tabs=[$('pf-tab-resi'),$('pf-tab-lin')];
  function elegirTab(t,foco){
    _sec=t.getAttribute('data-sec');
    tabs.forEach(function(x){ var on=x===t; x.setAttribute('aria-selected',String(on)); x.tabIndex=on?0:-1; });
    $('pf-content').setAttribute('aria-labelledby',t.id);
    try{ sessionStorage.setItem('pf-seccion',_sec); }catch(e){}
    if(foco) t.focus();
    render();
  }
  tabs.forEach(function(t,i){
    t.addEventListener('click',function(){ elegirTab(t,false); });
    t.addEventListener('keydown',function(e){
      if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft') return;
      e.preventDefault(); elegirTab(tabs[(i+1)%2],true);
    });
  });
  tabs.forEach(function(x){ var on=x.getAttribute('data-sec')===_sec; x.setAttribute('aria-selected',String(on)); x.tabIndex=on?0:-1; });

  // ── Modo: vendió / número de ventas ──
  document.querySelectorAll('.pf-seg button').forEach(function(b){
    b.addEventListener('click',function(){
      _mode=b.getAttribute('data-modo');
      document.querySelectorAll('.pf-seg button').forEach(function(x){ x.setAttribute('aria-pressed',String(x===b)); });
      render();
    });
  });

  async function gotoWeek(){ render(); await loadWeek(); render(); }
  $('wk-prev').addEventListener('click',function(){ _weekMonday.setDate(_weekMonday.getDate()-7); gotoWeek(); });
  $('wk-next').addEventListener('click',function(){ if(esSemanaActual()) return; _weekMonday.setDate(_weekMonday.getDate()+7); gotoWeek(); });
  $('wk-cur').addEventListener('click',function(){ _weekMonday=mondayOf(new Date()); gotoWeek(); });

  async function bgRefresh(){ await loadWeek(); render(); }

  document.addEventListener('DOMContentLoaded', async function(){
    await Promise.all([loadStatic(), loadWeek()]);  // en paralelo: no dependen entre sí
    render();
    // Tiempo real: al cargarse una venta (residencial o líneas) se re-consulta la
    // semana visible y la marca/número aparece sola, sin recargar la página.
    if(window.CRMRealtime && CRMRealtime.connect){
      CRMRealtime.connect('residencial', bgRefresh);
      CRMRealtime.connect('lineas', bgRefresh);
    }
    // Respaldo: refresco periódico por si el canal en vivo se cae.
    setInterval(bgRefresh, 90000);
  });
})();
