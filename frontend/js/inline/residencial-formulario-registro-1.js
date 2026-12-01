// residencial-formulario-registro-1.js — extraído del <script> en línea de residencial/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
function isTeamLineasUser() {
    try {
      const userData = JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}');
      // Normalizar: quitar acentos + minúsculas (ej: "Líneas" → "lineas")
      const _norm = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
      const username = _norm(userData.username);
      const role     = _norm(userData.role);
      const team     = _norm(userData.team);

      // Roles explícitos de líneas
      if (role === 'teamlineas' || role === 'lineas-agentes' || role === 'lineas agentes' ||
          role === 'supervisor team lineas' || role === 'supervisor lineas') {
        return true;
      }

      // Supervisor con equipo de líneas
      if (role === 'supervisor' && team.includes('lineas')) {
        return true;
      }

      // Equipo contiene "lineas" (ya normalizado, sin acento)
      if (team.includes('lineas')) {
        return true;
      }

      // Username empieza con "lineas-"
      if (username.startsWith('lineas-')) {
        return true;
      }

      // Agentes de Team Líneas con rol genérico (sin 'lineas' en rol/equipo)
      const _lineasUsers = ['dennis vasquez','dennisvasquez','melany hurtado','melanyhurtado'];
      const _normName = _norm(userData.name || '') || username;
      if (_lineasUsers.some(function(n){ return _normName.includes(n) || username.includes(n.replace(' ','')); })) {
        return true;
      }

      return false;
    } catch (e) {
      return false;
    }
  }

  function isAdminUser() {
    try {
      const userData = JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}');
      const role = String(userData.role || '').toLowerCase().trim();
      return role === 'admin';
    } catch (e) {
      return false;
    }
  }

  (function(){
    const applyRoleVisibility = () => {
      try {
        const field = document.getElementById('agent-assign-field');
        if (!field) return;
        if (isAdminUser()) return;
        field.style.display = 'none';
        const sel = document.getElementById('agentAssign');
        if (sel) { sel.value = ''; sel.disabled = true; }
      } catch (e) {}
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', applyRoleVisibility);
    } else {
      applyRoleVisibility();
    }
  })();

  if (isTeamLineasUser() && !window.location.pathname.endsWith('/lineas/lead.html')) {
    window.location.replace('/lineas/lead.html');
  }
