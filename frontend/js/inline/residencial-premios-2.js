// residencial-premios-2.js — extraído del <script> en línea de residencial/premios.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function () {
  'use strict';

  /* ── in-memory state ── */
  let activosData   = [];
  let ganadoresData = [];

  /* ── toast (título y texto pueden venir del servidor: van escapados) ── */
  function showToast(icon, title, sub, colorClass) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (colorClass || '');
    t.innerHTML = `<i class="ph ${icon} toast-icon" aria-hidden="true"></i><div class="toast-text"><strong>${esc(title)}</strong><span>${esc(sub)}</span></div>`;
    container.appendChild(t);
    setTimeout(function () {
      t.classList.add('sale');
      setTimeout(function () { t.remove(); }, 300);
    }, 4000);
  }

  /* ── API helper ── */
  function apiFetch(url, opts) {
    opts = opts || {};
    if (window.AUTH && AUTH.secureFetch) return AUTH.secureFetch(url, opts);
    return fetch(url, Object.assign({ credentials: 'include' }, opts));
  }

  /* ── load from API ── */
  async function loadActivos() {
    try {
      const res  = await apiFetch('/api/premios/activos');
      const json = await res.json();
      activosData = (Array.isArray(json.data) ? json.data : []).map(function(d){ return Object.assign({}, d, { _id: toIdString(d._id) }); });
    } catch (e) { console.error('[PREMIOS] loadActivos:', e); activosData = []; }
  }
  async function loadGanadores() {
    try {
      const res  = await apiFetch('/api/premios/ganadores');
      const json = await res.json();
      ganadoresData = (Array.isArray(json.data) ? json.data : []).map(function(d){ return Object.assign({}, d, { _id: toIdString(d._id) }); });
    } catch (e) { console.error('[PREMIOS] loadGanadores:', e); ganadoresData = []; }
  }

  /* ── write to API ── */
  async function apiAddActivo(data) {
    const res  = await apiFetch('/api/premios/activos', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(data) });
    const json = await res.json();
    if (!json.success) throw new Error(json.message || json.detail || 'Error');
    return json.data;
  }
  async function apiDeleteActivo(id) {
    const res  = await apiFetch('/api/premios/activos/' + encodeURIComponent(id), { method:'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.message || json.detail || 'Error');
  }
  async function apiAddGanador(data) {
    const res  = await apiFetch('/api/premios/ganadores', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(data) });
    const json = await res.json();
    if (!json.success) throw new Error(json.message || json.detail || 'Error');
    return json.data;
  }
  async function apiDeleteGanador(id) {
    const res  = await apiFetch('/api/premios/ganadores/' + encodeURIComponent(id), { method:'DELETE' });
    const json = await res.json();
    if (!json.success) throw new Error(json.message || json.detail || 'Error');
  }

  /* ── Socket.io real-time ── */
  function initSocket() {
    try {
      const socket = io({ transports: ['websocket','polling'] });
      socket.on('premios-update', function (payload) {
        const { action, coleccion, doc } = payload || {};
        const id = doc && (doc._id ? String(doc._id) : null);
        if (coleccion === 'activos') {
          if (action === 'add') {
            const exists = activosData.some(function (x) { return String(x._id) === id; });
            if (!exists) activosData.push(Object.assign({}, doc, { _id: id }));
            renderActivos(); updateStats();
            showToast('ph-gift', 'Nuevo premio activo', doc.titulo || '', 'verde');
          } else if (action === 'delete') {
            activosData = activosData.filter(function (x) { return String(x._id) !== id; });
            renderActivos(); updateStats();
            showToast('ph-trash', 'Premio eliminado', 'Un premio fue removido', 'rojo');
          }
        }
        if (coleccion === 'ganadores') {
          if (action === 'add') {
            const exists = ganadoresData.some(function (x) { return String(x._id) === id; });
            if (!exists) ganadoresData.push(Object.assign({}, doc, { _id: id }));
            renderGanadores(); updateStats();
            showToast('ph-trophy', '¡Nuevo ganador registrado!', doc.nombre || '', 'verde');
          } else if (action === 'delete') {
            ganadoresData = ganadoresData.filter(function (x) { return String(x._id) !== id; });
            renderGanadores(); updateStats();
            showToast('ph-trash', 'Ganador eliminado', 'Un ganador fue removido', 'rojo');
          }
        }
      });
    } catch (e) { console.warn('[PREMIOS] Socket.io no disponible:', e.message); }
  }

  /* ── TIPO CONFIG ── */
  const TIPO_CFG = {
    first:   { label: '1.er lugar',              icon: 'ph-trophy' },
    second:  { label: '2.º lugar',               icon: 'ph-star' },
    third:   { label: '3.er lugar',              icon: 'ph-star' },
    special: { label: 'Reconocimiento especial', icon: 'ph-shield-check' },
    team:    { label: 'Premio de equipo',        icon: 'ph-users-three' },
    bonus:   { label: 'Bono',                    icon: 'ph-gift' }
  };

  /* ── helpers ── */
  function money(n) { const v=Number(n||0); return '$'+(v%1===0?v:v.toFixed(2)); }
  function moneyFull(n) { return '$'+Number(n||0).toFixed(2); }
  function esc(s) { return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function toIdString(id) {
    if (!id) return '';
    if (typeof id === 'string') return id;
    if (id.$oid) return id.$oid;
    if (id.toString && typeof id.toString === 'function') return id.toString();
    return String(id);
  }
  function formatDate(d) {
    if (!d) return '—';
    try {
      const [y,m,day] = d.slice(0,10).split('-');
      const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
      return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`;
    } catch (_) { return d; }
  }

  /* ── render activos ── */
  function renderActivos() {
    const grid = document.getElementById('activosGrid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!activosData.length) {
      grid.innerHTML = `<div class="pg-vacio pr-vacio-grid"><i class="ph ph-gift" aria-hidden="true"></i>No hay premios activos. Agrega el primero.</div>`;
      return;
    }
    activosData.forEach(function (item) {
      const tipo = TIPO_CFG[item.tipo] ? item.tipo : 'second';
      const cfg  = TIPO_CFG[tipo];
      const id   = toIdString(item._id);
      const card = document.createElement('article');
      card.className = 'pr-premio';
      card.setAttribute('data-tipo', tipo);
      card.setAttribute('data-id', id);
      card.innerHTML = `
        <div class="pr-premio-top">
          <span class="pr-tipo"><i class="ph ${cfg.icon}" aria-hidden="true"></i>${cfg.label}</span>
          <button type="button" class="pr-borrar" data-del-activo="${esc(id)}" title="Eliminar premio" aria-label="Eliminar premio">
            <i class="ph ph-x" aria-hidden="true"></i>
          </button>
        </div>
        <div class="pr-monto">${money(item.monto)}</div>
        <h3 class="pr-titulo">${esc(item.titulo)}</h3>
        <p class="pr-desc">${esc(item.descripcion)}</p>
        <div class="pr-pie">
          <span class="pg-chip pg-chip-gris"><i class="ph ph-tag" aria-hidden="true"></i>${esc(item.categoria)}</span>
          <span class="pg-chip pg-chip-verde">Activo</span>
        </div>
      `;
      grid.appendChild(card);
    });
  }

  /* ── render ganadores ── */
  function renderGanadores() {
    const tbody = document.getElementById('ganadoresBody');
    const empty = document.getElementById('ganadoresEmpty');
    const count = document.getElementById('ganadoresCount');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (count) count.textContent = ganadoresData.length;
    if (!ganadoresData.length) {
      if (empty) empty.style.display = '';
      return;
    }
    if (empty) empty.style.display = 'none';
    ganadoresData.forEach(function (item) {
      const tipo = TIPO_CFG[item.tipo] ? item.tipo : 'second';
      const cfg  = TIPO_CFG[tipo];
      const id   = toIdString(item._id);
      const pendiente = item.status === 'pendiente';
      const tr = document.createElement('tr');
      tr.setAttribute('data-tipo', tipo);
      tr.innerHTML = `
        <th scope="row" class="pg-izq">
          <div class="pg-persona">
            <span class="pg-avatar" aria-hidden="true">${esc(item.iniciales)}</span>
            <div class="pg-persona-txt"><span class="pg-persona-nom">${esc(item.nombre)}</span><span class="pg-persona-sub">${esc(formatDate(item.fecha))}</span></div>
          </div>
        </th>
        <td class="pg-izq"><span class="pr-tipo"><i class="ph ${cfg.icon}" aria-hidden="true"></i>${cfg.label}</span></td>
        <td class="pg-n pg-n-dest">${moneyFull(item.monto)}</td>
        <td class="pg-izq pr-cat">${esc(item.categoria)}</td>
        <td class="pg-n"><span class="pg-chip ${pendiente ? 'pg-chip-amarillo' : 'pg-chip-verde'}">${pendiente ? 'Pendiente' : 'Asignado'}</span></td>
        <td class="pg-n">
          <button type="button" class="pr-borrar" data-del-ganador="${esc(id)}" title="Eliminar ganador" aria-label="Eliminar ganador">
            <i class="ph ph-x" aria-hidden="true"></i>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  /* ── update stats ── */
  function updateStats() {
    const total = ganadoresData.reduce(function (s, g) { return s + Number(g.monto||0); }, 0);
    const sa = document.getElementById('statActivos');
    const sg = document.getElementById('statGanadores');
    const st = document.getElementById('statTotal');
    if (sa) sa.textContent = activosData.length;
    if (sg) sg.textContent = ganadoresData.length;
    if (st) st.textContent = money(total);
  }

  function renderAll() { renderActivos(); renderGanadores(); updateStats(); }

  /* ── populate ganador prize select ── */
  function populateGPremioSelect() {
    const sel = document.getElementById('gPremio');
    if (!sel) return;
    sel.innerHTML = '<option value="">— Seleccionar premio —</option>';
    activosData.forEach(function (item) {
      const cfg = TIPO_CFG[item.tipo] || TIPO_CFG.second;
      const opt = document.createElement('option');
      opt.value = toIdString(item._id);
      opt.textContent = cfg.label + ' · ' + item.titulo + ' (' + money(item.monto) + ')';
      opt.setAttribute('data-tipo', item.tipo);
      opt.setAttribute('data-monto', item.monto);
      opt.setAttribute('data-categoria', item.categoria);
      sel.appendChild(opt);
    });
  }

  /* ── modal helpers ── */
  function openModal(id)  { const m=document.getElementById(id); if(m){ m.classList.add('open'); const f=m.querySelector('select,input'); if(f) f.focus(); } }
  function closeModal(id) { const m=document.getElementById(id); if(m) m.classList.remove('open'); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') ['modalActivo','modalGanador'].forEach(closeModal); });

  /* ── event delegation ── */
  document.addEventListener('click', function (e) {
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) { closeModal(closeBtn.getAttribute('data-close')); return; }

    if (e.target.classList.contains('modal-backdrop')) {
      ['modalActivo','modalGanador'].forEach(closeModal);
      return;
    }

    const delActivo = e.target.closest('[data-del-activo]');
    if (delActivo) {
      const id = delActivo.getAttribute('data-del-activo');
      apiDeleteActivo(id).then(function () {
        activosData = activosData.filter(function (x) { return toIdString(x._id) !== id; });
        renderActivos(); updateStats();
      }).catch(function (err) { showToast('ph-warning', 'Error al eliminar', err.message, 'rojo'); });
      return;
    }

    const delGanador = e.target.closest('[data-del-ganador]');
    if (delGanador) {
      const id = delGanador.getAttribute('data-del-ganador');
      apiDeleteGanador(id).then(function () {
        ganadoresData = ganadoresData.filter(function (x) { return toIdString(x._id) !== id; });
        renderGanadores(); updateStats();
      }).catch(function (err) { showToast('ph-warning', 'Error al eliminar', err.message, 'rojo'); });
      return;
    }
  });

  /* ── DOMContentLoaded ── */
  document.addEventListener('DOMContentLoaded', async function () {
    // Periodo: el mes en curso (antes era un texto fijo).
    const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const hoy = new Date();
    document.getElementById('periodText').textContent = MESES[hoy.getMonth()] + ' ' + hoy.getFullYear();

    const gFecha = document.getElementById('gFecha');
    if (gFecha) gFecha.value = new Date().toISOString().slice(0,10);

    await Promise.all([loadActivos(), loadGanadores()]);
    renderAll();
    initSocket();

    const btnA = document.getElementById('btnAddActivo');
    const btnG = document.getElementById('btnAddGanador');
    if (btnA) btnA.addEventListener('click', function () { openModal('modalActivo'); });
    if (btnG) btnG.addEventListener('click', function () { populateGPremioSelect(); openModal('modalGanador'); });

    /* form: nuevo activo */
    const formA = document.getElementById('formActivo');
    if (formA) {
      formA.addEventListener('submit', async function (e) {
        e.preventDefault();
        const f = formA;
        const titulo      = f.titulo.value.trim();
        const descripcion = f.descripcion.value.trim();
        const categoria   = f.categoria.value.trim();
        if (!titulo || !descripcion || !categoria) return;
        try {
          const doc = await apiAddActivo({ tipo: f.tipo.value||'first', titulo, descripcion, categoria, monto: Number(f.monto.value)||0 });
          const nid = toIdString(doc._id);
          if (!activosData.some(function(x){ return x._id === nid; })) activosData.push(Object.assign({}, doc, { _id: nid }));
          renderActivos(); updateStats();
          closeModal('modalActivo');
          f.reset();
          document.getElementById('aMonto').value    = '0';
          document.getElementById('aCategoria').value = 'Viáticos';
        } catch (err) { showToast('ph-warning', 'Error al guardar', err.message, 'rojo'); }
      });
    }

    /* form: nuevo ganador */
    const formG = document.getElementById('formGanador');
    if (formG) {
      formG.addEventListener('submit', async function (e) {
        e.preventDefault();
        const f = formG;
        const premioId  = f.premioId.value;
        const nombre    = f.nombre.value.trim();
        const iniciales = f.iniciales.value.trim().toUpperCase();
        if (!premioId || !nombre || !iniciales) return;

        const premio = activosData.find(function (a) { return String(a._id) === premioId; }) || {};
        try {
          const doc = await apiAddGanador({
            tipo:      premio.tipo || 'second',
            nombre, iniciales,
            monto:     premio.monto || 0,
            categoria: premio.categoria || '',
            fecha:     f.fecha.value || '',
            status:    f.status.value || 'asignado'
          });
          const gnid = toIdString(doc._id);
          if (!ganadoresData.some(function(x){ return x._id === gnid; })) ganadoresData.push(Object.assign({}, doc, { _id: gnid }));
          renderGanadores(); updateStats();
          closeModal('modalGanador');
          f.reset();
          document.getElementById('gFecha').value = new Date().toISOString().slice(0,10);
        } catch (err) { showToast('ph-warning', 'Error al guardar', err.message, 'rojo'); }
      });
    }
  });
})();
