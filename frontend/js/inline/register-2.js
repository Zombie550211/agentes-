// register-2.js — extraído del <script> en línea de register.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
document.addEventListener('DOMContentLoaded', function() {
      const registerForm = document.getElementById('registerForm');
      const successMessage = document.getElementById('successMessage');
      const submitBtn = registerForm.querySelector('button[type="submit"]');
      let originalBtnText = submitBtn.innerHTML;
      
      // Elementos para team y supervisor
      const teamSelect = document.getElementById('team');
      const supervisorDisplay = document.getElementById('supervisorDisplay');
      const supervisorName = document.getElementById('supervisorName');
      let selectedSupervisor = null;
      let loadedTeams = [];

      function isLineasUserType(userType) {
        const t = String(userType || '').trim().toLowerCase();
        return t === 'supervisor team lineas' || t === 'lineas-agentes' || t === 'team lineas' || t === 'team líneas';
      }

      function renderTeamOptions() {
        const userType = (document.querySelector('input[name="userType"]:checked') || {}).value || '';
        const onlyLineas = isLineasUserType(userType);
        const teamsToShow = onlyLineas
          ? (loadedTeams || []).filter(t => /team\s*lineas/i.test(String(t?.value || '')))
          : (loadedTeams || []);

        teamSelect.innerHTML = '<option value="">Selecciona un team...</option>';
        teamsToShow.forEach(team => {
          const option = document.createElement('option');
          option.value = team.value;
          // Sin emojis por nombre de equipo hardcodeado: se muestra el label tal cual.
          option.textContent = team.label;
          option.dataset.supervisor = team.supervisor || '';
          option.dataset.supervisorName = team.supervisorName || '';
          teamSelect.appendChild(option);
        });

        // Si el team seleccionado ya no existe en la lista (por filtro), resetear
        const current = teamSelect.value;
        const exists = Array.from(teamSelect.options).some(o => o.value === current);
        if (!exists) {
          teamSelect.value = '';
          selectedSupervisor = null;
          supervisorDisplay.style.display = 'none';
        }
      }
      
      // Función para cargar teams
      async function loadTeams() {
        try {
          const token = localStorage.getItem('token') || sessionStorage.getItem('token');
          const response = await fetch('/api/teams', {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          });
          
          if (response.ok) {
            const data = await response.json();
            loadedTeams = Array.isArray(data.teams) ? data.teams : [];
            renderTeamOptions();
          } else {
            console.error('Error cargando teams:', response.status);
          }
        } catch (error) {
          console.error('Error cargando teams:', error);
        }
      }
      
      // Event listener para cambio de team - asignar supervisor automáticamente
      teamSelect.addEventListener('change', function() {
        const selectedOption = this.options[this.selectedIndex];
        
        if (this.value && selectedOption) {
          const supervisor = selectedOption.dataset.supervisor;
          const supervisorDisplayName = selectedOption.dataset.supervisorName;
          
          // Agregar efecto visual al selector
          this.style.borderColor = 'var(--primary)';
          this.style.boxShadow = '0 0 0 4px rgba(102, 126, 234, 0.1)';
          
          // Asignar supervisor automáticamente con animación
          selectedSupervisor = supervisor;
          supervisorName.textContent = supervisorDisplayName;
          
          // Mostrar con animación
          if (supervisorDisplay.style.display === 'none') {
            supervisorDisplay.style.display = 'block';
            supervisorDisplay.style.opacity = '0';
            supervisorDisplay.style.transform = 'translateY(20px)';
            
            // Trigger animation
            setTimeout(() => {
              supervisorDisplay.style.transition = 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)';
              supervisorDisplay.style.opacity = '1';
              supervisorDisplay.style.transform = 'translateY(0)';
            }, 10);
          }
          
        } else {
          // Ocultar supervisor si no hay team seleccionado
          selectedSupervisor = null;
          supervisorDisplay.style.opacity = '0';
          supervisorDisplay.style.transform = 'translateY(-20px)';
          
          setTimeout(() => {
            supervisorDisplay.style.display = 'none';
          }, 300);
        }
      });

      // Re-filtrar equipos cuando cambie el tipo de cuenta
      document.querySelectorAll('input[name="userType"]').forEach(r => {
        r.addEventListener('change', function() {
          try { renderTeamOptions(); } catch (_) {}
        });
      });
      
      // Cargar teams al inicializar
      loadTeams();
      
      // Mostrar mensaje de éxito si viene del registro exitoso
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('registered') === 'true') {
        successMessage.style.display = 'block';
        setTimeout(() => {
          window.location.href = 'login.html?registered=true';
        }, 2000);
      }

      // Función para mostrar notificación
      function showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `notification ${type}`;
        notification.textContent = message;
        document.body.appendChild(notification);
        
        // Estilos para la notificación
        const style = document.createElement('style');
        style.textContent = `
          .notification {
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 15px 25px;
            border-radius: 12px;
            color: white;
            font-weight: 500;
            z-index: 1000;
            transform: translateX(120%);
            transition: transform 0.3s ease-in-out;
            box-shadow: 0 8px 32px rgba(0,0,0,0.3);
            border: 1px solid rgba(255,255,255,0.15);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
          }
          .notification.success { background-color: rgba(39, 174, 96, 0.75) !important; }
          .notification.error { background-color: rgba(231, 76, 60, 0.75) !important; }
          .notification.info { background-color: rgba(52, 152, 219, 0.75) !important; }
          .notification.show { transform: translateX(0); }
        `;
        document.head.appendChild(style);
        
        // Mostrar notificación
        setTimeout(() => {
          notification.classList.add('show');
        }, 10);
        
        // Ocultar y eliminar después de 5 segundos
        setTimeout(() => {
          notification.classList.remove('show');
          setTimeout(() => {
            document.body.removeChild(notification);
            document.head.removeChild(style);
          }, 300);
        }, 5000);
      }

      // Validación del formulario
      registerForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        // Resetear mensajes de error
        document.querySelectorAll('.error-message').forEach(el => {
          el.style.display = 'none';
        });
        
        // Validar campos
        const username = document.getElementById('username').value.trim();
        const fullName = document.getElementById('fullName').value.trim();
        const password = document.getElementById('password').value;
        const confirmPassword = document.getElementById('confirmPassword').value;
        const userType = document.querySelector('input[name="userType"]:checked').value;
        const team = document.getElementById('team').value;
        const supervisor = selectedSupervisor; // Supervisor asignado automáticamente
        
        // Log para debugging
        
        let isValid = true;
        
        // Validar username (3+ caracteres, sin espacios, solo a-z0-9._-)
        const userRegex = /^[a-zA-Z0-9._-]{3,}$/;
        if (!userRegex.test(username)) {
          document.getElementById('usernameError').style.display = 'block';
          isValid = false;
        }

        // Validar nombre completo
        if (fullName.length < 3) {
          document.getElementById('fullNameError').style.display = 'block';
          isValid = false;
        }
        
        // Validar contraseña
        if (password.length < 8) {
          document.getElementById('passwordError').style.display = 'block';
          isValid = false;
        }
        
        // Validar confirmación de contraseña
        if (password !== confirmPassword) {
          document.getElementById('confirmPasswordError').style.display = 'block';
          isValid = false;
        }
        
        // Validar team (supervisor se asigna automáticamente)
        if (!team) {
          document.getElementById('teamError').style.display = 'block';
          isValid = false;
        }
        
        if (!isValid) {
          return; // Detener el envío si hay errores de validación
        }
        
        // Deshabilitar el botón de envío
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creando cuenta...';
        
        try {
          // Enviar datos al servidor
          const token = localStorage.getItem('token') || sessionStorage.getItem('token');
          const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              username: username,
              password: password,
              role: userType,
              team: team,
              supervisor: supervisor
            })
          });
          
          const data = await response.json();
          
          if (!response.ok) {
            throw new Error(data.message || 'Error al registrar el usuario');
          }
          
          // Mostrar mensaje de éxito
          successMessage.style.display = 'block';
          registerForm.reset();
          showNotification('¡Cuenta creada exitosamente!', 'success');
          
          // Redirigir al login después de 2 segundos
          setTimeout(() => {
            window.location.href = 'login.html?registered=true';
          }, 2000);
          
        } catch (error) {
          console.error('Error al registrar usuario:', error);
          showNotification(error.message || 'Error al registrar el usuario. Inténtalo de nuevo.', 'error');
        } finally {
          // Restaurar el botón SIEMPRE
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnText;
        }
      });

      // Funcionalidad para cambiar entre formularios
      const resetForm = document.getElementById('resetForm');
      const formTitle = document.getElementById('formTitle');
      const formSubtitle = document.getElementById('formSubtitle');
      const switchToReset = document.getElementById('switchToReset');
      const switchToRegister = document.getElementById('switchToRegister');
      const resetSuccessMessage = document.getElementById('resetSuccessMessage');

      // Cambiar a formulario de restablecer contraseña
      switchToReset.addEventListener('click', function(e) {
        e.preventDefault();
        
        // Ocultar mensajes
        successMessage.style.display = 'none';
        resetSuccessMessage.style.display = 'none';
        
        // Cambiar títulos
        formTitle.textContent = 'Restablecer Contraseña';
        formSubtitle.textContent = 'Ingresa los datos para restablecer la contraseña de un usuario';
        
        // Transición de formularios
        registerForm.classList.remove('active');
        setTimeout(() => {
          resetForm.classList.add('active');
        }, 200);
      });

      // Cambiar a formulario de crear cuenta
      switchToRegister.addEventListener('click', function(e) {
        e.preventDefault();
        
        // Ocultar mensajes
        successMessage.style.display = 'none';
        resetSuccessMessage.style.display = 'none';
        
        // Cambiar títulos
        formTitle.textContent = 'Crear Cuenta';
        formSubtitle.textContent = 'Completa los datos para registrar un nuevo usuario';
        
        // Transición de formularios
        resetForm.classList.remove('active');
        setTimeout(() => {
          registerForm.classList.add('active');
        }, 200);
      });

      // Manejar formulario de restablecer contraseña
      resetForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        // Resetear mensajes de error
        document.querySelectorAll('#resetForm .error-message').forEach(el => {
          el.style.display = 'none';
        });
        
        const resetUsername = document.getElementById('resetUsername').value.trim();
        const newPassword = document.getElementById('newPassword').value;
        const confirmNewPassword = document.getElementById('confirmNewPassword').value;
        
        let isValid = true;
        
        // Validar username
        if (resetUsername.length < 3) {
          document.getElementById('resetUsernameError').style.display = 'block';
          isValid = false;
        }
        
        // Validar contraseña
        if (newPassword.length < 8) {
          document.getElementById('newPasswordError').style.display = 'block';
          isValid = false;
        }
        
        // Validar confirmación
        if (newPassword !== confirmNewPassword) {
          document.getElementById('confirmNewPasswordError').style.display = 'block';
          isValid = false;
        }
        
        if (!isValid) return;
        
        const submitBtn = resetForm.querySelector('button[type="submit"]');
        const originalBtnText = submitBtn.innerHTML;
        
        try {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Restableciendo...';
          
          const response = await fetch('/api/auth/reset-password', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${localStorage.getItem('token') || sessionStorage.getItem('token')}`
            },
            body: JSON.stringify({
              username: resetUsername,
              newPassword: newPassword
            })
          });
          
          const data = await response.json();
          
          if (!response.ok) {
            throw new Error(data.message || 'Error al restablecer la contraseña');
          }
          
          // Mostrar mensaje de éxito
          resetSuccessMessage.style.display = 'block';
          resetForm.reset();
          showNotification('¡Contraseña restablecida exitosamente!', 'success');
          
        } catch (error) {
          console.error('Error al restablecer contraseña:', error);
          showNotification(error.message || 'Error al restablecer la contraseña', 'error');
        } finally {
          // Restaurar botón del formulario de reset
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnText;
        }
      }); // end resetForm submit
    }); // end DOMContentLoaded
