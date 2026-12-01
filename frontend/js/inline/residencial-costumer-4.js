// residencial-costumer-4.js — extraído del <script> en línea de residencial/costumer.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
document.addEventListener('DOMContentLoaded',function(){
  if(!window.Productos) return;
  // Cargar productos + catálogos, y LUEGO llenar (evita listas vacías por timing).
  Promise.all([
    window.Productos.load(),
    window.Catalogos ? window.Catalogos.load() : Promise.resolve()
  ]).then(function(){
    window.Productos.fillSelect(document.getElementById('serviceFilter'),'','Todos');
    window.Productos.fillSelect(document.getElementById('edit-servicios'),'','Elige');
    window.Productos.fillEnum(document.getElementById('edit-tipo-servicio'),window.Productos.tiposConExtra(),'','Elige');
    window.Productos.fillEnum(document.getElementById('edit-sistema'),window.Productos.sistemas(),'','Elige');
  });
});
