// lineas-estadisticas-3.js — extraído del <script> en línea de lineas/estadisticas.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Variables para instancias de Highcharts
    let chartJonathanInstance = null;
    let chartLuisInstance = null;
    
    // Estado global del mes seleccionado
    let currentYear = new Date().getFullYear();
    let currentMonth = new Date().getMonth() + 1; // 1-12
    let sumarColchonActivo = false;

    // ===== Configuración de Teams de Líneas =====
    // Añadir un team nuevo = agregar un objeto aquí. La tarjeta, KPIs y gráfica
    // se generan automáticamente a partir de este array.
    // Teams de Líneas: se cargan desde la página de permisos (/api/lineas/teams).
    // NADA hardcodeado — la lista de teams y sus agentes sale de la tabla `users`.
    let TEAMS = [];

    // Normaliza nombre de agente (igual criterio que la gráfica) para cruzar roster ↔ leads.
    function normalizeAgentName(name) {
      return String(name || '').trim().replace(/_/g, ' ').replace(/\s+/g, ' ').toUpperCase();
    }

    // ¿el lead pertenece a este team? Por el token del supervisor CONGELADO en el lead
    // (no por el team actual del agente) — así las ventas cuentan donde se hicieron.
    function leadMatchesTeam(lead, team) {
      return !!team.teamWord && String((lead && lead.supervisor) || '').toUpperCase().includes(team.teamWord);
    }

    // ¿el "agente" es en realidad un supervisor de Líneas? (para no pintarlo como barra)
    // Se deriva de los supervisores que vienen de permisos, no de nombres fijos.
    function isSupervisorName(agente) {
      const a = normalizeAgentName(agente);
      return !!a && TEAMS.some(t => t.supervisor && t.supervisor === a);
    }

    // Construye TEAMS (y el roster de cada uno) desde permisos. El roster sirve para
    // mostrar TODOS los agentes del team aunque tengan 0 ventas en el mes.
    let __teamsLoaded = false;
    async function buildTeams() {
      if (__teamsLoaded && TEAMS.length) return;
      try {
        const res = await fetch('/api/lineas/teams', { credentials: 'include' });
        const data = res.ok ? await res.json() : null;
        const list = (data && data.teams) || [];
        TEAMS = list.map(t => {
          const token = String(t.token || '').toUpperCase();
          const slug = (token.toLowerCase() || 'team').replace(/[^a-z0-9]+/g, '-');
          return {
            teamWord: token, key: token, slug,
            title: t.label || ('Team ' + token),
            chartId: `chart-${slug}`, kpiPrefix: `kpi-${slug}-`, loadingId: `loading-${slug}`,
            roster: (t.agents || []).map(a => normalizeAgentName(a.name)).filter(Boolean),
            supervisor: normalizeAgentName((t.supervisor && t.supervisor.name) || ''),
          };
        });
        __teamsLoaded = true;
      } catch (_) { /* sin teams: la página queda vacía */ }
    }

    // Construye el esqueleto de cada tarjeta de team dentro de #teams-grid.
    function renderTeamCards() {
      const grid = document.getElementById('teams-grid');
      if (!grid) return;
      grid.innerHTML = TEAMS.map(t => `
        <div class="team-card">
          <div class="team-card-head">
            <div class="team-card-icon"><i class="ph ph-users-three" aria-hidden="true"></i></div>
            <h3 class="team-card-title" id="team-title-${t.slug}">${String(t.title||'').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}</h3>
          </div>
          <div class="team-stat-strip">
            <div class="tstat"><span class="tstat-label">Clientes</span><span class="tstat-val" id="${t.kpiPrefix}ventas">-</span></div>
            <div class="tstat"><span class="tstat-label">Líneas</span><span class="tstat-val" id="${t.kpiPrefix}ventas-lineas">-</span></div>
            <div class="tstat"><span class="tstat-label">Activas</span><span class="tstat-val tstat-green" id="${t.kpiPrefix}activas">-</span></div>
            <div class="tstat"><span class="tstat-label">Pendientes</span><span class="tstat-val" id="${t.kpiPrefix}lineas-pendientes">-</span></div>
            <div class="tstat"><span class="tstat-label">Canceladas</span><span class="tstat-val tstat-red" id="${t.kpiPrefix}lineas-canceladas">-</span></div>
          </div>
          <div class="team-svc-strip">
            <div class="tstat"><span class="tstat-label">Línea + Equipo</span><span class="tstat-val tstat-indigo" id="${t.kpiPrefix}svc-equipo">-</span></div>
            <div class="tstat"><span class="tstat-label">eSIM Card</span><span class="tstat-val tstat-cyan" id="${t.kpiPrefix}svc-esim">-</span></div>
            <div class="tstat"><span class="tstat-label">Wearable</span><span class="tstat-val tstat-amber" id="${t.kpiPrefix}svc-wearable">-</span></div>
          </div>
          <div class="team-chart-wrap">
            <div class="loading" id="${t.loadingId}"><div class="spinner"></div></div>
            <div id="${t.chartId}" class="team-chart"></div>
          </div>
          <a class="btn-detalle" href="/lineas/costumer.html?team=${encodeURIComponent(t.key)}">Ver detalle completo <i class="ph ph-caret-right" aria-hidden="true"></i></a>
        </div>
      `).join('');
    }

    // Pone una tarjeta de team en estado vacío (sin datos en el mes).
    function resetTeamCard(t) {
      const loadingEl = document.getElementById(t.loadingId);
      if (loadingEl) {
        loadingEl.innerHTML = '<p class="es-sin-datos">No hay datos para este mes</p>';
        loadingEl.style.display = 'block';
      }
      if (window[t.chartId + 'Instance']) {
        try { window[t.chartId + 'Instance'].destroy(); } catch (_) {}
        window[t.chartId + 'Instance'] = null;
      }
      ['ventas', 'ventas-lineas', 'activas', 'lineas-pendientes', 'lineas-canceladas',
       'svc-equipo', 'svc-esim', 'svc-wearable'].forEach(suffix => {
        const el = document.getElementById(t.kpiPrefix + suffix);
        if (el) el.textContent = '0';
      });
    }

    // Funciones de utilidad para manejo de fechas
    const __urlParams = (() => {
      try { return new URLSearchParams(window.location.search || ''); } catch (_) { return new URLSearchParams(); }
    })();
    const __rangeFrom = String(__urlParams.get('from') || '').trim();
    const __rangeTo = String(__urlParams.get('to') || '').trim();
    const __rangeTeam = String(__urlParams.get('team') || '').trim();

    function getMonthName(month) {
      const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 
                      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      return months[month - 1];
    }

    function updateMonthDisplay() {
      const monthName = getMonthName(currentMonth);
      document.getElementById('current-month-display').textContent = `${monthName} ${currentYear}`;
      
      // Calcular rango de fechas
      const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
      const startDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
      const endDate = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
      const hasRange = !!(__rangeFrom && __rangeTo);
      document.getElementById('date-range-display').textContent = hasRange ? `${__rangeFrom} al ${__rangeTo}` : `${startDate} al ${endDate}`;
    }

    function goToPreviousMonth() {
      currentMonth--;
      if (currentMonth < 1) {
        currentMonth = 12;
        currentYear--;
      }
      updateMonthDisplay();
      loadEstadisticas();
    }

    function goToNextMonth() {
      currentMonth++;
      if (currentMonth > 12) {
        currentMonth = 1;
        currentYear++;
      }
      updateMonthDisplay();
      loadEstadisticas();
    }

    function goToCurrentMonth() {
      const now = new Date();
      currentYear = now.getFullYear();
      currentMonth = now.getMonth() + 1;
      updateMonthDisplay();
      loadEstadisticas();
    }

    function toggleSumarColchon() {
      sumarColchonActivo = !sumarColchonActivo;
      const btn = document.getElementById('btn-sumar-colchon');
      btn.setAttribute('aria-pressed', String(sumarColchonActivo));
      btn.textContent = sumarColchonActivo ? 'Colchón sumado' : 'Sumar colchón';
      loadEstadisticas();
    }

    function filterLeadsByMonth(leads) {
      const hasRange = !!(__rangeFrom && __rangeTo);
      const startDate = hasRange ? __rangeFrom : `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
      const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
      const endDate = hasRange ? __rangeTo : `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
      
      
      let sinFecha = 0;
      let fueraRango = 0;
      let dentroRango = 0;
      
      const filtered = leads.filter(lead => {
        const diaVenta = lead.dia_venta || lead.fecha_venta || '';
        
        // Si no tiene dia_venta, excluir
        if (!diaVenta) {
          sinFecha++;
          return false;
        }
        
        // Filtrar SOLO por dia_venta dentro del mes (sin colchón)
        const ventaMesActual = diaVenta >= startDate && diaVenta <= endDate;
        
        if (ventaMesActual) {
          dentroRango++;
          return true;
        } else {
          fueraRango++;
          return false;
        }
      });
      

      return filtered;
    }

    // "Colchón": ventas de un mes anterior cuya instalación cae dentro del mes
    // seleccionado (misma lógica que usa estadisticas/estadisticas.html con
    // dia_venta/dia_instalacion, en vez de un campo colchon_* que no existe en BD).
    function getColchonLeads(leads) {
      const hasRange = !!(__rangeFrom && __rangeTo);
      const startDate = hasRange ? __rangeFrom : `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
      const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
      const endDate = hasRange ? __rangeTo : `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

      return leads.filter(lead => {
        const diaInstalacion = lead.dia_instalacion || lead.fecha_instalacion || '';
        if (!diaInstalacion) return false;
        const instalaEsteMes = diaInstalacion >= startDate && diaInstalacion <= endDate;
        if (!instalaEsteMes) return false;

        const diaVenta = lead.dia_venta || lead.fecha_venta || '';
        return !diaVenta || diaVenta < startDate;
      });
    }

    function __dedupeLeads(leads) {
      try {
        const byId = new Map();
        let dup = 0;
        (Array.isArray(leads) ? leads : []).forEach(l => {
          const key = String(l?._id || l?.id || l?.ID || l?.id_cliente || l?.idCliente || l?._raw?._id || '').trim();
          if (!key) {
            // Si no hay ID, mantener el registro (no se puede deduplicar)
            byId.set(Symbol('noid'), l);
            return;
          }
          if (byId.has(key)) {
            dup++;
            return;
          }
          byId.set(key, l);
        });
        const out = Array.from(byId.values());
        if (dup > 0) console.warn('[__dedupeLeads] Duplicados detectados y removidos:', dup, '=>', out.length);
        return out;
      } catch (_) {
        return Array.isArray(leads) ? leads : [];
      }
    }

    async function loadEstadisticas() {
      try {
        let allLeads = [];
        
        // Obtener datos reales de la API de Team Líneas (todos los datos o mes seleccionado)
        try {
          const endpoint = `/api/lineas-stats?allData=true&month=${currentYear}-${String(currentMonth).padStart(2, '0')}`;
          const response = await fetch(endpoint);
          if (response.ok) {
            const result = await response.json();
            allLeads = Array.isArray(result.data) ? result.data : (result.leads || []);
          } else {
            console.warn('[loadEstadisticas] Error en respuesta:', response.status);
            allLeads = [];  // sin datos falsos: si la API falla, no se muestra nada inventado
          }
        } catch (err) {
          console.warn('[loadEstadisticas] No se pudieron obtener datos reales, usando mock:', err.message);
          allLeads = [];  // sin datos falsos: si la API falla, no se muestra nada inventado
        }

        // Si aun así no hay datos, usar mock
        if (!allLeads || allLeads.length === 0) {
          allLeads = [];  // sin datos falsos: si la API falla, no se muestra nada inventado
        }

        // REPRO no cuenta como venta: reprocesa una venta de días atrás (se guarda como RESCHEDULED).
        allLeads = allLeads.filter(l => !/repro|resched|reagend/i.test(String(l && l.status || '')));

        // Filtrar por mes/rango seleccionado y deduplicar
        const leadsDelMes = filterLeadsByMonth(allLeads);
        const leads = __dedupeLeads(
          sumarColchonActivo
            ? [...leadsDelMes, ...getColchonLeads(allLeads)]
            : leadsDelMes
        );

        // Roster de agentes por team (página de permisos) para mostrarlos todos
        await buildTeams();

        // Si viene ?team=... en la URL, limitar la pantalla a ese team (por token)
        const __teamParamU = String(__rangeTeam || '').toUpperCase();

        // Procesar y renderizar cada team (dinámico desde permisos)
        const teamLeadsAll = [];
        TEAMS.forEach(t => {
          let teamLeads = __dedupeLeads(leads.filter(l => leadMatchesTeam(l, t)));
          if (__teamParamU && !__teamParamU.includes(t.teamWord)) teamLeads = [];

          if (teamLeads.length > 0 || (t.roster && t.roster.length > 0)) {
            renderTeamData(t.title, teamLeads, t.chartId, t.kpiPrefix, t.loadingId, t.roster);
            teamLeadsAll.push(...teamLeads);
          } else {
            resetTeamCard(t);
          }
        });

        // KPIs globales = suma de todos los teams (sin duplicados)
        updateGlobalKPIs(__dedupeLeads(teamLeadsAll));

      } catch (error) {
        console.error('[loadEstadisticas] Error fatal:', error);
      }
    }

    function __lineasStatNormalizeStatus(v) {
      const s = String(v || '').trim();
      if (!s) return '';
      return s.toUpperCase();
    }

    function __isActiveLikeStatus(stUpper) {
      const s = String(stUpper || '').toUpperCase();
      return (
        s === 'ACTIVE' ||
        s === 'ACTIVA' ||
        s.includes('ACTIV') ||
        s === 'COMPLETED' ||
        s.includes('COMPLET') ||
        s.includes('FINALIZ')
      );
    }

    function __isPendingLikeStatus(stUpper) {
      const s = String(stUpper || '').toUpperCase();
      return s === 'PENDING' || s === 'PENDIENTE';
    }

    function __isCancelledLikeStatus(stUpper) {
      const s = String(stUpper || '').toUpperCase();
      return s === 'CANCELLED' || s === 'CANCELADA' || s === 'CANCELADO';
    }

    function __getLineCount(lead) {
      // Preferir cantidad_lineas del campo principal
      const fromField = Number(lead?.cantidad_lineas || 0);
      if (fromField > 0) return fromField;
      
      // Si no hay cantidad_lineas, intentar contar desde lines_data
      const fromLinesData = Array.isArray(lead?.lines_data) ? lead.lines_data.length : 0;
      if (fromLinesData > 0) return fromLinesData;
      
      // Fallback: contar desde lineas_status (JSON keys)
      const fromStatusMap = lead?.lineas_status && typeof lead.lineas_status === 'object' ? Object.keys(lead.lineas_status).length : 0;
      if (fromStatusMap > 0) return fromStatusMap;
      
      // Último recurso: retornar 1 por defecto
      return 1;
    }

    // ── Tipos de servicio por línea (LÍNEA + EQUIPO / ESIM CARD / WEARABLE) ──
    // Acepta también los nombres del selector (WIRELESS, SIM WIRELES, TABLET, SMART WATCH)
    // por si queda algún dato sin migrar.
    function __svcTipo(v) {
      const s = String(v || '').toUpperCase();
      if (!s) return '';
      if (s.includes('EQUIPO') || s.includes('WIRELESS')) return 'equipo';
      if (s.includes('ESIM') || s.includes('SIM WIRELES')) return 'esim';
      if (s.includes('WEARABLE') || s.includes('TABLET') || s.includes('RELOJ') || s.includes('WATCH')) return 'wearable';
      return '';
    }

    // Servicio de cada línea del lead: preferir lines_data (por línea); fallback servicios[].
    function __getLineServices(lead) {
      try {
        let ld = lead?.lines_data;
        if (ld && typeof ld === 'object' && !Array.isArray(ld)) ld = Object.values(ld);
        if (Array.isArray(ld) && ld.length) {
          const vals = ld.map(x => (x && typeof x === 'object') ? (x.servicio || x.svc || '') : '');
          if (vals.some(Boolean)) return vals;
        }
        const sv = lead?.servicios;
        if (Array.isArray(sv) && sv.length) return sv;
      } catch (_) {}
      return [];
    }

    // Suma las líneas de `leads` por tipo de servicio → {equipo, esim, wearable}.
    function __countServiceTypes(leads) {
      const acc = { equipo: 0, esim: 0, wearable: 0 };
      (leads || []).forEach(lead => {
        __getLineServices(lead).forEach(v => {
          const t = __svcTipo(v);
          if (t) acc[t]++;
        });
      });
      return acc;
    }

    function __getLineStatus(lead, idx) {
      // Regla: si es 1 sola línea, el status del lead manda
      try {
        const lineCount = __getLineCount(lead);
        if (lineCount === 1) {
          const global = lead?.status ?? lead?.STATUS ?? lead?.estado;
          const norm = __lineasStatNormalizeStatus(global);
          if (norm) return norm;
        }
      } catch (_) {}

      // Multi-línea: preferir lineas_status (suele ser la fuente más confiable en TEAM_LINEAS)
      try {
        const ls = lead?.lineas_status || lead?.lineasStatus || lead?.lineasStatusMap || null;
        if (ls && Object.prototype.hasOwnProperty.call(ls, idx)) {
          return __lineasStatNormalizeStatus(ls[idx]);
        }
      } catch (_) {}

      try {
        const rawLs = lead?._raw?.lineas_status || lead?._raw?.lineasStatus || lead?._raw?.lineasStatusMap || null;
        if (rawLs && Object.prototype.hasOwnProperty.call(rawLs, idx)) {
          return __lineasStatNormalizeStatus(rawLs[idx]);
        }
      } catch (_) {}

      // Fallback: lead.lines[idx].status/estado
      try {
        const lines = Array.isArray(lead?.lines) ? lead.lines : (Array.isArray(lead?.lineas) ? lead.lineas : null);
        const row = lines && lines[idx] ? lines[idx] : null;
        if (row && (row.estado || row.status)) {
          return __lineasStatNormalizeStatus(row.estado || row.status);
        }
      } catch (_) {}

      try {
        const global = lead?.status ?? lead?.STATUS ?? lead?.estado;
        const norm = __lineasStatNormalizeStatus(global);
        if (norm) return norm;
      } catch (_) {}

      return 'PENDING';
    }

    function updateGlobalKPIs(allLeads) {

      let totalVentas = allLeads.length;
      let totalLineasActivas = 0;
      let totalLineasPendientes = 0;
      let totalLineasCanceladas = 0;
      let totalVentasPendientes = 0; // Leads con status pending
      let totalVentasLineas = 0; // Total de líneas sin importar status

      allLeads.forEach(lead => {
        const cantidadLineas = __getLineCount(lead);
        const statusGlobal = (lead.status || '').toLowerCase();

        totalVentasLineas += cantidadLineas;

        // Contar ventas pendientes (leads con status pending)
        if (statusGlobal.includes('pending')) {
          totalVentasPendientes++;
        }

        for (let i = 0; i < cantidadLineas; i++) {
          const lineStatus = __getLineStatus(lead, i);
          if (__isActiveLikeStatus(lineStatus)) totalLineasActivas++;
          else if (__isPendingLikeStatus(lineStatus)) totalLineasPendientes++;
          else if (__isCancelledLikeStatus(lineStatus)) totalLineasCanceladas++;
        }
      });
      
      // Actualizar KPIs globales en el DOM
      document.getElementById('kpi-global-ventas').textContent = totalVentas;
      document.getElementById('kpi-global-activas').textContent = totalLineasActivas;
      document.getElementById('kpi-global-lineas-pendientes').textContent = totalLineasPendientes;
      document.getElementById('kpi-global-lineas-canceladas').textContent = totalLineasCanceladas;
      document.getElementById('kpi-global-ventas-lineas').textContent = totalVentasLineas;

      // KPIs globales por tipo de servicio
      const svcGlobal = __countServiceTypes(allLeads);
      const gEquipo = document.getElementById('kpi-global-svc-equipo');
      const gEsim = document.getElementById('kpi-global-svc-esim');
      const gWear = document.getElementById('kpi-global-svc-wearable');
      if (gEquipo) gEquipo.textContent = svcGlobal.equipo;
      if (gEsim) gEsim.textContent = svcGlobal.esim;
      if (gWear) gWear.textContent = svcGlobal.wearable;
      
    }

    function renderTeamData(teamName, leads, canvasId, kpiPrefix, loadingId, roster) {
      roster = Array.isArray(roster) ? roster : [];
      if (leads.length === 0 && roster.length === 0) {
        console.warn(`[renderTeamData] No hay leads ni roster para ${teamName}`);
        return;
      }

      // Ocultar spinner de carga
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.style.display = 'none';

      // Agrupar por agente (excluyendo supervisores, derivados de permisos)
      const agentData = {};

      // Sembrar TODOS los agentes del team (página de permisos) en 0,
      // para que aparezcan en la gráfica aunque no tengan ventas este mes.
      roster.forEach(name => {
        if (name && !agentData[name]) agentData[name] = { ventas: 0, lineas: 0, equipo: 0, esim: 0, wearable: 0 };
      });


      // Log de status de todos los leads para debugging
      const statusCount = {};
      leads.forEach(l => {
        const st = (l.status || 'sin status').toLowerCase();
        statusCount[st] = (statusCount[st] || 0) + 1;
      });
      
      leads.forEach((lead, index) => {
        // En TEAM_LINEAS, el nombre del agente puede estar en agenteAsignado o _collection
        // nombre_agente contiene el supervisor
        const agenteRaw = lead.agenteAsignado || lead._collection || lead.agenteNombre || lead.agente || 'Sin asignar';
        const agente = normalizeAgentName(agenteRaw) || 'SIN ASIGNAR';
        
        // Log de los primeros 3 leads para debugging
        if (index < 3) {
        }
        
        // Excluir supervisores de las gráficas (por si acaso)
        const esSupervisor = isSupervisorName(agente);

        if (esSupervisor) {
          return; // Skip este lead
        }
        
        if (!agentData[agente]) {
          agentData[agente] = {
            ventas: 0,
            lineas: 0,
            equipo: 0,
            esim: 0,
            wearable: 0
          };
        }

        // Contar TODOS los leads como ventas (sin importar status)
        agentData[agente].ventas++;

        // Sumar líneas usando la misma lógica que los KPI
        agentData[agente].lineas += __getLineCount(lead);

        // Sumar líneas por tipo de servicio (misma lógica que los KPI de servicio)
        __getLineServices(lead).forEach(v => {
          const t = __svcTipo(v);
          if (t) agentData[agente][t]++;
        });
      });
      
      
      // Log detallado de ventas por agente
      const ventasPorAgente = {};
      
      leads.forEach(lead => {
        const agenteRaw = lead.agenteAsignado || lead._collection || 'Sin agente';
        const agente = normalizeAgentName(agenteRaw) || 'SIN AGENTE';
        const esSupervisor = isSupervisorName(agente);

        if (esSupervisor) return; // Excluir supervisores
        
        if (!ventasPorAgente[agente]) {
          ventasPorAgente[agente] = [];
        }
        
        ventasPorAgente[agente].push({
          cliente: lead.nombre_cliente || 'Sin nombre',
          telefono: lead.telefono_principal || 'Sin teléfono',
          lineas: __getLineCount(lead),
          status: lead.status || 'Sin status'
        });
      });
      
      // Mostrar ventas de cada agente
      Object.keys(ventasPorAgente).sort().forEach(agente => {
        const ventas = ventasPorAgente[agente];
        const totalLineas = ventas.reduce((sum, v) => sum + v.lineas, 0);
        
        
        ventas.forEach((venta, index) => {
        });
      });
      

      // Calcular KPIs globales - TODOS los leads cuentan como ventas
      let ventas = leads.length; // Contar TODOS los leads

      // Contar líneas activas, pendientes y canceladas: sumar líneas individuales por status
      let lineasActivas = 0;
      let lineasPendientes = 0;
      let lineasCanceladas = 0;
      let ventasLineas = 0;

      leads.forEach(lead => {
        const cantidadLineas = __getLineCount(lead);
        ventasLineas += cantidadLineas;

        for (let i = 0; i < cantidadLineas; i++) {
          const lineStatus = __getLineStatus(lead, i);
          if (__isActiveLikeStatus(lineStatus)) lineasActivas++;
          else if (__isPendingLikeStatus(lineStatus)) lineasPendientes++;
          else if (__isCancelledLikeStatus(lineStatus)) lineasCanceladas++;
        }
      });
      
      const activas = lineasActivas;
      const pendientes = lineasPendientes;
      const canceladas = lineasCanceladas;

      // Actualizar KPIs
      document.getElementById(kpiPrefix + 'ventas').textContent = ventas;
      document.getElementById(kpiPrefix + 'activas').textContent = activas;
      document.getElementById(kpiPrefix + 'lineas-pendientes').textContent = pendientes;
      document.getElementById(kpiPrefix + 'lineas-canceladas').textContent = canceladas;
      document.getElementById(kpiPrefix + 'ventas-lineas').textContent = ventasLineas;

      // KPIs por tipo de servicio (no tocan Clientes/Líneas: conteo independiente)
      const svc = __countServiceTypes(leads);
      const svcEquipoEl = document.getElementById(kpiPrefix + 'svc-equipo');
      const svcEsimEl = document.getElementById(kpiPrefix + 'svc-esim');
      const svcWearEl = document.getElementById(kpiPrefix + 'svc-wearable');
      if (svcEquipoEl) svcEquipoEl.textContent = svc.equipo;
      if (svcEsimEl) svcEsimEl.textContent = svc.esim;
      if (svcWearEl) svcWearEl.textContent = svc.wearable;

      // Preparar datos para gráfica de barras
      const agentes = Object.keys(agentData).sort();
      const ventasData = agentes.map(a => agentData[a].ventas);
      const lineasData = agentes.map(a => agentData[a].lineas);
      const equipoData = agentes.map(a => agentData[a].equipo || 0);
      const esimData = agentes.map(a => agentData[a].esim || 0);
      const wearableData = agentes.map(a => agentData[a].wearable || 0);


      // Renderizar gráfica con Highcharts 3D
      const chartElement = document.getElementById(canvasId);
      if (!chartElement) {
        console.error(`[renderTeamData] Elemento ${canvasId} no encontrado`);
        return;
      }

      if (window[canvasId + 'Instance']) {
        window[canvasId + 'Instance'].destroy();
      }

      window[canvasId + 'Instance'] = Highcharts.chart(canvasId, {
        chart: {
          type: 'column',
          options3d: {
            enabled: true,
            alpha: 15,
            beta: 0,
            depth: 100,
            viewDistance: 35
          },
          backgroundColor: 'rgba(0,0,0,0)',
          style: { fontFamily: "'Inter', system-ui, sans-serif" }
        },
        title: {
          text: `Rendimiento por Agente - ${teamName}`,
          style: {
            fontSize: '14px',
            fontWeight: '600',
            color: '#14212a'
          }
        },
        xAxis: {
          categories: agentes,
          labels: {
            skew3d: false,
            style: {
              fontSize: '11px',
              fontWeight: '600',
              color: '#334155'
            },
            rotation: -45
          },
          lineColor: 'rgba(13,20,32,0.18)',
          tickColor: 'rgba(13,20,32,0.18)'
        },
        yAxis: {
          title: { text: null },
          labels: { enabled: false },
          gridLineWidth: 0
        },
        tooltip: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(13,20,32,0.12)',
          borderRadius: 0,
          style: { color: '#0f172a', fontSize: '13px' },
          headerFormat: '<b style="color:#007098">{point.key}</b><br>',
          pointFormat: '<span style="color:#64748b">{series.name}:</span> <b style="color:#0f172a">{point.y}</b>'
        },
        plotOptions: {
          column: {
            // Cada serie con su propio `stack`: Ventas y Líneas quedan como columnas
            // sueltas (igual que antes) y los 3 tipos de servicio se apilan en una
            // tercera columna cuya altura total ≈ Líneas del agente.
            stacking: 'normal',
            depth: 70,
            dataLabels: {
              enabled: true,
              format: '{point.y}',
              style: {
                color: '#ffffff',
                fontSize: '14px',
                fontWeight: 'bold',
                textOutline: '2px rgba(0,0,0,0.6)'
              }
            },
            groupZPadding: 10,
            borderWidth: 0
          }
        },
        legend: {
          align: 'center',
          verticalAlign: 'top',
          layout: 'horizontal',
          itemStyle: {
            fontSize: '14px',
            fontWeight: 'bold',
            color: '#334155'
          },
          itemHoverStyle: { color: '#0f172a' }
        },
        series: [
          {
            name: 'Ventas',
            data: ventasData,
            stack: 'ventas',
            color: {
              linearGradient: { x1: 0, x2: 0, y1: 0, y2: 1 },
              stops: [
                [0, '#30a0c8'],
                [0.5, '#1f88ad'],
                [1, '#007098']
              ]
            }
          },
          {
            name: 'Líneas',
            data: lineasData,
            stack: 'lineas',
            color: {
              linearGradient: { x1: 0, x2: 0, y1: 0, y2: 1 },
              stops: [
                [0, '#4ade80'],
                [0.5, '#22c55e'],
                [1, '#16a34a']
              ]
            }
          },
          // Columna apilada de tipos de servicio (por agente). Sin etiquetas por
          // segmento para no saturar: los valores se ven en el tooltip.
          {
            name: 'Línea + Equipo',
            data: equipoData,
            stack: 'servicios',
            color: '#004e6b',
            dataLabels: { enabled: false }
          },
          {
            name: 'eSIM',
            data: esimData,
            stack: 'servicios',
            color: '#6cbfe0',
            dataLabels: { enabled: false }
          },
          {
            name: 'Wearable',
            data: wearableData,
            stack: 'servicios',
            color: '#eab308',
            dataLabels: { enabled: false }
          }
        ]
      });
    }

    document.addEventListener('DOMContentLoaded', async function(){
      if (window.loadSidebar) window.loadSidebar();

      // Cargar teams desde permisos y construir las tarjetas antes de los datos
      await buildTeams();
      renderTeamCards();

      // Configurar navegación mensual
      updateMonthDisplay();
      
      document.getElementById('btn-prev-month').addEventListener('click', goToPreviousMonth);
      document.getElementById('btn-next-month').addEventListener('click', goToNextMonth);
      document.getElementById('btn-current-month').addEventListener('click', goToCurrentMonth);
      document.getElementById('btn-sumar-colchon').addEventListener('click', toggleSumarColchon);
      
      // Cargar estadísticas del mes actual
      loadEstadisticas();
      // Tiempo real: recarga al cambiar datos de líneas (los charts hacen destroy/re-render).
      if (window.CRMRealtime) CRMRealtime.connect('lineas', loadEstadisticas);
    });
