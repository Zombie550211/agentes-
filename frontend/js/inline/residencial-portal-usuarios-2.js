// residencial-portal-usuarios-2.js — extraído del <script> en línea de residencial/portal-usuarios.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* Usuarios del portal de facturación (API: /api/portal/usuarios, solo administración). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var editando = null;   // null = nuevo; si no, el usuario al que se cambia la contraseña

  function esAdmin(role) {
    var r = String(role || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    return r === 'admin' || r === 'administrador' || r === 'administrativo' || r === 'administrator' || r === 'administrador general';
  }
  async function api(url, metodo, cuerpo) {
    var r = await fetch(url, { method: metodo || 'GET', credentials: 'include',
      headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      var d = j.detail;
      if (Array.isArray(d)) d = d.map(function (x) { return String(x.msg || '').replace(/^Value error, /, ''); }).join(' · ');
      throw new Error(d || ('Error ' + r.status));
    }
    return j;
  }
  function fecha(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleDateString('es-SV') + ' ' + d.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
  }
  function td(texto) { var c = document.createElement('td'); c.textContent = texto; return c; }
  function boton(texto, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'pg-boton'; b.textContent = texto;
    b.addEventListener('click', fn);
    return b;
  }

  async function cargar() {
    var r = await api('/api/portal/usuarios');
    var cuerpo = $('pu-cuerpo');
    cuerpo.replaceChildren();
    $('pu-vacio').hidden = r.usuarios.length > 0;
    r.usuarios.forEach(function (u) {
      var tr = document.createElement('tr');
      if (!u.activo) tr.className = 'pu-inactivo';
      var acc = document.createElement('td');
      var caja = document.createElement('div');
      caja.className = 'pu-acciones';
      caja.append(boton('Cambiar contraseña', function () { abrir(u); }),
        boton(u.solo_lectura ? 'Permitir editar' : 'Solo lectura', async function () {
          try { await api('/api/portal/usuarios/' + u.id, 'PUT', { solo_lectura: !u.solo_lectura }); cargar(); } catch (e) { alert(e.message); }
        }),
        boton(u.activo ? 'Desactivar' : 'Activar', async function () {
          if (u.activo && !confirm('¿Desactivar a ' + u.nombre + '? Se cerrará su sesión y no podrá entrar al portal.')) return;
          try { await api('/api/portal/usuarios/' + u.id, 'PUT', { activo: !u.activo }); cargar(); } catch (e) { alert(e.message); }
        }));
      acc.append(caja);
      tr.append(td(u.nombre), td(u.username), td((u.activo ? 'Activo' : 'Desactivado') + (u.solo_lectura ? ' · Solo lectura' : '')), td(fecha(u.ultimo_acceso)), td(u.creado_por), acc);
      cuerpo.append(tr);
    });
  }

  function abrir(u) {
    editando = u || null;
    $('pu-titulo').textContent = u ? 'Nueva contraseña · ' + u.nombre : 'Nuevo usuario';
    $('pu-l-nombre').hidden = $('pu-l-usuario').hidden = $('pu-l-lectura').hidden = !!u;
    $('pu-lectura').checked = false;
    $('pu-nombre').value = $('pu-usuario').value = $('pu-clave').value = '';
    $('pu-error').textContent = '';
    $('pu-dlg').showModal();
    (u ? $('pu-clave') : $('pu-nombre')).focus();
  }

  $('pu-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    $('pu-guardar').disabled = true;
    try {
      if (editando) await api('/api/portal/usuarios/' + editando.id, 'PUT', { password: $('pu-clave').value });
      else await api('/api/portal/usuarios', 'POST', { nombre: $('pu-nombre').value.trim(), username: $('pu-usuario').value.trim(), password: $('pu-clave').value,
                                                    solo_lectura: $('pu-lectura').checked });
      $('pu-dlg').close();
      cargar();
    } catch (err) {
      $('pu-error').textContent = err.message;
    }
    $('pu-guardar').disabled = false;
  });
  $('pu-cancelar').addEventListener('click', function () { $('pu-dlg').close(); });
  $('pu-nuevo').addEventListener('click', function () { abrir(null); });

  window.__sesion.then(function (s) {
    if (!s.authenticated) return;
    if (!esAdmin(s.user && s.user.role)) { alert('Acceso denegado: solo administradores.'); location.href = '/residencial/inicio.html'; return; }
    cargar().catch(function (e) { $('pu-vacio').hidden = false; $('pu-vacio').textContent = e.message; });
  });
})();
