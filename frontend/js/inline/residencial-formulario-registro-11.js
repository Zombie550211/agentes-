// residencial-formulario-registro-11.js — extraído del <script> en línea de residencial/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function () {
  function initCatalogFields(){
    if(window.Catalogos){
      window.Catalogos.fillSelect(document.getElementById('mercado'),'mercado','','Elige');
      window.Catalogos.fillSelect(document.getElementById('riesgo'),'riesgo','','Seleccionar riesgo');
      window.Catalogos.fillSelect(document.getElementById('autopago'),'autopago','','Seleccionar');
      window.Catalogos.load().then(function(){
        if (typeof _renderMotivos === 'function') _renderMotivos();
        if (typeof _renderStatus  === 'function') _renderStatus();
      });
    }
    if(window.Productos){
      // tipo-servicio y sistema se derivan de productos: llenar DESPUÉS de cargar.
      // Cargamos también catálogos para incluir modalidades extra (ej. DOUBLE PLAY).
      Promise.all([
        window.Productos.load(),
        window.Catalogos ? window.Catalogos.load() : Promise.resolve()
      ]).then(function(){
        window.Productos.fillSelect(document.getElementById('servicios'),'','Elige');
        window.Productos.fillEnum(document.getElementById('tipo-servicio'),window.Productos.tiposConExtra(),'','Elige');
        window.Productos.fillEnum(document.getElementById('sistema'),window.Productos.sistemas(),'','Elige');
      });
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCatalogFields);
  } else {
    initCatalogFields();
  }
})();
