// index-init.js — inicialización de la página de inicio.
// Extraído del <script> en línea de index.html para poder quitar unsafe-inline de la CSP.
// Verificar autenticación al cargar la página
    document.addEventListener('DOMContentLoaded', async function() {
      try {
        const res = await fetch('/api/auth/verify', { method: 'GET', credentials: 'include' });
        
        
        if (!res.ok) {
          console.error('❌ Respuesta no válida, redirigiendo a login');
          window.location.href = 'login.html';
          return;
        }
        
        const data = await res.json().catch((err) => {
          console.error('❌ Error parseando JSON:', err);
          return {};
        });
        
        
        const user = data?.user || {};
        
        // Verificar si realmente hay datos de usuario
        if (!user || !user.username) {
          console.error('❌ No se recibieron datos válidos del usuario');
          
          // Verificar si hay token en cookies
          
          // Intentar obtener de localStorage como fallback
          const storedUser = localStorage.getItem('user');
          
          if (!user.username && !storedUser) {
            console.error('❌ No hay datos de usuario disponibles, redirigiendo a login');
            window.location.href = 'login.html';
            return;
          }
        } else {
        }

        // Mostrar nombre de usuario en el sidebar
        const welcomeMessage = document.getElementById('welcome-message');
        if (welcomeMessage) {
          welcomeMessage.textContent = `Bienvenido/a, ${user.username || 'Usuario'}`;
        }

        // Actualizar información del usuario en el panel de bienvenida
        const welcomeUserName = document.getElementById('welcome-user-name');
        const welcomeUserRole = document.getElementById('welcome-user-role');
        
        if (welcomeUserName) {
          welcomeUserName.textContent = `Bienvenido/a, ${user.username || 'Usuario'}`;
        }
        
        if (welcomeUserRole) {
          const role = user.role || 'usuario';
          welcomeUserRole.textContent = `${role.charAt(0).toUpperCase() + role.slice(1)} - ${user.team || 'Sin equipo'}`;
        }

        // Mostrar nombre de usuario en el perfil de usuario
        const userNameElement = document.getElementById('user-name');
        if (userNameElement) {
          userNameElement.textContent = user.username || 'Usuario';
        } else {
        }

        // Mostrar rol del usuario
        const userRoleElement = document.getElementById('user-role');
        if (userRoleElement) {
          const role = user.role || 'usuario';
          userRoleElement.textContent = role.charAt(0).toUpperCase() + role.slice(1);
        } else {
        }

        // Mostrar opción de "Crear cuenta" solo si es ADMIN
        const createAccountItem = document.getElementById('menu-create-account');
        if (createAccountItem) {
          const roleLower = (user.role || '').toLowerCase();
          createAccountItem.style.display = roleLower === 'admin' ? 'block' : 'none';
        }


        // Actualizar estadísticas en el sidebar
        const sidebarUserSales = document.getElementById('sidebar-user-sales');
        const sidebarUserPoints = document.getElementById('sidebar-user-points');
        const sidebarUserTeam = document.getElementById('sidebar-user-team');

        if (sidebarUserTeam) {
          sidebarUserTeam.textContent = user.team || 'Sin equipo';
        }

        // Obtener estadísticas personales del usuario para el sidebar
        await loadUserStatsForSidebar(user.username);
        
        // Cargar datos del dashboard
        await loadDashboardData(user);

        // Función para actualizar información del usuario en el sidebar
        function updateUserInfoInSidebar() {
          
          // Actualizar nombre de usuario
          const userNameElement = document.getElementById('user-name');
          if (userNameElement) {
            userNameElement.textContent = user.username || 'Usuario';
          } else {
            console.error('Elemento #user-name no encontrado en el DOM');
          }

          // Actualizar rol del usuario
          const userRoleElement = document.getElementById('user-role');
          if (userRoleElement) {
            const role = user.role || 'usuario';
            userRoleElement.textContent = role.charAt(0).toUpperCase() + role.slice(1);
          } else {
            console.error('Elemento #user-role no encontrado en el DOM');
          }

          // Actualizar estadísticas en el sidebar
          const sidebarUserTeam = document.getElementById('sidebar-user-team');
          if (sidebarUserTeam) {
            sidebarUserTeam.textContent = user.team || 'Sin equipo';
          }

          // Recargar estadísticas para el sidebar
          loadUserStatsForSidebar(user.username);
        }

        // Esperar a que el sidebar se cargue y luego actualizar la información
        document.addEventListener('sidebar:loaded', updateUserInfoInSidebar);
        
        // También intentar actualizar inmediatamente en caso de que el sidebar ya esté cargado
        setTimeout(updateUserInfoInSidebar, 1000);

      } catch (e) {
        console.error('Error verificando autenticación:', e);
        window.location.href = 'login.html';
      }
    });

    // Función para cargar estadísticas personales del usuario para el sidebar
    async function loadUserStatsForSidebar(username) {
      try {
        // Obtener datos de leads/customers del usuario
        const response = await fetch('/api/leads', {
          method: 'GET',
          credentials: 'include'
        });

        if (response.ok) {
          const data = await response.json();
          const leads = data.data || [];

          // Calcular estadísticas del usuario actual
          const userLeads = leads.filter(lead => 
            lead.agenteNombre === username || 
            lead.agente === username ||
            lead.createdBy === username ||
            lead.ownerId === username
          );

          // Calcular ventas del mes actual
          const currentMonth = new Date().getMonth();
          const currentYear = new Date().getFullYear();
          const monthlyLeads = userLeads.filter(lead => {
            const leadDate = new Date(lead.fecha_contratacion || lead.createdAt || lead.fecha);
            return leadDate.getMonth() === currentMonth && leadDate.getFullYear() === currentYear;
          });

          // Actualizar estadísticas en el sidebar
          const sidebarUserSales = document.getElementById('sidebar-user-sales');
          if (sidebarUserSales) {
            sidebarUserSales.textContent = monthlyLeads.length;
          }

          // Calcular puntos totales
          const totalPoints = userLeads.reduce((sum, lead) => {
            const points = parseFloat(lead.puntaje || lead.points || 0);
            return sum + points;
          }, 0);

          const sidebarUserPoints = document.getElementById('sidebar-user-points');
          if (sidebarUserPoints) {
            sidebarUserPoints.textContent = totalPoints.toFixed(1);
          }
        }
      } catch (error) {
        // Mantener valores por defecto en caso de error
      }
    }

    // Función para cargar datos del dashboard
    async function loadDashboardData(user) {
      try {
        
        // Obtener datos de leads/customers
        const response = await fetch('/api/leads', {
          method: 'GET',
          credentials: 'include'
        });

        if (response.ok) {
          const data = await response.json();
          const leads = data.data || [];
          
          
          // Calcular métricas generales
          await updateDashboardMetrics(leads, user);
          
          // Actualizar estadísticas del usuario
          await updateUserStats(leads, user);
          
          // Crear gráficos
          await createCharts(leads);
          
        } else {
          console.error('Error cargando datos:', response.status);
        }
      } catch (error) {
        console.error('Error en loadDashboardData:', error);
      }
    }

    // Función para actualizar métricas del dashboard
    async function updateDashboardMetrics(leads, user) {
      const currentMonth = new Date().getMonth();
      const currentYear = new Date().getFullYear();
      
      // Filtrar leads del mes actual
      const monthlyLeads = leads.filter(lead => {
        const d = new Date(lead.dia_venta || lead.fecha_contratacion || lead.createdAt || lead.fecha);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      });

      const SOLD_STATUSES = new Set(['vendido','cerrado','aprobado','approved','sold','closed']);
      const monthlySalesLeads = monthlyLeads.filter(lead => SOLD_STATUSES.has(String(lead.status || '').toLowerCase()));

      // Ventas totales del mes (conteo de ventas)
      const ventasMes = monthlySalesLeads.length;
      // Puntos totales del mes
      const puntosMes = monthlyLeads.reduce((sum, l) => sum + (parseFloat(l.puntaje || l.points || 0) || 0), 0);

      // Mejor team del mes (por ventas)
      const teamCounts = {};
      monthlySalesLeads.forEach(l => { const t = l.team || l.TEAM || 'Sin equipo'; teamCounts[t] = (teamCounts[t]||0)+1; });
      const bestTeam = Object.entries(teamCounts).sort((a,b)=>b[1]-a[1])[0]?.[0] || '-';

      // Mejor vendedor del mes (por ventas)
      const sellerCounts = {};
      monthlySalesLeads.forEach(l => { const a = l.agenteNombre || l.agente || l.createdBy || l.ownerId || 'Desconocido'; sellerCounts[a] = (sellerCounts[a]||0)+1; });
      const bestSeller = Object.entries(sellerCounts).sort((a,b)=>b[1]-a[1])[0]?.[0] || '-';

      // Actualizar DOM KPIs
      const elSales = document.getElementById('month-sales-count'); if (elSales) elSales.textContent = ventasMes;
      const elPts = document.getElementById('month-points-total'); if (elPts) elPts.textContent = puntosMes.toFixed(2).replace(/\.00$/,'');
      const elTeam = document.getElementById('best-team-name'); if (elTeam) elTeam.textContent = bestTeam;
      const elSeller = document.getElementById('best-seller-name'); if (elSeller) elSeller.textContent = bestSeller;
    }

    // Función para actualizar estadísticas del usuario
    async function updateUserStats(leads, user) {
      const currentMonth = new Date().getMonth();
      const currentYear = new Date().getFullYear();
      
      // Filtrar leads del usuario
      const userLeads = leads.filter(lead => 
        lead.agenteNombre === user.username || 
        lead.agente === user.username ||
        lead.createdBy === user.username ||
        lead.ownerId === user.username
      );
      
      // Calcular estadísticas del usuario
      const userMonthlySales = userLeads.filter(lead => {
        const leadDate = new Date(lead.fecha_contratacion || lead.createdAt || lead.fecha);
        return leadDate.getMonth() === currentMonth && leadDate.getFullYear() === currentYear;
      }).length;
      
      const userTotalPoints = userLeads.reduce((sum, lead) => {
        return sum + parseFloat(lead.puntaje || lead.points || 0);
      }, 0);
      
      // Actualizar elementos del DOM
      document.getElementById('user-sales-count').textContent = userMonthlySales;
      document.getElementById('user-points-total').textContent = userTotalPoints.toFixed(1);
      document.getElementById('user-team-name').textContent = user.team || 'Sin equipo';
      
      // Calcular ranking (simulado)
      const allAgents = [...new Set(leads.map(lead => lead.agenteNombre || lead.agente).filter(Boolean))];
      const userRanking = Math.floor(Math.random() * allAgents.length) + 1;
      document.getElementById('user-ranking').textContent = `#${userRanking}`;
    }

    // Función para crear gráficos
    async function createCharts(leads) {
      // Gráfico de productos vendidos en el mes
      createProductsChart(leads);
      // Gráfico de distribución por teams (opcional mantener)
      createTeamsChart(leads);
    }

    function createProductsChart(leads) {
      const canvas = document.getElementById('productsChart');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');

      const now = new Date();
      const m = now.getMonth();
      const y = now.getFullYear();
      const SOLD_STATUSES = new Set(['vendido','cerrado','aprobado','approved','sold','closed']);

      // Filtrar ventas del mes
      const monthSales = leads.filter(l => {
        const d = new Date(l.dia_venta || l.fecha_contratacion || l.createdAt || l.fecha);
        return d.getMonth() === m && d.getFullYear() === y && SOLD_STATUSES.has(String(l.status || '').toLowerCase());
      });

      // Tomar nombre del producto
      const getProd = (l) => {
        const v = l.servicios || l.producto || l.product || l.service || l.servicio || '';
        if (!v) return 'SIN PRODUCTO';
        return String(v).replace(/[-_]/g,' ').toUpperCase();
      };

      const counts = {};
      monthSales.forEach(l => { const key = getProd(l); counts[key] = (counts[key]||0)+1; });

      // Ordenar por cantidad desc
      const entries = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
      const labels = entries.map(e=>e[0]);
      const data = entries.map(e=>e[1]);

      // Destruir gráfico previo si existe
      if (window.productsChartRef) { try { window.productsChartRef.destroy(); } catch(_){} }

      window.productsChartRef = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{
          label: 'Cantidad',
          data,
          backgroundColor: 'rgba(54, 162, 235, 0.7)',
          borderColor: 'rgba(54, 162, 235, 1)',
          borderWidth: 1,
          borderRadius: 4
        }]},
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            y: { beginAtZero: true, ticks: { stepSize: 1 } },
            x: { ticks: { autoSkip: false, maxRotation: 45, minRotation: 45 } }
          }
        }
      });
    }

    function createTeamsChart(leads) {
      const ctx = document.getElementById('teamsChart').getContext('2d');
      
      // Contar leads por team
      const teamCounts = {};
      leads.forEach(lead => {
        const team = lead.team || 'Sin equipo';
        teamCounts[team] = (teamCounts[team] || 0) + 1;
      });
      
      const teams = Object.keys(teamCounts);
      const counts = Object.values(teamCounts);
      const colors = [
        '#667eea', '#f093fb', '#4facfe', '#43e97b', 
        '#fa709a', '#feb47b', '#a8edea', '#d299c2'
      ];
      
      new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: teams,
          datasets: [{
            data: counts,
            backgroundColor: colors.slice(0, teams.length),
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: 'bottom',
              labels: {
                padding: 20,
                usePointStyle: true
              }
            }
          }
        }
      });
    }
