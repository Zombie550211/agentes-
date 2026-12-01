// residencial-ranking-agente-2.js — extraído del <script> en línea de ranking/ranking-agente.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function(){
  'use strict';
  var MONTHS=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  var now=new Date(),curY=now.getFullYear(),curM=now.getMonth();
  var _data=[],_mode='puntaje',_view='agente';

  function fmt(v){var n=Number(v||0);return n%1===0?n.toString():n.toFixed(2);}
  function esc(s){var d=document.createElement('div');d.textContent=String(s==null?'':s);return d.innerHTML;}
  function initials(n){return String(n||'').split(/\s+/).filter(Boolean).map(function(w){return w[0];}).join('').toUpperCase().slice(0,2)||'??';}
  function set(id,v){var e=document.getElementById(id);if(e)e.textContent=v;}
  function esMesActual(){return curY===now.getFullYear()&&curM===now.getMonth();}
  function updateLabel(){
    set('rank-period-label',MONTHS[curM]+' '+curY);
    document.getElementById('rank-next').disabled=esMesActual();
  }
  function getScore(a){if(_mode==='att')return Number(a.ventas_att||a.att||a.ventas||0);return Number(a.puntaje||a.puntos||a.sum_puntaje||a.score||0);}
  // Solo URLs del propio CRM o https: el avatar viene de la BD y va a un atributo.
  function avatarSeguro(u){u=String(u||'').trim();return /^(\/|https:\/\/)[^"'<>\s]*$/.test(u)?u:'';}

  async function load(){
    var lastDay=new Date(curY,curM+1,0).getDate();
    var dts=curY+'-'+String(curM+1).padStart(2,'0')+'-01';
    var dte=curY+'-'+String(curM+1).padStart(2,'0')+'-'+String(lastDay).padStart(2,'0');
    var base='/api/ranking?fechaInicio='+dts+'&fechaFin='+dte+'&limit=200&statuses=COMPLETED';
    document.getElementById('rank-list-dynamic').innerHTML='<div class="pg-vacio">Cargando ranking…</div>';
    try{
      if(_mode==='att'){
        var rs=await Promise.all([fetch(base+'&servicio=AT%26T',{credentials:'include'}),fetch(base+'&servicio=FRONTIER',{credentials:'include'})]);
        var js=await Promise.all([rs[0].json(),rs[1].json()]);
        var parse=function(j){return Array.isArray(j)?j:Array.isArray(j.ranking)?j.ranking:(j.data&&Array.isArray(j.data.ranking))?j.data.ranking:[];};
        var merged={};
        parse(js[0]).concat(parse(js[1])).forEach(function(a){var k=a.nombreNormalizado||a.nombre||'?';if(!merged[k]){merged[k]=Object.assign({},a,{ventas:0,puntos:0,sumPuntaje:0});}merged[k].ventas+=Number(a.ventas||0);merged[k].puntos+=Number(a.puntos||a.sumPuntaje||0);merged[k].sumPuntaje+=Number(a.sumPuntaje||a.puntos||0);});
        _data=Object.values(merged).sort(function(a,b){return b.puntos-a.puntos;});
        _data.forEach(function(a,i){a.position=i+1;});
      }else{
        var res=await fetch(base,{credentials:'include'});
        if(!res.ok)throw new Error(res.status);
        var j=await res.json();
        _data=Array.isArray(j)?j:Array.isArray(j.ranking)?j.ranking:Array.isArray(j.agents)?j.agents:(j.data&&Array.isArray(j.data.ranking))?j.data.ranking:[];
      }
    }catch(e){console.warn('[ranking]',e);_data=[];}
    render();
  }

  function render(){updateKpis();renderList();}

  async function loadActivasDia(){
    try{
      var d=new Date();
      var f=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      var r=await fetch('/api/ranking/instalaciones-dia?fecha='+f,{credentials:'include'});
      if(!r.ok)throw new Error(r.status);
      var j=await r.json();
      set('kpi-activas-dia',Number(j.completadas||0)+'/'+Number(j.total||0));
    }catch(e){console.warn('[activas-dia]',e);set('kpi-activas-dia','—');}
  }

  function updateKpis(){
    var totalPts=_data.reduce(function(s,a){return s+Number(a.puntaje||a.puntos||a.sum_puntaje||a.score||0);},0);
    var totalV=_data.reduce(function(s,a){return s+Number(a.ventas||0);},0);
    var totalC=_data.reduce(function(s,a){return s+Number(a.colchon||a.colchón||0);},0);
    var totalA=_data.reduce(function(s,a){return s+Number(a.activas||0);},0);
    set('kpi-agentes',_data.length);set('kpi-puntos',totalPts.toFixed(2));set('kpi-ventas',totalV);set('kpi-colchon',totalC);
    // "Total activas" = activas del período (completed normales + completed colchón)
    set('kpi-total-val', totalA || (totalV + totalC));
  }

  function renderList(){
    var container=document.getElementById('rank-list-dynamic');
    if(!container)return;
    var items;
    if(_view==='team'){
      var teams={};
      _data.forEach(function(a){
        var t=String(a.team||a.equipo||'').trim()||'Sin equipo';
        if(!teams[t])teams[t]={name:t,ventas:0,colchon:0,activas:0,pts:0,agents:0};
        teams[t].ventas+=Number(a.ventas||0);
        teams[t].colchon+=Number(a.colchon||a.colchón||0);
        teams[t].activas+=Number(a.activas||0);
        teams[t].pts+=Number(a.puntaje||a.puntos||a.sum_puntaje||a.score||0);
        teams[t].agents++;
      });
      items=Object.values(teams).filter(function(t){return t.name!=='Sin equipo';}).sort(function(a,b){return b.pts-a.pts;});
    }else{items=_data.slice().sort(function(a,b){return getScore(b)-getScore(a);});}
    if(!items.length){container.innerHTML='<div class="pg-vacio">Sin datos para este mes</div>';return;}
    var maxScore=(_view==='team'?items[0].pts:getScore(items[0]))||1;
    var filas=items.map(function(a,i){
      var pos=i+1;
      var nombre=_view==='team'?a.name:(a.nombre||a.name||a.agenteNombre||a.agente||'—');
      var sub=_view==='team'?(a.agents+(a.agents===1?' agente':' agentes')):(a.supervisor||a.cargo||a.team||'');
      var ventas=_view==='team'?a.ventas:Number(a.ventas||0);
      var colchon=_view==='team'?a.colchon:Number(a.colchon||a.colchón||0);
      var activas=_view==='team'?a.activas:Number(a.activas||0);
      var total=_view==='team'?(activas||ventas+colchon):Number(a.total||ventas+colchon);
      var score=_view==='team'?a.pts:getScore(a);
      var barW=Math.max(0,Math.min(100,Math.round((score/maxScore)*100)));
      var ini=initials(nombre), url=avatarSeguro(a.avatar_url||a.avatarUrl);
      var avatar='<span class="pg-avatar" aria-hidden="true">'+(url?'<img src="'+esc(url)+'" alt="" '+CRMAcciones.attr('error','_accImgTexto',[CRMAcciones.EL,ini])+'>':esc(ini))+'</span>';
      return '<tr class="'+(pos<=3?'rk-podio':'')+'">'+
        '<td class="pg-n rk-pos-cel"><span class="pg-pos'+(pos<=3?' pg-pos-'+pos:'')+'">'+pos+'</span></td>'+
        '<th scope="row" class="pg-izq"><div class="pg-persona">'+avatar+
          '<div class="pg-persona-txt"><span class="pg-persona-nom">'+esc(nombre)+'</span>'+(sub?'<span class="pg-persona-sub">'+esc(sub)+'</span>':'')+'</div></div></th>'+
        '<td class="pg-n rk-opc">'+ventas+'</td>'+
        '<td class="pg-n rk-opc">'+(colchon?'<span class="pg-chip pg-chip-amarillo"><i class="ph ph-bed" aria-hidden="true"></i>'+colchon+'</span>':'<span class="rk-cero">—</span>')+'</td>'+
        '<td class="pg-n pg-n-dest">'+total+'</td>'+
        '<td class="rk-pts-cel"><div class="rk-pts"><span class="rk-pts-n">'+fmt(score)+'</span><small>'+(_mode==='att'&&_view!=='team'?'ventas':'pts')+'</small></div>'+
          '<div class="pg-barrita'+(pos===1?' pg-barrita-verde':'')+'" aria-hidden="true"><span style="width:'+barW+'%"></span></div></td>'+
      '</tr>';
    }).join('');
    container.innerHTML='<table class="pg-tbl rk-tbl"><thead><tr>'+
      '<th scope="col">#</th><th scope="col" class="pg-izq">'+(_view==='team'?'Team':'Agente')+'</th>'+
      '<th scope="col" class="rk-opc">Ventas</th><th scope="col" class="rk-opc">Colchón</th><th scope="col">Total</th><th scope="col" class="rk-pts-th">Puntos</th>'+
      '</tr></thead><tbody>'+filas+'</tbody></table>';
  }

  function marcar(grupo,btn){grupo.forEach(function(b){b.setAttribute('aria-pressed',String(b===btn));});}
  var tabsModo=Array.prototype.slice.call(document.querySelectorAll('.rk-tab'));
  tabsModo.forEach(function(btn){btn.addEventListener('click',function(){marcar(tabsModo,btn);_mode=btn.dataset.mode||'puntaje';load();});});
  var bAg=document.getElementById('btn-view-agente'), bTm=document.getElementById('btn-view-team');
  bAg.addEventListener('click',function(){_view='agente';marcar([bAg,bTm],bAg);render();});
  bTm.addEventListener('click',function(){_view='team';marcar([bAg,bTm],bTm);render();});
  document.getElementById('rank-prev').addEventListener('click',function(){curM--;if(curM<0){curM=11;curY--;}updateLabel();load();});
  document.getElementById('rank-next').addEventListener('click',function(){if(esMesActual())return;curM++;if(curM>11){curM=0;curY++;}updateLabel();load();});

  updateLabel();load();loadActivasDia();
  setInterval(loadActivasDia,120000);
})();
