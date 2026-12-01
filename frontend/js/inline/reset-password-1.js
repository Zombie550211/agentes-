// reset-password-1.js — extraído del <script> en línea de reset-password.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Proteger: solo ADMIN usando sesión por cookie
    (async function() {
      try {
        const res = await fetch('/api/protected', { method: 'GET', credentials: 'include' });
        if (!res.ok) { location.href = 'login.html'; return; }
        const data = await res.json();
        const role = ((data && data.user && data.user.role) || '').toLowerCase();
        if (role !== 'admin') { location.href = '/residencial/inicio.html'; return; }
      } catch (e) { location.href = 'login.html'; }
    })();
