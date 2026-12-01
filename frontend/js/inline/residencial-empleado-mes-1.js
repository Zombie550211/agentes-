// residencial-empleado-mes-1.js — extraído del <script> en línea de residencial/empleado-mes.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
// Periodo: el mes en curso.
  (function () {
    var M = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'], d = new Date();
    document.getElementById('em-periodo').textContent = M[d.getMonth()] + ' ' + d.getFullYear();
  })();
