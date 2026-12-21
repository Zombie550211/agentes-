// lineas-costumer-3.js — extraído del <script> en línea de lineas/costumer.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Resuelve imagen_url sin importar si viene de Cloudinary (https://...) o local (/uploads/...)
// Eventos de los elementos generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).
var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;
    // Devuelve '' ante cualquier URL con caracteres que puedan escaparse de un
    // atributo HTML o de un literal JS. El resultado se interpola en src="…" y en
    // onclick="…('…')", así que sin este filtro una imagen_url guardada por un agente
    // ejecuta código en el navegador de quien abra la ficha (XSS almacenado).
    // El backend valida lo mismo en validators.validar_imagen_url — esto es la 2ª capa.
    function _resolveImgUrl(u) {
      if (!u) return '';
      u = String(u);
      if (/["'<>`\\\r\n\t]/.test(u) || u.indexOf('..') !== -1) return '';
      if (u.startsWith('http://') || u.startsWith('https://')) return u;
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(u)) return '';  // javascript:, data:, …
      return u.startsWith('/') ? u : '/' + u;
    }

    document.addEventListener('DOMContentLoaded', async function(){
      if (window.loadSidebar) window.loadSidebar();

      // Lógica para el botón de seeding
      const userRole = getUserRole();
      if (userRole === 'admin' || userRole === 'administrador') {
        document.getElementById('admin-actions').style.display = 'block';
      }

      // Mostrar nombre de usuario en header
      try {
        const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
        const username = user.username || user.name || 'Usuario';
        document.getElementById('header-username').textContent = username;
      } catch (_) {}

      // Para agentes de Team Líneas: ocultar filtros avanzados (STATUS / AGENTE)
      if (!userRole.includes('supervisor')) {
        try {
          const statusContainer = document.getElementById('status-filter-container');
          const agentContainer = document.getElementById('agent-filter-container');
          if (statusContainer) statusContainer.style.display = 'none';
          if (agentContainer) agentContainer.style.display = '';
        } catch (_) {}
      }

      const $ = (s) => document.querySelector(s);
      const $$ = (s) => Array.from(document.querySelectorAll(s));

      // Función global para mostrar notificaciones con diseño mejorado
      function showNotification(message, type = 'success') {
        // Remover notificación anterior si existe
        const existing = document.querySelector('.custom-notification');
        if (existing) existing.remove();
        
        const colors = {
          success: { bg: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', border: '#059669' },
          error: { bg: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)', border: '#dc2626' },
          warning: { bg: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', border: '#d97706' },
          info: { bg: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)', border: '#2563eb' }
        };
        
        const currentColor = colors[type] || colors.success;
        
        const notification = document.createElement('div');
        notification.className = 'custom-notification';
        notification.style.cssText = `
          position: fixed;
          top: 24px;
          right: 24px;
          background: ${currentColor.bg};
          color: white;
          padding: 16px 24px;
          border-radius: 12px;
          border-left: 4px solid ${currentColor.border};
          box-shadow: 0 10px 25px rgba(0,0,0,0.15), 0 4px 10px rgba(0,0,0,0.1);
          z-index: 10001;
          font-size: 14px;
          font-weight: 500;
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 300px;
          max-width: 500px;
          animation: slideInBounce 0.5s cubic-bezier(0.68, -0.55, 0.265, 1.55);
          backdrop-filter: blur(10px);
        `;
        
        const icons = {
          success: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
          error: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
          warning: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
          info: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
        };
        
        const icon = icons[type] || icons.success;
        
        notification.innerHTML = `
          <div style="flex-shrink: 0;">${icon}</div>
          <div style="flex: 1; line-height: 1.5;">${escH(message)}</div>
          <button class="notification-close" style="background: transparent; border: none; color: white; cursor: pointer; padding: 4px; display: flex; align-items: center; opacity: 0.8; transition: opacity 0.2s;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        `;
        
        // Agregar animaciones CSS si no existen
        if (!document.querySelector('#notification-styles')) {
          const style = document.createElement('style');
          style.id = 'notification-styles';
          style.textContent = `
            @keyframes slideInBounce {
              0% {
                transform: translateX(120%) scale(0.9);
                opacity: 0;
              }
              60% {
                transform: translateX(-10px) scale(1.02);
                opacity: 1;
              }
              100% {
                transform: translateX(0) scale(1);
                opacity: 1;
              }
            }
            @keyframes slideOutFade {
              0% {
                transform: translateX(0) scale(1);
                opacity: 1;
              }
              100% {
                transform: translateX(120%) scale(0.9);
                opacity: 0;
              }
            }
            .notification-close:hover {
              opacity: 1 !important;
              transform: rotate(90deg);
              transition: all 0.3s ease;
            }
            @keyframes fadeIn {
              from {
                opacity: 0;
              }
              to {
                opacity: 1;
              }
            }
            @keyframes scaleIn {
              0% {
                transform: scale(0.9);
                opacity: 0;
              }
              100% {
                transform: scale(1);
                opacity: 1;
              }
            }
          `;
          document.head.appendChild(style);
        }
        
        document.body.appendChild(notification);
        
        // Botón de cerrar
        const closeBtn = notification.querySelector('.notification-close');
        closeBtn.addEventListener('click', () => {
          notification.style.animation = 'slideOutFade 0.3s ease-in';
          setTimeout(() => notification.remove(), 300);
        });
        
        // Auto-remover después de 4 segundos
        setTimeout(() => {
          if (document.body.contains(notification)) {
            notification.style.animation = 'slideOutFade 0.3s ease-in';
            setTimeout(() => notification.remove(), 300);
          }
        }, 4000);
      }

      // Función para mostrar confirmación personalizada
      function showConfirm(title, message) {
        return new Promise((resolve) => {
          const overlay = document.createElement('div');
          overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10002;
            animation: fadeIn 0.2s ease-out;
            backdrop-filter: blur(4px);
          `;
          
          const modal = document.createElement('div');
          modal.style.cssText = `
            background: white;
            border-radius: 16px;
            padding: 0;
            max-width: 400px;
            width: 90%;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            animation: scaleIn 0.3s cubic-bezier(0.68, -0.55, 0.265, 1.55);
            overflow: hidden;
          `;
          
          modal.innerHTML = `
            <div style="padding: 24px 24px 20px; border-bottom: 1px solid #e5e7eb;">
              <div style="display: flex; align-items: center; gap: 12px;">
                <div style="width: 48px; height: 48px; border-radius: 12px; background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                  </svg>
                </div>
                <h3 style="margin: 0; color: #0f172a; font-size: 18px; font-weight: 700;">${title}</h3>
              </div>
            </div>
            <div style="padding: 20px 24px;">
              <p style="margin: 0; color: #64748b; font-size: 14px; line-height: 1.6;">${message}</p>
            </div>
            <div style="display: flex; gap: 12px; padding: 20px 24px; background: #f8f9fa; border-top: 1px solid #e5e7eb;">
              <button class="confirm-cancel" style="flex: 1; background: white; color: #64748b; border: 1px solid #e5e7eb; padding: 10px 20px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; transition: all 0.2s;">
                Cancelar
              </button>
              <button class="confirm-accept" style="flex: 1; background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); color: white; border: none; padding: 10px 20px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; transition: all 0.2s; box-shadow: 0 2px 8px rgba(239, 68, 68, 0.3);">
                Aceptar
              </button>
            </div>
          `;
          
          overlay.appendChild(modal);
          document.body.appendChild(overlay);
          
          // Agregar efectos hover
          const cancelBtn = modal.querySelector('.confirm-cancel');
          const acceptBtn = modal.querySelector('.confirm-accept');
          
          cancelBtn.addEventListener('mouseenter', () => {
            cancelBtn.style.background = '#f8f9fa';
            cancelBtn.style.borderColor = '#cbd5e1';
          });
          cancelBtn.addEventListener('mouseleave', () => {
            cancelBtn.style.background = 'white';
            cancelBtn.style.borderColor = '#e5e7eb';
          });
          
          acceptBtn.addEventListener('mouseenter', () => {
            acceptBtn.style.transform = 'translateY(-2px)';
            acceptBtn.style.boxShadow = '0 4px 12px rgba(239, 68, 68, 0.4)';
          });
          acceptBtn.addEventListener('mouseleave', () => {
            acceptBtn.style.transform = 'translateY(0)';
            acceptBtn.style.boxShadow = '0 2px 8px rgba(239, 68, 68, 0.3)';
          });
          
          // Event listeners
          cancelBtn.addEventListener('click', () => {
            overlay.style.animation = 'fadeIn 0.2s ease-out reverse';
            setTimeout(() => {
              overlay.remove();
              resolve(false);
            }, 200);
          });
          
          acceptBtn.addEventListener('click', () => {
            overlay.style.animation = 'fadeIn 0.2s ease-out reverse';
            setTimeout(() => {
              overlay.remove();
              resolve(true);
            }, 200);
          });
          
          // Cerrar al hacer clic fuera del modal
          overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
              overlay.style.animation = 'fadeIn 0.2s ease-out reverse';
              setTimeout(() => {
                overlay.remove();
                resolve(false);
              }, 200);
            }
          });
        });
      }

      // Configuración de actualización de STATUS
      const STATUS_ENDPOINT = '/api/lineas-team/status'; // Ajustar si tu ruta es distinta
      const STATUS_METHOD = 'PUT';
      // Servicios de una línea: los mismos del formulario Nuevo Lead (lineas/lead.html,
      // buildSvcOptions). Un valor antiguo que no esté en la lista se conserva como opción.
      const LINE_SVC_OPTIONS = ['SIM WIRELES', 'WIRELESS', 'TABLET', 'SMART WATCH'];
      function lineSvcOptions(actual) {
        const sel = String(actual || '').trim().toUpperCase() || 'SIM WIRELES';
        const opts = LINE_SVC_OPTIONS.slice();
        if (!opts.includes(sel)) opts.push(sel);
        return opts.map(o => `<option value="${escH(o)}"${o === sel ? ' selected' : ''}>${escH(o)}</option>`).join('');
      }
      const STATUS_OPTIONS = [
        { val: 'active', label: 'Active' },
        { val: 'pending', label: 'Pending' },
        { val: 'hold', label: 'Hold' },
        { val: 'cancelled', label: 'Cancelled' },
        { val: 'rescheduled', label: 'Rescheduled' },
        { val: 'completed', label: 'Completed' }
      ];

      // ── COLCHÓN LOGIC ──────────────────────────────────────────
      // Un lead es "colchón" cuando se vendió en un mes pero se instala en otro distinto.
      function isColchonLead(lead, refMonthStr) {
        try {
          const dv = String(lead.dia_venta || '').slice(0, 7);
          const di = String(lead.dia_instalacion || '').slice(0, 7);
          if (!dv || !di || dv === di) return false;
          if (refMonthStr) {
            // Con mes de referencia: colchón si se instaló en ESE mes pero se vendió en otro
            return dv !== refMonthStr && di === refMonthStr;
          }
          // Sin filtro de mes: colchón si instalación es posterior a la venta
          return dv < di;
        } catch (_) { return false; }
      }

      function _markColchon(items) {
        // Mes de referencia: usa el filtro de fechas activo (primer día del rango) o null
        const dateFrom = ($('#dateFrom')?.value || '').slice(0, 7) || null;
        items.forEach(function(lead) {
          const isRoute = isColchonLead(lead, dateFrom);
          const st = String(lead.status || '').toLowerCase();
          const isActive = st === 'completed' || st === 'active';
          // _es_colchon_route: cualquier lead cuyo "home month" es dia_instalacion
          // (active/completed instalados en mes distinto al de venta, O pending con instalación futura)
          lead._es_colchon_route = isRoute;
          // _es_colchon badge: solo active/completed (pendientes aún no son colchón confirmado)
          lead._es_colchon       = isRoute && isActive;
        });
      }

      // Tab activo de status ('all' | 'pending' | 'active' | 'completed' | 'colchon' | 'cancelled' | 'hold')
      let _activeStatusTab = 'all';
      // ────────────────────────────────────────────────────────────
      function getUserRole(){
        try{ const u = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}'); return String(u.role||'').toLowerCase(); }catch{ return ''; }
      }
      function canEditStatus(){
        const r = getUserRole();
        return r.includes('admin') || r.includes('administrador') || r.includes('backoffice') || r.includes('rol_icon');
      }
      /* ── Status de comisión (por cliente y por línea) ──
         Mismo catálogo y colores que residencial (js/ventas/costumer-main.js y
         CRM_PYTHON/estado_comision.py). Lo cambian gestión y supervisores; el servidor
         lo vuelve a comprobar (PUT /api/lineas-team/status-comision). */
      const LISTA_COMISION=['ACTIVE','CANCEL','COLLECTION','HOLD','IL','FES','REC AUD','CHECK','CXNC','EDAB','ACTIVE BY SYSTEM','CHB ALERT','CUENTA SUSPENDIDA','CASO PTE','CHB','CANCEL BY SYSTEM','SNAR','NO SE PUEDE VALIDAR','ACTIVE BY FASTGM','NEXT PAY','PENDING','OFICINA','RESERVA','REPRO','CHARGEBACK'];
      const COLOR_COMISION={
        'ACTIVE':'verde','ACTIVE BY SYSTEM':'verde-osc','ACTIVE BY FASTGM':'verde-osc',
        'CANCEL':'rojo','CANCEL BY SYSTEM':'rojo','CHARGEBACK':'rojo','NO SE PUEDE VALIDAR':'rojo-osc','CASO PTE':'rojo-osc',
        'HOLD':'amarillo','COLLECTION':'amarillo','NEXT PAY':'amarillo',
        'CXNC':'azul','PENDING':'azul','FES':'morado',
        'CUENTA SUSPENDIDA':'naranja','CHB':'naranja','CHB ALERT':'naranja','OFICINA':'oficina'
      };
      function comisionCls(v){ return v ? 'sis-'+(COLOR_COMISION[v]||'gris') : 'sis-nada'; }
      function canEditComision(){ return canEditStatus() || getUserRole().includes('supervisor'); }
      // Valor guardado del cliente (lineIndex null) o de una línea.
      function comisionDe(it, lineIndex){
        const v = lineIndex==null ? it.status_comision : ((it.lineas_status_comision||{})[String(lineIndex)]);
        const s = String(v||'').trim().toUpperCase();
        return LISTA_COMISION.includes(s) ? s : '';
      }
      // Píldora con el color del status; si se puede editar, lleva el select encima.
      function comisionHTML(docId, valor, lineIndex){
        const txt = valor || 'Sin status';
        const sel = canEditComision()
          ? `<select class="com-sel" data-id="${escH(String(docId))}" data-line="${lineIndex==null?'':lineIndex}" aria-label="Status de comisión${lineIndex==null?'':' de la línea '+(lineIndex+1)}">
               ${valor?'':'<option value="" selected>Sin status</option>'}
               ${LISTA_COMISION.map(o=>`<option value="${o}" ${o===valor?'selected':''}>${o}</option>`).join('')}
             </select>`
          : '';
        return `<span class="fc-com ${comisionCls(valor)}${sel?' fc-com-edit':''}"><span class="fc-com-txt">${escH(txt)}</span>${sel}</span>`;
      }

      function canDelete(){
        const r = getUserRole();
        return r.includes('admin') || r.includes('administrador') || r.includes('backoffice') || r.includes('rol_icon');
      }

      function normalizeDigits(v){ return String(v||'').replace(/\D+/g,''); }

      // Teams de Líneas desde la página de permisos (/api/lineas/teams). Sin hardcode.
      let LINEAS_TEAMS = [];
      // Supervisor que el backend le fija a quien mira: con locked=true la pantalla
      // no ofrece otros teams. Vacío para admin y backoffice, que los ven todos.
      let LINEAS_ASIGNADO = null;
      async function loadLineasTeams() {
        try {
          const r = await fetch('/api/lineas/teams', { credentials: 'include' });
          const d = r.ok ? await r.json() : null;
          LINEAS_TEAMS = (d && d.teams) || [];
          LINEAS_ASIGNADO = (d && d.assigned) || null;
        } catch (_) { LINEAS_TEAMS = []; LINEAS_ASIGNADO = null; }
      }

      // Token del team propio ('LUIS', 'JONATHAN'…) o '' si no hay uno fijado.
      function miTeamToken() {
        if (!LINEAS_ASIGNADO || !LINEAS_ASIGNADO.locked || !LINEAS_ASIGNADO.supervisor) return '';
        return normalizeTeamKey(LINEAS_ASIGNADO.supervisor);
      }

      // Clave canónica de team = token del team (JONATHAN/LUIS/VICTOR/…), derivado de permisos.
      function normalizeTeamKey(v) {
        const raw = String(v || '').trim().toUpperCase();
        if (!raw) return 'SIN TEAM';
        const cleaned = raw
          .replace(/[\.\t\r\n]+/g, ' ')
          .replace(/[^A-Z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!cleaned) return 'SIN TEAM';
        const t = LINEAS_TEAMS.find(tt => tt.token && cleaned.includes(tt.token));
        return t ? t.token : cleaned;
      }

      // Genera los botones del toggle de team y el select oculto desde permisos.
      function renderTeamToggle() {
        const tg = document.getElementById('teamToggle');
        if (tg) {
          tg.innerHTML = '<button class="tt-btn tt-active" data-team="">Todos</button>' +
            LINEAS_TEAMS.map(t => `<button class="tt-btn" data-team="${t.token || ''}">${(t.label || ('Team ' + (t.token || ''))).replace(/^Team\s+/i, '')}</button>`).join('');
        }
        const tf = document.getElementById('teamFilter');
        if (tf) {
          tf.innerHTML = '<option value="">Todos los Teams</option>' +
            LINEAS_TEAMS.map(t => `<option value="${t.token || ''}">${t.label || t.token}</option>`).join('');
        }
      }

      // Opciones <option> de supervisor para el formulario de edición (desde permisos).
      function supervisorOptionsHTML(currentSup) {
        const cur = String(currentSup || '').toUpperCase();
        return '<option value="">— Sin asignar —</option>' +
          LINEAS_TEAMS.map(t => {
            const val = (t.supervisor && t.supervisor.name) || t.token;
            const sel = (t.token && cur.includes(t.token)) ? 'selected' : '';
            return `<option value="${String(val).replace(/"/g,'&quot;')}" ${sel}>${String(val)}</option>`;
          }).join('');
      }

      // Estados de las líneas de un cliente, en MAYÚSCULAS. Se miran las dos
      // fuentes que conviven en los datos: lines_data (lines[].status) y el
      // JSON lineas_status, que es lo que usan las tarjetas para pintarlas.
      function estadosDeLineas(it) {
        const salida = [];
        const lineas = Array.isArray(it?.lines) ? it.lines : [];
        lineas.forEach(l => { if (l && l.status) salida.push(String(l.status).toUpperCase()); });
        const n = parseInt(it?.cantidad_lineas || 0, 10) || lineas.length;
        for (let i = 0; i < n; i++) {
          const s = extractLineStatus(it, i);
          if (s) salida.push(String(s).toUpperCase());
        }
        return salida;
      }

      function extractLineStatus(item, i) {
        if (!item) return '';
        const ls = item.lineas_status;
        if (ls) {
          if (Array.isArray(ls)) {
            return ls[i] ?? ls[i + 1] ?? '';
          }
          if (typeof ls === 'object') {
            return ls[i] ?? ls[String(i)] ?? ls[i + 1] ?? ls[String(i + 1)] ?? '';
          }
        }
        return '';
      }

      function getAgentRaw(it) {
        return it?.agenteAsignado || it?.agenteNombre || it?.agente || it?._collectionName || '';
      }

      function normalizeAgentKey(v) {
        return String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
      }

      // Desplegable de agentes. Un supervisor solo ve a los suyos; admin y
      // backoffice ven a todos, agrupados bajo el nombre de su supervisor.
      function populateAgentFilterFromItems(items) {
        const agentFilter = document.getElementById('agentFilter');
        if (!agentFilter) return;
        const teamFilter = document.getElementById('teamFilter');
        const selectedTeam = teamFilter ? String(teamFilter.value || '').trim().toUpperCase() : '';

        // agente -> token de su team, según permisos (no según el registro: un
        // lead viejo puede arrastrar el supervisor que tenía entonces).
        // Se indexan nombre Y usuario, y ambos sin puntos: los registros guardan
        // tanto "ANDREA ARDON" como "ANDREA.ARDON" según por dónde entraran.
        const teamDeAgente = new Map();   // clave normalizada -> token
        const plantilla    = new Map();   // token -> Set(nombres para mostrar)
        const nombreSup    = new Map();   // token -> nombre del supervisor
        const clavesDe = v => {
          const k = normalizeAgentKey(v);
          if (!k) return [];
          const sinPuntos = k.replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
          return sinPuntos === k ? [k] : [k, sinPuntos];
        };
        LINEAS_TEAMS.forEach(t => {
          const token = t.token || '';
          nombreSup.set(token, (t.supervisor && t.supervisor.name) || t.label || token);
          (t.agents || []).forEach(a => {
            clavesDe(a.name).concat(clavesDe(a.username)).forEach(k => teamDeAgente.set(k, token));
            const visible = normalizeAgentKey(a.name || a.username);
            if (visible) {
              if (!plantilla.has(token)) plantilla.set(token, new Set());
              plantilla.get(token).add(visible);
            }
          });
        });

        const grupos = new Map();         // token -> Set(agentes)
        const agregar = (token, agente) => {
          if (!agente) return;
          const k = token || 'SIN TEAM';
          if (!grupos.has(k)) grupos.set(k, new Set());
          grupos.get(k).add(agente);
        };

        (Array.isArray(items) ? items : []).forEach(it => {
          const sup = String(it?.supervisor || it?.team || it?.Team || it?.SUPERVISOR || '').trim().toUpperCase();
          if (selectedTeam && !sup.includes(selectedTeam)) return;
          const agente = normalizeAgentKey(getAgentRaw(it));
          if (!agente) return;
          const porPermisos = clavesDe(agente).map(k => teamDeAgente.get(k)).find(Boolean);
          agregar(porPermisos || normalizeTeamKey(sup), agente);
        });

        const miToken = miTeamToken();
        const esSupervisor = String(getUserRole() || '').includes('supervisor');
        const ordenar = s => Array.from(s).sort((a, b) => a.localeCompare(b));
        const opcion  = a => `<option value="${escH(a)}">${escH(a)}</option>`;

        let html = '<option value="">Todos</option>';

        if (miToken) {
          const propios = new Set(grupos.get(miToken) || []);
          // El supervisor ve su plantilla completa aunque algún agente no tenga
          // ventas en el periodo; un agente solo se ve a sí mismo (es lo único
          // que le devuelve el backend).
          if (esSupervisor) {
            const yaEstan = new Set();
            propios.forEach(a => clavesDe(a).forEach(k => yaEstan.add(k)));
            (plantilla.get(miToken) || new Set()).forEach(a => {
              // Mismo agente escrito de otra forma ("ANDREA.ARDON" / "ANDREA ARDON"):
              // se queda el que traen los datos, que es con el que filtra la tabla.
              if (!clavesDe(a).some(k => yaEstan.has(k))) propios.add(a);
            });
          }
          html += ordenar(propios).map(opcion).join('');
        } else {
          // Admin y backoffice: mismo listado, separado por supervisor.
          const tokens = Array.from(grupos.keys()).sort((a, b) => {
            if (a === 'SIN TEAM') return 1;
            if (b === 'SIN TEAM') return -1;
            return String(nombreSup.get(a) || a).localeCompare(String(nombreSup.get(b) || b));
          });
          html += tokens.map(token => {
            const etiqueta = token === 'SIN TEAM' ? 'Sin supervisor' : (nombreSup.get(token) || token);
            return `<optgroup label="${escH(etiqueta)}">` + ordenar(grupos.get(token)).map(opcion).join('') + '</optgroup>';
          }).join('');
        }

        const prev = String(agentFilter.value || '');
        agentFilter.innerHTML = html;
        if (prev && Array.from(agentFilter.options).some(o => o.value === prev)) {
          agentFilter.value = prev;
        }
      }

      function toYMDFromAnyDate(v){
        const s0 = String(v || '').trim();
        if (!s0) return '';
        const s = s0.slice(0, 32);
        const m1 = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m1) return `${m1[1]}-${m1[2]}-${m1[3]}`;
        const m2 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (m2) return `${m2[3]}-${m2[2].padStart(2,'0')}-${m2[1].padStart(2,'0')}`;
        const m3 = s.match(/^(\d{2})-(\d{2})-(\d{4})/);
        if (m3) return `${m3[3]}-${m3[2].padStart(2,'0')}-${m3[1].padStart(2,'0')}`;
        const d = new Date(s0);
        if (!isNaN(d)) {
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          return `${d.getFullYear()}-${mm}-${dd}`;
        }
        return '';
      }

      function sortOldToNew(items){
        const arr = Array.isArray(items) ? items : [];
        arr.sort((a, b) => {
          const aKey = toYMDFromAnyDate(a?.dia_venta) || toYMDFromAnyDate(a?.createdAt) || toYMDFromAnyDate(a?.fecha_contratacion) || '';
          const bKey = toYMDFromAnyDate(b?.dia_venta) || toYMDFromAnyDate(b?.createdAt) || toYMDFromAnyDate(b?.fecha_contratacion) || '';
          if (!aKey && !bKey) return 0;
          if (!aKey) return 1;
          if (!bKey) return -1;
          if (aKey < bKey) return -1;
          if (aKey > bKey) return 1;
          return 0;
        });
        return arr;
      }

      function sortNewToOld(items){
        const arr = Array.isArray(items) ? items : [];
        arr.sort((a, b) => {
          const aKey = toYMDFromAnyDate(a?.dia_venta) || toYMDFromAnyDate(a?.createdAt) || toYMDFromAnyDate(a?.fecha_contratacion) || '';
          const bKey = toYMDFromAnyDate(b?.dia_venta) || toYMDFromAnyDate(b?.createdAt) || toYMDFromAnyDate(b?.fecha_contratacion) || '';
          if (!aKey && !bKey) return 0;
          if (!aKey) return 1;
          if (!bKey) return -1;
          if (aKey > bKey) return -1;
          if (aKey < bKey) return 1;
          return 0;
        });
        return arr;
      }

      async function fetchData(){
        const headers = {};
        const resp = await fetch(`/api/lineas-team`, {
          credentials: 'include',
          headers: headers
        });
        const j = await resp.json();
        let data = Array.isArray(j?.data) ? j.data : [];
        
        // Filtrar datos según rol del usuario
        try {
          const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
          const role = String(user.role || '').toLowerCase();
          const username = String(user.username || '').toUpperCase();
          
          
          // Admin, BackOffice y rol_icon ven TODO
          if (role === 'admin' || role === 'administrador' || role === 'backoffice' || role === 'back office' || role === 'back_office' || role === 'rol_icon' || role === 'rol-icon' || role === 'rolicon') {
            return data;
          }
          
          // Supervisores ven solo leads de sus agentes
          if (role === 'supervisor' || role === 'supervisor team lineas') {
            return data;
          }
          
          // Vendedores/Agentes - el backend ya filtró los datos por su colección
          if (role === 'vendedor' || role === 'agente' || role === 'agent' || role === 'seller') {
            return data;
          }
          
          // Otros roles - filtrar por username como fallback
          data = data.filter(item => {
            const agente = String(item.agenteAsignado || item.agenteNombre || item.agente || item._collectionName || '').toUpperCase();
            return agente.includes(username) || agente === username;
          });
          
        } catch (e) {
          console.error('Error al filtrar datos por rol:', e);
        }
        
        return data;
      }

      function buildHeaders(){
        const thead = document.getElementById('costumer-thead');
        if (!thead) return;
        thead.innerHTML = `
          <tr>
            <th>Cliente</th>
            <th>Teléfono</th>
            <th>Cuenta</th>
            <th>Cant. líneas</th>
            <th>Líneas</th>
            <th>STATUS</th>
            <th>Día venta</th>
            <th>Día instalación</th>
            <th>ID</th>
            <th>Mercado</th>
            <th>Supervisor</th>
            <th>ACCIÓN</th>
          </tr>`;
      }

      /* opts.ventaStricta: el rango de fechas se evalúa SOLO contra dia_venta
         (sin la regla pending→instalación ni la excepción de colchones).
         Se usa para los KPIs de "Ventas", que deben cuadrar con las ventas
         reales del mes como en el widget de Team Líneas (ej. junio: 90/139). */
      function applyFilters(items, opts){
        const _ventaStricta = !!(opts && opts.ventaStricta);
        _markColchon(items);
        const query = ($('#q')?.value || '').trim().toUpperCase();
        const qDigits = normalizeDigits(query);
        const qstatus = ($('#qs')?.value || '').trim().toLowerCase();
        const qagent = ($('#agentFilter')?.value || '').trim().toUpperCase();
        // Leer team desde el toggle switch
        const _activeTeamBtn = document.querySelector('#teamToggle .tt-btn.tt-active');
        const qteam = (_activeTeamBtn ? (_activeTeamBtn.getAttribute('data-team')||'') : '').toUpperCase();
        const qlineStatus = ($('#lineStatusFilter')?.value || '').trim().toUpperCase();
        let dateFrom = ($('#dateFrom')?.value || '').trim();
        let dateTo = ($('#dateTo')?.value || '').trim();
        
        // No aplicar filtro de fechas por defecto - mostrar todos los leads
        // El usuario puede establecer fechas manualmente si lo desea
        
        const nombre = '';
        const tel = '';
        const cuenta = '';
        const autopay = '';
        const pin = '';
        const dir = '';
        const servs = [];
        let status = '';
        if (qstatus) status = qstatus;
        const dventa = '';
        const dinst = '';
        const cant = '';
        const idv = '';
        const mercado = [];
        let sup = '';
        if (!sup && defaultSupervisor) sup = defaultSupervisor;

        const selectedTeamKey = qteam ? normalizeTeamKey(qteam) : '';

        return items.filter(it=>{
          if (query) {
            const phoneDigits = normalizeDigits(it.telefono_principal);
            const phoneMatch = qDigits.length >= 3 && phoneDigits.includes(qDigits);
            const blob = [
              String(it.nombre_cliente||'').toUpperCase(),
              String(it.numero_cuenta||'').toUpperCase(),
              String(it.direccion||'').toUpperCase(),
              String(it.id||'').toUpperCase(),
              String(it.ID||'').toUpperCase(),
              it.telefono_principal||''
            ].join(' | ');
            if (!blob.includes(query) && !phoneMatch) return false;
          }
          if (nombre && !(String(it.nombre_cliente||'').toUpperCase().includes(nombre))) return false;
          if (tel && !(normalizeDigits(it.telefono_principal).includes(tel))) return false;
          if (cuenta && !(String(it.numero_cuenta||'').includes(cuenta))) return false;
          if (autopay && String(it.autopay||'').toLowerCase()!==autopay) return false;
          if (pin && !(String(it.pin_seguridad||'').includes(pin))) return false;
          if (dir && !(String(it.direccion||'').toUpperCase().includes(dir))) return false;
          if (servs.length && !servs.some(s=> (it.servicios||[]).includes(s))) return false;
          if (status && String(it.status||'').toLowerCase()!==status) return false;
          if (dventa && String(it.dia_venta||'')!==dventa) return false;
          if (dinst && String(it.dia_instalacion||'')!==dinst) return false;
          if (cant && Number(it.cantidad_lineas||0)!== Number(cant)) return false;
          if (idv && !(String(it.id||'').includes(idv))) return false;
          if (mercado.length && !mercado.includes(String(it.mercado||''))) return false;
          if (sup && !String(it.supervisor||'').toUpperCase().includes(sup.toUpperCase())) return false;
          // Filtro por agente asignado
          if (qagent && !(String(it.agenteAsignado||'').toUpperCase().includes(qagent) || 
                          String(it.agenteNombre||'').toUpperCase().includes(qagent) ||
                          String(it.agente||'').toUpperCase().includes(qagent))) return false;
          
          // Filtro por Team (supervisor)
          if (selectedTeamKey) {
            const itemTeamKey = normalizeTeamKey(it.supervisor || it.team || it.Team || it.SUPERVISOR || '');
            if (itemTeamKey !== selectedTeamKey) return false;
          }
          
          // Filtro por status de línea
          if (qlineStatus) {
            const _lineMatch = (st) => {
              const u = String(st || '').toUpperCase();
              if (qlineStatus === 'ACTIVA')     return u === 'ACTIVE' || u === 'ACTIVA' || u === 'COMPLETED' || u.includes('ACTIV') || u.includes('COMPLET');
              if (qlineStatus === 'CANCELADA')  return u === 'CANCELLED' || u === 'CANCELADA' || u.includes('CANCEL');
              if (qlineStatus === 'SUSPENDIDA') return u === 'HOLD' || u === 'SUSPENDIDA' || u.includes('HOLD') || u.includes('SUSPENDID');
              return u.includes(qlineStatus);
            };
            const lines = Array.isArray(it.lines) ? it.lines : [];
            const hasMatchingLine = lines.some(line => _lineMatch(line.status));
            if (!hasMatchingLine && !_lineMatch(it.status)) return false;
          }
          
          // Filtro por rango de fechas — se omite si hay texto de búsqueda activo
          if (!query) {
            const _stForDate = String(it.status || '').toLowerCase();
            const _isPending  = _stForDate === 'pending';
            const _isActive   = _stForDate === 'active' || _stForDate === 'completed';
            const _rawDate    = _ventaStricta ? (it.dia_venta || '')
                                : ((_isPending && it.dia_instalacion) ? it.dia_instalacion : (it.dia_venta || ''));
            const _normalize  = (d) => {
              let s = String(d || '');
              if (s.includes('/')) { const p = s.split('/'); if (p.length === 3) s = `${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`; }
              return s;
            };
            let diaRef  = _normalize(_rawDate);
            let diaInst = _normalize(it.dia_instalacion || '');
            // Colchón: lead ACTIVE/COMPLETED con dia_instalacion en rango aunque dia_venta esté fuera
            const instInRange = !_ventaStricta && _isActive && diaInst && (!dateFrom || diaInst >= dateFrom) && (!dateTo || diaInst <= dateTo);
            if (dateFrom && diaRef && diaRef < dateFrom && !instInRange) return false;
            if (dateTo   && diaRef && diaRef > dateTo   && !instInRange) return false;
          }

          // ── Filtro por tab de status ──
          if (_activeStatusTab === 'colchon') {
            if (!it._es_colchon_route) return false;
          } else if (_activeStatusTab !== 'all') {
            const st = String(it.status || '').toLowerCase();
            if (_activeStatusTab === 'active') {
              // "Active Líneas": cuenta el estado de las LÍNEAS, no el del cliente.
              // Antes este tab mezclaba clientes active y completed, que es justo
              // lo que ahora hace el tab de al lado.
              const estados = estadosDeLineas(it);
              if (estados.length) {
                if (!estados.some(e => e === 'ACTIVE' || e === 'ACTIVA' || e.includes('ACTIV'))) return false;
              } else if (st !== 'active') {
                // Registro sin detalle de líneas (datos antiguos): se cae al
                // status del cliente para no esconderlo de la vista.
                return false;
              }
            } else {
              if (st !== _activeStatusTab) return false;
            }
            // En tabs de status concreto: excluir colchones del tab "active/completed"
            if ((_activeStatusTab === 'active') && it._es_colchon) return false;
          }

          return true;
        });
      }

      function renderTable(items){
        buildHeaders();
        const tb = document.getElementById('costumer-tbody');
        const editable = canEditStatus();
        tb.innerHTML = items.map((it, idx)=>{
          const servArr = Array.isArray(it.servicios) ? it.servicios : (typeof it.servicios_texto==='string' ? it.servicios_texto.split(/[,;]+/).map(s=>s.trim()).filter(Boolean) : []);
          const tels = Array.isArray(it.telefonos) ? it.telefonos : [];
          const lines = Array.isArray(it.lines) ? it.lines : [];
          const maxLen = Math.max(servArr.length, tels.length, lines.length);
          
          const pairs = Array.from({length: maxLen}).map((_,i)=>{
            const s = servArr[i] || '';
            const t = tels[i] || '';
            return (s||t) ? `${s}${s&&t?': ':''}${t}` : '';
          }).filter(Boolean);
          
          const cant = (it.cantidad_lineas!=null) ? it.cantidad_lineas : (Array.isArray(it.telefonos) ? it.telefonos.length : '');
          const hasMultipleLines = cant > 1;
          const statusLower = String(it.status||'').toLowerCase();
          const docId = it._id || it.id || '';
          const statusCell = editable
            ? `<select class="status-select status-select-card status-select-${statusLower}" data-id="${docId}" data-prev="${statusLower}">
                 ${STATUS_OPTIONS.map(o=>`<option value="${o.val}" ${o.val===statusLower?'selected':''}>${o.label}</option>`).join('')}
               </select>`
            : String(it.status||'').toUpperCase();
          
          // Determinar color del badge de status
          let statusBadgeClass = 'status-badge ';
          if (statusLower === 'completed') statusBadgeClass += 'status-completed';
          else if (statusLower === 'pending') statusBadgeClass += 'status-pending';
          else if (statusLower === 'active') statusBadgeClass += 'status-active';
          else statusBadgeClass += 'bg-gray-200 text-gray-700';

          // Avatar con iniciales
          const _nameParts = (it.nombre_cliente||'?').trim().split(/\s+/);
          const _initials = _nameParts.length >= 2
            ? (_nameParts[0][0] + _nameParts[_nameParts.length-1][0]).toUpperCase()
            : (_nameParts[0][0]||'?').toUpperCase();
          const _ccClass = statusLower==='pending'?'cc-pending':statusLower==='completed'?'cc-completed':statusLower==='active'?'cc-active':statusLower==='repro'?'cc-repro':statusLower==='cancelled'?'cc-cancelled':'';
          const _avClass = statusLower==='pending'?'cca-pending':statusLower==='completed'?'cca-completed':statusLower==='active'?'cca-active':statusLower==='repro'?'cca-repro':'cca-default';
          const _badgeClass = statusLower==='pending'?'cc-badge-pending':statusLower==='completed'?'cc-badge-completed':statusLower==='active'?'cc-badge-active':statusLower==='repro'?'cc-badge-repro':'cc-badge-default';
          const _badgeIcon = statusLower==='completed'?'fa-check-circle':statusLower==='pending'?'fa-clock':statusLower==='active'?'fa-circle':'fa-circle';
          const _statusDisplay = editable ? statusCell : `<span class="cc-badge ${_badgeClass}"><i class="fas ${_badgeIcon}"></i>${String(it.status||'').toUpperCase()}</span>`;
          const _isColchon = !!it._es_colchon;
          const _colchonBadge = _isColchon ? '<span class="badge-colchon">🛏 Colchón</span>' : '';

          const _field = (icon, label, value) =>
            `<div class="client-card-field">
               <div class="ccf-icon-wrap"><i class="fas ${icon}"></i></div>
               <div class="ccf-wrap">
                 <span class="ccf-label">${label}</span>
                 <span class="ccf-value">${value}</span>
               </div>
             </div>`;

          const _dato = (rotulo, valor) =>
            `<div><dt>${rotulo}</dt><dd>${valor}</dd></div>`;

          let mainRow = `<tr class="table-row expandable-row lc-client lc-glass${_isColchon ? ' row-colchon' : ''}" data-row-index="${idx}" data-id="${docId}">
            <td colspan="12">
              <div class="lc-client-row">
                <div class="lc-av" style="--c:${fcColorEstadoPlano(statusLower)}">${_initials}</div>
                <div class="lc-main">
                  <h3>${escH(it.nombre_cliente||'')}</h3>
                  <dl class="lc-meta">
                    ${it.telefono_principal ? _dato('Teléfono', escH(lcTelefono(it.telefono_principal))) : ''}
                    ${it.numero_cuenta ? _dato('Cuenta', escH(it.numero_cuenta)) : ''}
                    ${_dato('Líneas', cant ? `<span class="lc-tag">${cant} línea${cant>1?'s':''}</span>` : '—')}
                    ${it.dia_venta ? _dato('Venta', escH(lcFechaCorta(it.dia_venta))) : ''}
                    ${it.dia_instalacion ? _dato('Instalación', escH(lcFechaCorta(it.dia_instalacion))) : ''}
                    ${it.mercado ? _dato('Mercado', escH(it.mercado)) : ''}
                    ${it.supervisor ? _dato('Supervisor', escH(it.supervisor)) : ''}
                    ${(it.ID||it.id||it._id) ? _dato('ID', escH(it.ID||it.id||it._id)) : ''}
                  </dl>
                </div>
                <div class="lc-actions">
                  ${_isColchon ? '<span class="lc-tag">🛏 Colchón</span>' : ''}
                  <span class="fc-com lc-com ${comisionCls(comisionDe(it))}" data-com-cliente="${escH(String(docId))}" title="Status de comisión"><span class="fc-com-txt">${escH(comisionDe(it)||'Sin status')}</span></span>
                  <label class="lc-pill" style="--c:${fcColorEstadoPlano(statusLower)}">
                    <span>${escH(fcEtiquetaEstado(statusLower))}</span>
                    ${editable ? '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 3.5l3 3 3-3"/></svg>' : ''}
                    ${editable ? statusCell : ''}
                  </label>
                  ${canDelete() ? `<button class="lc-round lc-del btn-delete-client" data-id="${docId}" type="button" title="Eliminar cliente" aria-label="Eliminar cliente">
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4"/></svg>
                  </button>` : ''}
                  <button class="lc-round lc-tog row-arrow" type="button" aria-label="Desplegar">
                    <svg viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>
                  </button>
                </div>
              </div>
            </td>
          </tr>`;
          
          // Fila expandible — siempre se genera
          {
            let detailsHTML = `<tr class="details-row" data-row-index="${idx}" style="display:none;">
              <td colspan="12" style="padding:0;">
                <div class="fc">

                  <!-- Cabecera: quién es y qué se puede hacer. El estado se ve
                       aquí pero se cambia en la lista de Cuenta. -->
                  <header class="fc-head">
                    <div class="fc-avatar" style="--c:${fcColorEstadoPlano(statusLower)}">${escH(fcIniciales(it.nombre_cliente))}</div>
                    <div class="fc-who">
                      <h3>${escH(it.nombre_cliente || 'Sin nombre')}</h3>
                      <div class="fc-meta">
                        <span class="fc-status fc-static" data-row="${idx}" style="--c:${fcColorEstado(statusLower)}">
                          <span class="fc-status-txt">${escH(fcEtiquetaEstado(statusLower))}</span>
                        </span>
                        ${it.numero_cuenta ? `<span>Cuenta ${escH(it.numero_cuenta)}</span>` : ''}
                        ${it.supervisor ? `<span class="fc-dot-sep"></span><span>${escH(it.supervisor)}</span>` : ''}
                      </div>
                    </div>
                    <div class="fc-actions">
                      <span class="ile-save-msg" data-row="${idx}"></span>
                      ${editable ? `<button type="button" class="fc-btn fc-btn-ghost" ${_acc('click','fcDescartar',[idx])}>Descartar</button>
                      <button type="button" class="fc-btn fc-btn-primary btn-save-ile" data-row="${idx}" data-id="${docId}">Guardar</button>`
                      : '<span class="fc-fijo">Solo lectura</span>'}
                    </div>
                  </header>

                  <div class="fc-grid">
                    <section class="fc-cell">
                      <div class="fc-section-title">Cliente</div>
                      <div class="fc-list fc-glass fc-card">
                        <div class="fc-row">
                          <label for="fc-nom-${idx}">Nombre</label>
                          <div class="fc-val"><input id="fc-nom-${idx}" class="ile-nombre" data-row="${idx}" value="${escH(it.nombre_cliente||'')}" data-inicial="${escH(it.nombre_cliente||'')}" ${editable?'':'disabled'}></div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-tel-${idx}">Teléfono</label>
                          <div class="fc-val"><input id="fc-tel-${idx}" type="tel" class="ile-tel" data-row="${idx}" value="${escH(it.telefono_principal||'')}" data-inicial="${escH(it.telefono_principal||'')}" ${editable?'':'disabled'}></div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-dir-${idx}">Dirección</label>
                          <div class="fc-val"><input id="fc-dir-${idx}" class="ile-dir" data-row="${idx}" value="${escH(it.direccion||'')}" data-inicial="${escH(it.direccion||'')}" ${editable?'':'disabled'}></div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-pin-${idx}">PIN de seguridad</label>
                          <div class="fc-val">
                            <input id="fc-pin-${idx}" type="password" class="ile-pin" data-row="${idx}" data-id="${docId}" value="" data-inicial="" placeholder="${it.tiene_pin ? '••••••' : 'Sin PIN'}" autocomplete="off" ${editable?'':'disabled'} style="letter-spacing:.2em">
                            <button class="fc-icon-btn" type="button" ${_acc('click','fcVerPin',[_accEL])}>Mostrar</button>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section class="fc-cell">
                      <div class="fc-section-title">Cuenta</div>
                      <div class="fc-list fc-glass fc-card">
                        <div class="fc-row">
                          <label for="fc-cta-${idx}">Número de cuenta</label>
                          <div class="fc-val"><input id="fc-cta-${idx}" class="ile-cuenta" data-row="${idx}" value="${escH(it.numero_cuenta||'')}" data-inicial="${escH(it.numero_cuenta||'')}" ${editable?'':'disabled'}></div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-st-${idx}">Status</label>
                          <div class="fc-val">
                            <select id="fc-st-${idx}" class="ile-status fc-plain" data-row="${idx}" ${editable?'':'disabled'} ${_acc('change','fcCambioEstado',[_accEL])}>
                              ${STATUS_OPTIONS.map(o=>`<option value="${o.val}" ${o.val===statusLower?'selected':''}>${o.label}</option>`).join('')}
                            </select>
                            <svg class="fc-chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>
                          </div>
                        </div>
                        <div class="fc-row">
                          <label>Status comisión</label>
                          <div class="fc-val">${comisionHTML(docId, comisionDe(it), null)}</div>
                        </div>
                        <div class="fc-row">
                          <label>Líneas</label>
                          <div class="fc-val">
                            <span class="fc-count" data-row="${idx}">${escH(String(cant||1))}</span>
                            <input type="hidden" class="ile-cant" data-row="${idx}" value="${escH(String(cant||1))}" data-inicial="${escH(String(cant||1))}">
                            ${editable?`<div class="fc-stepper">
                              <button type="button" ${_acc('click','fcLineas',[idx,-1])} aria-label="Menos">−</button><span></span><button type="button" ${_acc('click','fcLineas',[idx,1])} aria-label="Más">+</button>
                            </div>`:''}
                          </div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-merc-${idx}">Mercado</label>
                          <div class="fc-val">
                            <select id="fc-merc-${idx}" class="ile-mercado fc-plain" data-row="${idx}" data-inicial="${escH(String(it.mercado||'').toUpperCase())}" ${editable?'':'disabled'}>
                              ${(()=>{ const m=String(it.mercado||'').toUpperCase(); const ops=['BAMO','ICON']; return (m && !ops.includes(m) ? `<option value="${escH(m)}" selected>${escH(m)}</option>` : (m ? '' : '<option value="" selected>—</option>')) + ops.map(o=>`<option value="${o}" ${o===m?'selected':''}>${o}</option>`).join(''); })()}
                            </select>
                            <svg class="fc-chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>
                          </div>
                        </div>
                        <div class="fc-row">
                          <label for="fc-sup-${idx}">Supervisor</label>
                          <div class="fc-val">
                            ${(LINEAS_ASIGNADO && LINEAS_ASIGNADO.locked)
                              ? `<span class="fc-fijo">${escH(it.supervisor || LINEAS_ASIGNADO.label || '')}</span>
                            <input type="hidden" class="ile-supervisor" data-row="${idx}" value="${escH(it.supervisor||'')}" data-inicial="${escH(it.supervisor||'')}">`
                              : `<select id="fc-sup-${idx}" class="ile-supervisor fc-plain" data-row="${idx}" ${editable?'':'disabled'}>
                              ${supervisorOptionsHTML(it.supervisor)}
                            </select>
                            <svg class="fc-chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>`}
                          </div>
                        </div>
                      </div>
                    </section>

                    <section class="fc-cell">
                      <div class="fc-section-title">Imagen del lead</div>
                      <label class="fc-glass fc-drop fc-card ile-img-zone" data-row="${idx}"
                        ${editable?`${_acc('dragover','_fcZonaSobre',[_accEL],{prevent:true,stop:true})}${_acc('dragleave','_fcZonaFuera',[_accEL])}${_acc('drop','_fcZonaSoltar',[_accEV,_accEL])}`:''}>
                        <div class="fc-ph ile-img-ph" style="${it.imagen_url?'display:none;':''}">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 9"/></svg>
                          <p>${editable?'Añadir imagen':'Sin imagen'}</p>
                          <small>${editable?'Arrastra aquí o haz clic':''}</small>
                        </div>
                        <img class="ile-img-preview" src="${_resolveImgUrl(it.imagen_url)}" style="${it.imagen_url?'':'display:none;'}" ${_acc('click','_fcImgVer',[_accEL],{stop:true,prevent:true})} ${_acc('error','_fcImgRota',[_accEL])}>
                        <span class="ile-img-hint" style="display:none"></span>
                        ${editable?`<button type="button" class="fc-img-remove ile-img-remove" style="${it.imagen_url?'':'display:none;'}" ${_acc('click','_clImgRemove',[_accEL],{stop:true,prevent:true})}>Quitar</button>
                        <input type="file" class="ile-img-input" accept="image/*" style="display:none" ${_acc('change','_clImgSelect',[_accEV,_accEL])}>`:''}
                      </label>
                    </section>

                    <section class="fc-cell">
                      <div class="fc-section-title">Fechas</div>
                      <div class="fc-glass fc-timeline fc-card">
                        <div class="fc-tl-track">
                          <div class="fc-tl-point">
                            <small>Venta</small>
                            <strong class="fc-d1-lbl" data-row="${idx}">—</strong>
                            <input type="date" class="ile-dventa" data-row="${idx}" value="${it.dia_venta||''}" data-inicial="${it.dia_venta||''}" ${editable?'':'disabled'} ${_acc('change','fcFechas',[idx])}>
                          </div>
                          <div class="fc-tl-line"><em class="fc-gap" data-row="${idx}"></em></div>
                          <div class="fc-tl-point fc-end">
                            <small>Instalación</small>
                            <strong class="fc-d2-lbl" data-row="${idx}">—</strong>
                            <input type="date" class="ile-dinst" data-row="${idx}" value="${it.dia_instalacion||''}" data-inicial="${it.dia_instalacion||''}" ${editable?'':'disabled'} ${_acc('change','fcFechas',[idx])}>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section class="fc-cell">
                      <div class="fc-section-title">Notas</div>
                      <div class="fc-glass fc-card fc-notes-card">
                        <div class="fc-notes ile-notes-container" data-lead="${docId}">
                          <div class="fc-empty">Sin notas todavía</div>
                        </div>
                        ${editable?`<div class="fc-compose ile-add-note-area" data-lead="${docId}">
                          <input class="ile-note-ta" placeholder="Escribe una nota…" autocomplete="off" ${_acc('input','fcNotaEscrita',[_accEL])} ${_acc('keydown','_fcNotaTecla',[_accEV,docId])}>
                          <button type="button" class="fc-send" disabled aria-label="Añadir nota" ${_acc('click','saveLeadNote',[docId])}>
                            <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 12V2M2.5 6.5L7 2l4.5 4.5"/></svg>
                          </button>
                        </div>`:''}
                      </div>
                    </section>

                    <section class="fc-cell">
                      <div class="fc-section-title">Llamadas de verificación</div>
                      <div class="fc-glass fc-calls fc-card ile-llamadas-wrap" data-lead="${docId}">
                        <div class="ile-caps-row-lineas" data-lead="${docId}"></div>
                        <div class="ile-llamada-reg-lineas" data-lead="${docId}"></div>
                      </div>
                    </section>
                  </div>

                  <section class="fc-lineas">
                    <div class="fc-lineas-head">
                      <h4>Líneas asociadas</h4>
                      <span class="fc-badge">${escH(String(maxLen || cant || 1))}</span>
                    </div>
                    <div class="fc-lineas-grid">`;
            
            // Mostrar cada línea con su información completa
            for (let i = 0; i < maxLen; i++) {
              const lineData = lines[i] || {};
              const telefono = tels[i] || lineData.telefono || '';
              const servicio = servArr[i] || lineData.servicio || '';
              
              // Leer notas desde lineas_notas en lugar de lines
              const lineasNotas = it.lineas_notas || {};
              const notas = lineasNotas[i] || [];

              // Obtener status de esta línea específica
              let lineStatus = extractLineStatus(it, i);
              if (!lineStatus && Array.isArray(lines) && lines[i] && lines[i].status) lineStatus = lines[i].status;
              if (!lineStatus && Number(cant || 0) === 1 && it.status) lineStatus = it.status;
              lineStatus = String(lineStatus || 'PENDING').toUpperCase();
              
              detailsHTML += `
                <article class="fc-line line-card fc-glass">
                  <div class="fc-line-top">
                    <div class="fc-line-ico">
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 006.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 013 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>
                    </div>
                    <div class="fc-line-id">
                      <h5>Línea ${i+1}</h5>
                      <div class="fc-line-num line-tel-display">${escH(telefono || 'Sin teléfono')}</div>
                    </div>
                    <label class="fc-status fc-line-status" style="--c:${fcColorEstadoLinea(lineStatus)}">
                      <span class="fc-status-txt">${escH(lineStatus)}</span>
                      ${getUserRole() === 'supervisor' ? '' : '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 3.5l3 3 3-3"/></svg>'}
                      <select class="line-status-select" data-client-id="${docId}" data-line-index="${i}" ${getUserRole() === 'supervisor' ? 'disabled' : ''} ${_acc('change','fcEstadoLinea',[_accEL])} aria-label="Estado de la línea">
                        ${['PENDING','ACTIVE','COMPLETED','REPRO','CANCELLED'].map(function(e){
                          return `<option value="${e}" ${lineStatus === e ? 'selected' : ''}>${e}</option>`;
                        }).join('')}
                      </select>
                    </label>
                  </div>

                  <div class="fc-row fc-line-view">
                    <label>Status comisión</label>
                    <div class="fc-val">${comisionHTML(docId, comisionDe(it, i), i)}</div>
                  </div>
                  <div class="fc-row fc-line-view">
                    <label>Servicio</label>
                    <div class="fc-val"><span class="fc-fijo line-serv-display">${escH(servicio || 'N/A')}</span></div>
                  </div>
                  ${editable ? `<div class="fc-row fc-line-view">
                    <label>Edición</label>
                    <div class="fc-val">
                      <button type="button" class="fc-icon-btn btn-edit-line" data-client-id="${docId}" data-line-index="${i}">Editar</button>
                    </div>
                  </div>
                  <div class="line-edit-form fc-line-edit" data-client-id="${docId}" data-line-index="${i}" style="display:none;">
                    <div class="fc-row">
                      <label for="fc-ltel-${docId}-${i}">Teléfono</label>
                      <div class="fc-val"><input type="tel" inputmode="tel" maxlength="20" placeholder="Número de la línea" id="fc-ltel-${docId}-${i}" class="line-edit-tel" value="${escH(telefono)}"></div>
                    </div>
                    <div class="fc-row">
                      <label for="fc-lsvc-${docId}-${i}">Servicio</label>
                      <div class="fc-val">
                        <select id="fc-lsvc-${docId}-${i}" class="line-edit-serv fc-plain">${lineSvcOptions(servicio)}</select>
                        <svg class="fc-chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>
                      </div>
                    </div>
                    <div class="fc-line-edit-acciones">
                      <button type="button" class="fc-btn fc-btn-primary btn-save-line">Guardar</button>
                      <button type="button" class="fc-btn fc-btn-ghost btn-cancel-line">Cancelar</button>
                      <span class="line-edit-msg"></span>
                    </div>
                  </div>` : ''}

                  <details class="fc-line-notes">
                    <summary>
                      Notas <span class="fc-n">${notas.length}</span>
                      <svg class="fc-chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2"><path d="M1.5 1.5l5 5-5 5"/></svg>
                    </summary>
                    <div class="notes-list fc-notes" data-line-index="${i}">
                      ${notas.length > 0 ? notas.map((nota, nIdx) => {
                        const textoNota = nota.texto || nota;
                        let fechaNota = '';
                        if (nota.fecha) {
                          fechaNota = new Date(nota.fecha).toLocaleString('es-ES', {
                            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
                          });
                        }
                        const autor = nota.autor || '';
                        return `
                        <div class="note-item fc-note" data-note-index="${nIdx}">
                          <div class="note-text">${escH(textoNota)}</div>
                          ${fechaNota ? `<time>${escH(fechaNota)}${autor ? ' · ' + escH(autor) : ''}</time>` : ''}
                          <div class="fc-note-acciones">
                            <button type="button" class="fc-icon-btn btn-edit-note" data-client-id="${docId}" data-line-index="${i}" data-note-index="${nIdx}" title="Editar nota">Editar</button>
                            ${canDelete() ? `<button type="button" class="fc-icon-btn fc-borrar btn-delete-note" data-client-id="${docId}" data-line-index="${i}" data-note-index="${nIdx}" title="Eliminar nota">Eliminar</button>` : ''}
                          </div>
                        </div>`;
                      }).join('') : '<div class="fc-empty">Sin notas en esta línea</div>'}
                    </div>
                    ${editable ? `<div class="note-form fc-compose" data-line-index="${i}">
                      <textarea class="note-textarea" rows="1" placeholder="Nota para esta línea…"></textarea>
                      <button type="button" class="fc-send btn-save-note" aria-label="Añadir nota">
                        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 12V2M2.5 6.5L7 2l4.5 4.5"/></svg>
                      </button>
                      <button type="button" class="btn-cancel-note" hidden></button>
                    </div>` : ''}
                  </details>
                </article>`;
            }
            
            detailsHTML += `
                    </div>
                  </section>
                </div>
              </td>
            </tr>`;
            
            mainRow += detailsHTML;
          }
          
          return mainRow;
        }).join('');
        
        // El detalle frena sus clics para que no lleguen a otros listeners (antes onclick="event.stopPropagation()"
        // en .fc). Los botones de dentro siguen andando: js/core/acciones.js escucha en captura.
        document.querySelectorAll('.details-row .fc').forEach(fc => fc.addEventListener('click', e => e.stopPropagation()));

        // Agregar event listeners para expandir/colapsar
        document.querySelectorAll('.expandable-row').forEach(row => {
          row.addEventListener('click', function(e) {
            // No expandir si se hace clic en el select o en otro botón (borrar…).
            // La flecha .row-arrow también es un <button>, pero ella sí despliega.
            if (e.target.closest('select') || (e.target.closest('button') && !e.target.closest('.row-arrow'))) return;
            
            const rowIndex = this.getAttribute('data-row-index');
            const detailsRow = document.querySelector(`.details-row[data-row-index="${rowIndex}"]`);
            const arrow = this.querySelector('.row-arrow');

            if (detailsRow) {
              const isVisible = detailsRow.style.display !== 'none';
              // Las filas se pintan como bloques (ver .lc-list en el CSS), así
              // que 'block', no 'table-row'.
              detailsRow.style.display = isVisible ? 'none' : 'block';
              this.classList.toggle('is-open', !isVisible);
              // Cargar notas al expandir
              if (!isVisible) {
                const leadId = this.getAttribute('data-id');
                const notesContainer = detailsRow.querySelector(`.ile-notes-container[data-lead="${leadId}"]`);
                if (notesContainer) loadLeadNotes(leadId, notesContainer);
                if (typeof _loadLlamadasLineas === 'function') _loadLlamadasLineas(leadId, detailsRow);
                // Fechas de la ficha: las etiquetas y los días de diferencia
                // se calculan aquí, no vienen en el HTML.
                if (typeof fcFechas === 'function') fcFechas(rowIndex);
              }
            }
          });
        });
        
        // Event listeners para botones de agregar nota
        document.querySelectorAll('.btn-add-note').forEach(btn => {
          btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const lineIndex = this.getAttribute('data-line-index');
            const detailsRow = this.closest('.details-row');
            const noteForm = detailsRow.querySelector(`.note-form[data-line-index="${lineIndex}"]`);
            if (noteForm) {
              noteForm.style.display = noteForm.style.display === 'none' ? 'block' : 'none';
              if (noteForm.style.display === 'block') {
                const textarea = noteForm.querySelector('.note-textarea');
                if (textarea) textarea.focus();
              }
            }
          });
        });
        
        // Event listeners para agregar nota
        document.querySelectorAll('.btn-save-note').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            const noteForm = this.closest('.note-form');
            const textarea = noteForm.querySelector('.note-textarea');
            const noteText = textarea.value.trim();
            
            if (!noteText) {
              showNotification('Por favor escribe una nota', 'error');
              return;
            }
            
            const lineIndex = parseInt(noteForm.getAttribute('data-line-index'));
            const detailsRow = noteForm.closest('.details-row');
            const rowIndex = detailsRow.getAttribute('data-row-index');
            const clientData = allItems[parseInt(rowIndex)];
            const clientId = clientData._id || clientData.id;
            
            // Guardar en el backend
            try {
              const response = await fetch('/api/lineas-team/notes', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                  clientId: clientId,
                  lineIndex: lineIndex,
                  noteText: noteText
                })
              });
              
              const result = await response.json();
              
              if (!response.ok || !result.success) {
                throw new Error(result.message || 'Error al guardar la nota');
              }
              
              // Actualizar el objeto lineas_notas en allItems
              if (!clientData.lineas_notas) {
                clientData.lineas_notas = {};
              }
              if (!clientData.lineas_notas[lineIndex]) {
                clientData.lineas_notas[lineIndex] = [];
              }
              clientData.lineas_notas[lineIndex].push(result.data);
              
              // Agregar la nota visualmente
              const notesList = detailsRow.querySelector(`.notes-list[data-line-index="${lineIndex}"]`);
              const fecha = new Date(result.data.fecha).toLocaleString('es-ES', { 
                year: 'numeric', 
                month: '2-digit', 
                day: '2-digit', 
                hour: '2-digit', 
                minute: '2-digit' 
              });
              const autor = result.data.autor || '';
              
              // Remover el aviso de lista vacía
              const noNotesMsg = notesList.querySelector('.fc-empty');
              if (noNotesMsg) noNotesMsg.remove();

              // Agregar nueva nota, con el mismo formato que las ya pintadas
              const newNote = document.createElement('div');
              newNote.className = 'note-item fc-note';
              newNote.innerHTML = `
                <div class="note-text">${escH(result.data.texto)}</div>
                <time>${escH(fecha)}${autor ? ' · ' + escH(autor) : ''}</time>
              `;
              notesList.appendChild(newNote);

              // El contador del desplegable
              const cuenta = noteForm.closest('.fc-line-notes');
              if (cuenta) {
                const n = cuenta.querySelector('.fc-n');
                if (n) n.textContent = notesList.querySelectorAll('.note-item').length;
              }

              // La caja de escritura de la ficha es fija: se limpia, no se oculta.
              textarea.value = '';
              if (!noteForm.classList.contains('fc-compose')) noteForm.style.display = 'none';
              
              // Mostrar notificación de éxito
              showNotification('Nota guardada correctamente', 'success');
            } catch (error) {
              console.error('Error al guardar nota:', error);
              showNotification('Error al guardar la nota: ' + error.message, 'error');
            }
          });
        });
        
        // Event listeners para cancelar nota
        document.querySelectorAll('.btn-cancel-note').forEach(btn => {
          btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const noteForm = this.closest('.note-form');
            const textarea = noteForm.querySelector('.note-textarea');
            textarea.value = '';
            if (!noteForm.classList.contains('fc-compose')) noteForm.style.display = 'none';
          });
        });
        
        // Event listeners para editar nota
        document.querySelectorAll('.btn-edit-note').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            const clientId = this.getAttribute('data-client-id');
            const lineIndex = parseInt(this.getAttribute('data-line-index'));
            const noteIndex = parseInt(this.getAttribute('data-note-index'));
            
            const noteItem = this.closest('.note-item');
            const noteTextDiv = noteItem.querySelector('.note-text');
            const currentText = noteTextDiv.textContent;
            
            // Crear textarea para editar
            const editArea = document.createElement('textarea');
            editArea.value = currentText;
            editArea.style.cssText = 'width:100%; min-height:60px; padding:6px; border:1px solid #e5e7eb; border-radius:4px; font-size:13px; font-family:inherit; resize:vertical;';
            
            // Crear botones de guardar/cancelar
            const btnContainer = document.createElement('div');
            btnContainer.style.cssText = 'display:flex; gap:6px; margin-top:6px;';
            btnContainer.innerHTML = `
              <button class="btn-save-edit" style="background:#10b981; color:#fff; border:none; padding:4px 12px; border-radius:4px; font-size:11px; cursor:pointer; font-weight:600;">Guardar</button>
              <button class="btn-cancel-edit" style="background:#64748b; color:#fff; border:none; padding:4px 12px; border-radius:4px; font-size:11px; cursor:pointer;">Cancelar</button>
            `;
            
            // Reemplazar contenido con textarea
            const originalContent = noteTextDiv.parentElement.innerHTML;
            noteTextDiv.parentElement.innerHTML = '';
            noteTextDiv.parentElement.appendChild(editArea);
            noteTextDiv.parentElement.appendChild(btnContainer);
            editArea.focus();
            
            // Cancelar edición
            btnContainer.querySelector('.btn-cancel-edit').addEventListener('click', function() {
              noteTextDiv.parentElement.innerHTML = originalContent;
              // Re-agregar event listeners
              renderTable(applyFilters(allItems));
            });
            
            // Guardar edición
            btnContainer.querySelector('.btn-save-edit').addEventListener('click', async function() {
              const newText = editArea.value.trim();
              if (!newText) {
                showNotification('La nota no puede estar vacía', 'error');
                return;
              }
              
              try {
                const response = await fetch('/api/lineas-team/notes/edit', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    clientId: clientId,
                    lineIndex: lineIndex,
                    noteIndex: noteIndex,
                    noteText: newText
                  })
                });
                
                const result = await response.json();
                
                if (!response.ok || !result.success) {
                  throw new Error(result.message || 'Error al editar la nota');
                }
                
                // Actualizar en allItems
                const detailsRow = noteItem.closest('.details-row');
                const rowIndex = detailsRow.getAttribute('data-row-index');
                const clientData = allItems[parseInt(rowIndex)];
                if (clientData.lineas_notas && clientData.lineas_notas[lineIndex]) {
                  clientData.lineas_notas[lineIndex][noteIndex].texto = newText;
                  clientData.lineas_notas[lineIndex][noteIndex].editado = new Date().toISOString();
                }
                
                showNotification('Nota actualizada correctamente', 'success');
                
                // Re-renderizar la tabla
                renderTable(applyFilters(allItems));
              } catch (error) {
                console.error('Error al editar nota:', error);
                showNotification('Error al editar la nota: ' + error.message, 'error');
              }
            });
          });
        });
        
        // Event listeners para eliminar nota
        document.querySelectorAll('.btn-delete-note').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            
            const confirmed = await showConfirm(
              'Eliminar Nota',
              '¿Estás seguro de que deseas eliminar esta nota? Esta acción no se puede deshacer.'
            );
            
            if (!confirmed) return;
            
            const clientId = this.getAttribute('data-client-id');
            const lineIndex = parseInt(this.getAttribute('data-line-index'));
            const noteIndex = parseInt(this.getAttribute('data-note-index'));
            
            try {
              const response = await fetch('/api/lineas-team/notes/delete', {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                  clientId: clientId,
                  lineIndex: lineIndex,
                  noteIndex: noteIndex
                })
              });
              
              const result = await response.json();
              
              if (!response.ok || !result.success) {
                throw new Error(result.message || 'Error al eliminar la nota');
              }
              
              // Actualizar en allItems
              const noteItem = this.closest('.note-item');
              const detailsRow = noteItem.closest('.details-row');
              const rowIndex = detailsRow.getAttribute('data-row-index');
              const clientData = allItems[parseInt(rowIndex)];
              
              if (clientData.lineas_notas && clientData.lineas_notas[lineIndex]) {
                clientData.lineas_notas[lineIndex].splice(noteIndex, 1);
              }
              
              showNotification('Nota eliminada correctamente', 'success');
              
              // Re-renderizar la tabla
              renderTable(applyFilters(allItems));
            } catch (error) {
              console.error('Error al eliminar nota:', error);
              showNotification('Error al eliminar la nota: ' + error.message, 'error');
            }
          });
        });
        
        // Event listeners para guardar edición inline
        document.querySelectorAll('.btn-save-ile').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            const rowIdx  = parseInt(this.getAttribute('data-row'));
            const clientId = this.getAttribute('data-id');
            const detailsRow = document.querySelector(`.details-row[data-row-index="${rowIdx}"]`);
            if (!detailsRow) return;
            const msgEl = detailsRow.querySelector(`.ile-save-msg[data-row="${rowIdx}"]`);
            if (msgEl) { msgEl.textContent = 'Guardando...'; msgEl.style.color = '#64748b'; }

            const getF = (cls) => { const el = detailsRow.querySelector(`.${cls}[data-row="${rowIdx}"]`); return el ? el.value : null; };
            const payload = { id: clientId };
            const nombre  = getF('ile-nombre');     if (nombre !== null)  payload.nombre_cliente = nombre;
            const tel     = getF('ile-tel');         if (tel !== null)     payload.telefono_principal = tel;
            const cuenta  = getF('ile-cuenta');      if (cuenta !== null)  payload.numero_cuenta = cuenta;
            const pinEl   = detailsRow.querySelector(`.ile-pin[data-row="${rowIdx}"]`);
            // El PIN ya no viene en el listado: el campo empieza vacío. Solo se manda si el
            // usuario lo escribió o lo cambió; si no, se dejaría en blanco el PIN guardado.
            if (pinEl && pinEl.value !== (pinEl.dataset.inicial || '')) payload.pin_seguridad = pinEl.value;
            const dir     = getF('ile-dir');         if (dir !== null)     payload.direccion = dir;
            const status  = getF('ile-status');      if (status !== null)  payload.status = status;
            const dventa  = getF('ile-dventa');      if (dventa !== null)  payload.dia_venta = dventa;
            const dinst   = getF('ile-dinst');       if (dinst !== null)   payload.dia_instalacion = dinst;
            const cant    = getF('ile-cant');        if (cant !== null)    payload.cantidad_lineas = parseInt(cant);
            const supVal  = getF('ile-supervisor');  if (supVal !== null && supVal !== '') payload.supervisor = supVal;
            const merc    = getF('ile-mercado');     if (merc === 'BAMO' || merc === 'ICON') payload.mercado = merc;

            // Imagen
            const zone = detailsRow.querySelector(`.ile-img-zone[data-row="${rowIdx}"]`);
            if (zone) {
              const file = zone._imgFile;
              if (file) {
                try {
                  if (msgEl) { msgEl.textContent = 'Subiendo imagen...'; }
                  const fd = new FormData(); fd.append('file', file);
                  const res = await fetch('/api/files/upload', { method:'POST', credentials:'include', body:fd });
                  if (!res.ok) throw new Error('Error subiendo imagen');
                  const d = await res.json();
                  payload.imagen_url = (d.data&&d.data.url)||d.file_path||d.url||'';
                } catch(err) {
                  if (msgEl) { msgEl.textContent = 'Error imagen: '+err.message; msgEl.style.color='#dc2626'; }
                  return;
                }
              } else {
                const preview = zone.querySelector('.ile-img-preview');
                if (preview && preview.style.display !== 'none' && preview.src && !preview.src.startsWith('data:')) {
                  payload.imagen_url = preview.src;
                } else if (preview && (preview.style.display === 'none' || !preview.src)) {
                  payload.imagen_url = '';
                }
              }
            }

            try {
              const response = await fetch('/api/lineas-team/update', {
                method: 'PUT',
                headers: { 'Content-Type':'application/json' },
                body: JSON.stringify(payload)
              });
              const result = await response.json();
              if (!response.ok || !result.success) throw new Error(result.message || 'Error al guardar');
              if (msgEl) { msgEl.textContent = '✓ Guardado'; msgEl.style.color = '#065f46'; }
              showNotification('Cliente actualizado correctamente', 'success');
              // Actualizar datos locales
              const item = allItems.find(i => String(i._id||i.id) === String(clientId));
              if (item) {
                if (payload.nombre_cliente) item.nombre_cliente = payload.nombre_cliente;
                if (payload.telefono_principal) item.telefono_principal = payload.telefono_principal;
                if (payload.numero_cuenta) item.numero_cuenta = payload.numero_cuenta;
                if (payload.pin_seguridad !== undefined) {
                  item.tiene_pin = !!String(payload.pin_seguridad).trim();
                  if (pinEl) pinEl.dataset.inicial = payload.pin_seguridad;
                }
                if (payload.direccion !== undefined) item.direccion = payload.direccion;
                if (payload.status) item.status = payload.status;
                if (payload.dia_venta) item.dia_venta = payload.dia_venta;
                if (payload.dia_instalacion) item.dia_instalacion = payload.dia_instalacion;
                if (payload.cantidad_lineas) item.cantidad_lineas = payload.cantidad_lineas;
                if (payload.imagen_url !== undefined) item.imagen_url = payload.imagen_url;
                if (payload.supervisor)  item.supervisor = payload.supervisor;
                if (payload.mercado)     item.mercado = payload.mercado;
              }
            } catch(err) {
              if (msgEl) { msgEl.textContent = 'Error: '+err.message; msgEl.style.color='#dc2626'; }
            }
          });
        });

        // Event listeners para editar línea individual
        document.querySelectorAll('.btn-edit-line').forEach(btn => {
          btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const card = this.closest('.line-card');
            if (!card) return;
            const form = card.querySelector('.line-edit-form');
            if (!form) return;
            // Ocultar otros formularios abiertos
            document.querySelectorAll('.line-edit-form').forEach(f => {
              if (f !== form) { f.style.display = 'none'; f.closest('.line-card')?.classList.remove('fc-editando'); }
            });
            const abrir = form.style.display === 'none';
            form.style.display = abrir ? 'block' : 'none';
            // Mientras se edita, fuera las filas de solo lectura (si no, "Servicio" sale dos veces).
            card.classList.toggle('fc-editando', abrir);
            if (abrir) form.querySelector('.line-edit-tel')?.focus();
          });
        });

        document.querySelectorAll('.btn-cancel-line').forEach(btn => {
          btn.addEventListener('click', function(e) {
            e.stopPropagation();
            this.closest('.line-edit-form').style.display = 'none';
            this.closest('.line-card')?.classList.remove('fc-editando');
          });
        });

        document.querySelectorAll('.btn-save-line').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            const form = this.closest('.line-edit-form');
            const clientId = form.getAttribute('data-client-id');
            const lineIndex = parseInt(form.getAttribute('data-line-index'));
            const telInput = form.querySelector('.line-edit-tel');
            const servInput = form.querySelector('.line-edit-serv');
            const msgEl = form.querySelector('.line-edit-msg');
            if (msgEl) msgEl.textContent = 'Guardando...';
            try {
              const res = await fetch('/api/lineas-team/update', {
                method: 'PUT',
                headers: {'Content-Type':'application/json'},
                body: JSON.stringify({
                  id: clientId,
                  line_index: lineIndex,
                  line_telefono: telInput.value.trim(),
                  line_servicio: servInput.value.trim()
                })
              });
              const result = await res.json();
              if (!res.ok || !result.success) throw new Error(result.message||'Error');
              if (msgEl) { msgEl.textContent = '✓ Guardado'; msgEl.style.color = '#065f46'; }
              // Actualizar datos locales
              const item = allItems.find(i => String(i._id||i.id) === String(clientId));
              if (item) {
                if (!Array.isArray(item.telefonos)) item.telefonos = [];
                item.telefonos[lineIndex] = telInput.value.trim();
                if (!Array.isArray(item.lines_data)) item.lines_data = [];
                if (!item.lines_data[lineIndex]) item.lines_data[lineIndex] = {};
                item.lines_data[lineIndex].telefono = telInput.value.trim();
                item.lines_data[lineIndex].servicio = servInput.value.trim();
                // La ficha pinta el servicio desde `servicios`: sin esto, al volver a
                // pintarse la tabla regresaba el servicio anterior.
                if (!Array.isArray(item.servicios)) item.servicios = [];
                item.servicios[lineIndex] = servInput.value.trim().toUpperCase();
              }
              // Actualizar display de teléfono en la card
              const card = form.closest('.line-card');
              if (card) {
                const telDisplay = card.querySelector('.line-tel-display');
                if (telDisplay) telDisplay.textContent = telInput.value.trim() || 'Sin teléfono';
                const servDisplay = card.querySelector('.line-serv-display');
                if (servDisplay) servDisplay.textContent = servInput.value.trim() || 'N/A';
              }
              setTimeout(() => {
                form.style.display = 'none';
                form.closest('.line-card')?.classList.remove('fc-editando');
                if (msgEl) msgEl.textContent = '';
              }, 1200);
              showNotification('Línea actualizada correctamente', 'success');
            } catch(err) {
              if (msgEl) { msgEl.textContent = 'Error: '+err.message; msgEl.style.color = '#dc2626'; }
            }
          });
        });

        // Status de comisión (cliente o línea): se guarda al elegirlo.
        document.querySelectorAll('.com-sel').forEach(select => {
          select.addEventListener('click', e => e.stopPropagation());
          select.addEventListener('change', async function(e) {
            e.stopPropagation();
            const clientId = this.dataset.id;
            const line = this.dataset.line === '' ? null : parseInt(this.dataset.line, 10);
            const nuevo = this.value;
            const item = allItems.find(x => String(x._id || x.id) === clientId);
            const previo = item ? comisionDe(item, line) : '';
            if (!nuevo) { this.value = previo; return; }
            this.disabled = true;
            try {
              const r = await fetch('/api/lineas-team/status-comision', {
                method: 'PUT', credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: clientId, status_comision: nuevo, lineIndex: line })
              });
              const j = await r.json().catch(() => ({}));
              if (!r.ok || !j.success) throw new Error(j.detail || j.message || 'No se pudo guardar');
              if (item) {
                if (line == null) item.status_comision = nuevo;
                else { item.lineas_status_comision = item.lineas_status_comision || {}; item.lineas_status_comision[String(line)] = nuevo; }
              }
              // Repintar la píldora (y la de la fila del cliente si es el del cliente)
              const pintar = el => {
                if (!el) return;
                el.className = el.className.replace(/\bsis-[a-z-]+/g, '').trim() + ' ' + comisionCls(nuevo);
                const t = el.querySelector('.fc-com-txt'); if (t) t.textContent = nuevo;
              };
              pintar(this.closest('.fc-com'));
              if (line == null) pintar(document.querySelector('[data-com-cliente="' + CSS.escape(clientId) + '"]'));
              const opVacia = this.querySelector('option[value=""]'); if (opVacia) opVacia.remove();
              showNotification('Status de comisión ' + (line == null ? 'del cliente' : 'de la línea ' + (line + 1)) + ': ' + nuevo, 'success');
            } catch (err) {
              this.value = previo;
              showNotification('Error al guardar el status de comisión: ' + err.message, 'error');
            } finally {
              this.disabled = false;
            }
          });
        });

        // Event listeners para cambio de status de línea individual (solo si no es supervisor)
        document.querySelectorAll('.line-status-select:not([disabled])').forEach(select => {
          select.addEventListener('change', async function(e) {
            e.stopPropagation();
            
            const clientId = this.getAttribute('data-client-id');
            const lineIndex = parseInt(this.getAttribute('data-line-index'));
            const newStatus = this.value;
            
            // Obtener datos del cliente antes del try para usarlo en el catch
            const clientData = allItems.find(item => (item._id || item.id) === clientId);
            const previousStatus = (clientData ? (extractLineStatus(clientData, lineIndex) || clientData?.lines?.[lineIndex]?.status || (Number(clientData?.cantidad_lineas || 0) === 1 ? clientData?.status : '')) : '') || 'PENDING';
            
            try {
              const response = await fetch('/api/lineas-team/line-status', {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                  clientId: clientId,
                  lineIndex: lineIndex,
                  status: newStatus
                })
              });
              
              const result = await response.json();
              
              if (!response.ok || !result.success) {
                throw new Error(result.message || 'Error al actualizar el status de la línea');
              }
              
              // Actualizar el objeto en allItems
              if (clientData) {
                if (!clientData.lineas_status) {
                  clientData.lineas_status = {};
                }
                // Guardar en 0-based y 1-based para evitar discrepancias de índice
                clientData.lineas_status[lineIndex] = newStatus;
                clientData.lineas_status[String(lineIndex)] = newStatus;
                clientData.lineas_status[lineIndex + 1] = newStatus;
                clientData.lineas_status[String(lineIndex + 1)] = newStatus;
              }
              
              showNotification(`Status de línea ${lineIndex + 1} actualizado a ${newStatus}`, 'success');
              
              // Recargar datos para actualizar conteos
              await load();
            } catch (error) {
              console.error('Error al actualizar status de línea:', error);
              showNotification('Error al actualizar el status: ' + error.message, 'error');
              // Revertir el select al valor anterior
              this.value = previousStatus;
            }
          });
        });
        
        // Event listeners para eliminar cliente
        document.querySelectorAll('.btn-delete-client').forEach(btn => {
          btn.addEventListener('click', async function(e) {
            e.stopPropagation();
            
            const clientId = this.getAttribute('data-id');
            const clientData = allItems.find(item => (item._id || item.id) === clientId);
            const clientName = clientData?.nombre_cliente || 'este cliente';
            
            const confirmed = await showConfirm(
              'Eliminar Cliente',
              `¿Estás seguro de que deseas eliminar a <strong>${escH(clientName)}</strong>?<br><br>Esta acción no se puede deshacer y se perderán todos los datos asociados.`
            );
            
            if (!confirmed) return;
            
            try {
              const response = await fetch('/api/lineas-team/delete', {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({ id: clientId })
              });
              
              const result = await response.json();
              
              if (!response.ok || !result.success) {
                throw new Error(result.message || 'Error al eliminar el cliente');
              }
              
              showNotification('Cliente eliminado correctamente', 'success');
              
              // Recargar datos
              await load();
            } catch (error) {
              console.error('Error al eliminar cliente:', error);
              showNotification('Error al eliminar el cliente: ' + error.message, 'error');
            }
          });
        });
        
        // Ajustar espejo si existe util
        if (window.rebuildStickyHead) try{ window.rebuildStickyHead(); }catch{}
      }

      let allItems = [];
      
      function applyAndRender() {
        const filtered = applyFilters(allItems);
        renderTable(filtered);
        updateLeadCounter(filtered.length);
        updateKPIs(filtered, applyFilters(allItems, {ventaStricta:true}));
        lcCabecera(filtered);
      }

      // Lo que rodea a la lista: subtítulo, rótulos de los filtros y el número
      // que lleva cada chip. Se recalcula con los mismos datos ya filtrados.
      function lcCabecera(filtrados) {
        const txt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        const mes = document.getElementById('mesFilter');
        const mesTxt = mes && mes.selectedIndex >= 0 ? mes.options[mes.selectedIndex].text : '';
        txt('lcSubtitulo', `${mesTxt || 'Todos los meses'} · ${filtrados.length} registro${filtrados.length === 1 ? '' : 's'}`);
        txt('lcMesTxt', mesTxt || '—');

        const agente = document.getElementById('agentFilter');
        txt('lcAgenteTxt', (agente && agente.value) ? agente.value : 'Todos');
        const linea = document.getElementById('lineStatusFilter');
        txt('lcLineaTxt', (linea && linea.value) ? linea.value : 'Todas');

        // Cada chip cuenta sobre el conjunto filtrado, con el mismo criterio
        // que usa el tab correspondiente.
        const porTab = (tab) => allItemsPorTab(filtrados, tab).length;
        txt('lcCntAll', filtrados.length);
        ['pending','active','completed','colchon','cancelled','hold'].forEach(k => {
          txt('lcCnt' + k.charAt(0).toUpperCase() + k.slice(1), porTab(k));
        });

        const limpiar = document.getElementById('lcLimpiar');
        if (limpiar) {
          const q = (document.getElementById('q') || {}).value || '';
          const tabActivo = _activeStatusTab && _activeStatusTab !== 'all';
          limpiar.hidden = !(q || (agente && agente.value) || (linea && linea.value) || tabActivo);
        }
      }

      // Aplica el criterio de un tab a una lista ya filtrada, sin tocar el tab activo.
      function allItemsPorTab(items, tab) {
        const previo = _activeStatusTab;
        _activeStatusTab = tab;
        try { return applyFilters(items); } finally { _activeStatusTab = previo; }
      }
      
      // Función para actualizar el contador de leads
      function updateLeadCounter(count) {
        const counter = document.getElementById('leadCounter');
        if (counter) {
          counter.textContent = `${count} Registros Totales`;
          counter.className = 'lead-counter-badge';
        }
      }
      
      // Función para analizar Excel y comparar con CRM
      async function handleExcelAnalysis(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        try {
          // Cargar SheetJS si no está disponible.
          // Self-hosted 0.20.3 (parchea CVE-2023-30533 prototype pollution y
          // CVE-2024-22363 ReDoS de 0.18.5); ya no depende de CDN externo.
          if (typeof XLSX === 'undefined') {
            await loadScript('/vendor/xlsx/xlsx-0.20.3.full.min.js');
          }
          
          const reader = new FileReader();
          reader.onload = function(e) {
            try {
              const data = new Uint8Array(e.target.result);
              const workbook = XLSX.read(data, { type: 'array' });
              const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
              const excelData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
              
              // Procesar datos del Excel
              analyzeExcelData(excelData);
            } catch (err) {
              console.error('Error al procesar Excel:', err);
              showNotification('Error al procesar el archivo Excel: ' + err.message, 'error');
            }
          };
          reader.readAsArrayBuffer(file);
        } catch (err) {
          console.error('Error al cargar Excel:', err);
          showNotification('Error al cargar el archivo: ' + err.message, 'error');
        }
        
        // Limpiar input para permitir seleccionar el mismo archivo
        event.target.value = '';
      }
      
      // Función auxiliar para cargar scripts externos
      function loadScript(src) {
        return new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = src;
          script.onload = resolve;
          script.onerror = reject;
          document.head.appendChild(script);
        });
      }
      
      // Función para parsear fechas en formato español (ej: "vie, 23 ene", "mar, 27 ene", "dom, 1 feb")
      function parseSpanishDate(dateStr, defaultYear = new Date().getFullYear()) {
        if (!dateStr) return null;
        const str = String(dateStr).toLowerCase().trim();
        
        // Mapa de meses en español
        const meses = {
          'ene': 0, 'enero': 0,
          'feb': 1, 'febrero': 1,
          'mar': 2, 'marzo': 2,
          'abr': 3, 'abril': 3,
          'may': 4, 'mayo': 4,
          'jun': 5, 'junio': 5,
          'jul': 6, 'julio': 6,
          'ago': 7, 'agosto': 7,
          'sep': 8, 'sept': 8, 'septiembre': 8,
          'oct': 9, 'octubre': 9,
          'nov': 10, 'noviembre': 10,
          'dic': 11, 'diciembre': 11
        };
        
        // Intentar parsear formato "día, DD mes" o "DD mes" o "DD/MM/YYYY"
        let match = str.match(/(\d{1,2})\s+(\w+)/);
        if (match) {
          const day = parseInt(match[1]);
          const mesStr = match[2].toLowerCase();
          const month = meses[mesStr];
          if (month !== undefined && day >= 1 && day <= 31) {
            return new Date(defaultYear, month, day);
          }
        }
        
        // Intentar formato DD/MM/YYYY
        match = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
        if (match) {
          const day = parseInt(match[1]);
          const month = parseInt(match[2]) - 1;
          let year = parseInt(match[3]);
          if (year < 100) year += 2000;
          return new Date(year, month, day);
        }
        
        // Intentar formato YYYY-MM-DD
        match = str.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
          return new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]));
        }
        
        return null;
      }
      
      // Función para analizar datos del Excel vs CRM
      function analyzeExcelData(excelData) {
        if (!excelData || excelData.length < 2) {
          showNotification('El archivo Excel está vacío o no tiene datos válidos', 'error');
          return;
        }
        
        // Obtener headers (primera fila)
        const headers = excelData[0].map(h => String(h||'').toUpperCase().trim());
        
        // Encontrar índices de columnas importantes
        const idxNombre = headers.findIndex(h => h.includes('NOMBRE') || h.includes('CLIENTE'));
        const idxTelefono = headers.findIndex(h => h.includes('TELEFONO') || h.includes('TEL'));
        const idxCuenta = headers.findIndex(h => h.includes('CUENTA'));
        const idxStatus = headers.findIndex(h => h.includes('STATUS') || h === 'STATUS');
        const idxId = headers.findIndex(h => h === 'ID' || h === 'ID:');
        const idxFechaVenta = headers.findIndex(h => h.includes('FECHA') && h.includes('VENTA'));
        
        // Procesar filas del Excel (excluyendo header)
        const excelClients = [];
        let minDate = null;
        let maxDate = null;
        
        for (let i = 1; i < excelData.length; i++) {
          const row = excelData[i];
          if (!row || row.length === 0) continue;
          
          const nombre = idxNombre >= 0 ? String(row[idxNombre]||'').toUpperCase().trim() : '';
          const telefono = idxTelefono >= 0 ? String(row[idxTelefono]||'').replace(/\D/g, '') : '';
          const cuenta = idxCuenta >= 0 ? String(row[idxCuenta]||'').trim() : '';
          const status = idxStatus >= 0 ? String(row[idxStatus]||'').toUpperCase().trim() : '';
          const id = idxId >= 0 ? String(row[idxId]||'').trim() : '';
          const fechaVentaRaw = idxFechaVenta >= 0 ? row[idxFechaVenta] : '';
          
          // Parsear fecha de venta
          const fechaVenta = parseSpanishDate(fechaVentaRaw);
          if (fechaVenta) {
            if (!minDate || fechaVenta < minDate) minDate = fechaVenta;
            if (!maxDate || fechaVenta > maxDate) maxDate = fechaVenta;
          }
          
          if (nombre || telefono || cuenta || id) {
            excelClients.push({ nombre, telefono, cuenta, status, id, fechaVenta, row: i + 1 });
          }
        }
        
        // Filtrar CRM según el rango de fechas del Excel
        let crmClients = [];
        if (minDate && maxDate) {
          // Formatear fechas para comparación
          const formatDate = (d) => {
            const year = d.getFullYear();
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return year + '-' + month + '-' + day;
          };
          const minDateStr = formatDate(minDate);
          const maxDateStr = formatDate(maxDate);
          
          
          // Filtrar allItems por el rango de fechas del Excel
          crmClients = allItems.filter(item => {
            let diaVenta = item.dia_venta || '';
            // Normalizar formato de fecha a YYYY-MM-DD
            if (diaVenta && diaVenta.includes('/')) {
              const parts = diaVenta.split('/');
              if (parts.length === 3) {
                diaVenta = parts[2] + '-' + parts[1].padStart(2,'0') + '-' + parts[0].padStart(2,'0');
              }
            }
            return diaVenta >= minDateStr && diaVenta <= maxDateStr;
          });
          
        } else {
          // Si no se detectaron fechas, usar los datos filtrados actuales
          crmClients = applyFilters(allItems);
        }
        
        // Análisis comparativo
        let activasExcel = 0, activasCRM = 0;
        let pendientesExcel = 0, pendientesCRM = 0;
        let canceladasExcel = 0, canceladasCRM = 0;
        const faltantesEnCRM = [];
        const faltantesEnExcel = [];
        
        // Contar por status en Excel
        excelClients.forEach(ec => {
          if (ec.status.includes('ACTIVA')) activasExcel++;
          else if (ec.status.includes('PENDING') || ec.status.includes('PENDIENTE')) pendientesExcel++;
          else if (ec.status.includes('CANCELADA') || ec.status.includes('CANCEL')) canceladasExcel++;
        });
        
        // Contar por status en CRM
        crmClients.forEach(cc => {
          const status = String(cc.status||'').toUpperCase();
          if (status.includes('ACTIVA') || status.includes('COMPLETED') || status.includes('ACTIVE')) activasCRM++;
          else if (status.includes('PENDING') || status.includes('PENDIENTE')) pendientesCRM++;
          else if (status.includes('CANCELADA') || status.includes('CANCEL')) canceladasCRM++;
        });
        
        // Buscar faltantes en CRM (están en Excel pero no en CRM)
        excelClients.forEach(ec => {
          const found = crmClients.some(cc => {
            const crmTel = String(cc.telefono_principal||'').replace(/\D/g, '');
            const crmCuenta = String(cc.numero_cuenta||'').trim();
            const crmId = String(cc.id||'').trim();
            return (ec.telefono && crmTel.includes(ec.telefono)) ||
                   (ec.cuenta && crmCuenta === ec.cuenta) ||
                   (ec.id && crmId === ec.id);
          });
          if (!found) {
            faltantesEnCRM.push(ec);
          }
        });
        
        // Buscar faltantes en Excel (están en CRM pero no en Excel)
        crmClients.forEach(cc => {
          const crmTel = String(cc.telefono_principal||'').replace(/\D/g, '');
          const crmCuenta = String(cc.numero_cuenta||'').trim();
          const crmId = String(cc.id||'').trim();
          
          const found = excelClients.some(ec => {
            return (ec.telefono && crmTel.includes(ec.telefono)) ||
                   (ec.cuenta && crmCuenta === ec.cuenta) ||
                   (ec.id && crmId === ec.id);
          });
          if (!found) {
            faltantesEnExcel.push(cc);
          }
        });
        
        // Formatear fechas para mostrar
        const formatDateDisplay = (d) => {
          if (!d) return 'N/A';
          const day = String(d.getDate()).padStart(2, '0');
          const month = String(d.getMonth() + 1).padStart(2, '0');
          const year = d.getFullYear();
          return day + '/' + month + '/' + year;
        };
        
        // Mostrar resultados en modal
        showAnalysisResults({
          totalExcel: excelClients.length,
          totalCRM: crmClients.length,
          activasExcel,
          activasCRM,
          pendientesExcel,
          pendientesCRM,
          canceladasExcel,
          canceladasCRM,
          faltantesEnCRM,
          faltantesEnExcel,
          fechaDesde: formatDateDisplay(minDate),
          fechaHasta: formatDateDisplay(maxDate)
        });
      }
      
      // Función para mostrar resultados del análisis
      function showAnalysisResults(results) {
        const overlay = document.createElement('div');
        overlay.id = 'analysis-overlay';
        overlay.style.cssText = `
          position: fixed; top: 0; left: 0; right: 0; bottom: 0;
          background: rgba(0,0,0,0.6); display: flex; align-items: center;
          justify-content: center; z-index: 10002; animation: fadeIn 0.2s ease-out;
          backdrop-filter: blur(4px);
        `;
        
        const modal = document.createElement('div');
        modal.style.cssText = `
          background: white; border-radius: 16px; padding: 24px; max-width: 800px;
          width: 90%; max-height: 80vh; overflow-y: auto; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.25);
        `;
        
        const diffActivas = results.activasExcel - results.activasCRM;
        const diffPendientes = results.pendientesExcel - results.pendientesCRM;
        const diffCanceladas = results.canceladasExcel - results.canceladasCRM;
        
        let faltantesCRMHtml = '';
        if (results.faltantesEnCRM.length > 0) {
          faltantesCRMHtml = results.faltantesEnCRM.slice(0, 10).map(f => 
            '<div style="padding: 4px 0; border-bottom: 1px solid #FECACA;">' + (f.nombre || f.telefono || f.cuenta) + ' - ' + f.status + '</div>'
          ).join('');
          if (results.faltantesEnCRM.length > 10) {
            faltantesCRMHtml += '<div style="padding: 4px 0; color: #DC2626;">... y ' + (results.faltantesEnCRM.length - 10) + ' más</div>';
          }
        } else {
          faltantesCRMHtml = '<div style="color: #10B981;">✓ Todos los registros del Excel están en CRM</div>';
        }
        
        let faltantesExcelHtml = '';
        if (results.faltantesEnExcel.length > 0) {
          faltantesExcelHtml = results.faltantesEnExcel.slice(0, 10).map(f => 
            '<div style="padding: 4px 0; border-bottom: 1px solid #FDE68A;">' + (f.nombre_cliente || f.telefono_principal || f.numero_cuenta) + ' - ' + (f.status || 'N/A') + '</div>'
          ).join('');
          if (results.faltantesEnExcel.length > 10) {
            faltantesExcelHtml += '<div style="padding: 4px 0; color: #D97706;">... y ' + (results.faltantesEnExcel.length - 10) + ' más</div>';
          }
        } else {
          faltantesExcelHtml = '<div style="color: #10B981;">✓ Todos los registros del CRM están en Excel</div>';
        }
        
        const rangoFechasHtml = (results.fechaDesde && results.fechaDesde !== 'N/A') ? 
          '<div style="background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 8px; padding: 12px; margin-bottom: 16px; text-align: center;">' +
          '<i class="fas fa-calendar-alt mr-2" style="color: #16A34A;"></i>' +
          '<span style="font-weight: 600; color: #166534;">Rango de fechas analizado: ' + results.fechaDesde + ' - ' + results.fechaHasta + '</span></div>' : '';
        
        modal.innerHTML = '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">' +
          '<h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #1E293B;">' +
          '<i class="fas fa-chart-bar mr-2" style="color: #10B981;"></i>Análisis Excel vs CRM</h2>' +
          '<button id="close-analysis" style="background: none; border: none; font-size: 24px; cursor: pointer; color: #64748B;">&times;</button></div>' +
          rangoFechasHtml +
          '<div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; margin-bottom: 24px;">' +
          '<div style="background: linear-gradient(135deg, #3B82F6 0%, #1D4ED8 100%); color: white; padding: 16px; border-radius: 12px;">' +
          '<div style="font-size: 12px; opacity: 0.9;">Total en Excel</div>' +
          '<div style="font-size: 28px; font-weight: 700;">' + results.totalExcel + '</div></div>' +
          '<div style="background: linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%); color: white; padding: 16px; border-radius: 12px;">' +
          '<div style="font-size: 12px; opacity: 0.9;">Total en CRM</div>' +
          '<div style="font-size: 28px; font-weight: 700;">' + results.totalCRM + '</div></div></div>' +
          '<table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;"><thead>' +
          '<tr style="background: #F1F5F9;"><th style="padding: 12px; text-align: left; font-weight: 600;">Status</th>' +
          '<th style="padding: 12px; text-align: center; font-weight: 600;">Excel</th>' +
          '<th style="padding: 12px; text-align: center; font-weight: 600;">CRM</th>' +
          '<th style="padding: 12px; text-align: center; font-weight: 600;">Diferencia</th></tr></thead><tbody>' +
          '<tr style="border-bottom: 1px solid #E2E8F0;"><td style="padding: 12px;"><span style="color: #10B981; font-weight: 600;">● ACTIVAS</span></td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.activasExcel + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.activasCRM + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600; color: ' + (diffActivas !== 0 ? '#EF4444' : '#10B981') + ';">' + diffActivas + '</td></tr>' +
          '<tr style="border-bottom: 1px solid #E2E8F0;"><td style="padding: 12px;"><span style="color: #F59E0B; font-weight: 600;">● PENDIENTES</span></td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.pendientesExcel + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.pendientesCRM + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600; color: ' + (diffPendientes !== 0 ? '#EF4444' : '#10B981') + ';">' + diffPendientes + '</td></tr>' +
          '<tr><td style="padding: 12px;"><span style="color: #EF4444; font-weight: 600;">● CANCELADAS</span></td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.canceladasExcel + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600;">' + results.canceladasCRM + '</td>' +
          '<td style="padding: 12px; text-align: center; font-weight: 600; color: ' + (diffCanceladas !== 0 ? '#EF4444' : '#10B981') + ';">' + diffCanceladas + '</td></tr>' +
          '</tbody></table>' +
          '<div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px;">' +
          '<div style="background: #FEF2F2; border: 1px solid #FECACA; border-radius: 12px; padding: 16px;">' +
          '<h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #DC2626;">' +
          '<i class="fas fa-exclamation-triangle mr-2"></i>Faltantes en CRM (' + results.faltantesEnCRM.length + ')</h3>' +
          '<div style="max-height: 150px; overflow-y: auto; font-size: 12px;">' + faltantesCRMHtml + '</div></div>' +
          '<div style="background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 12px; padding: 16px;">' +
          '<h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600; color: #D97706;">' +
          '<i class="fas fa-question-circle mr-2"></i>Faltantes en Excel (' + results.faltantesEnExcel.length + ')</h3>' +
          '<div style="max-height: 150px; overflow-y: auto; font-size: 12px;">' + faltantesExcelHtml + '</div></div></div>';
        
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        
        // Cerrar modal
        document.getElementById('close-analysis').addEventListener('click', () => {
          overlay.remove();
        });
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) overlay.remove();
        });
      }
      
      // Variables para las gráficas
      let statusChart = null;
      let agentChart = null;
      let chartInitAttempts = 0;
      const MAX_CHART_ATTEMPTS = 20;
      let highchartsLoading = false;
      
      function loadHighchartsScripts() {
        if (highchartsLoading) return;
        highchartsLoading = true;
        
        const script1 = document.createElement('script');
        script1.src = '/vendor/highcharts/highcharts.min.js';
        script1.onload = function() {
          const script2 = document.createElement('script');
          script2.src = '/vendor/highcharts/highcharts-3d.min.js';
          script2.onload = function() {
            initChartsAfterLoad();
          };
          script2.onerror = function() {
            console.error('[Highcharts] Error cargando highcharts-3d');
          };
          document.head.appendChild(script2);
        };
        script1.onerror = function() {
          console.error('[Highcharts] Error cargando highcharts');
        };
        document.head.appendChild(script1);
      }
      
      function initChartsAfterLoad() {
        const statusContainer = document.getElementById('statusChart');
        const agentContainer = document.getElementById('agentChart');
        
        if (!statusContainer || !agentContainer) {
          console.error('[initCharts] Contenedores de gráficas no encontrados');
          return;
        }
        
        createCharts();
      }
      
      function initCharts() {
        // Verificar que Highcharts esté disponible (ya cargado en el HTML)
        if (typeof Highcharts === 'undefined') {
          chartInitAttempts++;
          if (chartInitAttempts < MAX_CHART_ATTEMPTS) {
            // Esperar a que Highcharts se cargue (no cargar dinámicamente para evitar duplicados)
            setTimeout(initCharts, 300);
          } else {
            console.warn('[initCharts] Highcharts no disponible después de ' + MAX_CHART_ATTEMPTS + ' intentos.');
          }
          return;
        }
        
        // Verificar que los contenedores existan
        const statusContainer = document.getElementById('statusChart');
        const agentContainer = document.getElementById('agentChart');
        
        if (!statusContainer || !agentContainer) {
          console.error('[initCharts] Contenedores de gráficas no encontrados');
          return;
        }
        
        createCharts();
      }
      
      function createCharts() {
        
        // Gráfica 3D de distribución por estado (Pie Chart 3D)
        statusChart = Highcharts.chart('statusChart', {
          chart: {
            type: 'pie',
            options3d: {
              enabled: true,
              alpha: 75,
              beta: 0
            },
            backgroundColor: '#ffffff'
          },
          title: {
            text: null
          },
          tooltip: {
            pointFormat: '{series.name}: <b>{point.y}</b> ({point.percentage:.1f}%)'
          },
          accessibility: {
            point: {
              valueSuffix: '%'
            }
          },
          plotOptions: {
            pie: {
              allowPointSelect: true,
              cursor: 'pointer',
              depth: 60,
              innerSize: 0,
              dataLabels: {
                enabled: true,
                format: '<b>{point.name}</b>: {point.y}',
                style: {
                  color: '#000',
                  fontSize: '15px',
                  fontWeight: 'bold',
                  textOutline: 'none'
                },
                distance: 10
              },
              showInLegend: true,
              borderWidth: 0
            }
          },
          legend: {
            align: 'center',
            verticalAlign: 'bottom',
            layout: 'horizontal'
          },
          series: [{
            name: 'Cantidad',
            colorByPoint: true,
            data: [
              { name: 'Activas', y: 0, color: '#10b981' },
              { name: 'Pendientes', y: 0, color: '#3b82f6' }
            ]
          }]
        });
        
        // Gráfica 3D de columnas por agente (Column Chart 3D)
        agentChart = Highcharts.chart('agentChart', {
          chart: {
            type: 'column',
            options3d: {
              enabled: true,
              alpha: 15,
              beta: 0,
              depth: 100,
              viewDistance: 35
            },
            backgroundColor: '#ffffff'
          },
          title: {
            text: null
          },
          xAxis: {
            categories: [],
            labels: {
              skew3d: false,
              style: {
                fontSize: '11px'
              }
            },
            gridLineWidth: 0
          },
          yAxis: {
            allowDecimals: false,
            min: 0,
            title: {
              text: null
            },
            labels: {
              enabled: false
            },
            gridLineWidth: 0
          },
          tooltip: {
            headerFormat: '<b>{point.key}</b><br>',
            pointFormat: 'Líneas: {point.y}'
          },
          plotOptions: {
            column: {
              depth: 70,
              dataLabels: {
                enabled: true,
                format: '{point.y}',
                style: {
                  color: '#000',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  textOutline: 'none'
                }
              },
              colorByPoint: false,
              color: {
                linearGradient: { x1: 0, x2: 0, y1: 0, y2: 1 },
                stops: [
                  [0, '#667eea'],
                  [0.5, '#6b7fd4'],
                  [1, '#764ba2']
                ]
              },
              borderWidth: 0,
              groupZPadding: 10
            }
          },
          legend: {
            enabled: false
          },
          series: [{
            name: 'Líneas',
            data: []
          }]
        });
      }
      
      function updateKPIs(items, ventaItems) {
        // Calcular KPIs según lógica de ESTADISTICAS-LINEAS
        // 1. Ventas Clientes/Líneas: desde ventaItems (rango por dia_venta estricto)
        //    para cuadrar con las ventas reales del mes. Fallback: items.
        // REPRO no cuenta como venta (reprocesa una venta de días atrás); sigue en la lista de clientes.
        const _ventaSrc = (Array.isArray(ventaItems) ? ventaItems : items)
          .filter(it => !/repro|resched|reagend/i.test(String(it && it.status || '')));
        const cantidadVentas = _ventaSrc.length;
        let cantidadLineasVenta = 0;
        _ventaSrc.forEach(item => {
          const cf = Number(item.cantidad_lineas || 0) || 0;
          const cl = Array.isArray(item.lines) ? item.lines.length : 0;
          const cp = Array.isArray(item.telefonos) ? item.telefonos.length : 0;
          cantidadLineasVenta += Math.max(cf, cl, cp, 1);
        });

        // 2. Contar líneas activas, pendientes, canceladas y total de líneas
        let lineasActivas = 0;
        let lineasPendientes = 0;
        let lineasCanceladas = 0;
        let cantidadLineas = 0;
        // Contadores de clientes por status
        let clientesActivos = 0;
        let clientesCancelados = 0;
        const _isActiveLikeClient = (s) => { const u = String(s||'').toUpperCase(); return u==='ACTIVE'||u==='ACTIVA'||u.includes('ACTIV')||u==='COMPLETED'||u.includes('COMPLET')||u.includes('FINALIZ'); };
        const _isCancelledStatus = (s) => { const u = String(s||'').toUpperCase(); return u==='CANCELLED'||u==='CANCELADA'||u==='CANCELED'||u.includes('CANCEL'); };
        items.forEach(it => {
          const cs = String(it.status||'').toUpperCase();
          if (_isActiveLikeClient(cs)) clientesActivos++;
          else if (_isCancelledStatus(cs)) clientesCancelados++;
        });

        let lineasCompleted = 0;
        let lineasOtros = 0;
        let inferredFromClientStatus = 0;
        let multiLineMissingLineStatus = 0;
        const samplesMissing = [];
        const byTeam = new Map();
        const statusHistByTeam = new Map();
        const nonActiveSamplesByTeam = new Map();
        const activeSamplesByTeam = new Map();
        const rawTeamCounts = new Map();
        const mismatchesJonathan = [];
        
        
        items.forEach((item, index) => {
          const cantFromField = Number(item.cantidad_lineas || 0) || 0;
          const cantFromLines = Array.isArray(item.lines) ? item.lines.length : 0;
          const cantFromPhones = Array.isArray(item.telefonos) ? item.telefonos.length : 0;
          const cantLineas = Math.max(cantFromField, cantFromLines, cantFromPhones, 1);
          cantidadLineas += cantLineas;
          
          // Debug: Ver estructura de datos del primer item
          if (index === 0) {
          }

          const clientStatusUpper = String(item.status || '').toUpperCase();
          const hasLineasStatus = !!item.lineas_status;
          const rawTeam = String(item.supervisor || item.team || item.Team || item.SUPERVISOR || '').trim();
          const teamKey = normalizeTeamKey(rawTeam);
          if (rawTeam) rawTeamCounts.set(rawTeam, (rawTeamCounts.get(rawTeam) || 0) + 1);
          if (!byTeam.has(teamKey)) {
            byTeam.set(teamKey, {
              team: teamKey,
              clientes: 0,
              lineas_total: 0,
              lineas_active: 0,
              lineas_pending: 0,
              lineas_completed: 0,
              lineas_otros: 0,
              inferred_line_status_from_client_status: 0,
              multi_line_missing_lineas_status: 0
            });
          }
          const teamAgg = byTeam.get(teamKey);
          teamAgg.clientes += 1;
          teamAgg.lineas_total += cantLineas;

          if (!statusHistByTeam.has(teamKey)) statusHistByTeam.set(teamKey, new Map());
          if (!nonActiveSamplesByTeam.has(teamKey)) nonActiveSamplesByTeam.set(teamKey, []);
          if (!activeSamplesByTeam.has(teamKey)) activeSamplesByTeam.set(teamKey, []);

          if (cantLineas >= 2 && !hasLineasStatus) {
            multiLineMissingLineStatus++;
            teamAgg.multi_line_missing_lineas_status += 1;
            if (samplesMissing.length < 10) {
              samplesMissing.push({
                cliente: item.nombre_cliente,
                id: item.ID || item.id || item._id,
                cantidad_lineas: cantLineas,
                status_cliente: clientStatusUpper
              });
            }
          }
          
          // Contar líneas por status individual
          let activeByCurrentLogic = 0;
          const linesArr = Array.isArray(item.lines) ? item.lines : [];
          for (let i = 0; i < cantLineas; i++) {
            let lineStatus = 'PENDING'; // Default

            const isActiveLikeStatus = (stUpper) => (
              stUpper === 'ACTIVE' ||
              stUpper === 'ACTIVA' ||
              stUpper.includes('ACTIV') ||
              stUpper === 'COMPLETED' ||
              stUpper.includes('COMPLET') ||
              stUpper.includes('FINALIZ')
            );

            // Regla de negocio: si el lead tiene 1 sola línea, el STATUS del cliente representa el estado de esa línea.
            // Esto evita que un lineas_status legacy (p.ej. PENDING) contradiga un STATUS real (p.ej. ACTIVE).
            if (cantLineas === 1 && i === 0) {
              const clientUpper = String(clientStatusUpper || '').toUpperCase();
              if (clientUpper) {
                lineStatus = clientUpper;
              }
            }

            // Fuente de verdad #1: item.lines[i].status (lo que ves en el UI de líneas asociadas)
            const directLineStatus = String(linesArr?.[i]?.status || '').trim();
            if (directLineStatus) {
              lineStatus = directLineStatus;
            } else {
              // Respaldo: lineas_status (legacy)
              const extracted = extractLineStatus(item, i);
              if (extracted) {
                const extractedUpper = String(extracted).toUpperCase();
                // Si es 1 línea y el cliente es ACTIVE-like, preferimos el status del cliente.
                if (cantLineas === 1 && isActiveLikeStatus(String(clientStatusUpper || '').toUpperCase())) {
                  lineStatus = clientStatusUpper;
                  inferredFromClientStatus++;
                  teamAgg.inferred_line_status_from_client_status += 1;
                } else {
                  lineStatus = extracted;
                }
              } else if (cantLineas === 1 && clientStatusUpper) {
                inferredFromClientStatus++;
                teamAgg.inferred_line_status_from_client_status += 1;
              }
            }

            const statusUpper = String(lineStatus).toUpperCase();
            // Histograma de status (raw) por team
            try {
              const key = statusUpper || 'VACIO';
              const teamHist = statusHistByTeam.get(teamKey);
              teamHist.set(key, (teamHist.get(key) || 0) + 1);
            } catch (_) {}

            const isActiveLike = isActiveLikeStatus(statusUpper);

            if (isActiveLike) {
              activeByCurrentLogic++;
              lineasActivas++;
              teamAgg.lineas_active += 1;
              const arr = activeSamplesByTeam.get(teamKey);
              if (arr && arr.length < 30) {
                arr.push({
                  team: teamKey,
                  status: statusUpper,
                  cliente: item.nombre_cliente,
                  id: item.ID || item.id || item._id,
                  lineIndex: i,
                  cantidad_lineas: cantLineas,
                  supervisor_raw: rawTeam,
                  agenteAsignado: item.agenteAsignado,
                  agenteNombre: item.agenteNombre,
                  agente: item.agente,
                  collection: item._collectionName,
                  status_cliente: clientStatusUpper
                });
              }
            } else if (_isCancelledStatus(statusUpper)) {
              lineasCanceladas++;
              teamAgg.lineas_otros += 1;
            } else if (statusUpper === 'PENDING' || statusUpper === 'PENDIENTE') {
              lineasPendientes++;
              teamAgg.lineas_pending += 1;
              // Guardar muestras no-ACTIVE para diagnóstico (cap a 20 por team)
              const arr = nonActiveSamplesByTeam.get(teamKey);
              if (arr && arr.length < 20) {
                arr.push({
                  team: teamKey,
                  status: statusUpper,
                  cliente: item.nombre_cliente,
                  id: item.ID || item.id || item._id,
                  lineIndex: i,
                  cantidad_lineas: cantLineas,
                  supervisor_raw: rawTeam,
                  agenteAsignado: item.agenteAsignado,
                  agenteNombre: item.agenteNombre,
                  agente: item.agente,
                  collection: item._collectionName,
                  status_cliente: clientStatusUpper
                });
              }
            } else {
              lineasOtros++;
              teamAgg.lineas_otros += 1;
              const arr = nonActiveSamplesByTeam.get(teamKey);
              if (arr && arr.length < 20) {
                arr.push({
                  team: teamKey,
                  status: statusUpper || 'VACIO',
                  cliente: item.nombre_cliente,
                  id: item.ID || item.id || item._id,
                  lineIndex: i,
                  cantidad_lineas: cantLineas,
                  supervisor_raw: rawTeam,
                  agenteAsignado: item.agenteAsignado,
                  agenteNombre: item.agenteNombre,
                  agente: item.agente,
                  collection: item._collectionName,
                  status_cliente: clientStatusUpper
                });
              }
            }
          }

          if (teamKey === 'JONATHAN F') {
            let activeByLines = 0;
            if (Array.isArray(item.lines) && item.lines.length) {
              for (let i = 0; i < cantLineas; i++) {
                const st = String(item.lines?.[i]?.status || '').toUpperCase();
                if (!st) continue;
                if (st === 'ACTIVE' || st === 'ACTIVA' || st.includes('ACTIV') || st === 'COMPLETED' || st.includes('COMPLET') || st.includes('FINALIZ')) {
                  activeByLines++;
                }
              }
            } else if (cantLineas === 1) {
              const st = clientStatusUpper;
              if (st && (st === 'ACTIVE' || st === 'ACTIVA' || st.includes('ACTIV') || st === 'COMPLETED' || st.includes('COMPLET') || st.includes('FINALIZ'))) {
                activeByLines = 1;
              }
            }

            if (activeByLines !== activeByCurrentLogic) {
              if (mismatchesJonathan.length < 80) {
                mismatchesJonathan.push({
                  id: item.ID || item.id || item._id,
                  cliente: item.nombre_cliente,
                  supervisor_raw: rawTeam,
                  cantLineas,
                  active_by_lines: activeByLines,
                  active_by_current: activeByCurrentLogic,
                  status_cliente: clientStatusUpper,
                  lines_statuses: Array.isArray(item.lines) ? item.lines.slice(0, 6).map(l => String(l?.status || '').toUpperCase()) : [],
                  lineas_status: item.lineas_status
                });
              }
            }
          }
        });

        // (Aquí había volcados de depuración con console.table — clientes, agentes y status —
        //  visibles en la consola de producción. Quitados el 01-12-2026; ver tests/test_csp.py.)

        // Contar colchones (active/completed instalados en mes distinto al de venta)
        _markColchon(items);
        const colchonCount = items.filter(it => !!it._es_colchon).length;

        // Actualizar KPIs en el DOM
        document.getElementById('kpi-cantidad-ventas').textContent     = cantidadVentas;
        document.getElementById('kpi-cantidad-lineas').textContent     = cantidadLineasVenta;
        document.getElementById('kpi-activas-clientes').textContent    = clientesActivos;
        document.getElementById('kpi-lineas-activas').textContent      = lineasActivas;
        document.getElementById('kpi-canceladas-clientes').textContent = clientesCancelados;
        document.getElementById('kpi-canceladas-lineas').textContent   = lineasCanceladas;
        const _kpiColchon = document.getElementById('kpi-colchon');
        if (_kpiColchon) _kpiColchon.textContent = colchonCount;
        
        // Actualizar gráfica 3D de estados (Highcharts)
        if (statusChart) {
          statusChart.series[0].setData([
            { name: 'Activas', y: lineasActivas, color: '#10b981' },
            { name: 'Pendientes', y: lineasPendientes, color: '#3b82f6' }
          ]);
        }
        
        // Actualizar gráfica 3D de agentes (Highcharts)
        if (agentChart) {
          const normalizeAgentName = (name) => {
            return String(name || '')
              .trim()
              .replace(/_/g, ' ')
              .replace(/\s+/g, ' ')
              .toUpperCase() || 'SIN ASIGNAR';
          };
          const agentStats = {};
          items.forEach(item => {
            const agenteRaw = item.agenteAsignado || item.agenteNombre || item.agente || item._collectionName || 'Sin asignar';
            const agente = normalizeAgentName(agenteRaw);
            const cantLineas = Number(item.cantidad_lineas || 0);
            agentStats[agente] = (agentStats[agente] || 0) + cantLineas;
          });
          
          // Ordenar y tomar top 10 agentes
          const sortedAgents = Object.entries(agentStats)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
          
          const agentLabels = sortedAgents.map(([name]) => name);
          const agentData = sortedAgents.map(([, value]) => value);
          
          agentChart.xAxis[0].setCategories(agentLabels);
          agentChart.series[0].setData(agentData);
        }
      }
      
      /* ── KPIs mensuales en vivo ── */
      function _currentMonthRange() {
        const now   = new Date();
        const y     = now.getFullYear();
        const m     = String(now.getMonth() + 1).padStart(2, '0');
        const last  = new Date(y, now.getMonth() + 1, 0).getDate();
        return { desde: `${y}-${m}-01`, hasta: `${y}-${m}-${String(last).padStart(2, '0')}` };
      }

      function _filterByCurrentMonth(items) {
        const { desde, hasta } = _currentMonthRange();
        return items.filter(function(it) {
          const raw = it.dia_venta || it.fecha_venta || it.creadoEn || it.createdAt || '';
          if (!raw) return false;
          const d = String(raw).slice(0, 10);
          return d >= desde && d <= hasta;
        });
      }

      async function refreshMonthlyKPIs() {
        try {
          const headers = {};
          const resp = await fetch(`/api/lineas-team`, { credentials: 'include', headers });
          const j    = await resp.json();
          if (Array.isArray(j?.data) && j.data.length > 0) {
            allItems = j.data;
          }
          updateKPIs(applyFilters(allItems), applyFilters(allItems, {ventaStricta:true}));
        } catch (e) {
          console.warn('[KPI refresh]', e.message);
        }
      }

      function _restrictTeamToggle(items){
        try {
          const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
          const role = String(user.role||'').toLowerCase();
          const isAdminBo = ['admin','administrador','backoffice','back office','back_office','bo','rol_icon','icon','bamo','rol_bamo']
            .some(v => role === v || role.includes(v));
          if (isAdminBo) return; // Admin/BO ven todos los tabs

          // Team del usuario (token) — desde los datos o desde permisos. Sin hardcode.
          let userTeam = items.length > 0 ? normalizeTeamKey(items[0].supervisor || '') : '';
          if (!userTeam || userTeam === 'SIN TEAM') {
            userTeam = normalizeTeamKey(user.supervisor || user.team || user.username || '');
          }
          if (!userTeam || userTeam === 'SIN TEAM') return;

          // Ocultar "Todos" y tabs de otros equipos; activar el propio
          document.querySelectorAll('#teamToggle .tt-btn').forEach(btn => {
            const tv = (btn.getAttribute('data-team') || '').toUpperCase();
            if (tv === '' || tv !== userTeam) {
              btn.style.display = 'none';
            } else {
              document.querySelectorAll('#teamToggle .tt-btn').forEach(b => b.classList.remove('tt-active'));
              btn.classList.add('tt-active');
            }
          });
          // Sync select oculto para compatibilidad con applyFilters
          const tf = document.getElementById('teamFilter');
          if (tf) tf.value = userTeam;
        } catch(_) {}
      }

      // Preselecciona el team del toggle a partir de ?team=... en la URL
      // (lo usa el botón "Ver Detalle Completo" de Estadísticas).
      function _applyTeamFromURL(){
        try {
          const qp = new URLSearchParams(window.location.search || '');
          const wanted = normalizeTeamKey(qp.get('team') || '');
          if (!wanted || wanted === 'SIN TEAM') return;
          const btns = document.querySelectorAll('#teamToggle .tt-btn');
          let match = null;
          btns.forEach(b => {
            if (normalizeTeamKey(b.getAttribute('data-team') || '') === wanted && b.style.display !== 'none') match = b;
          });
          if (!match) return; // team no disponible para este usuario (restricción de rol)
          btns.forEach(b => b.classList.remove('tt-active'));
          match.classList.add('tt-active');
          const tf = document.getElementById('teamFilter');
          if (tf) tf.value = wanted;
        } catch (_) {}
      }

      async function load(){
        // Teams y supervisor propio (permisos): de aquí sale el agrupado del
        // desplegable de agentes y el token con el que se cruzan los teams.
        await loadLineasTeams();
        allItems = await fetchData();
        sortNewToOld(allItems);
        _restrictTeamToggle(allItems);
        _applyTeamFromURL();
        // El aviso de llamadas pendientes NO filtra la tabla: solo notifica (lo publica
        // /js/componentes/llamadas-bloqueo.js en window.__llamadasPendientes). Antes,
        // ?llamadas=1 recortaba la lista a los clientes por llamar, así que los leads
        // nuevos no se veían y el selector de agentes quedaba recortado.

        // Establecer mes actual como filtro por defecto si no hay fechas seleccionadas
        const dfEl = $('#dateFrom');
        const dtEl = $('#dateTo');
        if (dfEl && !dfEl.value && dtEl && !dtEl.value) {
          const now = new Date();
          const y = now.getFullYear();
          const m = String(now.getMonth()+1).padStart(2,'0');
          dfEl.value = y+'-'+m+'-01';
          dtEl.value = y+'-'+m+'-'+String(new Date(y, now.getMonth()+1, 0).getDate()).padStart(2,'0');
        }
        populateAgentFilterFromItems(allItems);
        const filteredItems = applyFilters(allItems);
        renderTable(filteredItems);
        updateLeadCounter(filteredItems.length);
        lcCabecera(filteredItems);   // subtítulo, rótulos y cuentas de los chips
        if (!statusChart || !agentChart) initCharts();
        updateKPIs(filteredItems, applyFilters(allItems, {ventaStricta:true}));
        setInterval(refreshMonthlyKPIs, 30000);
      }

      // ── Selector de Mes (reemplaza el rango de fechas) ──
      // Llena opciones: Todos + meses del año en curso hasta el actual.
      // Al cambiar, ajusta los #dateFrom/#dateTo ocultos que usa applyFilters.
      (function initMesFilter(){
        const mes = $('#mesFilter');
        if (!mes) return;
        const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
        const now = new Date();
        const y = now.getFullYear();
        let html = '<option value="">Todos</option>';
        for (let m = 0; m <= now.getMonth(); m++) {
          const val = `${y}-${String(m+1).padStart(2,'0')}`;
          html += `<option value="${val}" ${m===now.getMonth()?'selected':''}>${MESES[m]} ${y}</option>`;
        }
        mes.innerHTML = html;
        mes.addEventListener('change', ()=>{
          const v = mes.value;
          const df = $('#dateFrom'), dt = $('#dateTo');
          if (v) {
            const [yy, mm] = v.split('-').map(Number);
            if (df) df.value = `${v}-01`;
            if (dt) dt.value = `${v}-${String(new Date(yy, mm, 0).getDate()).padStart(2,'0')}`;
          } else {
            if (df) df.value = '';
            if (dt) dt.value = '';
          }
          applyAndRender();
        });
      })();

      const btnRefrescar = document.getElementById('btnRefrescar');
      if (btnRefrescar) btnRefrescar.addEventListener('click', async ()=>{
        const icon = btnRefrescar.querySelector('i');
        if (icon) icon.classList.add('fa-spin');
        try { await refreshMonthlyKPIs(); applyAndRender(); } catch(_) {}
        if (icon) icon.classList.remove('fa-spin');
      });

      const btnBuscar = document.getElementById('btnBuscar');
      if (btnBuscar) btnBuscar.addEventListener('click', ()=>{ applyAndRender(); });
      const btnReset = document.getElementById('btnReset');
      if (btnReset) btnReset.addEventListener('click', ()=>{
        if ($('#q')) $('#q').value = '';
        if ($('#qs')) $('#qs').value = '';
        applyAndRender();
      });

      // Live filtering from quick controls
      const q = $('#q');
      const qs = $('#qs');
      const agentFilter = $('#agentFilter');
      const teamFilter = $('#teamFilter');
      const lineStatusFilter = $('#lineStatusFilter');
      const dateFrom = $('#dateFrom');
      const dateTo = $('#dateTo');
      const btnClearDates = $('#btnClearDates');
      const btnAnalyzeExcel = $('#btnAnalyzeExcel');
      const excelFileInput = $('#excelFileInput');

      // Status tabs
      document.querySelectorAll('#statusTabsBar .stab').forEach(function(btn) {
        btn.addEventListener('click', function() {
          document.querySelectorAll('#statusTabsBar .stab').forEach(b => b.classList.remove('is-active'));
          btn.classList.add('is-active');
          _activeStatusTab = btn.getAttribute('data-status') || 'all';
          applyAndRender();
        });
      });

      if (q)              q.addEventListener('input',  ()=> applyAndRender());
      if (qs)             qs.addEventListener('change', ()=> applyAndRender());
      if (agentFilter)    agentFilter.addEventListener('change', ()=> applyAndRender());

      // Limpiar filtros: deja la pantalla como recién abierta (el mes sigue
      // siendo el que toca, que es el criterio por defecto de la vista).
      const lcLimpiar = document.getElementById('lcLimpiar');
      if (lcLimpiar) lcLimpiar.addEventListener('click', () => {
        const q = document.getElementById('q'); if (q) q.value = '';
        [agentFilter, document.getElementById('lineStatusFilter')].forEach(sel => { if (sel) sel.value = ''; });
        const chipTodos = document.querySelector('#statusTabsBar .stab[data-status="all"]');
        if (chipTodos) chipTodos.click(); else applyAndRender();
      });

      // El botón de refrescar gira mientras se recargan los datos.
      const lcRefrescar = document.getElementById('btnRefrescar');
      if (lcRefrescar) lcRefrescar.addEventListener('click', function() {
        this.classList.remove('lc-spin'); void this.offsetWidth; this.classList.add('lc-spin');
      });
      if (teamFilter)     teamFilter.addEventListener('change', ()=>{ populateAgentFilterFromItems(allItems); applyAndRender(); });
      if (dateFrom)       dateFrom.addEventListener('change', ()=> applyAndRender());
      if (dateTo)         dateTo.addEventListener('change',   ()=> applyAndRender());
      // Team toggle switch (delegación: cubre botones generados dinámicamente)
      const _teamToggleEl = document.getElementById('teamToggle');
      if (_teamToggleEl) _teamToggleEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.tt-btn');
        if (!btn) return;
        document.querySelectorAll('#teamToggle .tt-btn').forEach(b => b.classList.remove('tt-active'));
        btn.classList.add('tt-active');
        populateAgentFilterFromItems(allItems);
        applyAndRender();
      });
      if (btnClearDates)  btnClearDates.addEventListener('click', ()=>{
        if (dateFrom) dateFrom.value = '';
        if (dateTo)   dateTo.value   = '';
        applyAndRender();
      });
      if (lineStatusFilter) lineStatusFilter.addEventListener('change', ()=> applyAndRender());
      
      // Botón para analizar Excel (barra de filtros)
      if (btnAnalyzeExcel) btnAnalyzeExcel.addEventListener('click', ()=> {
        excelFileInput.click();
      });
      if (excelFileInput) excelFileInput.addEventListener('change', handleExcelAnalysis);

      // Quick Action Bar — Analizar Excel
      const btnAnalyzeExcelQA = document.getElementById('btnAnalyzeExcelQA');
      if (btnAnalyzeExcelQA) btnAnalyzeExcelQA.addEventListener('click', ()=> {
        excelFileInput.click();
      });

      // Quick Action Bar — Bulk Status Update
      const btnBulkStatusQA = document.getElementById('btnBulkStatusQA');
      if (btnBulkStatusQA) btnBulkStatusQA.addEventListener('click', ()=> {
        if (!canEditStatus()) { showNotification('No tienes permisos para esta acción.', 'error'); return; }
        bulkCompletedToActive();
      });

      // Quick Action Bar — Sync con CRM (recarga datos)
      const btnSyncCRMQA = document.getElementById('btnSyncCRMQA');
      if (btnSyncCRMQA) btnSyncCRMQA.addEventListener('click', async ()=> {
        btnSyncCRMQA.disabled = true;
        btnSyncCRMQA.innerHTML = '<i class="fas fa-sync-alt fa-spin"></i> Sincronizando...';
        await load();
        btnSyncCRMQA.disabled = false;
        btnSyncCRMQA.innerHTML = '<i class="fas fa-sync-alt"></i> Sync con CRM <span class="qa-badge-new">new</span>';
        showNotification('Datos sincronizados correctamente', 'success');
      });

      async function bulkCompletedToActive() {
        const list = applyFilters(allItems);
        const targets = (Array.isArray(list) ? list : []).filter(it => String(it?.status || '').toLowerCase() === 'completed');
        if (!targets.length) {
          showNotification('No hay leads con STATUS COMPLETED en la vista actual.', 'error');
          return;
        }

        const ok = await showConfirm(
          'Convertir COMPLETED a ACTIVE',
          `Se van a convertir <strong>${targets.length}</strong> leads de <strong>COMPLETED</strong> a <strong>ACTIVE</strong>.<br><br>¿Deseas continuar?`
        );
        if (!ok) return;

        let done = 0;
        let failed = 0;
        const toId = (it) => String(it?._id || it?.id || it?.ID || '').trim();

        for (const it of targets) {
          const id = toId(it);
          if (!id) { failed++; continue; }
          try {
            const res = await fetch(STATUS_ENDPOINT, {
              method: STATUS_METHOD,
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id, status: 'active' })
            });
            if (!res.ok) failed++;
            else done++;
          } catch (_) {
            failed++;
          }
        }

        if (failed) showNotification(`Finalizado: ${done} actualizados, ${failed} con error.`, 'error');
        else showNotification(`Finalizado: ${done} leads convertidos a ACTIVE.`, 'success');

        await load();
      }

      // Detect supervisor por usuario y marcar por defecto (solo para supervisores)
      let defaultSupervisor = '';
      try {
        const user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
        const name = String(user.supervisor||user.username||'').toUpperCase();
        const role = String(user.role||'').toLowerCase();

        // Solo aplicar filtro de supervisor para roles de supervisor, NO para vendedores/agentes
        if (role.includes('supervisor')) {
          // Team del supervisor desde permisos (por token). Sin hardcode.
          const myToken = normalizeTeamKey(user.team || user.supervisor || name);
          const myTeam = LINEAS_TEAMS.find(t => t.token === myToken);
          if (myTeam) defaultSupervisor = myTeam.token;
          // El desplegable de agentes lo arma populateAgentFilterFromItems, que
          // ya distingue supervisor (los suyos) de admin/BO (todos, agrupados).
        }
      } catch (_) {}

      // Toggle filters panel
      // No hay panel de filtros
      buildHeaders();

      try {
        if (canEditStatus()) {
          const analyzeContainer = document.getElementById('analyzeExcelContainer');
          if (analyzeContainer) analyzeContainer.style.display = 'flex';
        }
      } catch (_) {}

      // Guardar cambios de STATUS (delegado)
      const tbody = document.getElementById('costumer-tbody');
      if (tbody) {
        tbody.addEventListener('change', async (e)=>{
          const sel = e.target.closest('select.status-select');
          if (!sel) return;
          if (!canEditStatus()) { alert('No tienes permisos para cambiar el STATUS.'); return; }
          const id = sel.getAttribute('data-id');
          const status = sel.value;
          const prev = sel.getAttribute('data-prev') || '';
          if (!id) { alert('Error: ID del registro no encontrado'); return; }
          // Actualizar color del select inmediatamente
          sel.className = sel.className.replace(/status-select-\w+/g, '').trim() + ' status-select-' + status.toLowerCase();
          // Actualizar color del borde de la card y badge
          const card = sel.closest('.client-card');
          if (card) {
            card.className = card.className.replace(/cc-\w+/g, '').trim();
            const cls = status.toLowerCase()==='pending'?'cc-pending':status.toLowerCase()==='completed'?'cc-completed':status.toLowerCase()==='active'?'cc-active':status.toLowerCase()==='repro'?'cc-repro':'';
            if (cls) card.classList.add(cls);
          }
          sel.disabled = true;
          try{
            const res = await fetch(STATUS_ENDPOINT, {
              method: STATUS_METHOD,
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id, status, statusUpper: String(status||'').toUpperCase() })
            });
            if (!res.ok) {
              const errData = await res.json().catch(()=>({}));
              console.error('[STATUS] Response error:', errData);
              throw new Error(errData.message || 'HTTP '+res.status);
            }
            sel.setAttribute('data-prev', status);
            // Refetch para asegurar persistencia real al recargar
            await load();
          }catch(err){
            console.error('[STATUS] error', err);
            alert('No se pudo actualizar el STATUS');
            if (prev) sel.value = prev;
          }finally{
            sel.disabled = false;
          }
        });
      }

      // ── Custom Selects ──────────────────────────────────────────
      function _csCloseAll() {
        document.querySelectorAll('.cs-wrap.cs-open').forEach(function(w) {
          w.classList.remove('cs-open');
          var d = w.querySelector('.cs-dropdown');
          if (d) d.classList.remove('cs-open');
        });
      }
      document.addEventListener('click', _csCloseAll);

      function _csBuild(wrap) {
        var select   = wrap.querySelector('select');
        var dropdown = wrap.querySelector('.cs-dropdown');
        if (!select || !dropdown) return;
        dropdown.innerHTML = '';

        function pintarOpcion(opt) {
          var item = document.createElement('div');
          item.className = 'cs-option' + (opt.selected ? ' cs-selected' : '');
          item.textContent = opt.text || opt.value || 'Todos';
          item.setAttribute('data-value', opt.value);
          item.addEventListener('click', function(e) {
            e.stopPropagation();
            select.value = opt.value;
            select.dispatchEvent(new Event('change'));
            _csCloseAll();
            _csSync(wrap);
          });
          dropdown.appendChild(item);
        }

        // Los <optgroup> (agentes separados por supervisor) se pintan como
        // encabezado; select.options los aplanaría y se perdería la separación.
        Array.from(select.children).forEach(function(nodo) {
          if (nodo.tagName === 'OPTGROUP') {
            var cab = document.createElement('div');
            cab.className = 'cs-group';
            cab.textContent = nodo.label || '';
            dropdown.appendChild(cab);
            Array.from(nodo.children).forEach(pintarOpcion);
          } else {
            pintarOpcion(nodo);
          }
        });
      }

      function _csSync(wrap) {
        var select = wrap.querySelector('select');
        var label  = wrap.querySelector('.cs-label');
        if (!select || !label) return;
        var sel = select.options[select.selectedIndex];
        label.textContent  = sel ? (sel.text || 'Todos') : 'Todos';
        label.style.color  = (sel && sel.value) ? '#1E293B' : '#94A3B8';
      }

      function initCustomSelects() {
        document.querySelectorAll('.filter-select').forEach(function(select) {
          if (select._csInited) return;
          select._csInited = true;

          var wrap = document.createElement('div');
          wrap.className = 'cs-wrap';
          select.parentNode.insertBefore(wrap, select);

          var trigger = document.createElement('div');
          trigger.className = 'cs-trigger';
          trigger.tabIndex = 0;
          trigger.innerHTML =
            '<span class="cs-label"></span>' +
            '<svg class="cs-arrow" xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8">' +
              '<path d="M1 1.5l5 5 5-5" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>';

          var dropdown = document.createElement('div');
          dropdown.className = 'cs-dropdown';

          wrap.appendChild(trigger);
          wrap.appendChild(dropdown);
          wrap.appendChild(select);
          select.style.display = 'none';

          trigger.addEventListener('click', function(e) {
            e.stopPropagation();
            var isOpen = wrap.classList.contains('cs-open');
            _csCloseAll();
            if (!isOpen) {
              _csBuild(wrap);
              dropdown.classList.add('cs-open');
              wrap.classList.add('cs-open');
            }
          });

          trigger.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger.click(); }
            if (e.key === 'Escape') _csCloseAll();
          });

          // Re-sync cuando cambian las opciones (agentFilter se rellena dinámicamente)
          new MutationObserver(function() {
            _csSync(wrap);
            if (wrap.classList.contains('cs-open')) _csBuild(wrap);
          }).observe(select, { childList: true });

          _csSync(wrap);
        });
      }
      // ────────────────────────────────────────────────────────────

      // Tiempo real (SSE): recarga datos sin refrescar la página. No re-registra
      // el setInterval de load() (eso lo hace load() una sola vez en el arranque).
      async function reloadCostumer(){
        try {
          allItems = await fetchData();
          sortNewToOld(allItems);
          populateAgentFilterFromItems(allItems);
          applyAndRender();
          try { await refreshMonthlyKPIs(); } catch(_){}
        } catch(_){}
      }
      if (window.CRMRealtime) CRMRealtime.connect('lineas', reloadCostumer);

      load().then(initCustomSelects);
    });

// ── Acciones de la ficha (js/core/acciones.js) ──
function _fcZonaSobre(el){ el.classList.add('fc-over'); }
function _fcZonaFuera(el){ el.classList.remove('fc-over'); }
function _fcZonaSoltar(ev, el){ el.classList.remove('fc-over'); _clImgDrop(ev, el); }
function _fcImgVer(el){ _clImgLightbox(el.src); }
function _fcImgRota(el){ el.style.display = 'none'; var ph = el.parentElement.querySelector('.ile-img-ph'); if (ph) ph.style.display = ''; }
function _fcNotaTecla(ev, docId){ if (ev.key === 'Enter') { ev.preventDefault(); saveLeadNote(docId); } }
CRMAcciones.registrar(['fcDescartar','fcVerPin','fcCambioEstado','fcLineas','_fcZonaSobre','_fcZonaFuera',
  '_fcZonaSoltar','_fcImgVer','_fcImgRota','_clImgRemove','_clImgSelect','fcFechas','fcNotaEscrita','_fcNotaTecla',
  'saveLeadNote','fcEstadoLinea','_clImgLightbox','_llamadaLineasFileSelect','_registrarLlamadaLineas',
  'openNoteModal','deleteLeadNote','_cerrarNotaModal']);
