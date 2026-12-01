// lineas-costumer-1.js — extraído del <script> en línea de lineas/costumer.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function guard(){
      try{
        const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
        const role = String(user.role||'').toLowerCase();
        const team = String(user.team||'').toLowerCase();
        const uname = String(user.username || user.name || user.email || '').toLowerCase();
        // Permitir: Team Líneas, Supervisor Team Líneas, Administrador, Back Office, Rol_icon
        const isTeamLineas = role==='teamlineas' || role==='lineas-agentes' || role==='supervisor team lineas' || (role==='supervisor' && team.includes('lineas')) || team.includes('lineas') || uname.startsWith('lineas-');
        const isAdmin = role === 'admin' || role === 'administrador';
        const isBackoffice = role === 'backoffice' || role === 'back office' || role === 'back_office' || role === 'bo' || role === 'b.o' || role === 'b:o' || role === 'b-o';
        const isRolIcon = role === 'rol_icon' || role === 'rol-icon' || role === 'rolicon';
        const ok = isTeamLineas || isAdmin || isBackoffice || isRolIcon;
        if(!ok){ window.location.replace('/residencial/inicio.html'); }   // con sesión pero sin acceso: a su inicio, no al login
      }catch(e){ window.location.replace('/login.html'); }
    })();

    // Escapa HTML para prevenir XSS al interpolar datos del servidor en innerHTML.
    // Válido tanto para contenido entre tags como para atributos con comillas dobles.
    window.escH = function (s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };
