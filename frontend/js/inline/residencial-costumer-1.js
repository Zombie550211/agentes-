// residencial-costumer-1.js — extraído del <script> en línea de residencial/costumer.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function guardLineas(){
      try{
        var u = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
        var _n = function(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim(); };
        var role = _n(u.role), team = _n(u.team), uname = _n(u.username||'');
        var _lineasUsers = ['dennis vasquez','dennisvasquez','melany hurtado','melanyhurtado'];
        var displayName = _n(u.name || u.displayName || '');
        var isLineas = role==='lineas-agentes' || role==='lineas agentes' || role==='teamlineas' ||
                       role==='supervisor team lineas' || role==='supervisor lineas' ||
                       (role==='supervisor' && team.includes('lineas')) ||
                       team.includes('lineas') || uname.startsWith('lineas-') ||
                       _lineasUsers.some(function(n){ return displayName.includes(n) || uname.includes(n.replace(' ','')); });
        if(isLineas){ window.location.replace('/lineas/costumer.html'); }
      }catch(e){}
    })();
