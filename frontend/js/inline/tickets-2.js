// tickets-2.js — extraído del <script> en línea de tickets.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function () {
  'use strict';
  var gestiona = false, vista = 'mios', estado = 'abiertos', sel = null, opciones = null;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fecha(iso) {
    if (!iso) return '';
    var d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z');
    return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function pantalla(p) { return String(p || '').replace(/^\//, '').replace(/\.html$/, '') || '—'; }

  async function cargarLista() {
    var url = '/api/tickets?estado=' + encodeURIComponent(estado) + (vista === 'todos' ? '&todos=1' : '');
    var r = await fetch(url, { credentials: 'include' });
    if (!r.ok) { $('tk-lista').innerHTML = '<li class="tk-vacio">No se pudieron cargar los tickets. Recarga la página.</li>'; return; }
    var j = await r.json();
    if (vista === 'todos') {
      var c = j.conteo || {};
      var abiertos = (c.nuevo || 0) + (c.en_progreso || 0) + (c.esperando || 0);
      document.querySelectorAll('#tk-filtros .tk-chip').forEach(function (b) {
        var n = b.dataset.estado === 'abiertos' ? abiertos : (b.dataset.estado ? (c[b.dataset.estado] || 0) : null);
        b.innerHTML = b.textContent.replace(/\s*\d+$/, '') + (n != null ? ' <small>' + n + '</small>' : '');
      });
    }
    $('tk-lista').innerHTML = j.items.map(function (t) {
      return '<li><button type="button" class="tk-item" data-id="' + t.id + '"' + (t.id === sel ? ' aria-current="true"' : '') + '>' +
        '<span class="tk-item-t">#' + t.id + ' · ' + esc(t.titulo) + '</span>' +
        '<span class="tk-item-m"><span class="tk-et tk-e-' + esc(t.estado) + '">' + esc(t.estado_txt) + '</span>' +
        '<span class="tk-p-' + esc(t.prioridad) + '">' + esc(t.prioridad_txt) + '</span><span>' + esc(t.tipo_txt) + '</span>' +
        (vista === 'todos' ? '<span>' + esc(t.creado_por) + '</span>' : '') +
        '<span>' + fecha(t.updated_at) + '</span>' + (t.mensajes ? '<span>' + t.mensajes + ' resp.</span>' : '') + '</span></button></li>';
    }).join('') || '<li class="tk-vacio">' + (estado === 'abiertos' ? 'No hay tickets abiertos.' : 'No hay tickets en este estado.') + (vista === 'mios' ? ' Crea uno con «Nuevo ticket».' : '') + '</li>';
  }

  async function verTicket(id) {
    sel = id;
    document.querySelectorAll('.tk-item').forEach(function (b) { if (+b.dataset.id === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    var r = await fetch('/api/tickets/' + id, { credentials: 'include' });
    if (!r.ok) { $('tk-detalle').innerHTML = '<p class="tk-vacio">No se encontró el ticket #' + id + '.</p>'; return; }
    var j = await r.json(), t = j.ticket;
    var imgs = function (msgId) {
      var a = j.adjuntos.filter(function (x) { return (x.mensaje_id || null) === msgId; });
      return a.length ? '<div class="tk-imgs">' + a.map(function (x) { var u = '/api/tickets/adjuntos/' + x.id; return '<a href="' + u + '" target="_blank" rel="noopener" style="background-image:url(' + u + ')" aria-label="Abrir captura ' + esc(x.nombre) + '"></a>'; }).join('') + '</div>' : '';
    };
    var sel_ = function (nombre, lista, actual) {
      return '<select data-cambio="' + nombre + '" aria-label="' + nombre + '">' + Object.keys(lista).map(function (k) { return '<option value="' + k + '"' + (k === actual ? ' selected' : '') + '>' + esc(lista[k]) + '</option>'; }).join('') + '</select>';
    };
    var html = '<div class="tk-det-cab"><h2>#' + t.id + ' · ' + esc(t.titulo) + '</h2><div class="tk-datos">' +
      '<span><span class="tk-et tk-e-' + esc(t.estado) + '">' + esc(t.estado_txt) + '</span></span>' +
      '<span>' + esc(t.tipo_txt) + ' · prioridad <b class="tk-p-' + esc(t.prioridad) + '">' + esc(t.prioridad_txt) + '</b></span>' +
      '<span>De <b>' + esc(t.creado_por) + '</b>' + (t.team ? ' · ' + esc(t.team) : '') + '</span>' +
      '<span>Pantalla: ' + esc(pantalla(t.pagina)) + '</span><span>' + fecha(t.created_at) + '</span></div>' +
      (j.gestiona ? '<div class="tk-gestion"><label>Estado ' + sel_('estado', opciones.estados, t.estado) + '</label>' +
        '<label>Prioridad ' + sel_('prioridad', opciones.prioridades, t.prioridad) + '</label></div>' : '') + '</div>';
    html += '<div class="tk-hilo" id="tk-hilo"><div class="tk-msg"><span class="tk-msg-q">' + esc(t.creado_por) + ' · ' + fecha(t.created_at) + '</span>' + esc(t.descripcion) + imgs(null) + '</div>' +
      j.mensajes.map(function (m) {
        if (m.sistema) return '<div class="tk-msg sistema">' + esc(m.autor) + ': ' + esc(m.texto) + ' · ' + fecha(m.created_at) + '</div>';
        return '<div class="tk-msg' + (m.es_admin ? ' admin' : '') + '"><span class="tk-msg-q">' + esc(m.autor) + (m.es_admin ? ' · administración' : '') + ' · ' + fecha(m.created_at) + '</span>' + esc(m.texto) + imgs(m.id) + '</div>';
      }).join('') + '</div>';
    var cerrado = t.estado === 'cerrado' && !j.gestiona;
    html += cerrado ? '<p class="tk-vacio">Este ticket está cerrado. Si sigue pasando, crea uno nuevo.</p>' :
      '<form class="tk-resp" id="tk-resp"><label for="tk-texto" class="tk-mini-adj">Responder</label>' +
      '<textarea id="tk-texto" maxlength="5000" required placeholder="Escribe tu respuesta"></textarea>' +
      '<div class="tk-resp-pie"><span><label class="tk-b sec tk-adj-btn"><i class="ph ph-camera" aria-hidden="true"></i> Adjuntar captura<input type="file" id="tk-adj" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden></label> <span class="tk-mini-adj" id="tk-adj-n"></span> <span class="tk-mini-adj" id="tk-err" role="alert"></span></span>' +
      '<button type="submit" class="tk-b">Enviar respuesta</button></div></form>';
    $('tk-detalle').innerHTML = html;
    var hilo = $('tk-hilo'); hilo.scrollTop = hilo.scrollHeight;
    if (history.replaceState) history.replaceState(null, '', '/tickets.html?id=' + id);
  }

  document.addEventListener('click', function (e) {
    var it = e.target.closest('.tk-item'); if (it) return verTicket(+it.dataset.id);
    var tab = e.target.closest('.tk-tab');
    if (tab) { vista = tab.dataset.vista; document.querySelectorAll('.tk-tab').forEach(function (b) { b.setAttribute('aria-selected', String(b === tab)); }); return cargarLista(); }
    var ch = e.target.closest('#tk-filtros .tk-chip');
    if (ch) { estado = ch.dataset.estado; document.querySelectorAll('#tk-filtros .tk-chip').forEach(function (b) { b.setAttribute('aria-pressed', String(b === ch)); }); return cargarLista(); }
    if (e.target.closest('#tk-nuevo') && window.CRMTickets) window.CRMTickets.abrir();
  });
  document.addEventListener('change', async function (e) {
    if (e.target.id === 'tk-adj') { var n = e.target.files.length; $('tk-adj-n').textContent = n ? n + (n === 1 ? ' captura' : ' capturas') : ''; return; }
    var s = e.target.closest('[data-cambio]'); if (!s || !sel) return;
    var body = {}; body[s.dataset.cambio] = s.value;
    var r = await fetch('/api/tickets/' + sel, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) { await verTicket(sel); cargarLista(); }
  });
  document.addEventListener('submit', async function (e) {
    if (e.target.id !== 'tk-resp') return;
    e.preventDefault();
    var txt = $('tk-texto').value.trim(), err = $('tk-err'), btn = e.target.querySelector('button[type=submit]');
    if (!txt) { err.textContent = 'Escribe la respuesta.'; return; }
    var fd = new FormData(); fd.append('texto', txt);
    Array.prototype.forEach.call($('tk-adj').files || [], function (f) { fd.append('capturas', f, f.name); });
    btn.disabled = true; btn.textContent = 'Enviando…';
    var r = await fetch('/api/tickets/' + sel + '/mensajes', { method: 'POST', body: fd, credentials: 'include' });
    if (r.ok) { await verTicket(sel); cargarLista(); }
    else { var j = await r.json().catch(function () { return {}; }); err.textContent = typeof j.detail === 'string' ? j.detail : 'No se envió. Vuelve a intentarlo.'; btn.disabled = false; btn.textContent = 'Enviar respuesta'; }
  });

  window.CRMTicketsPagina = { recargar: function () { cargarLista(); if (sel) verTicket(sel); } };

  document.addEventListener('DOMContentLoaded', async function () {
    var r = await fetch('/api/tickets/opciones', { credentials: 'include' });
    opciones = r.ok ? await r.json() : { estados: {}, prioridades: {} };
    gestiona = !!opciones.gestiona;
    if (gestiona) { vista = 'todos'; $('tk-tabs').hidden = false; $('tk-sub').textContent = 'Bandeja de tickets de todo el CRM: responde y cambia su estado. Llegan al momento.'; }
    if (!opciones.puede_crear) $('tk-nuevo').hidden = true;
    await cargarLista();
    var id = +new URLSearchParams(location.search).get('id');
    if (id) verTicket(id);
  });
})();
