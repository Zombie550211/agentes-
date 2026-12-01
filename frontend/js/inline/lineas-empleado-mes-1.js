// lineas-empleado-mes-1.js — extraído del <script> en línea de lineas/empleado-mes.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function guard(){
      try{
        const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
        const role = String(user.role||'').toLowerCase();
        const username = String(user.username||'').toLowerCase();
        const team = String(user.team||'').toLowerCase();
        const ok = role==='teamlineas' || role==='lineas-agentes' || role==='supervisor team lineas' || (role==='supervisor' && team.includes('lineas')) || team.includes('lineas') || username.startsWith('lineas-');
        if(!ok){ window.location.replace('/residencial/inicio.html'); }   // con sesión pero sin acceso: a su inicio, no al login
      }catch(e){ window.location.replace('/login.html'); }
    })();
