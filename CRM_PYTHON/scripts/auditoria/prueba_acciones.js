// Prueba de js/core/acciones.js en jsdom. Uso: node prueba.js <ruta acciones.js>
const fs = require('fs');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
const w = dom.window;
w.eval(fs.readFileSync(process.argv[2], 'utf8'));
const A = w.CRMAcciones;
let log = [];
w.eval(`
  window.abrir = function(){ __log.push(['abrir', this.tagName].concat([].slice.call(arguments))); };
  window.fila = function(id){ __log.push(['fila', id]); };
  window.marcar = function(el, c){ __log.push(['marcar', el.tagName, c]); };
  window.secreto = function(){ __log.push(['secreto']); };
`.replace(/__log/g, 'window.__log'));
w.__log = log;
A.registrar(['abrir', 'fila', 'marcar']);
const malo = `x'); alert(1); ('"><img src=x onerror=alert(2)>`;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) process.exitCode = 1; };

w.document.body.innerHTML =
  '<div id="card"' + A.attr('click', 'fila', ['card']) + '>' +
    '<button id="b"' + A.attr('click', 'abrir', [malo, 7, { name: 'a' }]) + '>x</button>' +
    '<button id="s"' + A.attr('click', 'abrir', ['stop'], { stop: true }) + '>x</button>' +
  '</div>' +
  '<input type="checkbox" id="c" checked' + A.attr('change', 'marcar', [A.EL, A.CHECKED]) + '>' +
  '<table><tr id="tr" tabindex="0"' + A.attr('click', 'fila', ['42'], { teclado: true }) + '><td>t</td></tr></table>' +
  '<button id="x" data-on-click="secreto">no</button>';

ok(!w.document.querySelector('img'), 'el nombre malicioso no crea etiquetas');
w.document.getElementById('b').click();
ok(JSON.stringify(log[0]) === JSON.stringify(['abrir', 'BUTTON', malo, 7, { name: 'a' }]), 'argumentos llegan intactos y this = elemento');
ok(JSON.stringify(log[1]) === JSON.stringify(['fila', 'card']), 'sin stop, sube al contenedor (como on*=)');
log.length = 0;
w.document.getElementById('s').click();
ok(log.length === 1 && log[0][2] === 'stop', '{stop:true} no llega al contenedor');
log.length = 0;
w.document.getElementById('c').dispatchEvent(new w.Event('change', { bubbles: true }));
ok(JSON.stringify(log[0]) === JSON.stringify(['marcar', 'INPUT', true]), 'EL y CHECKED');
log.length = 0;
w.document.getElementById('tr').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(JSON.stringify(log[0]) === JSON.stringify(['fila', '42']), 'Enter en fila con teclado');
log.length = 0;
w.document.querySelector('#tr td').click();
ok(JSON.stringify(log[0]) === JSON.stringify(['fila', '42']), 'clic en una celda dispara la fila');
log.length = 0;
const warn = console.warn; let avisado = false; console.warn = () => { avisado = true; };
w.console.warn = () => { avisado = true; };
w.document.getElementById('x').click();
console.warn = warn;
ok(log.length === 0 && avisado, 'función no registrada no se llama');
let tiro = false; try { A.attr('click', 'a();b', []); } catch (e) { tiro = true; }
ok(tiro, 'nombre de función con código se rechaza');

// ── v2: captura, directos, prevent, respaldos ──
log.length = 0;
w.eval("window.hover = function(i){ window.__log.push(['hover', i]); };");
A.registrar(['hover']);
w.document.body.innerHTML +=
  '<div id="fc"><button id="dentro"' + A.attr('click', 'abrir', ['dentro']) + '>x</button></div>' +
  '<div id="h"' + A.attr('mouseenter', 'hover', [3]) + '><span id="hs">s</span></div>' +
  '<a id="lnk" href="#x"' + A.attr('click', 'abrir', ['lnk'], { prevent: true }) + '>a</a>' +
  '<span id="av"><img id="img"' + A.attr('error', '_accImgTexto', [A.EL, 'AB']) + '></span>' +
  '<div id="dz"><button id="sib"' + A.attr('click', '_accClicSiguiente', [A.EL]) + '>b</button><input id="file" type="button"></div>';
w.document.getElementById('fc').addEventListener('click', e => e.stopPropagation());
let llegoDoc = false; w.document.addEventListener('click', () => { llegoDoc = true; });
w.document.getElementById('dentro').click();
ok(JSON.stringify(log[0]) === JSON.stringify(['abrir', 'BUTTON', 'dentro']), 'contenedor con stopPropagation propio no deja sordo al botón');
ok(!llegoDoc, 'y el stopPropagation del contenedor sigue funcionando');
log.length = 0;
w.document.getElementById('hs').dispatchEvent(new w.MouseEvent('mouseenter', { bubbles: false }));
ok(log.length === 0, 'mouseenter en un hijo no dispara al padre');
w.document.getElementById('h').dispatchEvent(new w.MouseEvent('mouseenter', { bubbles: false }));
ok(JSON.stringify(log[0]) === JSON.stringify(['hover', 3]), 'mouseenter en el propio elemento sí');
const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
w.document.getElementById('lnk').dispatchEvent(ev);
ok(ev.defaultPrevented, '{prevent:true} = return false');
w.document.getElementById('img').dispatchEvent(new w.Event('error'));
ok(w.document.getElementById('av').textContent === 'AB', 'imagen rota → iniciales');
let abrioFile = false; w.document.getElementById('file').addEventListener('click', () => { abrioFile = true; });
w.document.getElementById('sib').click();
ok(abrioFile, 'botón abre el input de al lado');
