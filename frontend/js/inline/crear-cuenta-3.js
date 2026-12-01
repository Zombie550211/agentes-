// crear-cuenta-3.js — extraído del <script> en línea de crear-cuenta.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
let _prodItems = [], _prodEditingId = null;
async function loadProductos(){
  const res = await AUTH.sf('/api/productos');
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  _prodItems = (data && data.productos) || [];
  renderProductos();
}
function renderProductos(){
  const q = (document.getElementById('prod-search').value||'').toLowerCase();
  const list = _prodItems.filter(p => !q || [p.servicio].concat(p.equivalentes||[]).some(n => String(n||'').toLowerCase().includes(q)));
  document.getElementById('prod-count').textContent = list.length;
  if(!list.length){
    document.getElementById('prod-list').innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink3);padding:24px">Sin servicios que coincidan</td></tr>';
    return;
  }
  document.getElementById('prod-list').innerHTML = list.map(function(p){
    const sc = p.score_base!=null ? p.score_base : ('LOW '+p.score_low+' MED '+p.score_medium+' HIGH '+p.score_high+' N/A '+p.score_na);
    return '<tr>'
      +'<td style="font-weight:700;color:var(--ink)">'+_escP(p.servicio)+'</td>'
      +'<td style="color:var(--ink3)">'+_escP((p.equivalentes||[]).join(', ')||'—')+'</td>'
      +'<td>'+_escP(p.categoria||'—')+'</td>'
      +'<td>'+_escP(p.tipo||'—')+'</td>'
      +'<td>'+_escP(p.sistema||'—')+'</td>'
      +'<td style="text-align:right;font-weight:700">'+sc+'</td>'
      +'<td class="actions-cell">'
      +'<button class="btn btn-icon" title="Editar" data-act="edit-prod" data-pid="'+p.id+'"><i class="fas fa-pen"></i></button>'
      +'<button class="btn btn-icon danger" title="Eliminar" data-act="del-prod" data-pid="'+p.id+'"><i class="fas fa-trash"></i></button>'
      +'</td>'
      +'</tr>';
  }).join('');
}
function editProducto(id){
  const p = _prodItems.find(x => x.id===id); if(!p) return;
  _prodEditingId = id;
  document.getElementById('prod-servicio').value = p.servicio||'';
  document.getElementById('prod-categoria').value = p.categoria||'';
  document.getElementById('prod-tipo').value = p.tipo||'';
  document.getElementById('prod-sistema').value = p.sistema||'';
  document.getElementById('prod-score').value = p.score_base!=null ? p.score_base : '';
  document.getElementById('prod-equivalentes').value = (p.equivalentes||[]).join(', ');
  document.getElementById('prod-form-title').textContent = 'Editar: '+p.servicio;
}
function resetProdForm(){
  _prodEditingId = null;
  ['prod-servicio','prod-categoria','prod-tipo','prod-sistema','prod-score','prod-equivalentes'].forEach(function(id){ document.getElementById(id).value=''; });
  document.getElementById('prod-form-title').textContent = 'Agregar servicio';
}
async function saveProducto(){
  const servicio = document.getElementById('prod-servicio').value.trim();
  if(!servicio){ toast('Servicio requerido','err'); return; }
  const body = {
    servicio: servicio,
    categoria: document.getElementById('prod-categoria').value.trim(),
    tipo: document.getElementById('prod-tipo').value.trim(),
    sistema: document.getElementById('prod-sistema').value.trim(),
    score_base: parseFloat(document.getElementById('prod-score').value) || 0,
    equivalentes: document.getElementById('prod-equivalentes').value.split(',').map(n => n.trim()).filter(Boolean)
  };
  const res = _prodEditingId
    ? await AUTH.sf('/api/productos/'+_prodEditingId,{ method:'PUT', body:JSON.stringify(body) })
    : await AUTH.sf('/api/productos',{ method:'POST', body:JSON.stringify(body) });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Guardado','ok'); resetProdForm(); loadProductos(); }
  else toast(data.message||(typeof data.detail==='string'?data.detail:'')||'Error al guardar','err');
}
async function deleteProducto(id){
  if(!confirm('¿Eliminar este servicio del catálogo?')) return;
  const res = await AUTH.sf('/api/productos/'+id,{ method:'DELETE' });
  if(!res){ toast('Error de conexión','err'); return; }
  const data = await res.json();
  if(res.ok && data.success!==false){ toast('Eliminado','ok'); loadProductos(); }
  else toast(data.message||'Error al eliminar','err');
}


// Delegacion de los on* migrados (CSP sin unsafe-inline).
document.addEventListener('click', function (e) {
  var t = e.target.closest ? e.target.closest('[data-act]') : null;
  if (!t) return;
  var a = t.getAttribute('data-act');
  if (a === 'edit-prod') editProducto(t.dataset.pid);
  else if (a === 'del-prod') deleteProducto(t.dataset.pid);
});
