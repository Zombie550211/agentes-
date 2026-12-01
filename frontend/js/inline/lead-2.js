// lead-2.js — extraído del <script> en línea de lead.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function() {
  // Poblar días
  const diaEl = document.getElementById('f-nac-dia');
  for (let d = 1; d <= 31; d++) {
    const o = document.createElement('option');
    o.value = String(d).padStart(2, '0');
    o.textContent = String(d).padStart(2, '0');
    diaEl.appendChild(o);
  }
  // Poblar años (1940–2010)
  const anioEl = document.getElementById('f-nac-anio');
  for (let y = 2010; y >= 1940; y--) {
    const o = document.createElement('option');
    o.value = y;
    o.textContent = y;
    anioEl.appendChild(o);
  }
})();

function showToast(msg, isError) {
  const t = document.getElementById('toast');
  const m = document.getElementById('toast-msg');
  m.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  t.querySelector('i').className = isError ? 'fas fa-times-circle' : 'fas fa-check-circle';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.className = ''; }, 3500);
}

function getUser() {
  try { return JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}'); } catch { return {}; }
}

async function enviarLead() {
  const required = [
    { id: 'f-nombre',   label: 'Nombre' },
    { id: 'f-correo',   label: 'Correo Electrónico' },
    { id: 'f-phone1',   label: 'Teléfono 1' },
    { id: 'f-direccion',label: 'Dirección' },
    { id: 'f-servicio', label: 'Servicio' },
    { id: 'f-mercado',  label: 'Mercado' },
  ];

  const dia  = document.getElementById('f-nac-dia').value;
  const mes  = document.getElementById('f-nac-mes').value;
  const anio = document.getElementById('f-nac-anio').value;

  let valid = true;
  required.forEach(({ id }) => {
    const el = document.getElementById(id);
    if (!el.value.trim()) { el.classList.add('error'); valid = false; }
    else el.classList.remove('error');
  });

  if (!dia || !mes || !anio) {
    ['f-nac-dia','f-nac-mes','f-nac-anio'].forEach(id => {
      const el = document.getElementById(id);
      if (!el.value) el.classList.add('error');
      else el.classList.remove('error');
    });
    valid = false;
  }

  if (!valid) { showToast('Completa los campos obligatorios.', true); return; }

  const btn = document.getElementById('btn-enviar');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enviando...';

  const user = getUser();
  const payload = {
    nombre:          document.getElementById('f-nombre').value.trim(),
    correo:          document.getElementById('f-correo').value.trim(),
    phone1:          document.getElementById('f-phone1').value.trim(),
    phone2:          document.getElementById('f-phone2').value.trim(),
    direccion:       document.getElementById('f-direccion').value.trim(),
    fechaNacimiento: `${dia}/${mes}/${anio}`,
    servicio:        document.getElementById('f-servicio').value,
    mercado:         document.getElementById('f-mercado').value.trim(),
    nota:            document.getElementById('f-nota').value.trim(),
    agenteUsername:  user.username || '',
    agenteName:      user.name || user.username || '',
  };

  try {
    const res = await fetch('/api/pre-leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Error al enviar');

    showToast(`Lead enviado — ID: ${data.lead.leadId}`, false);
    document.getElementById('lead-form').reset();
    ['f-nac-dia','f-nac-mes','f-nac-anio'].forEach(id => document.getElementById(id).value = '');
    cargarMisLeads();
  } catch (err) {
    showToast(err.message || 'Error de conexión.', true);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> Enviar';
  }
}

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

let todosLeads = [];
let navAnio = new Date().getFullYear();
let navMesIdx = new Date().getMonth(); // 0-based
let modoTodos = false;

function badgeEstado(lead) {
  if (lead.resolucion === 'Venta Completada')
    return '<span class="badge badge-completada"><i class="fas fa-check"></i> Venta Completada</span>';
  if (lead.resolucion === 'Venta Pendiente')
    return '<span class="badge badge-venta-pend"><i class="fas fa-clock"></i> Venta Pendiente</span>';
  return '<span class="badge badge-pendiente"><i class="fas fa-hourglass-half"></i> En Procesamiento</span>';
}

function actualizarNavLabel() {
  const label = document.getElementById('date-nav-label');
  const btnTodos = document.getElementById('btn-todos-nav');
  if (modoTodos) {
    label.textContent = 'Todos los meses';
    btnTodos.classList.add('active');
  } else {
    label.textContent = `${MESES[navMesIdx]} ${navAnio}`;
    btnTodos.classList.remove('active');
  }
}

function renderLeads(lista) {
  const tbody = document.getElementById('response-tbody');
  const countEl = document.getElementById('date-nav-count');
  countEl.textContent = lista.length > 0 ? `${lista.length} lead${lista.length !== 1 ? 's' : ''}` : '';

  if (lista.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-dim);padding:32px;">Sin leads en este período.</td></tr>';
    return;
  }

  // Todo dato del lead se escapa: lo escriben agentes y quien procesa (XSS almacenado).
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  tbody.innerHTML = lista.map(l => `
    <tr>
      <td><strong>#${esc(l.leadId)}</strong></td>
      <td>${esc(l.nombre)}</td>
      <td>${esc(l.phone1)}${l.phone2 ? '<br><span style="color:var(--text-dim);font-size:0.8rem;">' + esc(l.phone2) + '</span>' : ''}</td>
      <td>${esc(l.direccion)}</td>
      <td>${esc(l.servicio)}</td>
      <td>${esc(l.fechaVenta || '—')}</td>
      <td>${esc(l.fechaInstalacion || '—')}</td>
      <td><div class="nota-cell" title="Toca para expandir" data-act="nota-exp">${esc(l.notaProcesamiento || '—')}</div></td>
      <td>${badgeEstado(l)}</td>
    </tr>
  `).join('');
}

function filtrarYRender() {
  actualizarNavLabel();
  if (modoTodos) {
    renderLeads(todosLeads);
    return;
  }
  const filtrados = todosLeads.filter(l => {
    const d = new Date(l.creadoEn);
    return d.getFullYear() === navAnio && d.getMonth() === navMesIdx;
  });
  renderLeads(filtrados);
}

function navMes(delta) {
  modoTodos = false;
  navMesIdx += delta;
  if (navMesIdx > 11) { navMesIdx = 0; navAnio++; }
  if (navMesIdx < 0)  { navMesIdx = 11; navAnio--; }
  filtrarYRender();
}

function verTodos() {
  modoTodos = true;
  filtrarYRender();
}

async function cargarMisLeads() {
  try {
    const res = await fetch('/api/pre-leads/mis-leads', { credentials: 'include' });
    const data = await res.json();
    if (!res.ok || !data.success) return;

    todosLeads = data.leads || [];
    document.getElementById('response-section').classList.add('visible');
    filtrarYRender();
  } catch {}
}

document.addEventListener('DOMContentLoaded', () => {
  cargarMisLeads();

  // Quitar error al escribir
  document.querySelectorAll('input, select, textarea').forEach(el => {
    el.addEventListener('input', () => el.classList.remove('error'));
    el.addEventListener('change', () => el.classList.remove('error'));
  });
});


// Delegación del on* migrado (CSP sin unsafe-inline).
document.addEventListener('click', function (e) {
  var el = e.target.closest ? e.target.closest('[data-act="nota-exp"]') : null;
  if (el) el.classList.toggle('expanded');
});
