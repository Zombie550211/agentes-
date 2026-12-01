// residencial-formulario-registro-6.js — extraído del <script> en línea de residencial/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function(){
    try {
      const norm = (s)=>String(s||'').normalize('NFD').replace(/\p{Diacritic}+/gu,'').trim().toLowerCase().replace(/\s+/g,' ');
      const ALLOW = new Set(['jonathan figueroa','lineas-carlos','lineas-cristian r','lineas-edward','lineas-jocelyn','lineas-luis g','lineas-oscar r','lineas- karla','lineas-karla','lineas- daniel','lineas-daniel','lineas-sandy'].map(norm));
      const userStr = localStorage.getItem('user') || sessionStorage.getItem('user') || '{}';
      const user = JSON.parse(userStr||'{}');
      const candidates = [user?.username, user?.name, user?.nombre, user?.fullName].map(norm).filter(Boolean);
      let isLineas = candidates.some(n=>ALLOW.has(n));
      try {
        if (!isLineas && window.Teams && typeof window.Teams.getTeamForUser==='function') {
          const t = window.Teams.getTeamForUser(user) || '';
          const tk = norm(t);
          isLineas = (tk === 'team lineas' || tk === 'team lineas 1' || tk === 'team lineas 2');
        }
      } catch {}
      if (isLineas) { document.addEventListener('DOMContentLoaded', ()=>document.body.classList.add('team-lineas')); }
    } catch {}
  })();
