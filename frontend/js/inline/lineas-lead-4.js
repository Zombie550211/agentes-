// lineas-lead-4.js — extraído del <script> en línea de lineas/lead.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* ── Reloj en vivo ── */
    (function(){
      const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
      const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      function tick() {
        const n = new Date();
        const h = n.getHours(), m = n.getMinutes(), s = n.getSeconds();
        const ampm = h >= 12 ? 'PM' : 'AM';
        document.getElementById('ll-clock-time').textContent =
          String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0') + ' ' + ampm;
        document.getElementById('ll-clock-date').textContent =
          DAYS[n.getDay()] + ' ' + n.getDate() + ' ' + MONTHS[n.getMonth()] + ' ' + n.getFullYear();
      }
      tick();
      setInterval(tick, 1000);
    })();

    /* ── Toggle pills (delegación: cubre pills generadas dinámicamente) ── */
    document.addEventListener('click', function(e) {
      var pill = e.target && e.target.closest ? e.target.closest('.ll-pill') : null;
      if (!pill || pill.classList.contains('ll-pill-fija')) return;
      var group = pill.dataset.group;
      document.querySelectorAll('.ll-pill[data-group="' + group + '"]').forEach(function(p){ p.classList.remove('active'); });
      pill.classList.add('active');
    });

    /* Pills de supervisor desde la página de permisos (/api/lineas/teams) */
    async function buildSupervisorPills() {
      try {
        var res = await fetch('/api/lineas/teams', { credentials: 'include' });
        var data = res.ok ? await res.json() : null;
        var teams = (data && data.teams) || [];
        var asignado = (data && data.assigned) || null;
        var cont = document.getElementById('supervisorPills');
        if (!cont) return;

        // Quien cuelga de un team no elige supervisor: se pinta el suyo, activo y
        // sin alternativas. El POST lo impone igualmente — esto es la UI, no el
        // control. Admin y backoffice siguen viendo todos los teams.
        if (asignado && asignado.locked && asignado.supervisor) {
          cont.innerHTML = '<div class="ll-pill active ll-pill-fija" data-group="supervisor" data-value="'
            + escH(asignado.supervisor) + '">' + escH(asignado.label || asignado.supervisor) + '</div>';
          var nota = document.getElementById('supervisorNote');
          if (nota) nota.style.display = 'block';
          return;
        }

        cont.innerHTML = teams.map(function(t, i) {
          var sup = (t.supervisor && t.supervisor.name) || t.label || t.token;
          var lbl = t.label || ('Team ' + (t.token || ''));
          return '<div class="ll-pill' + (i === 0 ? ' active' : '') + '" data-group="supervisor" data-value="'
                 + String(sup).replace(/"/g, '&quot;') + '">' + lbl + '</div>';
        }).join('');
      } catch (_) {}
    }
    buildSupervisorPills();

    function getToggleValue(group) {
      var active = document.querySelector('.ll-pill.active[data-group="' + group + '"]');
      return active ? active.dataset.value : '';
    }

    function setToggleValue(group, value) {
      document.querySelectorAll('.ll-pill[data-group="' + group + '"]').forEach(function(p){ p.classList.remove('active'); });
      var target = document.querySelector('.ll-pill[data-group="' + group + '"][data-value="' + value + '"]');
      if (target) target.classList.add('active');
    }

    /* ── Cantidad de líneas ── */
    document.querySelectorAll('.ll-num-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        document.querySelectorAll('.ll-num-btn').forEach(function(b){ b.classList.remove('active'); });
        this.classList.add('active');
        renderLines();
      });
    });

    function getCantidadLineas() {
      var active = document.querySelector('.ll-num-btn.active');
      return active ? parseInt(active.dataset.num, 10) : 1;
    }

    function buildSvcOptions(selected) {
      // Valores guardados en BD sin acentos (consistencia con filtros/consultas).
      var opts = [
        { v: 'SIM WIRELES', t: 'SIM WIRELES' },
        { v: 'WIRELESS',    t: 'WIRELESS' },
        { v: 'TABLET',      t: 'TABLET' },
        { v: 'SMART WATCH', t: 'SMART WATCH' }
      ];
      return opts.map(function(o){
        return '<option value="' + o.v + '"' + (selected === o.v ? ' selected' : '') + '>' + o.t + '</option>';
      }).join('');
    }

    function renderLines() {
      var n = getCantidadLineas();
      var container = document.getElementById('linesContainer');
      var saved = {};
      for (var i = 1; i <= 10; i++) {
        var telEl = document.getElementById('tel_' + i);
        var svcEl = document.getElementById('svc_' + i);
        if (telEl) saved[i] = { tel: telEl.value, svc: svcEl ? svcEl.value : 'SIM WIRELES' };
      }
      container.innerHTML = '';
      for (var i = 1; i <= n; i++) {
        var val = saved[i] || { tel: '', svc: 'SIM WIRELES' };
        var div = document.createElement('div');
        div.className = 'll-line-block open';
        div.innerHTML =
          '<div class="ll-line-header" data-act="ll-line-tog">' +
            '<span class="ll-line-badge">Línea ' + i + '</span>' +
            '<span class="ll-line-hint">Teléfono + Servicio</span>' +
            '<i class="ph ph-caret-down ll-line-chevron" aria-hidden="true"></i>' +
          '</div>' +
          '<div class="ll-line-body">' +
            '<div class="ll-grid">' +
              '<div class="ll-field">' +
                '<label>Número de Teléfono *</label>' +
                '<input type="tel" id="tel_' + i + '" required placeholder="Tu respuesta" value="' + escH(val.tel) + '" />' +
              '</div>' +
              '<div class="ll-field">' +
                '<label>Servicio *</label>' +
                '<select id="svc_' + i + '" required>' + buildSvcOptions(val.svc) + '</select>' +
              '</div>' +
            '</div>' +
          '</div>';
        container.appendChild(div);
      }
      attachPhoneNormalizers();
    }

    function attachPhoneNormalizers() {
      var handler = function(e) {
        var t = e.target;
        var start = t.selectionStart;
        t.value = t.value.replace(/\D+/g, '');
        try { t.setSelectionRange(start, start); } catch(ex) {}
      };
      var ids = ['telefono_principal'];
      var n = getCantidadLineas();
      for (var i = 1; i <= n; i++) ids.push('tel_' + i);
      ids.forEach(function(id) {
        var el = document.getElementById(id);
        if (el && !el._normalized) {
          ['input','paste','change','blur'].forEach(function(ev){ el.addEventListener(ev, handler); });
          el._normalized = true;
        }
      });
    }


// Delegacion del on* migrado (CSP sin unsafe-inline).
document.addEventListener('click', function (e) {
  var el = e.target.closest ? e.target.closest('[data-act="ll-line-tog"]') : null;
  if (el) { var b = el.closest('.ll-line-block'); if (b) b.classList.toggle('open'); }
});
