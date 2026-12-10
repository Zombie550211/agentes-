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
      const todos=await cargarMes(ym);
      if(mesActual!==ym)return;
      leadsMes=todos.filter(function(l){return fechaInst(l).slice(0,7)===ym;});
      pintar();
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
    const nCol=leadsMes.filter(esColchon).length;
    fuente=sumarColchon?leadsMes:leadsMes.filter(function(l){return !esColchon(l);});
    const sw=document.getElementById('cl-tdias-colchon');if(sw)sw.checked=sumarColchon;
    const swN=document.getElementById('cl-tdias-col-n');if(swN)swN.textContent=fmtN(nCol);

    const filas=[];for(let d=0;d<=nDias;d++)filas.push({pending:0,active:0,cancelled:0,hold:0,total:0});
    let otros=0,nHoy=0;
    fuente.forEach(function(l){
      const f=fechaInst(l);const fila=filas[+f.slice(8,10)];if(!fila)return;
      const c=grupo(l);fila.total++;
      if(f===hoy)nHoy++;
      if(c in fila&&c!=='total')fila[c]++;else otros++;
    });
    const tot={pending:0,active:0,cancelled:0,hold:0,total:0};
    const celda=function(n,cls,col){return'<td class="'+(cls||'')+(n?'':' cl-td-cero')+'"'+(col?' data-col="'+col+'"':'')+'>'+fmtN(n)+'</td>';};
    let cuerpo='';
    for(let d=1;d<=nDias;d++){
      const f=ym+'-'+String(d).padStart(2,'0'),dow=new Date(y,m-1,d).getDay(),r=filas[d];
      COLS.forEach(function(c){tot[c.k]+=r[c.k];});tot.total+=r.total;
      cuerpo+='<tr data-dia="'+f+'"'+(r.total?' tabindex="0" title="Doble clic para ver los clientes del día"':'')+' class="'+(r.total?'cl-td-con':'')+(f===hoy?' es-hoy':'')+(dow===0||dow===6?' es-finde':'')+'">'+
        '<th scope="row"><span class="cl-td-dow">'+DIAS_SEM[dow]+'</span> '+d+(f===hoy?' <span class="cl-td-hoy">Hoy</span>':'')+'</th>'+
        COLS.map(function(c){return celda(r[c.k],'',c.k);}).join('')+'</tr>';
    }
    document.getElementById('cl-tdias').innerHTML='<table class="cl-tdias-tabla"><thead><tr><th scope="col">Fecha</th>'+
      COLS.map(function(c){return'<th scope="col"'+(c.tit?' title="'+c.tit+'"':'')+'><i style="background:'+c.color+'" aria-hidden="true"></i>'+c.lbl+'</th>';}).join('')+
      '</tr></thead><tbody>'+cuerpo+'</tbody>'+
      '<tfoot><tr><th scope="row">Total</th>'+COLS.map(function(c){return'<td>'+fmtN(tot[c.k])+'</td>';}).join('')+
      '</tr></tfoot></table>'+
      (otros?'<p class="cl-tdias-nota">'+fmtN(otros)+(otros===1?' venta tiene':' ventas tienen')+' otro status (Reasignada, Oficina, Reserva o Repro) y no sale en las columnas; se ve con doble clic en su día.</p>':'')+
      (nCol?'<p class="cl-tdias-nota">'+(sumarColchon?'Incluye ':'No incluye ')+fmtN(nCol)+(nCol===1?' venta colchón':' ventas colchón')+' (vendidas en un mes anterior).</p>':'');

    // Tarjetas de arriba
    const setK=function(id,v){const e=document.getElementById(id);if(e)e.textContent=fmtN(v);};
    // Consolidado por status: % sobre todas las ventas del mes (las de otro status cuentan en el total).
    setK('ri-total',tot.total);
    COLS.forEach(function(c){
      const pct=tot.total?tot[c.k]/tot.total*100:0;
      const e=document.getElementById('ri-k-'+c.k);if(e)e.textContent=tot.total?pct.toLocaleString('es-SV',{maximumFractionDigits:1})+'%':'—';
      const n=document.getElementById('ri-n-'+c.k);if(n)n.textContent=fmtN(tot[c.k])+(tot[c.k]===1?' venta':' ventas');
    });
    const hoyEl=document.getElementById('ri-hoy');
    if(hoyEl)hoyEl.textContent=hoy.slice(0,7)===ym?fmtN(nHoy):'—';
    pintarRecuadros();
  }

  // ── Recuadros de la derecha ──
  // Motivo = la nota más reciente de la venta (la que deja Monitoreo al editar el cliente con
  // «+ Agregar nota»; se guarda en leads.notas). Sin notas, se usa el campo viejo «nota».
  function notaReciente(l){
    let ns=l.notas;
    if(typeof ns==='string'){try{ns=JSON.parse(ns);}catch(_){ns=[];}}
    if(Array.isArray(ns)&&ns.length){
      const ord=ns.filter(function(n){return n&&String(n.text||n.texto||'').trim();})
        .sort(function(a,b){return String(b.createdAt||b.fecha||'').localeCompare(String(a.createdAt||a.fecha||''));});
      if(ord.length)return String(ord[0].text||ord[0].texto).trim();
    }
    return String(l.nota||'').trim();
  }
  function nombreAgente(l){return String(l.agenteNombre||l.agente_nombre||l.agente||'').trim()||'Sin agente';}
  function pintarMotivos(id,g,vacio){
    const caja=document.getElementById(id);if(!caja)return;
    const ventas=fuente.filter(function(l){return grupo(l)===g;});
    if(!ventas.length){caja.innerHTML='<p class="ri-box-vacio">'+vacio+'</p>';return;}
    // Agrupa notas iguales (sin distinguir mayúsculas ni espacios); las distintas van aparte.
    const por={};let sinNota=0;
    ventas.forEach(function(l){
      const t=notaReciente(l);
      if(!t){sinNota++;return;}
      const k=t.toLowerCase().replace(/\s+/g,' ');
      (por[k]=por[k]||{texto:t,n:0,clientes:[]}).n++;por[k].clientes.push(l.nombre_cliente||'');
    });
    const lista=Object.keys(por).map(function(k){return por[k];}).sort(function(a,b){return b.n-a.n;});
    caja.innerHTML='<p class="ri-box-sub">'+fmtN(ventas.length)+(ventas.length===1?' venta':' ventas')+' este mes</p>'+
      '<ul class="ri-motivos">'+lista.map(function(m){
        return'<li title="'+esc(m.clientes.filter(Boolean).join(', '))+'"><span>'+esc(m.texto)+'</span><b>'+fmtN(m.n)+'</b></li>';
      }).join('')+
      (sinNota?'<li class="ri-sin"><span>Sin motivo registrado</span><b>'+fmtN(sinNota)+'</b></li>':'')+'</ul>';
  }
  function pintarRecuadros(){
    pintarMotivos('ri-motivos-cancel','cancelled','Sin ventas canceladas este mes.');
    pintarMotivos('ri-motivos-hold','hold','Sin ventas en hold este mes.');
    const activas=fuente.filter(function(l){return grupo(l)==='active';});
    // Team mejor activador: el que más ventas Active tiene en el mes.
    const teams={};activas.forEach(function(l){const t=teamDe(l)||'Sin team';teams[t]=(teams[t]||0)+1;});
    const rankT=Object.keys(teams).sort(function(a,b){return teams[b]-teams[a]||a.localeCompare(b);});
    const cajaT=document.getElementById('ri-team');
    if(cajaT){
      if(!rankT.length)cajaT.innerHTML='<p class="ri-box-vacio">Sin ventas activas este mes.</p>';
      else{
        const t=rankT[0];
        cajaT.innerHTML='<div class="ri-team-gana"><strong>'+esc(t)+'</strong><span><b>'+fmtN(teams[t])+'</b> activas</span></div>'+
          (rankT.length>1?'<ol class="ri-rank ri-rank-sec" start="2">'+rankT.slice(1,4).map(function(x){return'<li><span>'+esc(x)+'</span><b>'+fmtN(teams[x])+'</b></li>';}).join('')+'</ol>':'');
      }
    }
    // Top 4 agentes que más activan.
    const ags={},agTeam={};activas.forEach(function(l){const a=nombreAgente(l);ags[a]=(ags[a]||0)+1;agTeam[a]=teamDe(l);});
    const rankA=Object.keys(ags).sort(function(a,b){return ags[b]-ags[a]||a.localeCompare(b);}).slice(0,4);
    const cajaA=document.getElementById('ri-top');
    if(cajaA){
      cajaA.innerHTML=!rankA.length?'<p class="ri-box-vacio">Sin ventas activas este mes.</p>':
        '<ol class="ri-rank ri-podio">'+rankA.map(function(a,i){
          return'<li class="ri-p'+(i+1)+'"><i aria-hidden="true">'+(i+1)+'</i><span>'+esc(a)+(agTeam[a]?'<small>'+esc(agTeam[a])+'</small>':'')+'</span><b>'+fmtN(ags[a])+'</b></li>';
        }).join('')+'</ol>';
    }
  }

  // Ventana con los clientes de un día, agrupados por status.
  function abrirDia(dia,col){
    const leads=fuente.filter(function(l){return fechaInst(l)===dia;});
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

  // ── eventos ──
  function iniciar(){
    const caja=document.getElementById('cl-tdias');
    const abrir=function(e){const tr=e.target.closest('tr[data-dia]');if(!tr)return;const td=e.target.closest('td[data-col]');abrirDia(tr.dataset.dia,td?td.dataset.col:null);};
    caja.addEventListener('dblclick',abrir);
    caja.addEventListener('keydown',function(e){if(e.key==='Enter')abrir(e);});
    document.getElementById('cl-tdias-colchon').addEventListener('change',function(e){
      sumarColchon=e.target.checked;
      try{localStorage.setItem('cl-tdias-colchon',sumarColchon?'1':'0');}catch(_){}
      pintar();
    });
    document.getElementById('ri-prev').addEventListener('click',function(){mostrar(sumarMes(mesActual,-1));});
    document.getElementById('ri-next').addEventListener('click',function(){mostrar(sumarMes(mesActual,1));});
    document.getElementById('ri-mes').addEventListener('change',function(e){mostrar(e.target.value);});
    mostrar(ymd(new Date()).slice(0,7));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',iniciar);else iniciar();
})();
