// register-1.js — extraído del <script> en línea de register.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Protección de ruta: solo usuarios con permisos de administrador pueden acceder
    (async function() {
      try {
        
        // Intentar primero con el token del localStorage
        let token = localStorage.getItem('token') || sessionStorage.getItem('token');
        
        let res;
        if (token) {
          // Usar endpoint de verificación con token
          res = await fetch('/api/auth/verify', { 
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          });
        } else {
          // Usar endpoint protegido con cookies
          res = await fetch('/api/protected', { 
            method: 'GET', 
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json'
            }
          });
        }
        
        
        if (!res.ok) {
          window.location.href = 'login.html';
          return;
        }
        
        const data = await res.json();
        
        const role = (data && data.user && data.user.role) || '';
        const username = (data && data.user && data.user.username) || '';
        
        
        // Roles que pueden crear cuentas
        const allowedRoles = ['Administrador', 'admin', 'administrador', 'Administrativo'];
        
        // Normalizar el rol para comparación (sin espacios, en minúsculas)
        const normalizedRole = role.toLowerCase().trim();
        const normalizedAllowedRoles = allowedRoles.map(r => r.toLowerCase().trim());
        
        
        // Verificar si el usuario tiene permisos de administrador
        const hasAdminAccess = normalizedAllowedRoles.includes(normalizedRole) || 
                              normalizedRole.includes('admin') || 
                              normalizedRole.includes('administrativo');
        
        if (!hasAdminAccess) {
          alert(`Acceso denegado. Tu rol "${role}" no tiene permisos para crear cuentas.\n\nSolo los administradores pueden acceder a esta página.`);
          window.location.href = '/residencial/inicio.html';
          return;
        }
        
        // Persistir usuario para sidebar unificado
        try { if (window.setCurrentUser) window.setCurrentUser(data.user); } catch(_) {}
        // Autorizado: continuar
      } catch (e) {
        console.error('[REGISTER] Error validando acceso:', e);
        window.location.href = 'login.html';
      }
    })();
