// lineas-lead-5.js — extraído del <script> en línea de lineas/lead.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
document.addEventListener('DOMContentLoaded', function() {
      if (window.loadSidebar) window.loadSidebar();

      var f = document.getElementById('lineasForm');
      var msg = document.getElementById('msg');
      var diaVenta = document.getElementById('dia_venta');
      var assignWrap = document.getElementById('assignWrap');
      var agentAssign = document.getElementById('agentAssign');

      function todayLocal() {
        var now = new Date();
        return now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
      }
      diaVenta.value = todayLocal();

      renderLines();
      attachPhoneNormalizers();

      /* Selector de agente — visible para Admin y Backoffice, carga desde API */
      (function initAgentAssign() {
        try {
          var user = JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}');
          var roleLc = String(user.role||'').toLowerCase();
          var isAdmin = roleLc.includes('admin') || roleLc === 'administrador' ||
                        roleLc.includes('backoffice') || roleLc.includes('back office') ||
                        roleLc === 'bo' || roleLc === 'b.o' || roleLc === 'rol_icon' ||
                        roleLc === 'icon' || roleLc === 'bamo';
          if (!isAdmin || !assignWrap || !agentAssign) return;

          assignWrap.style.display = 'block';

          fetch('/api/users/agents', {
            credentials: 'include',
            headers: {}
          })
          .then(function(r){ return r.ok ? r.json() : null; })
          .then(function(data) {
            if (!data) { document.getElementById('agentAssignNote').textContent = 'No se pudo cargar la lista.'; return; }
            var users = data.agents || data.data || data.users || [];
            var getName = function(u){ return (u.name||u.fullName||u.nombre||u.username||'').trim(); };
            // Filtrar agentes del team lineas o agentes generales
            var agentes = users.filter(function(u){
              var r = String(u.role||'').toLowerCase();
              var t = String(u.team||'').toLowerCase();
              return r.includes('agente') || r.includes('vendedor') || r.includes('agent') ||
                     r.includes('teamlineas') || r.includes('lineas') || t.includes('lineas');
            }).sort(function(a,b){ return getName(a).localeCompare(getName(b)); });

            agentAssign.innerHTML = '<option value="">— Selecciona agente —</option>' +
              agentes.map(function(u){
                var n = getName(u);
                return n ? '<option value="'+escH(n)+'">'+escH(n)+'</option>' : '';
              }).join('');

            var note = document.getElementById('agentAssignNote');
            if (note) note.textContent = agentes.length + ' agentes disponibles';
          })
          .catch(function(){ document.getElementById('agentAssignNote').textContent = 'Error cargando agentes.'; });
        } catch(e) {}
      })();

      f.addEventListener('submit', async function(e) {
        e.preventDefault();
        msg.textContent = 'Enviando...';
        msg.style.color = '#64748b';

        var n = getCantidadLineas();
        var telefonos = [], servicios = [], lines = [];
        var status = getToggleValue('status') || 'pending';
        var defaultLineStatus = status.toLowerCase() === 'pending' ? 'PENDING' : status.toUpperCase();

        var _cleanTel = function(v){ var d=(v||'').replace(/\D+/g,''); return /^0+$/.test(d)?'':d; };

        for (var i = 1; i <= n; i++) {
          var v = _cleanTel(document.getElementById('tel_'+i).value);
          var s = (document.getElementById('svc_'+i)||{}).value || 'SIM WIRELES';
          telefonos.push(v);
          servicios.push(s);
          lines.push({ telefono: v, servicio: s, estado: defaultLineStatus });
        }

        var payload = {
          nombre_cliente: document.getElementById('nombre_cliente').value,
          telefono_principal: _cleanTel(document.getElementById('telefono_principal').value),
          numero_cuenta: document.getElementById('numero_cuenta').value,
          autopay: getToggleValue('autopay') || 'si',
          pin_seguridad: document.getElementById('pin_seguridad').value,
          direccion: document.getElementById('direccion').value,
          servicios: servicios,
          lines: lines,
          dia_venta: document.getElementById('dia_venta').value,
          dia_instalacion: document.getElementById('dia_instalacion').value,
          status: status,
          cantidad_lineas: n,
          telefonos: telefonos,
          id: document.getElementById('id_field').value,
          mercado: getToggleValue('mercado') || 'BAMO',
          supervisor: getToggleValue('supervisor') || ((document.querySelector('.ll-pill[data-group="supervisor"]')||{}).dataset||{}).value || '',
          agenteAsignado: (agentAssign && assignWrap && assignWrap.style.display !== 'none' ? String(agentAssign.value||'').trim() : ''),
          imagen_url: ''
        };

        try {
          if (_llImgFile) {
            msg.textContent = 'Subiendo imagen...';
            payload.imagen_url = await _llUploadImg();
          }
          var resp = await fetch('/api/lineas', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(payload)
          });
          var data = await resp.json();
          if (!resp.ok || data.success === false) {
            // Mensaje específico del servidor (incluye detalles del duplicado si es 409)
            var errMsg = data.message || data.detail || (data.errors||[]).join(', ') || 'Error al crear';
            if (typeof errMsg === 'object') errMsg = errMsg.message || JSON.stringify(errMsg);
            throw new Error(String(errMsg));
          }

          msg.style.color = '#22d3ee';
          msg.textContent = '✓ Creado correctamente';
          // Celebración navideña (js/componentes/guirnalda-navidad.js; solo en temporada).
          if (window.celebrarVenta) window.celebrarVenta();
          f.reset();
          _llImgRemove();
          setToggleValue('autopay', 'si');
          setToggleValue('status', 'pending');
          setToggleValue('mercado', 'BAMO');
          var _sp = document.querySelector('.ll-pill[data-group="supervisor"]'); if (_sp) setToggleValue('supervisor', _sp.dataset.value);
          document.querySelectorAll('.ll-num-btn').forEach(function(b){ b.classList.remove('active'); });
          document.querySelector('.ll-num-btn[data-num="1"]').classList.add('active');
          renderLines();
          attachPhoneNormalizers();
          diaVenta.value = todayLocal();
        } catch(err) {
          msg.style.color = '#ef4444';
          msg.textContent = String(err.message || 'Error al crear');
        }
      });
    });
