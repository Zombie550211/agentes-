// residencial-empleado-mes-2.js — extraído del <script> en línea de residencial/empleado-mes.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* ═══════════════════════════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════════════════════════ */
const $ = id => document.getElementById(id);

// Loader
const Loader = {
  show(msg = 'Cargando…') {
    const el = $('loaderMsg'); if (el) el.textContent = msg;
    $('loaderOverlay').classList.add('open');
  },
  hide() { $('loaderOverlay').classList.remove('open'); }
};

// Toast
function showToast(msg, type = 'info', duration = 3500) {
  const icons = { success: 'ph-check-circle', error: 'ph-x-circle', warning: 'ph-warning', info: 'ph-info' };
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const i = document.createElement('i'); i.className = `ph ${icons[type] || icons.info}`; i.setAttribute('aria-hidden', 'true');
  const sp = document.createElement('span'); sp.textContent = msg;   // el mensaje puede venir del servidor
  t.append(i, sp);
  $('toastWrap').prepend(t);
  setTimeout(() => { t.classList.add('sale'); setTimeout(() => t.remove(), 320); }, duration);
}

// Confirm dialog
let _confirmResolve = null;
function showConfirm(title, msg) {
  return new Promise(resolve => {
    _confirmResolve = resolve;
    $('confirmTitle').textContent = title;
    $('confirmMsg').textContent = msg;
    $('confirmOverlay').classList.add('open');
  });
}

$('confirmOkBtn').addEventListener('click', () => {
  $('confirmOverlay').classList.remove('open');
  _confirmResolve && _confirmResolve(true);
});
$('confirmCancelBtn').addEventListener('click', () => {
  $('confirmOverlay').classList.remove('open');
  _confirmResolve && _confirmResolve(false);
});

// Close confirm on outside click
$('confirmOverlay').addEventListener('click', e => {
  if (e.target === $('confirmOverlay')) {
    $('confirmOverlay').classList.remove('open');
    _confirmResolve && _confirmResolve(false);
  }
});

/* ═══════════════════════════════════════════════════════════════
   STATE
═══════════════════════════════════════════════════════════════ */
const state = { currentEmployee: null, selectedFile: null, isEditMode: false };

/* ═══════════════════════════════════════════════════════════════
   PERMISSIONS
═══════════════════════════════════════════════════════════════ */
async function checkPermissions() {
  const TIMEOUT_MS = 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch('/api/auth/verify-server', { credentials: 'include', signal: controller.signal });
    clearTimeout(timer);

    let user = null;
    if (res.ok) {
      const data = await res.json();
      if (!data.authenticated) {
        window.location.replace('/login.html');
        return;
      }
      user = data?.user || data;
    } else {
      window.location.replace('/login.html');
      return;
    }

    if (user) {
      window.currentUser = user;
      const role = String(user.role || user.rol || '').toLowerCase().trim();
      const canEdit = ['admin', 'administrador', 'backoffice'].includes(role);
      if (canEdit) enableEditing(); else disableEditing();
    } else {
      disableEditing();
    }
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') {
      showToast('No se pudo verificar permisos (timeout)', 'warning');
    }
    disableEditing();
  }
}

function enableEditing()  { document.body.classList.remove('view-only-mode'); }
function disableEditing() { document.body.classList.add('view-only-mode'); }

/* ═══════════════════════════════════════════════════════════════
   RENDER HELPERS
═══════════════════════════════════════════════════════════════ */
function normalizeUrl(raw) {
  const s = String(raw || '').trim().replace(/\\+/g, '/');
  if (!s) return '';
  if (/^data:/i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) {
    if (/cloudinary\.com/i.test(s)) return `/api/media/proxy?url=${encodeURIComponent(s)}`;
    return s;
  }
  const path = s.startsWith('/') ? s : '/' + s;
  return path.split('/').map((seg, i) => i === 0 ? seg : encodeURIComponent(seg)).join('/');
}

function renderCard(emp, data) {
  const frame = $(`photoFrame-${emp}`);
  const hasEdit = !document.body.classList.contains('view-only-mode');

  if (data) {
    $(`name-${emp}`).textContent = data.name || '—';
    $(`desc-${emp}`).textContent = data.description || 'Sin información';

    let src = normalizeUrl(data.imageUrl || data.imageData || data.url || '');
    if (src && /^\/uploads\//i.test(src)) {
      const bust = encodeURIComponent(String(data.updatedAt || data.date || Date.now()));
      src += (src.includes('?') ? '&' : '?') + 'v=' + bust;
    }

    frame.innerHTML = '';
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = data.name || 'Foto empleado';
      img.loading = 'eager';
      img.onerror = () => {
        img.remove();
        frame.innerHTML = placeholderHTML(hasEdit, emp, true);
      };
      frame.appendChild(img);
    } else {
      frame.innerHTML = placeholderHTML(hasEdit, emp, true);
    }
  } else {
    $(`name-${emp}`).textContent = '—';
    $(`desc-${emp}`).textContent = 'Sin información';
    frame.innerHTML = placeholderHTML(hasEdit, emp, false);
  }


  // Wire up placeholder click
  const ph = frame.querySelector('.photo-placeholder');
  if (ph && hasEdit) {
    ph.addEventListener('click', () => openModal(emp));
  }
}

function placeholderHTML(hasEdit, emp, withRetry) {
  const cls = hasEdit ? 'photo-placeholder editable' : 'photo-placeholder';
  const icon = withRetry ? 'ph-user' : 'ph-plus';
  const label = hasEdit ? (withRetry ? 'Sin imagen — clic para cambiar' : 'Clic para agregar foto') : 'Sin fotografía';
  return `<div class="${cls}"><i class="ph ${icon}" aria-hidden="true"></i><span>${label}</span></div>`;
}

/* ═══════════════════════════════════════════════════════════════
   LOAD DATA
═══════════════════════════════════════════════════════════════ */
async function loadEmployees() {
  Loader.show('Cargando empleados…');
  try {
    const res = await fetch('/api/employees-of-month', { credentials: 'include' });
    if (!res.ok) throw new Error('Error al obtener datos');
    const json = await res.json();

    let list = [];
    if (Array.isArray(json))               list = json;
    else if (Array.isArray(json?.data))    list = json.data;
    else if (json?.data)                   list = Object.values(json.data);
    else if (json?.employees)              list = Object.values(json.employees);

    const first  = list.find(e => e.employee === 'first');
    const second = list.find(e => e.employee === 'second');

    renderCard('first',  first  || null);
    renderCard('second', second || null);
  } catch (err) {
    console.error('[EOM] loadEmployees:', err);
    renderCard('first',  null);
    renderCard('second', null);
  } finally {
    Loader.hide();
  }
}

/* ═══════════════════════════════════════════════════════════════
   MODAL
═══════════════════════════════════════════════════════════════ */
function openModal(emp) {
  if (document.body.classList.contains('view-only-mode')) return;
  state.currentEmployee = emp;
  state.selectedFile = null;
  $('modalTitle').textContent = `${emp === 'first' ? 'Primer' : 'Segundo'} lugar · editar`;
  // Reset
  $('uploadZone').style.display = 'flex';
  $('previewWrap').style.display = 'none';
  $('previewImg').src = '';
  $('inputName').value = '';
  $('inputDesc').value = '';
  $('modalSaveBtn').disabled = true;
  $('uploadModal').classList.add('open');
  $('inputName').focus();
}

function closeModal() {
  $('uploadModal').classList.remove('open');
  state.currentEmployee = null;
  state.selectedFile = null;
}

$('modalCloseBtn').addEventListener('click', closeModal);
$('modalCancelBtn').addEventListener('click', closeModal);

$('uploadModal').addEventListener('click', e => {
  if (e.target === $('uploadModal')) closeModal();
});

// File select
function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) { showToast('Solo se aceptan imágenes', 'warning'); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('El archivo supera 5 MB', 'warning'); return; }
  state.selectedFile = file;
  const reader = new FileReader();
  reader.onload = e => {
    $('previewImg').src = e.target.result;
    $('previewWrap').style.display = 'block';
    $('uploadZone').style.display = 'none';
  };
  reader.readAsDataURL(file);
  validateForm();
}

$('uploadZone').addEventListener('click', () => $('fileInput').click());
$('uploadZone').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') $('fileInput').click(); });
$('uploadZone').addEventListener('dragover', e => { e.preventDefault(); $('uploadZone').classList.add('encima'); });
$('uploadZone').addEventListener('dragleave', () => { $('uploadZone').classList.remove('encima'); });
$('uploadZone').addEventListener('drop', e => { e.preventDefault(); $('uploadZone').classList.remove('encima'); handleFile(e.dataTransfer.files[0]); });
$('fileInput').addEventListener('change', e => handleFile(e.target.files[0]));

function validateForm() {
  const hasFile = !!state.selectedFile;
  const hasName = $('inputName').value.trim().length > 0;
  $('modalSaveBtn').disabled = !(hasFile && hasName);
}

$('inputName').addEventListener('input', validateForm);

/* ═══════════════════════════════════════════════════════════════
   SAVE
═══════════════════════════════════════════════════════════════ */
$('modalSaveBtn').addEventListener('click', async () => {
  const name = $('inputName').value.trim();
  const description = $('inputDesc').value.trim();
  const file = state.selectedFile;
  const emp  = state.currentEmployee;

  if (!name || !file) { showToast('Completa el nombre y la imagen', 'warning'); return; }

  $('modalSaveBtn').disabled = true;
  closeModal();
  Loader.show('Subiendo imagen…');

  try {
    // 1. Upload image
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', 'employees-of-month');

    const upRes = await fetch('/api/files/upload', { method: 'POST', body: formData, credentials: 'include' });
    if (!upRes.ok) {
      let msg = 'Error al subir imagen';
      try { const e = await upRes.json(); msg = e.detail || e.message || msg; } catch (_) {}
      throw new Error(msg);
    }

    const upJson = await upRes.json();
    const imageUrl = upJson?.data?.url || upJson?.url || upJson?.imageUrl;
    if (!imageUrl) throw new Error('No se recibió URL de la imagen');

    Loader.show('Guardando datos…');

    // 2. Save employee data
    const _now = new Date();
    const _meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const _period = _meses[_now.getMonth()] + ' ' + _now.getFullYear();
    const payload = { employee: emp, name, description, imageUrl, imageData: imageUrl, date: _period };
    const saveRes = await fetch('/api/employees-of-month', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), credentials: 'include' });

    if (!saveRes.ok) {
      let msg = 'Error al guardar';
      try { const e = await saveRes.json(); msg = e.detail || e.message || msg; } catch (_) {}
      throw new Error(msg);
    }

    showToast('Empleado guardado correctamente', 'success');
    await loadEmployees();

  } catch (err) {
    console.error('[EOM] save error:', err);
    showToast(`Error: ${err.message}`, 'error');
  } finally {
    Loader.hide();
  }
});

/* ═══════════════════════════════════════════════════════════════
   DELETE
═══════════════════════════════════════════════════════════════ */
async function deleteEmployee(emp) {
  const ok = await showConfirm(
    '¿Eliminar empleado?',
    `Se quitará al empleado de ${emp === 'first' ? 'primer' : 'segundo'} lugar. Esta acción no se puede deshacer.`
  );
  if (!ok) return;

  Loader.show('Eliminando…');
  try {
    const res = await fetch(`/api/employees-of-month/${emp}`, { method: 'DELETE', credentials: 'include' });
    if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.detail || e.message || 'Error al eliminar'); }
    showToast('Empleado eliminado', 'success');
    renderCard(emp, null);
  } catch (err) {
    console.error('[EOM] delete error:', err);
    showToast(`Error: ${err.message}`, 'error');
  } finally {
    Loader.hide();
  }
}

/* ═══════════════════════════════════════════════════════════════
   WIRE UP EDIT / DELETE BUTTONS
═══════════════════════════════════════════════════════════════ */
['first', 'second'].forEach(emp => {
  $(`editBtn-${emp}`).addEventListener('click', () => openModal(emp));
  $(`deleteBtn-${emp}`).addEventListener('click', () => deleteEmployee(emp));
});

/* ═══════════════════════════════════════════════════════════════
   KEYBOARD: ESC closes overlays
═══════════════════════════════════════════════════════════════ */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('uploadModal').classList.contains('open'))   closeModal();
  if ($('confirmOverlay').classList.contains('open')) { $('confirmOverlay').classList.remove('open'); _confirmResolve && _confirmResolve(false); }
});

/* ═══════════════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
  await checkPermissions();
  await loadEmployees();
});
