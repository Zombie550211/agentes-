// reset-password-2.js — extraído del <script> en línea de reset-password.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
function setMsg(type, text) {
      const el = document.getElementById('message');
      el.className = `msg ${type}`;
      el.textContent = text;
      el.style.display = 'block';
    }

    document.addEventListener('click', (e)=>{
      const btn = e.target.closest('.eye');
      if (!btn) return;
      const id = btn.getAttribute('data-eye');
      const input = document.getElementById(id);
      if (!input) return;
      if (input.type === 'password') { input.type = 'text'; btn.firstElementChild.className = 'fas fa-eye-slash'; }
      else { input.type = 'password'; btn.firstElementChild.className = 'fas fa-eye'; }
    });

    document.getElementById('resetForm').addEventListener('submit', async (e)=>{
      e.preventDefault();
      const username = document.getElementById('username').value.trim();
      const newPassword = document.getElementById('newPassword').value;
      const confirmPassword = document.getElementById('confirmPassword').value;

      // Validaciones básicas
      if (!username) { setMsg('error', 'Ingresa el username.'); return; }
      if (newPassword.length < 10) { setMsg('error', 'La nueva contraseña debe tener al menos 10 caracteres, con letras y números.'); return; }
      if (newPassword !== confirmPassword) { setMsg('error', 'Las contraseñas no coinciden.'); return; }

      // Estado de carga en el botón
      const btn = e.target.querySelector('button[type="submit"]');
      const prevText = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Procesando...';
      try {
        const resp = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          credentials: 'include',
          body: JSON.stringify({ username, newPassword })
        });
        const data = await resp.json().catch(()=>({ success:false, message:'Respuesta inválida del servidor'}));
        if (!resp.ok || data.success === false) {
          const msg = data.message || `Error ${resp.status}: No se pudo restablecer la contraseña`;
          setMsg('error', msg);
          return;
        }
        // Éxito
        setMsg('success', data.message || 'Contraseña restablecida correctamente');
        // Limpiar campos
        document.getElementById('newPassword').value = '';
        document.getElementById('confirmPassword').value = '';
      } catch (err) {
        setMsg('error', 'Error de red o del servidor. Inténtalo nuevamente.');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevText;
      }
    });
