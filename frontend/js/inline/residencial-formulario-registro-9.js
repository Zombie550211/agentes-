// residencial-formulario-registro-9.js — extraído del <script> en línea de ventas/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Carga dinámica de agentes y supervisores desde la API
(function(){
  async function loadUsersIntoSelects(){
    try {
      const res = await (window.AUTH ? AUTH.secureFetch('/api/users/agents') : fetch('/api/users/agents',{credentials:'include'}));
      if(!res||!res.ok) return;
      const data = await res.json();
      const users = data.agents||data.data||data.users||[];

      const getName = u => (u.name||u.fullName||u.nombre||u.username||'').trim();
      const getRole = u => String(u.role||'').toLowerCase();

      // Agentes para #agentAssign
      const agentSel = document.getElementById('agentAssign');
      if(agentSel){
        const agentes = users
          .filter(u => getRole(u).includes('agente') || getRole(u).includes('vendedor') || getRole(u).includes('agent'))
          .sort((a,b)=>getName(a).localeCompare(getName(b)));
        const prevVal = agentSel.value;
        agentSel.innerHTML = '<option value="">Asignar a agente</option>';
        agentes.forEach(u=>{
          const n = getName(u);
          if(!n) return;
          const o = document.createElement('option');
          o.value = n;
          o.textContent = n;
          agentSel.appendChild(o);
        });
        if(prevVal) agentSel.value = prevVal;
        const lbl = document.getElementById('agents-count-label');
        if(lbl) lbl.textContent = `Agentes Disponibles: ${agentes.length}`;
      }

      // Supervisores para #supervisor — DESDE EL BACKEND (fuente única, refleja permisos)
      const supSel = document.getElementById('supervisor');
      if(supSel){
        try{
          const rs = await (window.AUTH ? AUTH.secureFetch('/api/teams/supervisors-list') : fetch('/api/teams/supervisors-list',{credentials:'include'}));
          if(rs && rs.ok){
            const sd = await rs.json();
            const sups = (sd.supervisors||sd.data||[]).slice().sort((a,b)=>String(a.name||a.username||'').localeCompare(String(b.name||b.username||'')));
            supSel.innerHTML = '<option value="">Seleccionar supervisor</option>';
            sups.forEach(function(sp){
              const nm = String(sp.name||sp.username||sp.key||'').trim();
              if(!nm) return;
              const o = document.createElement('option'); o.value = nm; o.textContent = nm;
              supSel.appendChild(o);
            });
          }
        }catch(e){}
        // Team BACKOFFICE: el servidor registra estas ventas directo en status OFICINA.
        if(!Array.from(supSel.options).some(o=>o.value.toUpperCase()==='BACKOFFICE')){
          const bo = document.createElement('option'); bo.value = 'BACKOFFICE'; bo.textContent = 'BACKOFFICE';
          supSel.appendChild(bo);
        }
        // Auto-seleccionar el supervisor del usuario logueado
        try{
          const ud = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
          const userSup = (ud.supervisor||ud.supervisorKey||'').trim();
          if(userSup){
            const match = Array.from(supSel.options).find(o=>o.value.toLowerCase()===userSup.toLowerCase()||o.textContent.toLowerCase().includes(userSup.toLowerCase()));
            if(match) supSel.value = match.value;
          }
        }catch(e){}
      }
    } catch(e){
      console.warn('[lead.html] Error cargando usuarios:', e);
    }
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded', loadUsersIntoSelects);
  } else {
    loadUsersIntoSelects();
  }
})();
