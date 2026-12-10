/* Reporte de instalaciones (ventas/reporte-instalaciones.html).
   Ventas de Residencial del mes por FECHA DE INSTALACIÓN y Status de la venta:
   una fila por día con Fecha | PENDING HOY | ACTIVE | CANCELLED | HOLD (pedido del 10-dic-2026). Doble clic (o Enter) en un
   día abre sus clientes por status. «Sumar colchón» decide si cuentan las ventas vendidas
   en un mes anterior que se instalan en este (se recuerda en el navegador).
   Antes vivía en la lista de clientes (costumer-main.js); se separó el 10-dic-2026. */
(function(){
  'use strict';

  const COLS=[
    {k:'pending',lbl:'PENDING HOY',color:'#eab308',tit:'Ventas pendientes con fecha de instalación de ese día'},
    {k:'active',lbl:'ACTIVE',color:'#16a34a'},
    {k:'cancelled',lbl:'CANCELLED',color:'#dc2626'},
    {k:'hold',lbl:'HOLD',color:'#8f9ca6'}
  ];
  const DIAS_SEM=['Dom','Lun','Mar','Mier','Jue','Vie','Sab'];
  const LBL_OTROS={reasignada:'Reasignada',oficina:'Oficina',reserva:'Reserva',repro:'Repro'};

  let mesActual='';          // YYYY-MM que se ve
  let leadsMes=[];           // ventas del mes pedido (todas, antes del filtro de colchón)
  let mercado='todo';        // 'todo', 'ICON' o 'BAMO': filtra SOLO la tabla por día
  let fuenteTabla=[];        // lo que cuenta la tabla (fuente + mercado)
  try{const m=localStorage.getItem('ri-mercado');if(m==='ICON'||m==='BAMO')mercado=m;}catch(_){}
  function deMercado(ls,m){return m==='todo'?ls:ls.filter(function(l){return String(l.mercado||'').trim().toUpperCase()===m;});}
  function delMercado(ls){return deMercado(ls,mercado);}
  let agMercado='todo';      // mercado de la gráfica por agente (independiente del de la tabla)
  try{const m=localStorage.getItem('ri-ag-mercado');if(m==='ICON'||m==='BAMO')agMercado=m;}catch(_){}
  let leadsAnt=null;         // ventas del mes anterior (para comparar teams); null si no cargó
  let fuente=[];             // lo que cuenta la tabla (respeta «Sumar colchón»)
  let sumarColchon=false;
  try{sumarColchon=localStorage.getItem('cl-tdias-colchon')==='1';}catch(_){}
  const cache={};

  // ── utilidades ──
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function fmtN(n){return Number(n||0).toLocaleString('es-SV');}
  function ymd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function mesLargo(ym){const p=ym.split('-');const t=new Date(+p[0],+p[1]-1,1).toLocaleDateString('es-MX',{month:'long',year:'numeric'});return t.charAt(0).toUpperCase()+t.slice(1);}
  function fechaLarga(f){const p=String(f).split('-');const t=new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long',year:'numeric'});return t.charAt(0).toUpperCase()+t.slice(1);}
  function sumarMes(ym,n){const d=new Date(+ym.slice(0,4),+ym.slice(5,7)-1+n,1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
  function fechaInst(l){return String(l.dia_instalacion||l.dia_venta||'').slice(0,10);}
  function esColchon(l){const dv=String(l.dia_venta||'').slice(0,7),di=String(l.dia_instalacion||'').slice(0,7);return !!(dv&&di&&dv!==di);}
  // Grupo del Status de la venta (mismo criterio que la vista de administradores de la lista).
  function grupo(l){
    const s=String(l.status||'').trim().toLowerCase();
    if(s==='pending_rp'||s.indexOf('pend')>=0)return'pending';
    if(s.indexOf('cancel')>=0)return'cancelled';
    if(s.indexOf('hold')>=0)return'hold';
    if(s.indexOf('reasign')>=0)return'reasignada';
    if(s==='oficina'||s.indexOf('oficina')>=0)return'oficina';
    if(s.indexOf('reser')>=0)return'reserva';
    if(s.indexOf('repro')>=0||s.indexOf('resched')>=0||s.indexOf('reagend')>=0)return'repro';
    if(s==='active'||s==='activo'||s==='activa'||s.indexOf('complet')>=0||s.indexOf('cerrad')>=0)return'active';
    return s?'otros':'pending';
  }
  function servicios(l){const s=l.servicios;if(Array.isArray(s))return s.filter(Boolean).join(', ');return String(s||'');}
  function telefono(l){let t=String(l.telefono_principal||l.telefono||'').replace(/\D/g,'');if(t.length>10)t=t.slice(-10);return t.length===10?t.slice(0,3)+'-'+t.slice(3,6)+'-'+t.slice(6):t;}

  // ── datos ──
  const teamAgente={};
  function teamDe(l){
    const t=String(l.team||l.equipo||'').trim();if(t)return t;
    const k=[l.agente,l.agenteNombre,l.agente_nombre,l.usuario];
    for(let i=0;i<k.length;i++){const v=teamAgente[String(k[i]||'').trim().toLowerCase()];if(v)return v;}
    return '';
  }

  async function cargarMes(ym){
    if(cache[ym])return cache[ym];
    const r=await fetch('/api/leads/bootstrap?month='+encodeURIComponent(ym)+'&seccion=residencial&salesTeams=1&por=instalacion',{credentials:'include'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const d=await r.json();
    // El team de la venta casi nunca viene en el lead: se toma del agente (users.team).
    ((d&&d.agents)||[]).forEach(function(a){const t=String(a.team||'').trim();if(!t)return;
      [a.username,a.name].forEach(function(k){k=String(k||'').trim().toLowerCase();if(k)teamAgente[k]=t;});});
    cache[ym]=(d&&d.leads)||[];
    return cache[ym];
  }

  async function mostrar(ym){
    mesActual=ym;
    pintarSelectorMes();
    const caja=document.getElementById('cl-tdias');
    caja.innerHTML='<div class="ri-vacio">Cargando '+esc(mesLargo(ym))+'…</div>';
    try{
      const ymA=sumarMes(ym,-1);
      const res=await Promise.all([cargarMes(ym),cargarMes(ymA).catch(function(){return null;})]);
      if(mesActual!==ym)return;
      leadsMes=res[0].filter(function(l){return fechaInst(l).slice(0,7)===ym;});
      leadsAnt=res[1]?res[1].filter(function(l){return fechaInst(l).slice(0,7)===ymA;}):null;
      conAnimacion(pintar);
    }catch(e){
      caja.innerHTML='<div class="ri-vacio">No se pudo cargar '+esc(mesLargo(ym))+'. Revisa tu conexión y recarga la página.</div>';
    }
  }

  // ── pintar ──
  function pintarSelectorMes(){
    const sel=document.getElementById('ri-mes');
    const hoyYm=ymd(new Date()).slice(0,7);
    let ops='';
    for(let i=-12;i<=2;i++){const m=sumarMes(hoyYm,i);ops+='<option value="'+m+'"'+(m===mesActual?' selected':'')+'>'+esc(mesLargo(m))+'</option>';}
    if(ops.indexOf('value="'+mesActual+'"')<0)ops='<option value="'+mesActual+'" selected>'+esc(mesLargo(mesActual))+'</option>'+ops;
    sel.innerHTML=ops;
  }

  function pintar(){
    const ym=mesActual,y=+ym.slice(0,4),m=+ym.slice(5,7),nDias=new Date(y,m,0).getDate(),hoy=ymd(new Date());
    // Tarjetas de mercado: ventas del mes de cada uno (con el mismo criterio de colchón).
    const conCol=function(ls){return sumarColchon?ls:ls.filter(function(l){return !esColchon(l);});};
    const mt=function(id,v){const e=document.getElementById(id);if(e){e.textContent=fmtN(v);e.dataset.k=id;e.dataset.v=v;}};
    mt('ri-m-todo',conCol(leadsMes).length);
    ['ICON','BAMO'].forEach(function(m){mt('ri-m-'+m,conCol(leadsMes).filter(function(l){return String(l.mercado||'').trim().toUpperCase()===m;}).length);});
    document.querySelectorAll('.ri-merc[data-m]').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.m===mercado));});
    // La página (tarjetas, teams, agentes) usa todas las ventas; solo la tabla se filtra por mercado.
    fuente=conCol(leadsMes);
    fuenteTabla=delMercado(fuente);
    const nCol=delMercado(leadsMes).filter(esColchon).length;
    const sw=document.getElementById('cl-tdias-colchon');if(sw)sw.checked=sumarColchon;
    const swN=document.getElementById('cl-tdias-col-n');if(swN)swN.textContent=fmtN(nCol);

    const filas=[];for(let d=0;d<=nDias;d++)filas.push({pending:0,active:0,cancelled:0,hold:0,total:0});
    let otros=0;
    fuenteTabla.forEach(function(l){
      const f=fechaInst(l);const fila=filas[+f.slice(8,10)];if(!fila)return;
      const c=grupo(l);fila.total++;
      if(c in fila&&c!=='total')fila[c]++;else otros++;
    });
    // Totales de la página (Consolidado): todas las ventas, sin el filtro de mercado de la tabla.
    const totP={pending:0,active:0,cancelled:0,hold:0,total:0};let nHoy=0;
    fuente.forEach(function(l){
      const f=fechaInst(l);if(!filas[+f.slice(8,10)])return;
      totP.total++;if(f===hoy)nHoy++;
      const c=grupo(l);if(c in totP&&c!=='total')totP[c]++;
    });
    const tot={pending:0,active:0,cancelled:0,hold:0,total:0};
    const celda=function(n,cls,col,k){return'<td class="'+(cls||'')+(n?'':' cl-td-cero')+'"'+(col?' data-col="'+col+'"':'')+(k?' data-k="'+k+'" data-v="'+n+'"':'')+'>'+fmtN(n)+'</td>';};
    let cuerpo='';
    for(let d=1;d<=nDias;d++){
      const f=ym+'-'+String(d).padStart(2,'0'),dow=new Date(y,m-1,d).getDay(),r=filas[d];
      COLS.forEach(function(c){tot[c.k]+=r[c.k];});tot.total+=r.total;
      cuerpo+='<tr data-dia="'+f+'"'+(r.total?' tabindex="0" title="Doble clic para ver los clientes del día"':'')+' class="'+(r.total?'cl-td-con':'')+(f===hoy?' es-hoy':'')+(dow===0||dow===6?' es-finde':'')+'">'+
        '<th scope="row"><span class="cl-td-dow">'+DIAS_SEM[dow]+'</span> '+d+(f===hoy?' <span class="cl-td-hoy">Hoy</span>':'')+'</th>'+
        COLS.map(function(c){return celda(r[c.k],'',c.k,f+'|'+c.k);}).join('')+'</tr>';
    }
    document.getElementById('cl-tdias').innerHTML='<table class="cl-tdias-tabla"><thead><tr><th scope="col">Fecha</th>'+
      COLS.map(function(c){return'<th scope="col"'+(c.tit?' title="'+c.tit+'"':'')+'><i style="background:'+c.color+'" aria-hidden="true"></i>'+c.lbl+'</th>';}).join('')+
      '</tr></thead><tbody>'+cuerpo+'</tbody>'+
      '<tfoot><tr><th scope="row">Total</th>'+COLS.map(function(c){return'<td data-k="tot|'+c.k+'" data-v="'+tot[c.k]+'">'+fmtN(tot[c.k])+'</td>';}).join('')+
      '</tr></tfoot></table>'+
      (otros?'<p class="cl-tdias-nota">'+fmtN(otros)+(otros===1?' venta tiene':' ventas tienen')+' otro status (Reasignada, Oficina, Reserva o Repro) y no sale en las columnas; se ve con doble clic en su día.</p>':'')+
      (nCol?'<p class="cl-tdias-nota">'+(sumarColchon?'Incluye ':'No incluye ')+fmtN(nCol)+(nCol===1?' venta colchón':' ventas colchón')+' (vendidas en un mes anterior).</p>':'');

    // Tarjetas de arriba
    const setK=function(id,v){const e=document.getElementById(id);if(e){e.textContent=fmtN(v);e.dataset.k=id;e.dataset.v=v;}};
    const marca=function(e,k,v,f){if(!e)return;if(v==null){delete e.dataset.k;delete e.dataset.v;return;}e.dataset.k=k;e.dataset.v=v;if(f)e.dataset.f=f;};
    // Consolidado por status: % sobre todas las ventas del mes (las de otro status cuentan en el total).
    setK('ri-total',totP.total);
    COLS.forEach(function(c){
      const pct=totP.total?totP[c.k]/totP.total*100:0;
      const e=document.getElementById('ri-k-'+c.k);if(e)e.textContent=totP.total?pct.toLocaleString('es-SV',{maximumFractionDigits:1})+'%':'—';
      marca(e,'pct|'+c.k,totP.total?pct:null,'pct');
      const n=document.getElementById('ri-n-'+c.k);if(n)n.textContent=fmtN(totP[c.k])+(totP[c.k]===1?' venta':' ventas');
      marca(n,'nv|'+c.k,totP[c.k],'ventas');
    });
    const hoyEl=document.getElementById('ri-hoy');
    if(hoyEl)hoyEl.textContent=hoy.slice(0,7)===ym?fmtN(nHoy):'—';
    marca(hoyEl,'hoy',hoy.slice(0,7)===ym?nHoy:null);
    pintarRecuadros();
    pintarAgentes();
  }

  // ── Recuadros de la derecha ──
  function nombreAgente(l){return String(l.agenteNombre||l.agente_nombre||l.agente||'').trim()||'Sin agente';}
  // Gráfica de teams: status y mercado propios (los textos cambian con el status).
  const TM_TXT={
    active:   {tit:'Team mejor activador',        una:'activa',      varias:'activas',      col:'Activas'},
    pending:  {tit:'Teams con más pending',       una:'pending',     varias:'pending',      col:'Pending'},
    hold:     {tit:'Teams con más ventas en hold',una:'en hold',     varias:'en hold',      col:'Hold'},
    cancelled:{tit:'Teams con más cancelaciones', una:'cancelación', varias:'cancelaciones',col:'Cancel'}
  };
  let tmGrupo='active',tmMercado='todo';
  try{const g=localStorage.getItem('ri-tm-status');if(TM_TXT[g])tmGrupo=g;const m=localStorage.getItem('ri-tm-mercado');if(m==='ICON'||m==='BAMO')tmMercado=m;}catch(_){}
  function pintarRecuadros(){
    const activas=fuente.filter(function(l){return grupo(l)==='active';});   // Top 4 (siempre Active, todo mercado)
    const TX=TM_TXT[tmGrupo];
    document.getElementById('ri-team-tit').textContent=TX.tit;
    document.querySelectorAll('.ri-tm-status button').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.tg===tmGrupo));});
    document.querySelectorAll('.ri-merc[data-tm]').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.tm===tmMercado));});
    const delSt=fuente.filter(function(l){return grupo(l)===tmGrupo;});
    ['todo','ICON','BAMO'].forEach(function(m){const e=document.getElementById('ri-tmm-'+m);if(e){const v=deMercado(delSt,m).length;e.textContent=fmtN(v);e.dataset.k='ri-tmm-'+tmGrupo+'-'+m;e.dataset.v=v;}});
    const sel=deMercado(delSt,tmMercado);
    const teams={};sel.forEach(function(l){const t=teamDe(l)||'Sin team';teams[t]=(teams[t]||0)+1;});
    const rankT=Object.keys(teams).sort(function(a,b){return teams[b]-teams[a]||a.localeCompare(b);});
    const cajaT=document.getElementById('ri-team');
    if(cajaT){
      const enM=tmMercado==='todo'?'':' de '+tmMercado;
      if(!rankT.length)cajaT.innerHTML='<p class="ri-box-vacio">Sin ventas '+TX.varias+enM+' este mes.</p>';
      else{
        const t=rankT[0],n=sel.length,pc=function(x){return teams[x]/n*100;},pcT=function(x){return pc(x).toLocaleString('es-SV',{maximumFractionDigits:1})+'%';};
        // Mes anterior, mismo status, mercado y criterio de colchón: diferencia por team.
        let antT=null;
        if(leadsAnt){antT={};deMercado(sumarColchon?leadsAnt:leadsAnt.filter(function(l){return !esColchon(l);}),tmMercado).forEach(function(l){
          if(grupo(l)!==tmGrupo)return;const x=teamDe(l)||'Sin team';antT[x]=(antT[x]||0)+1;});}
        const delta=function(x){
          if(!antT)return'';const d=teams[x]-(antT[x]||0);
          return'<span class="ri-delta '+(d>0?'sube':d<0?'baja':'igual')+'" title="Mes anterior: '+fmtN(antT[x]||0)+' '+TX.varias+'">'+
            (d>0?'▲ '+fmtN(d):d<0?'▼ '+fmtN(-d):'= 0')+'</span>';
        };
        // Eje de valores con números redondos y aire arriba para la etiqueta de la barra más alta.
        const maxV=teams[t]||1,crudo=maxV*1.15/4,mag=Math.pow(10,Math.floor(Math.log10(crudo)));
        const paso=[1,2,2.5,5,10].map(function(k){return k*mag;}).filter(function(k){return k>=crudo;})[0];
        const ejeMax=Math.ceil(maxV*1.15/paso)*paso;
        cajaT.innerHTML='<div class="ri-team-gana"><strong>'+esc(t)+'</strong><span><b data-k="gana" data-v="'+teams[t]+'">'+fmtN(teams[t])+'</b> '+(teams[t]===1?TX.una:TX.varias)+enM+' '+delta(t)+(antT?' <small>vs. mes anterior</small>':'')+'</span></div>'+
          // Gráfica de barras: todos los teams, del primero al último.
          '<ol class="ri-barras" aria-label="Ventas '+TX.varias+' por team" data-ax="'+ejeMax+'" data-paso="'+paso+'" data-prom="'+(n/rankT.length)+'">'+rankT.map(function(x,i){
            return'<li'+(i===0?' class="ri-barra-1"':'')+' title="'+esc(x)+': '+fmtN(teams[x])+' '+TX.varias+' ('+pcT(x)+' del total)">'+
              '<span class="ri-barra-pista"><b data-k="bn|'+esc(x)+'" data-v="'+teams[x]+'">'+fmtN(teams[x])+'</b><small class="ri-barra-pct" data-k="bp|'+esc(x)+'" data-f="pct" data-v="'+pc(x)+'">'+pcT(x)+'</small><span class="ri-barra" data-bar="'+esc(x)+'" data-v="'+teams[x]+'"></span></span>'+
              '<span class="ri-barra-team"><i>'+(i+1)+'</i>'+esc(x.replace(/^TEAM\s+/i,''))+'</span>'+delta(x)+'</li>';
          }).join('')+'</ol>'+
          // Tabla de teams (siempre visible), del primero al último.
          '<table class="ri-team-tabla"><thead><tr><th>#</th><th>Team</th><th>'+TX.col+'</th><th>%</th>'+(antT?'<th>vs. mes ant.</th>':'')+'</tr></thead><tbody>'+
          rankT.map(function(x,i){return'<tr'+(i===0?' class="ri-barra-1"':'')+'><td>'+(i+1)+'</td><td>'+esc(x)+'</td><td data-k="tt|'+esc(x)+'" data-v="'+teams[x]+'">'+fmtN(teams[x])+'</td><td data-k="tp|'+esc(x)+'" data-f="pct" data-v="'+pc(x)+'">'+pcT(x)+'</td>'+(antT?'<td>'+delta(x)+'</td>':'')+'</tr>';}).join('')+
          '</tbody><tfoot><tr><td></td><td>Total</td><td data-k="ttot" data-v="'+n+'">'+fmtN(n)+'</td><td>100%</td>'+(antT?'<td></td>':'')+'</tr></tfoot></table>';
        // Alto de cada barra por JS (style del DOM, permitido por la CSP sin 'unsafe-inline').
        cajaT.querySelectorAll('.ri-barra').forEach(function(e){e.style.height=(Number(e.dataset.v)/ejeMax*100)+'%';});
        trazarTendencia();
      }
      cajaT.className='ri-box-cuerpo ri-tm-g-'+tmGrupo;
    }
    // Top 4 agentes que más activan.
    const ags={},agTeam={};activas.forEach(function(l){const a=nombreAgente(l);ags[a]=(ags[a]||0)+1;agTeam[a]=teamDe(l);});
    const rankA=Object.keys(ags).sort(function(a,b){return ags[b]-ags[a]||a.localeCompare(b);}).slice(0,4);
    const cajaA=document.getElementById('ri-top');
    if(cajaA){
      cajaA.innerHTML=!rankA.length?'<p class="ri-box-vacio">Sin ventas activas este mes.</p>':
        '<ol class="ri-rank ri-podio">'+rankA.map(function(a,i){
          return'<li class="ri-p'+(i+1)+'"><i aria-hidden="true">'+(i+1)+'</i><span>'+esc(a)+(agTeam[a]?'<small>'+esc(agTeam[a])+'</small>':'')+'</span><b data-k="ag|'+esc(a)+'" data-v="'+ags[a]+'">'+fmtN(ags[a])+'</b></li>';
        }).join('')+'</ol>';
    }
  }

  // Ventana con los clientes de un día, agrupados por status.
  function abrirDia(dia,col){
    const leads=fuenteTabla.filter(function(l){return fechaInst(l)===dia;});
    if(!leads.length)return;
    const GRUPOS=COLS.concat([{k:'otros',lbl:'OTROS',color:'#64748b'}]);
    const por={};GRUPOS.forEach(function(g){por[g.k]=[];});
    leads.forEach(function(l){const c=grupo(l);(por[c]||por.otros).push(l);});
    const nom=function(l){return String(l.nombre_cliente||'').toLowerCase();};
    GRUPOS.forEach(function(g){por[g.k].sort(function(a,b){return nom(a)<nom(b)?-1:nom(a)>nom(b)?1:0;});});
    let filtro=(col&&por[col]&&por[col].length)?col:'todos';
    const viejo=document.getElementById('cl-desg-dlg');if(viejo)viejo.remove();
    const dlg=document.createElement('dialog');
    dlg.id='cl-desg-dlg';dlg.className='cl-desg-dlg';dlg.setAttribute('aria-labelledby','cl-desg-tit');
    dlg.innerHTML='<header class="cl-desg-cab"><div><h3 id="cl-desg-tit"><i class="ph ph-calendar-check" aria-hidden="true"></i>'+esc(fechaLarga(dia))+'</h3>'+
        '<p>'+fmtN(leads.length)+(leads.length===1?' venta':' ventas')+' con instalación este día</p></div>'+
        '<button type="button" class="cl-desg-x" data-desg="cerrar" aria-label="Cerrar"><i class="ph ph-x" aria-hidden="true"></i></button></header>'+
      '<nav class="cl-desg-chips" aria-label="Filtrar por status"></nav><div class="cl-desg-cuerpo"></div>';
    const chips=dlg.querySelector('.cl-desg-chips'),cuerpo=dlg.querySelector('.cl-desg-cuerpo');
    function pintarDlg(){
      chips.innerHTML='<button type="button" data-desg-f="todos" aria-pressed="'+(filtro==='todos')+'">Todos <b>'+fmtN(leads.length)+'</b></button>'+
        GRUPOS.filter(function(g){return por[g.k].length;}).map(function(g){
          return'<button type="button" data-desg-f="'+g.k+'" aria-pressed="'+(filtro===g.k)+'"><i style="background:'+g.color+'" aria-hidden="true"></i>'+g.lbl+' <b>'+fmtN(por[g.k].length)+'</b></button>';
        }).join('');
      cuerpo.innerHTML=GRUPOS.filter(function(g){return por[g.k].length&&(filtro==='todos'||filtro===g.k);}).map(function(g){
        return'<section class="cl-desg-grupo"><h4><i style="background:'+g.color+'" aria-hidden="true"></i>'+g.lbl+' <span>'+fmtN(por[g.k].length)+'</span></h4>'+
          '<table class="cl-desg-tabla"><thead><tr><th scope="col">Nombre</th><th scope="col">Servicio</th><th scope="col">Teléfono</th></tr></thead><tbody>'+
          por[g.k].map(function(l){
            const sv=servicios(l),tl=telefono(l),g2=grupo(l);
            return'<tr><td>'+esc(l.nombre_cliente||'—')+
              (g.k==='otros'?' <span class="cl-desg-st">'+esc(LBL_OTROS[g2]||l.status||'')+'</span>':'')+'</td>'+
              '<td>'+(sv?esc(sv):'<span class="cl-nada">—</span>')+'</td>'+
              '<td class="cl-desg-tel">'+(tl?esc(tl):'<span class="cl-nada">—</span>')+'</td></tr>';
          }).join('')+'</tbody></table></section>';
      }).join('');
    }
    pintarDlg();
    const cerrar=function(){if(dlg.open)dlg.close();dlg.remove();};
    dlg.addEventListener('click',function(e){
      if(e.target===dlg||e.target.closest('[data-desg="cerrar"]')){cerrar();return;}
      const b=e.target.closest('[data-desg-f]');if(b){filtro=b.dataset.desgF;pintarDlg();}
    });
    dlg.addEventListener('cancel',function(ev){ev.preventDefault();cerrar();});
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // ── Gráfica por agente (Active / Pending / Hold / Cancel) ──
  // El título y el subtítulo dicen lo que la gráfica muestra en cada filtro.
  const AG_TXT={
    active:   {tit:'Activaciones por agente', una:'activación', varias:'activaciones', color:'#16a34a'},
    pending:  {tit:'Pending por agente',      una:'venta pending', varias:'ventas pending', color:'#eab308'},
    hold:     {tit:'Ventas en hold por agente', una:'venta en hold', varias:'ventas en hold', color:'#8f9ca6'},
    cancelled:{tit:'Cancelaciones por agente', una:'cancelación', varias:'cancelaciones', color:'#dc2626'}
  };
  const AG_VISIBLES=20;
  let agGrupo='active',agTodos=false;
  let agClientes={},agTeam={};          // clientes y team de cada agente en el filtro actual
  const agAbiertos=new Set();           // agentes desplegados (se conservan al repintar)
  function pintarAgentes(){
    const txt=AG_TXT[agGrupo],lista=document.getElementById('ri-ag-lista');if(!lista)return;
    document.getElementById('ri-ag-tit').textContent=txt.tit;
    document.querySelectorAll('.ri-agentes .ri-ag-filtros button').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.g===agGrupo));});
    lista.className='ri-ag-lista ri-ag-g-'+agGrupo;
    // Mercado de esta gráfica: chips con cuántas ventas del status elegido tiene cada uno.
    const delStatus=fuente.filter(function(l){return grupo(l)===agGrupo;});
    ['todo','ICON','BAMO'].forEach(function(m){const e=document.getElementById('ri-agm-'+m);if(e){const v=deMercado(delStatus,m).length;e.textContent=fmtN(v);e.dataset.k='ri-agm-'+agGrupo+'-'+m;e.dataset.v=v;}});
    document.querySelectorAll('.ri-merc[data-agm]').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.agm===agMercado));});
    const por={},team={},cli={};let total=0;
    deMercado(delStatus,agMercado).forEach(function(l){
      const a=nombreAgente(l);por[a]=(por[a]||0)+1;if(!team[a])team[a]=teamDe(l);(cli[a]=cli[a]||[]).push(l);total++;
    });
    agClientes=cli;agTeam=team;
    const btnTodo=document.getElementById('ri-ag-exp-todo');if(btnTodo)btnTodo.disabled=!total;
    const rank=Object.keys(por).sort(function(a,b){return por[b]-por[a]||a.localeCompare(b);});
    const sub=document.getElementById('ri-ag-sub'),mas=document.getElementById('ri-ag-mas');
    const enMerc=agMercado==='todo'?'':' de '+agMercado;
    if(!rank.length){
      sub.textContent='Sin '+txt.varias+enMerc+' en '+mesLargo(mesActual)+'.';
      lista.innerHTML='<p class="ri-ag-vacio">No hay '+txt.varias+' para mostrar.</p>';mas.hidden=true;return;
    }
    const prom=total/rank.length;
    sub.textContent=fmtN(total)+' '+(total===1?txt.una:txt.varias)+enMerc+' de '+fmtN(rank.length)+(rank.length===1?' agente':' agentes')+
      ' · promedio '+prom.toLocaleString('es-SV',{maximumFractionDigits:1})+' por agente · '+mesLargo(mesActual);
    const vis=agTodos?rank:rank.slice(0,AG_VISIBLES),max=por[rank[0]];
    const filas=vis.map(function(a,i){
      const pct=por[a]/total*100;
      const abierto=agAbiertos.has(a);
      return'<li class="'+(abierto?'abierto':'')+'"><div class="ri-ag-fila" title="'+esc(a)+': '+fmtN(por[a])+' '+(por[a]===1?txt.una:txt.varias)+' ('+pct.toLocaleString('es-SV',{maximumFractionDigits:1})+'%)">'+
        '<span class="ri-ag-n">'+(i+1)+'</span>'+
        '<button type="button" class="ri-ag-nom" data-a="'+esc(a)+'" aria-expanded="'+abierto+'"><span>'+esc(a)+'<i class="ri-ag-flecha" aria-hidden="true"></i></span>'+(team[a]?'<small>'+esc(team[a])+'</small>':'')+'</button>'+
        '<span class="ri-ag-pista"><span class="ri-ag-barra" data-w="'+(por[a]/max*100)+'"></span></span>'+
        '<b data-k="ag-'+agGrupo+'|'+esc(a)+'" data-v="'+por[a]+'">'+fmtN(por[a])+'</b>'+
        '<em data-k="agp-'+agGrupo+'|'+esc(a)+'" data-f="pct" data-v="'+pct+'">'+pct.toLocaleString('es-SV',{maximumFractionDigits:1})+'%</em></div>'+
        (abierto?detalleAgente(a):'')+'</li>';
    });
    // Dos columnas independientes (1…k a la izquierda, el resto a la derecha): al desplegar un
    // agente solo crece su columna.
    const k=Math.ceil(filas.length/2);
    lista.innerHTML='<ol class="ri-ag-col">'+filas.slice(0,k).join('')+'</ol>'+(filas.length>k?'<ol class="ri-ag-col" start="'+(k+1)+'">'+filas.slice(k).join('')+'</ol>':'');
    // Barras: ancho por JS (style del DOM; la CSP no necesita 'unsafe-inline'), con transición desde 0.
    const bs=lista.querySelectorAll('.ri-ag-barra');
    bs.forEach(function(e){e.style.width='0%';});
    void lista.offsetWidth;
    bs.forEach(function(e){e.style.width=e.dataset.w+'%';});
    mas.hidden=rank.length<=AG_VISIBLES;
    mas.textContent=agTodos?'Ver solo los primeros '+AG_VISIBLES:'Ver los '+fmtN(rank.length)+' agentes';
  }

  // Lista desplegable de un agente: sus clientes del status elegido.
  function fechaCorta(v){const f=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(f)?f.slice(8,10)+'/'+f.slice(5,7)+'/'+f.slice(0,4):'—';}
  function ordenClientes(ls){return ls.slice().sort(function(x,y){return String(fechaInst(x)).localeCompare(String(fechaInst(y)))||String(x.nombre_cliente||'').localeCompare(String(y.nombre_cliente||''));});}
  function detalleAgente(a){
    const ls=ordenClientes(agClientes[a]||[]),txt=AG_TXT[agGrupo];
    return'<div class="ri-ag-det">'+
      '<div class="ri-ag-det-cab"><span>'+fmtN(ls.length)+' '+(ls.length===1?txt.una:txt.varias)+' de <b>'+esc(a)+'</b></span>'+
      '<button type="button" class="ri-ag-exp" data-exp="'+esc(a)+'"><i class="ph ph-download-simple" aria-hidden="true"></i>Exportar a Excel</button></div>'+
      '<div class="ri-ag-det-tabla"><table><thead><tr><th>Fecha de venta</th><th>Fecha de instalación</th><th>Nombre</th><th>Teléfono</th><th>Número de cuenta</th></tr></thead><tbody>'+
      ls.map(function(l){return'<tr><td>'+fechaCorta(l.dia_venta)+'</td><td>'+fechaCorta(l.dia_instalacion)+'</td><td>'+esc(l.nombre_cliente||'—')+
        '</td><td>'+esc(telefono(l)||'—')+'</td><td>'+esc(String(l.numero_cuenta||'').trim()||'—')+'</td></tr>';}).join('')+
      '</tbody></table></div></div>';
  }
  function alternarAgente(btn){
    const a=btn.dataset.a,li=btn.closest('li');
    if(agAbiertos.has(a)){
      agAbiertos.delete(a);btn.setAttribute('aria-expanded','false');li.classList.remove('abierto');
      const d=li.querySelector('.ri-ag-det');if(d)d.remove();
    }else{
      agAbiertos.add(a);btn.setAttribute('aria-expanded','true');li.classList.add('abierto');
      li.insertAdjacentHTML('beforeend',detalleAgente(a));
    }
  }

  // Exportar a Excel (SheetJS local de /vendor, se carga solo al exportar).
  let xlsxCargando=null;
  function cargarXlsx(){
    if(window.XLSX)return Promise.resolve(window.XLSX);
    if(!xlsxCargando)xlsxCargando=new Promise(function(ok,mal){
      const sc=document.createElement('script');sc.src='/vendor/xlsx/xlsx-0.20.3.full.min.js';
      sc.onload=function(){window.XLSX?ok(window.XLSX):mal(new Error('XLSX'));};
      sc.onerror=function(){xlsxCargando=null;mal(new Error('No se pudo cargar el exportador'));};
      document.head.appendChild(sc);
    });
    return xlsxCargando;
  }
  const ST_NOMBRE={active:'Active',pending:'Pending',hold:'Hold',cancelled:'Cancel'};
  function nombreArchivo(t){return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase();}
  async function exportar(agentes,btn){
    const filas=[];
    agentes.forEach(function(a){
      ordenClientes(agClientes[a]||[]).forEach(function(l){
        filas.push({'Agente':a,'Team':agTeam[a]||'','Mercado':String(l.mercado||''),'Status':ST_NOMBRE[agGrupo],
          'Fecha de venta':String(l.dia_venta||'').slice(0,10),'Fecha de instalación':String(l.dia_instalacion||'').slice(0,10),
          'Nombre':String(l.nombre_cliente||''),'Teléfono':telefono(l),'Número de cuenta':String(l.numero_cuenta||'').trim()});
      });
    });
    if(!filas.length)return;
    const txtAnt=btn.innerHTML;btn.disabled=true;btn.textContent='Exportando…';
    try{
      const X=await cargarXlsx();
      const ws=X.utils.json_to_sheet(filas);
      ws['!cols']=[{wch:22},{wch:24},{wch:9},{wch:9},{wch:14},{wch:18},{wch:32},{wch:14},{wch:18}];
      const wb=X.utils.book_new();X.utils.book_append_sheet(wb,ws,ST_NOMBRE[agGrupo]);
      const quien=agentes.length===1?nombreArchivo(agentes[0]):'todos-los-agentes';
      X.writeFile(wb,'clientes-'+nombreArchivo(ST_NOMBRE[agGrupo])+'_'+quien+(agMercado==='todo'?'':'_'+agMercado.toLowerCase())+'_'+mesActual+'.xlsx');
    }catch(e){
      btn.textContent='No se pudo exportar';setTimeout(function(){btn.innerHTML=txtAnt;btn.disabled=false;},2500);return;
    }
    btn.innerHTML=txtAnt;btn.disabled=false;
  }

  // ── Animación al cambiar (colchón, mes) ──
  // Los números con data-k cuentan suave del valor viejo al nuevo (y parpadean suave si
  // cambiaron); las barras 3D crecen o bajan desde su altura anterior; la tendencia las sigue.
  const REDUCIR=!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function fmtAnim(v,f){
    if(f==='pct')return v.toLocaleString('es-SV',{maximumFractionDigits:1})+'%';
    const n=Math.round(v);
    return f==='ventas'?fmtN(n)+(n===1?' venta':' ventas'):fmtN(n);
  }
  function conAnimacion(fn){
    const antes={},alturas={};
    document.querySelectorAll('.ri [data-k]').forEach(function(e){antes[e.dataset.k]=Number(e.dataset.v);});
    document.querySelectorAll('.ri-barra[data-bar]').forEach(function(e){alturas[e.dataset.bar]=e.style.height;});
    fn();
    if(REDUCIR)return;
    const tw=[];
    document.querySelectorAll('.ri [data-k]').forEach(function(e){
      const a=antes[e.dataset.k],b=Number(e.dataset.v);
      if(a===undefined||isNaN(a)||isNaN(b)){e.classList.remove('ri-nuevo');void e.offsetWidth;e.classList.add('ri-nuevo');return;}
      if(a===b)return;
      tw.push({e:e,a:a,b:b,f:e.dataset.f||'n'});
      e.classList.remove('ri-cambio');void e.offsetWidth;e.classList.add('ri-cambio');
    });
    document.querySelectorAll('.ri-barra[data-bar]').forEach(function(e){
      const fin=e.style.height,ini=alturas[e.dataset.bar]||'0%';
      if(ini===fin)return;
      e.style.transition='none';e.style.height=ini;void e.offsetHeight;
      e.style.transition='';e.style.height=fin;
    });
    const t0=performance.now(),D=750;
    (function paso(t){
      const p=Math.min(1,Math.max(0,(t-t0)/D)),k=1-Math.pow(1-p,3);
      tw.forEach(function(x){x.e.textContent=fmtAnim(p<1?x.a+(x.b-x.a)*k:x.b,x.f);});
      trazarTendencia();
      if(p<1)requestAnimationFrame(paso);
    })(t0);
  }

  // Gráfica de teams, capas en SVG medidas sobre las barras reales:
  //  · detrás: cuadrícula y eje de valores (números redondos);
  //  · delante: línea del promedio de activas por team y línea de tendencia por la tapa de cada barra.
  const SVG_NS='http://www.w3.org/2000/svg';
  function capa(ol,cls,primero){
    let svg=ol.querySelector('svg.'+cls);
    if(!svg){svg=document.createElementNS(SVG_NS,'svg');svg.setAttribute('class',cls);svg.setAttribute('aria-hidden','true');
      if(primero)ol.insertBefore(svg,ol.firstChild);else ol.appendChild(svg);}
    return svg;
  }
  function trazarTendencia(){
    const ol=document.querySelector('#ri-team .ri-barras');if(!ol)return;
    const bs=Array.prototype.slice.call(ol.querySelectorAll('.ri-barra'));if(!bs.length)return;
    const r0=ol.getBoundingClientRect(),W=r0.width,H=r0.height;
    const pr=ol.querySelector('.ri-barra-pista').getBoundingClientRect();
    const yBase=pr.bottom-r0.top,yTope=pr.top-r0.top,ax=Number(ol.dataset.ax)||1,paso=Number(ol.dataset.paso)||1;
    const yDe=function(v){return yBase-(v/ax)*(yBase-yTope);};
    const fija=function(svg){svg.setAttribute('width',W);svg.setAttribute('height',H);svg.setAttribute('viewBox','0 0 '+W+' '+H);};
    // Detrás: cuadrícula + eje.
    const eje=capa(ol,'ri-eje',true);fija(eje);
    let g='';
    for(let v=0;v<=ax+1e-9;v+=paso){const y=yDe(v).toFixed(1);
      g+='<line x1="30" x2="'+W+'" y1="'+y+'" y2="'+y+'"'+(v===0?' class="ri-eje-base"':'')+'/>'+
         '<text x="24" y="'+y+'" dy="4" text-anchor="end">'+fmtN(Math.round(v*10)/10)+'</text>';}
    eje.innerHTML=g;
    // Delante: promedio + tendencia.
    const svg=capa(ol,'ri-tendencia',false);fija(svg);
    const prom=Number(ol.dataset.prom)||0,yP=yDe(prom).toFixed(1);
    let h='<line class="ri-prom" x1="30" x2="'+W+'" y1="'+yP+'" y2="'+yP+'"/>'+
          '<text class="ri-prom-txt" x="'+(W-2)+'" y="'+yP+'" dy="-5" text-anchor="end">Promedio '+prom.toLocaleString('es-SV',{maximumFractionDigits:1})+'</text>';
    const pts=bs.map(function(b){const r=b.getBoundingClientRect();return[r.left-r0.left+r.width/2+6,r.top-r0.top-6];});
    if(pts.length>1){
      // Curva monótona (Fritsch-Carlson): toca cada tapa y entre dos barras iguales va recta.
      const n=pts.length,dx=[],m=[],t=[];
      for(let i=0;i<n-1;i++){dx[i]=pts[i+1][0]-pts[i][0];m[i]=(pts[i+1][1]-pts[i][1])/(dx[i]||1);}
      t[0]=m[0];t[n-1]=m[n-2];
      for(let i=1;i<n-1;i++)t[i]=(m[i-1]*m[i]<=0)?0:(m[i-1]+m[i])/2;
      for(let i=0;i<n-1;i++){
        if(m[i]===0){t[i]=0;t[i+1]=0;continue;}
        const a=t[i]/m[i],b=t[i+1]/m[i],q=a*a+b*b;
        if(q>9){const k=3/Math.sqrt(q);t[i]=k*a*m[i];t[i+1]=k*b*m[i];}
      }
      let d='M'+pts[0][0].toFixed(1)+' '+pts[0][1].toFixed(1);
      for(let i=0;i<n-1;i++){const k=dx[i]/3;
        d+=' C'+(pts[i][0]+k).toFixed(1)+' '+(pts[i][1]+t[i]*k).toFixed(1)+' '+(pts[i+1][0]-k).toFixed(1)+' '+
          (pts[i+1][1]-t[i+1]*k).toFixed(1)+' '+pts[i+1][0].toFixed(1)+' '+pts[i+1][1].toFixed(1);}
      h+='<path class="ri-tend" d="'+d+'"/>'+pts.map(function(p){return'<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="4"/>';}).join('');
    }
    svg.innerHTML=h;
  }
  window.addEventListener('resize',trazarTendencia);

  // ── eventos ──
  function iniciar(){
    const caja=document.getElementById('cl-tdias');
    const abrir=function(e){const tr=e.target.closest('tr[data-dia]');if(!tr)return;const td=e.target.closest('td[data-col]');abrirDia(tr.dataset.dia,td?td.dataset.col:null);};
    caja.addEventListener('dblclick',abrir);
    caja.addEventListener('keydown',function(e){if(e.key==='Enter')abrir(e);});
    document.getElementById('cl-tdias-colchon').addEventListener('change',function(e){
      sumarColchon=e.target.checked;
      try{localStorage.setItem('cl-tdias-colchon',sumarColchon?'1':'0');}catch(_){}
      conAnimacion(pintar);
    });
    document.querySelector('.ri-agentes .ri-ag-filtros').addEventListener('click',function(e){
      const b=e.target.closest('button[data-g]');if(!b||b.dataset.g===agGrupo)return;
      agGrupo=b.dataset.g;conAnimacion(pintarAgentes);
    });
    document.getElementById('ri-ag-lista').addEventListener('click',function(e){
      const exp=e.target.closest('button[data-exp]');if(exp){exportar([exp.dataset.exp],exp);return;}
      const nom=e.target.closest('button.ri-ag-nom');if(nom)alternarAgente(nom);
    });
    document.getElementById('ri-ag-exp-todo').addEventListener('click',function(e){
      // Todos los agentes del status elegido (no solo los 20 visibles).
      const todos=Object.keys(agClientes).sort(function(a,b){return agClientes[b].length-agClientes[a].length||a.localeCompare(b);});
      exportar(todos,e.currentTarget);
    });
    document.querySelector('.ri-card-tabla .ri-mercados').addEventListener('click',function(e){
      const b=e.target.closest('button[data-m]');if(!b||b.dataset.m===mercado)return;
      mercado=b.dataset.m;try{localStorage.setItem('ri-mercado',mercado);}catch(_){}
      conAnimacion(pintar);
    });
    document.querySelector('.ri-ag-mercados').addEventListener('click',function(e){
      const b=e.target.closest('button[data-agm]');if(!b||b.dataset.agm===agMercado)return;
      agMercado=b.dataset.agm;try{localStorage.setItem('ri-ag-mercado',agMercado);}catch(_){}
      conAnimacion(pintarAgentes);
    });
    document.querySelector('.ri-tm-filtros').addEventListener('click',function(e){
      const st=e.target.closest('button[data-tg]'),mk=e.target.closest('button[data-tm]');
      if(st&&st.dataset.tg!==tmGrupo){tmGrupo=st.dataset.tg;try{localStorage.setItem('ri-tm-status',tmGrupo);}catch(_){}conAnimacion(pintarRecuadros);}
      if(mk&&mk.dataset.tm!==tmMercado){tmMercado=mk.dataset.tm;try{localStorage.setItem('ri-tm-mercado',tmMercado);}catch(_){}conAnimacion(pintarRecuadros);}
    });
    document.getElementById('ri-ag-mas').addEventListener('click',function(){agTodos=!agTodos;conAnimacion(pintarAgentes);});
    document.getElementById('ri-prev').addEventListener('click',function(){mostrar(sumarMes(mesActual,-1));});
    document.getElementById('ri-next').addEventListener('click',function(){mostrar(sumarMes(mesActual,1));});
    document.getElementById('ri-mes').addEventListener('change',function(e){mostrar(e.target.value);});
    mostrar(ymd(new Date()).slice(0,7));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar);else iniciar();
})();
