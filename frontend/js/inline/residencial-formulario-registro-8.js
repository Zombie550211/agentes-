// residencial-formulario-registro-8.js — extraído del <script> en línea de ventas/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Mapeo de Servicios a Tipo y Sistema
// Eventos de los elementos generados: js/core/acciones.js (sin on*= en el HTML, para la CSP).
var _acc=CRMAcciones.attr, _accEL=CRMAcciones.EL, _accEV=CRMAcciones.EV, _accCHK=CRMAcciones.CHECKED;

  // Mapeo de Servicios a Sistema Automático



  // Elementos del DOM
  const selServicio = document.getElementById('servicios');
  const selRiesgo = document.getElementById('riesgo');
  const selTipoServicio = document.getElementById('tipo-servicio');
  const selSistema = document.getElementById('sistema');
  const gaugeRing = document.querySelector('.gauge-ring');
  const gaugeLabel = document.querySelector('.gauge-label');
  const scoreNum = document.getElementById('score-num');

  // Puntaje más alto del catálogo (para escalar la rueda). 1.5 de respaldo
  // si productos aún no cargó.
  function maxScore() {
    var items = (window.Productos && window.Productos.list()) || [];
    var max = 0;
    items.forEach(function(p) {
      ['score_base', 'score_low', 'score_medium', 'score_high', 'score_na'].forEach(function(k) {
        var v = parseFloat(p[k]);
        if (!isNaN(v) && v > max) max = v;
      });
    });
    return max || 1.5;
  }

  // Calcular score
  async function calcScore() {
    const svc = selServicio.value;
    const riesgo = selRiesgo.value;
    const tipoServicio = selTipoServicio.value;
    // Los servicios de puntaje fijo (score_base, p. ej. todos los ATT) no dependen
    // del riesgo: se calculan en cuanto se elige el servicio. El riesgo está más
    // abajo en el formulario, y esperar por él dejaba el puntaje en "--".
    const meta = window.Productos && window.Productos.metaFor(svc);
    const puntajeFijo = !!meta && meta.score_base != null;
    if (!svc || (!riesgo && !puntajeFijo)) {
      gaugeLabel.textContent = '--'; scoreNum.textContent = '--';
      gaugeRing.style.background = 'conic-gradient(rgb(0 112 152 / .12) 100%)'; return;
    }
    const score = window.Productos ? await window.Productos.scoreFor(svc, riesgo, tipoServicio) : 0;
    gaugeLabel.textContent = score; scoreNum.textContent = score;
    // El tope sale del catálogo, no de un 1.5 fijo: los servicios business
    // (Starlink 4/10/20 TB) llegan a 3.5 y dejaban la rueda clavada al 100%.
    const normalized = Math.round((score / maxScore()) * 100);
    gaugeRing.style.background = `conic-gradient(var(--color-accent-2-500) ${Math.min(normalized, 100)}%, rgb(0 112 152 / .12) 0%)`;
  }

  // Llenar tipo de servicio y sistema automáticamente
  function updateServiceType() {
    const meta = window.Productos && window.Productos.metaFor(selServicio.value);
    if (!meta) return;
    if (meta.tipo) selTipoServicio.value = meta.tipo;
    if (meta.sistema) selSistema.value = meta.sistema;
  }

  // Event listeners para scoring, tipo de servicio y sistema
  selServicio.addEventListener('change', function() {
    updateServiceType();
    calcScore();
  });
  selRiesgo.addEventListener('change', calcScore);
  selTipoServicio.addEventListener('change', calcScore);

  // Toggle chips
  function toggleChip(el) {
    document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    el.classList.add('active');
  }

  // Select radio buttons
  function selectRadio(val) {
    document.querySelectorAll('.radio-btn').forEach(b => b.classList.remove('checked'));
    const el = document.getElementById('rb-' + val);
    if (el) el.classList.add('checked');
  }

  // ── Motivos y Status desde el backend (catálogos) ──────────────
  function _renderMotivos() {
    const box = document.getElementById('chips-motivo');
    if (!box || !window.Catalogos) return;
    const items = window.Catalogos.items('motivo');
    if (!items.length) return;
    box.innerHTML = items.map(function(it, i) {
      const cls = 'chip' + (i === 0 ? ' active' : '');
      return '<div class="' + cls + '" data-value="' + it.valor + '" ' + _acc('click','toggleChip',[_accEL]) + '>' + (it.label || it.valor) + '</div>';
    }).join('');
  }
  function _renderStatus() {
    const box = document.getElementById('radios-status');
    if (!box || !window.Catalogos) return;
    const items = window.Catalogos.items('status');
    if (!items.length) return;
    box.innerHTML = items.map(function(it, i) {
      const v = it.valor, low = v.toLowerCase();
      const cls = 'radio-btn' + (i === 0 ? ' checked' : '');
      return '<label class="' + cls + '" id="rb-' + low + '" ' + _acc('click','selectRadio',[low]) + '><input type="radio" name="status" value="' + v + '"' + (i === 0 ? ' required' : '') + '><span class="radio-dot"></span>' + (it.label || v) + '</label>';
    }).join('');
  }

  // ── Imagen del Lead ──────────────────────────────────────────
  let _imgFile = null;

  function handleImgSelect(e) {
    const file = e.target.files[0];
    if (file) _setImgPreview(file);
  }

  function handleImgDrop(e) {
    e.preventDefault();
    const zone = document.getElementById('img-upload-zone');
    if (zone) { zone.style.borderColor = ''; zone.classList.remove('fr-arrastre'); }
    const file = e.dataTransfer.files[0];
    if (file && (file.type.startsWith('image/') || file.type === 'application/pdf')) _setImgPreview(file);
  }

  function _setImgPreview(file) {
    _imgFile = file;
    const reader = new FileReader();
    reader.onload = function(ev) {
      const preview = document.getElementById('img-preview');
      preview.src = ev.target.result;
      preview.style.display = 'block';
      document.getElementById('img-placeholder').style.display = 'none';
      document.getElementById('img-expand-hint').style.display = 'block';
      document.getElementById('img-remove-btn').style.display = 'block';
    };
    reader.readAsDataURL(file);
  }

  function removeImg() {
    _imgFile = null;
    document.getElementById('img-file-input').value = '';
    document.getElementById('img-preview').src = '';
    document.getElementById('img-preview').style.display = 'none';
    document.getElementById('img-placeholder').style.display = 'flex';
    document.getElementById('img-expand-hint').style.display = 'none';
    document.getElementById('img-remove-btn').style.display = 'none';
    document.getElementById('imagen-url-hidden').value = '';
  }

  function openImgLightbox() {
    const src = document.getElementById('img-preview').src;
    if (!src) return;
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(20,33,42,0.85);z-index:99999;display:flex;align-items:center;justify-content:center;cursor:zoom-out;padding:20px;';
    const big = document.createElement('img');
    big.src = src;
    big.alt = 'Imagen del lead';
    big.style.cssText = 'max-width:100%;max-height:100%;box-shadow:0 8px 40px rgba(0,0,0,0.5);';
    overlay.appendChild(big);
    overlay.onclick = function() { document.body.removeChild(overlay); };
    document.body.appendChild(overlay);
  }

  async function _uploadImgIfNeeded() {
    if (!_imgFile) return '';
    const formData = new FormData();
    formData.append('file', _imgFile);
    const res = await fetch('/api/files/upload', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Error subiendo imagen (${res.status})`);
    }
    const json = await res.json();
    const url = (json.data && json.data.url) || json.file_path || json.url || '';
    if (!url) throw new Error('El servidor no devolvió una URL para la imagen. Inténtalo de nuevo.');
    return url;
  }
  // ─────────────────────────────────────────────────────────────

  // Toast notification system
  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    const bg = type === 'error' ? 'rgba(220, 38, 38, 0.92)' : type === 'ok' ? 'rgba(22, 163, 74, 0.92)' : 'rgba(0, 112, 152, 0.92)';
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      padding: 12px 20px;
      border-radius: 0;
      font-family: var(--font-body);
      font-weight: 600;
      font-size: 0.85rem;
      z-index: 9999;
      animation: slideIn 0.3s ease;
      background: ${bg};
      color: white;
      box-shadow: 0 8px 28px rgba(0,112,152,0.25);
      border: 1px solid rgba(255,255,255,0.15);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    `;
    toast.textContent = message;
    document.body.appendChild(toast);
    
    setTimeout(() => {
      toast.style.animation = 'slideOut 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // ── helpers de validación visual ──────────────────────────────
  function _vErr(el) {
    if (!el) return;
    el.style.borderColor = '#ef4444';
    el.style.boxShadow  = '0 0 0 3px rgba(239,68,68,0.18)';
  }
  function _vOk(el) {
    if (!el) return;
    el.style.borderColor = '';
    el.style.boxShadow  = '';
  }
  function _isVis(el) {
    if (!el) return false;
    if (el.disabled) return false;
    if (el.type === 'hidden' || el.type === 'file') return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (el.offsetParent === null) return false;
    return true;
  }
  // Limpiar error al interactuar con el campo
  document.querySelectorAll('input[type="text"], input[type="date"], select').forEach(function(el) {
    el.addEventListener('input',  function(){ _vOk(this); });
    el.addEventListener('change', function(){ _vOk(this); });
  });
  // Caso a solventar: la casilla "sin caso" desactiva el cuadro.
  (function(){
    const ta = document.getElementById('caso-solventar');
    const sin = document.getElementById('sin-caso');
    const cnt = document.getElementById('caso-count');
    if (!ta || !sin) return;
    function sync(){
      ta.disabled = sin.checked;
      ta.style.opacity = sin.checked ? '0.5' : '';
      if (sin.checked) _vOk(ta);
    }
    ta.addEventListener('input', function(){ _vOk(ta); if (cnt) cnt.textContent = ta.value.length + ' / 2000'; });
    sin.addEventListener('change', sync);
    sync();
  })();
  document.getElementById('img-upload-zone').addEventListener('click', function(){
    _vOk(this);
    const hint = document.getElementById('img-required-hint');
    if (hint) hint.style.display = 'none';
  });
  document.querySelectorAll('.chip').forEach(function(c) {
    c.addEventListener('click', function(){
      const wrap = document.querySelector('.chips-wrap');
      if (wrap) { wrap.style.outline = ''; wrap.style.outlineOffset = ''; }
    });
  });
  document.querySelectorAll('.radio-btn').forEach(function(b) {
    b.addEventListener('click', function(){
      const rg = document.querySelector('.radio-group');
      if (rg) { rg.style.outline = ''; rg.style.outlineOffset = ''; }
    });
  });

  // Save button handler
  document.getElementById('save-btn').addEventListener('click', async function() {
    const btn = this;

    // ── 1. Limpiar todos los errores previos ──
    document.querySelectorAll('input[type="text"], input[type="date"], select').forEach(_vOk);
    _vOk(document.getElementById('img-upload-zone'));
    const _chips = document.querySelector('.chips-wrap');
    if (_chips) { _chips.style.outline = ''; _chips.style.outlineOffset = ''; }
    const _rg = document.querySelector('.radio-group');
    if (_rg) { _rg.style.outline = ''; _rg.style.outlineOffset = ''; }

    let hasErrors = false;

    // ── 2. Inputs y selects visibles ──
    Array.from(document.querySelectorAll('input[type="text"], input[type="date"], select'))
      .filter(_isVis)
      .forEach(function(el) {
        if ((el.value || '').trim() === '') { _vErr(el); hasErrors = true; }
      });

    // ── 2b. Caso a solventar (obligatorio salvo "Sin caso pendiente") ──
    const _casoTa = document.getElementById('caso-solventar');
    const _sinCaso = document.getElementById('sin-caso');
    _vOk(_casoTa);
    if (_casoTa && !(_sinCaso && _sinCaso.checked) && !_casoTa.value.trim()) {
      _vErr(_casoTa); hasErrors = true;
    }

    // ── 3. Motivo de llamada (chips) ──
    const motivo = Array.from(document.querySelectorAll('.chip.active'))
      .map(function(c){ return c.dataset.value || c.textContent.trim(); })
      .join(', ').trim();
    if (!motivo) {
      if (_chips) {
        _chips.style.outline = '2px solid #ef4444';
        _chips.style.outlineOffset = '3px';
        _chips.style.borderRadius = '5px';
      }
      hasErrors = true;
    }

    // ── 4. Status (radio buttons) ──
    if (!document.querySelector('.radio-btn.checked')) {
      if (_rg) {
        _rg.style.outline = '2px solid #ef4444';
        _rg.style.outlineOffset = '3px';
        _rg.style.borderRadius = '5px';
      }
      hasErrors = true;
    }

    // ── 5. Imagen (obligatoria) ──
    const hasImg = !!_imgFile || !!(document.getElementById('imagen-url-hidden').value || '').trim();
    if (!hasImg) {
      const zone = document.getElementById('img-upload-zone');
      if (zone) {
        zone.style.borderColor = '#ef4444';
        zone.style.boxShadow = '0 0 0 3px rgba(239,68,68,0.18)';
        // Mostrar hint debajo de la zona
        let hint = document.getElementById('img-required-hint');
        if (!hint) {
          hint = document.createElement('div');
          hint.id = 'img-required-hint';
          hint.style.cssText = 'font-size:0.68rem;color:#ef4444;font-weight:700;margin-top:4px;';
          hint.textContent = '⚠ Debes subir una imagen';
          zone.parentNode.insertBefore(hint, zone.nextSibling);
        }
        hint.style.display = 'block';
      }
      hasErrors = true;
    }

    if (hasErrors) {
      showToast('❌ Completa todos los campos y sube una imagen', 'error');
      // Scroll al primer campo inválido
      const firstErr = document.querySelector(
        'input[style*="ef4444"], select[style*="ef4444"], textarea[style*="ef4444"], ' +
        '#img-upload-zone[style*="ef4444"], ' +
        '.chips-wrap[style*="ef4444"], .radio-group[style*="ef4444"]'
      );
      if (firstErr) firstErr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // ── Sanitizar y construir objeto de datos ──
    const _cleanPhone = (v) => {
      const d = String(v||'').replace(/\D/g,'');
      return /^0+$/.test(d) ? '' : d;  // rechaza "0", "000000000000", etc.
    };
    const _tp = _cleanPhone(document.getElementById('telefono-principal').value);
    const _t2 = _cleanPhone(document.getElementById('telefono_2').value);
    if (!_tp) {
      _vErr(document.getElementById('telefono-principal'));
      showToast('❌ El teléfono principal no es válido', 'error');
      document.getElementById('telefono-principal').scrollIntoView({ behavior:'smooth', block:'center' });
      return;
    }

    const data = {
      nombre_cliente:    document.getElementById('nombre-cliente').value.trim(),
      telefono_principal:_tp,
      telefono_2:        _t2,
      direccion:         document.getElementById('direccion').value.trim(),
      zip_code:          document.getElementById('zip-code').value.trim(),
      servicios:         document.getElementById('servicios').value.trim(),
      tipo_servicio:     document.getElementById('tipo-servicio').value.trim(),
      numero_cuenta:     document.getElementById('numero-cuenta').value.trim(),
      mercado:           document.getElementById('mercado').value.trim(),
      motivo_llamada:    motivo,
      status:            (document.querySelector('.radio-btn.checked input') || {}).value || 'PENDING',
      autopago:          document.getElementById('autopago').value.trim(),
      sistema:           document.getElementById('sistema').value.trim(),
      riesgo:            document.getElementById('riesgo').value.trim(),
      imagen_url:        document.getElementById('imagen-url-hidden').value || '',
      puntaje:           document.getElementById('score-num').textContent.trim(),
      dia_venta:         document.getElementById('dia-venta').value,
      dia_instalacion:   document.getElementById('dia-instalacion').value,
      supervisor:        (function(){ var sel=document.getElementById('supervisor'); var selVal=(sel&&sel.value)||''; if(selVal) return selVal; try{ var u=JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}'); return u.supervisor||u.supervisorKey||''; }catch(e){ return ''; } })(),
      agente:            (function(){ try{ var u=JSON.parse(localStorage.getItem('user')||sessionStorage.getItem('user')||'{}'); return document.getElementById('agentAssign').value.trim()||u.username||''; }catch(e){ return document.getElementById('agentAssign').value.trim()||''; } })(),
      creadoEn:          new Date().toISOString(),
      caso_solventar:    (document.getElementById('sin-caso').checked ? '' : document.getElementById('caso-solventar').value.trim()),
      sin_caso:          document.getElementById('sin-caso').checked
    };

    // ── Deshabilitar botón ──
    btn.disabled = true;
    const originalText = btn.innerHTML;
    btn.textContent = 'Guardando…';

    try {
      // Subir imagen
      if (_imgFile) {
        btn.textContent = 'Subiendo imagen…';
        const imgUrl = await _uploadImgIfNeeded();
        data.imagen_url = imgUrl;
        document.getElementById('imagen-url-hidden').value = imgUrl;
      }

      // Enviar POST a /api/leads
      const token = (localStorage.getItem('token') || '').trim();
      const response = await fetch('/api/leads', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': 'Bearer ' + token } : {})
        },
        body: JSON.stringify(data)
      });

      if (!response.ok) {
        const errorData = await response.json().catch(function(){ return {}; });
        // FastAPI devuelve el mensaje en "detail" (no "message"); "message"
        // se deja como respaldo por si algún endpoint viejo usa esa clave.
        throw new Error(errorData.detail || errorData.message || 'Error ' + response.status + ': ' + response.statusText);
      }

      const result = await response.json();

      // Éxito — limpiar formulario
      showToast('✅ Lead guardado exitosamente', 'ok');
      // Celebración navideña (js/componentes/guirnalda-navidad.js; solo en temporada).
      if (window.celebrarVenta) window.celebrarVenta();
      document.querySelectorAll('input[type="text"], input[type="date"], select, textarea').forEach(function(el){ el.value = ''; });
      document.querySelectorAll('.chip').forEach(function(c){ c.classList.remove('active'); });
      const firstChip = document.querySelectorAll('.chip')[0];
      if (firstChip) firstChip.classList.add('active');
      document.querySelectorAll('.radio-btn').forEach(function(b){ b.classList.remove('checked'); });
      const rbPending = document.getElementById('rb-pending');
      if (rbPending) rbPending.classList.add('checked');
      document.getElementById('score-num').textContent = '--';
      gaugeLabel.textContent = '--';
      gaugeRing.style.background = 'conic-gradient(rgb(0 112 152 / .12) 100%)';
      removeImg();
      const _cta = document.getElementById('caso-solventar'), _csc = document.getElementById('sin-caso');
      if (_cta) { _cta.value = ''; _cta.disabled = false; _cta.style.opacity = ''; }
      if (_csc) _csc.checked = false;
      const _ccn = document.getElementById('caso-count'); if (_ccn) _ccn.textContent = '0 / 2000';
      const imgHint = document.getElementById('img-required-hint');
      if (imgHint) imgHint.style.display = 'none';

    } catch (error) {
      console.error('❌ Error guardando lead:', error);
      showToast('❌ Error: ' + error.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  });

  // Team Líneas cleanup
  (function(){
    const cleanup = () => {
      try {
        if (!document.body.classList.contains('team-lineas')) return;
        // Limpiar si es necesario
      } catch (e) { console.warn('[Team Lineas] cleanup error:', e); }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', cleanup);
    } else {
      cleanup();
    }
    setTimeout(cleanup, 300);
  })();

CRMAcciones.registrar(['toggleChip','selectRadio']);
