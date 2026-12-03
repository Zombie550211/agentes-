/**
 * Transferencia de llamada — página propia (ventas/transferencia.html y
 * lineas/transferencia.html, en el menú «Clientes y ventas» / «Servicios móviles»).
 *
 * La página aporta el hueco del formulario:  <main id="trf-panel">
 * (Sigue admitiendo el modo antiguo con pestañas: botones [data-trf-tab="lead"|"transferencia"]
 *  y paneles [data-trf-panel]; sin botones de pestaña, el formulario se muestra directamente.)
 *
 * La sección de origen sale de la ruta (/lineas/… o /residencial/…) y el backend
 * devuelve los teams y agentes de la sección CONTRARIA. Con #transferencia en la
 * URL la página abre directamente en esa pestaña.
 *
 * Debajo del formulario va "Mis transferencias": el backend ya filtra según el rol
 * (agente → las suyas, supervisor → su team, admin/BO → todas), así cada agente
 * consulta lo que envió y lo que recibió sin salir del formulario. Su buscador
 * (nombre del cliente o teléfono) busca en todas las fechas, no solo en el periodo.
 *
 * Resultado: quien RECIBIÓ la transferencia (o el supervisor de su team) la cierra desde su fila de "Mis
 * transferencias" con Venta completada / Fraude / Balance / Pago full / No
 * interesado / En seguimiento y la captura de la venta (obligatoria para "completada"). Si la venta
 * completada llegó a Líneas, también la cantidad de líneas (1-5): se paga por línea.
 * Las ventas completadas antes de existir ese campo salen en un aviso bloqueante al
 * agente de Líneas que las recibió, hasta que indique las líneas de cada una.
 * La captura
 * se sube primero a /api/files/upload y luego se envía su URL con el resultado.
 *
 * Un panel con data-trf-reserve (el botón "Guardar Lead" de la cabecera) se
 * vuelve invisible en vez de desaparecer, para que las pestañas no salten.
 */
(function () {
  'use strict';

  const ORIGEN = location.pathname.indexOf('/lineas/') === 0 ? 'lineas' : 'residencial';
  const DESTINO_LABEL = ORIGEN === 'lineas' ? 'Residencial' : 'Líneas';
  const ORIGEN_LABEL = ORIGEN === 'lineas' ? 'Líneas' : 'Residencial';
  // Ninguna dirección elige destino: lo asigna la cola de agentes conectados de la sección
  // que recibe (Líneas para Residencial, Residencial para Líneas). Mismas reglas en las dos.
  const COLA = true;
  const DESTINO = ORIGEN === 'lineas' ? 'residencial' : 'lineas';
  const COLA_MS = 8000;   // cada cuánto se refresca la cola mientras la página está visible
  const SALIDA_MS = 160;   // = duración de trfSale en transferencia-form.css

  let destinos = null;   // [{team, agentes:[{id,nombre,username}]}] — se carga al abrir la pestaña
  let panel = null;
  let historial = [];    // última carga de "Mis transferencias"
  let filtroTipo = 'enviada';   // 'enviada' | 'recibida' (ya no hay «Todas»)
  let busqueda = '';     // texto del buscador de "Mis transferencias" (nombre o teléfono)
  let encontradas = [];  // resultado de la búsqueda (todas las fechas)
  let busqPedido = 0;
  let busqTimer = null;
  const PAGO_POR_VENTA = 1;   // US$ por venta completada; si llegó a Líneas, por cada línea
  const MAX_LINEAS = 5;

  // Los "antiguo" ya no se ofrecen en el diálogo: solo se muestran en las transferencias
  // que los tienen, cuentan como pendientes y se pueden actualizar a un status vigente.
  const RESULTADOS = {
    completada:    { label: 'Venta completada',       ic: 'fa-circle-check',       cls: 'ok' },
    fraude:        { label: 'Fraude',                 ic: 'fa-user-secret',        cls: 'fra' },
    balance:       { label: 'Balance',                ic: 'fa-scale-unbalanced',   cls: 'bal' },
    pago_full:     { label: 'Pago full',              ic: 'fa-money-bill-wave',    cls: 'full' },
    no_interesado: { label: 'No interesado',          ic: 'fa-circle-xmark',       cls: 'noi' },
    seguimiento:   { label: 'En seguimiento',         ic: 'fa-clock',              cls: 'seg' },
    no_realizada:  { label: 'Venta no realizada',     ic: 'fa-circle-xmark',       cls: 'no',  antiguo: true },
  };
  const VIGENTES = Object.keys(RESULTADOS).filter((k) => !RESULTADOS[k].antiguo);

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = String(s == null ? '' : s);
    return d.innerHTML;
  }

  const q = (sel) => panel.querySelector(sel);

  /** Tarjeta «Transferencias por agente»: en Residencial va al final como gráfica de
   *  barras; en Líneas (sin cola), al lado del formulario como lista con barras. */
  function seccionRanking() {
    return '<section class="trf-card trf-rank" aria-labelledby="trf-rank-title">' +
        '<div class="trf-head">' +
          '<div class="trf-ic"><i class="ph ph-trophy"></i></div>' +
          '<div class="trf-head-txt">' +
            '<h2 class="trf-title" id="trf-rank-title">Transferencias por agente</h2>' +
            '<p class="trf-sub" id="trf-rank-sub"></p>' +
          '</div>' +
        '</div>' +
        '<div class="trf-rank-body" id="trf-rank-body" aria-live="polite"></div>' +
      '</section>';
  }

  function render() {
    panel.innerHTML =
      // Arriba el resumen (cifras + barra de resultados) con los filtros, que mandan en toda la
      // página; debajo el formulario y el ranking lado a lado; al final la tabla, a todo el ancho.
      '<section class="trf-card trf-resumen" aria-labelledby="trf-res-title">' +
        '<div class="trf-head">' +
          '<div class="trf-ic"><i class="ph ph-chart-bar"></i></div>' +
          '<div class="trf-head-txt">' +
            '<h2 class="trf-title" id="trf-res-title">Resumen de transferencias</h2>' +
            '<p class="trf-sub" id="trf-res-sub"></p>' +
          '</div>' +
          '<div class="trf-hist-filtros">' +
            // Periodo: por defecto el mes en curso (del día 1 a hoy); manda en toda la página.
            '<div class="trf-rango" role="group" aria-label="Periodo">' +
              '<label>Desde<input type="date" id="trf-desde"></label>' +
              '<label>Hasta<input type="date" id="trf-hasta"></label>' +
            '</div>' +
            '<div class="trf-seg" role="group" aria-label="Tipo">' +
              '<button type="button" data-tipo="enviada" class="trf-seg-on" aria-pressed="true">Transferencias enviadas</button>' +
              '<button type="button" data-tipo="recibida" aria-pressed="false">Transferencias recibidas</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="trf-kpis" id="trf-kpis" aria-live="polite"></div>' +
      '</section>' +
      '<div class="trf-fila">' +
      // A la izquierda, la cola propia (la de la sección de la página, que recibe de la otra)
      // para que cada agente vea en qué lugar va y pueda ponerse en pausa.
      (COLA
        ? '<section class="trf-card trf-micola" aria-labelledby="trf-micola-title">' +
            '<div class="trf-head">' +
              '<div class="trf-ic"><i class="ph ph-hash"></i></div>' +
              '<div class="trf-head-txt">' +
                '<h2 class="trf-title" id="trf-micola-title">Tu lugar en la cola</h2>' +
              '</div>' +
              // Solo supervisores / admin (lo revela cargarReporte cuando el backend lo permite).
              '<button type="button" class="trf-rep-abrir" id="trf-rep-abrir" aria-haspopup="dialog" hidden>' +
                '<i class="ph ph-timer" aria-hidden="true"></i> Reporte de status</button>' +
            '</div>' +
            '<div class="trf-micola-yo" id="trf-micola-yo" aria-live="polite"></div>' +
            '<ol class="trf-cola-lista" id="trf-micola-lista"></ol>' +
          '</section>'
        : '') +
      '<section class="trf-card" aria-labelledby="trf-title">' +
        '<div class="trf-head">' +
          '<div class="trf-ic"><i class="fas fa-phone-volume"></i></div>' +
          '<div class="trf-head-txt">' +
            '<h2 class="trf-title" id="trf-title">Nueva transferencia</h2>' +
          '</div>' +
        '</div>' +
        '<form class="trf-form" novalidate>' +
          '<div class="trf-grid">' +
            '<div class="trf-field">' +
              '<label for="trf-telefono">Número de teléfono <span class="trf-req">*</span></label>' +
              '<input type="tel" id="trf-telefono" inputmode="tel" maxlength="20" autocomplete="off" placeholder="(555) 123-4567">' +
            '</div>' +
            '<div class="trf-field">' +
              '<label for="trf-nombre">Nombre del cliente <span class="trf-req">*</span></label>' +
              '<input type="text" id="trf-nombre" maxlength="150" autocomplete="off">' +
            '</div>' +
            '<div class="trf-field trf-full">' +
              '<label for="trf-direccion">Dirección <span class="trf-req">*</span></label>' +
              '<input type="text" id="trf-direccion" maxlength="300" autocomplete="off">' +
            '</div>' +
            '<div class="trf-field trf-full">' +
              '<label for="trf-motivo">Motivo de la llamada <span class="trf-req">*</span></label>' +
              '<textarea id="trf-motivo" maxlength="1000"></textarea>' +
            '</div>' +
            (COLA
              ? '<div class="trf-field trf-full trf-asigna" id="trf-asigna" aria-live="polite">Buscando agentes de ' + esc(DESTINO_LABEL) + ' conectados…</div>'
              : '<div class="trf-field">' +
              '<label for="trf-team">Team de ' + esc(DESTINO_LABEL) + ' <span class="trf-req">*</span></label>' +
              '<select id="trf-team"><option value="">Cargando…</option></select>' +
            '</div>' +
            '<div class="trf-field">' +
              '<label for="trf-agente">Agente <span class="trf-req">*</span></label>' +
              '<select id="trf-agente" disabled><option value="">Primero elige un team</option></select>' +
            '</div>') +
          '</div>' +
          '<div class="trf-msg" role="status" aria-live="polite"></div>' +
          '<button type="submit" class="trf-btn"><i class="fas fa-share"></i> Registrar transferencia</button>' +
        '</form>' +
      '</section>' +
      (COLA
        ? '<section class="trf-card trf-cola" aria-labelledby="trf-cola-title">' +
            '<div class="trf-head">' +
              '<div class="trf-ic"><i class="ph ph-users-three"></i></div>' +
              '<div class="trf-head-txt">' +
                '<h2 class="trf-title" id="trf-cola-title">Cola de ' + esc(DESTINO_LABEL) + '</h2>' +
              '</div>' +
            '</div>' +
            '<ol class="trf-cola-lista" id="trf-cola-lista" aria-live="polite"></ol>' +
          '</section>'
        // Líneas (sin cola): el ranking en lista, al lado del formulario.
        : seccionRanking()) +
      '</div>' +
      '<section class="trf-card trf-hist" aria-labelledby="trf-hist-title">' +
        '<div class="trf-head">' +
          '<div class="trf-ic"><i class="fas fa-clock-rotate-left"></i></div>' +
          '<div class="trf-head-txt">' +
            '<h2 class="trf-title" id="trf-hist-title">Mis transferencias</h2>' +
            '<p class="trf-sub" id="trf-hist-sub"></p>' +
          '</div>' +
          '<label class="trf-buscar">' +
            '<i class="ph ph-magnifying-glass" aria-hidden="true"></i>' +
            '<input type="search" id="trf-buscar" maxlength="100" autocomplete="off" ' +
              'placeholder="Buscar por cliente o teléfono" aria-label="Buscar venta por nombre del cliente o teléfono">' +
          '</label>' +
        '</div>' +
        // Filtros de la lista: team, supervisor y agente (de quien transfirió o de quien
        // recibió). Las fechas las pone el Desde/Hasta del resumen.
        '<div class="trf-filtros" role="group" aria-label="Filtros de la lista">' +
          '<label>Team<select id="trf-f-team"><option value="">Todos</option></select></label>' +
          '<label>Supervisor<select id="trf-f-sup"><option value="">Todos</option></select></label>' +
          '<label>Agente<select id="trf-f-agente"><option value="">Todos</option></select></label>' +
          '<button type="button" id="trf-f-limpiar" class="trf-f-limpiar">Limpiar filtros</button>' +
          (esGestion()
            ? '<button type="button" id="trf-export" class="trf-f-export" title="Descargar a Excel los status que elijas">' +
                '<i class="ph ph-microsoft-excel-logo" aria-hidden="true"></i> Exportar a Excel</button>'
            : '') +
        '</div>' +
        '<div class="trf-hist-body" id="trf-hist-body"></div>' +
      '</section>' +
      // Transferencias exitosas: las que hizo quien mira (o su team / todos, según el rol) que
      // se confirmaron como venta, con lo que vale cada cliente. Usa el Desde/Hasta del resumen.
      '<section class="trf-card trf-exito" aria-labelledby="trf-exito-title">' +
        '<div class="trf-head">' +
          '<div class="trf-ic"><i class="ph ph-seal-check"></i></div>' +
          '<div class="trf-head-txt">' +
            '<h2 class="trf-title" id="trf-exito-title">Transferencias exitosas</h2>' +
            '<p class="trf-sub" id="trf-exito-sub"></p>' +
          '</div>' +
        '</div>' +
        '<div class="trf-exito-resumen" id="trf-exito-total" aria-live="polite"></div>' +
        '<div class="trf-exito-body" id="trf-exito-body"></div>' +
      '</section>' +
      // Residencial: el ranking va al final, como gráfica de barras.
      (COLA ? seccionRanking() : '') +
      // JONATHAN F, supervisores de Líneas y administración: agentes fuera de transferencias
      // hasta una fecha. Herramienta de gestión: va al final y plegada (se abre al tocarla).
      // Oculta hasta que /excluidos responde (a los demás les da 403 y no se ve).
      '<section class="trf-card trf-excl" id="trf-excl" aria-labelledby="trf-excl-title" hidden>' +
        '<details class="trf-excl-det">' +
          '<summary>' +
            '<i class="ph ph-phone-slash" aria-hidden="true"></i>' +
            '<span class="trf-excl-sum-txt"><b id="trf-excl-title">Fuera de transferencias</b>' +
              '<small>Hasta la fecha indicada (inclusive) no salen en la cola, en la lista ni en el ranking. Luego vuelven solos.</small></span>' +
            '<span class="trf-excl-n" id="trf-excl-n"></span>' +
            '<i class="ph ph-caret-down trf-excl-caret" aria-hidden="true"></i>' +
          '</summary>' +
          '<form class="trf-excl-form" id="trf-excl-form">' +
            '<label>Agente<select id="trf-excl-agente" required></select></label>' +
            '<label>Hasta<input type="date" id="trf-excl-hasta" required></label>' +
            '<label class="trf-excl-motivo">Motivo<input type="text" id="trf-excl-motivo" maxlength="120" placeholder="Opcional"></label>' +
            '<button type="submit" class="trf-pausa-btn">Sacar de la cola</button>' +
          '</form>' +
          '<ul class="trf-excl-lista" id="trf-excl-lista" aria-live="polite"></ul>' +
        '</details>' +
      '</section>';

    if (q('#trf-team')) q('#trf-team').addEventListener('change', onTeamChange);
    ['#trf-f-team', '#trf-f-sup', '#trf-f-agente'].forEach((id) => q(id).addEventListener('change', pintarHistorial));
    // Desde/Hasta del resumen: arranca en el mes en curso. Si se borra una fecha, vuelve
    // a la del mes; si «desde» queda después de «hasta», se intercambian.
    q('#trf-desde').value = inicioMes();
    q('#trf-hasta').value = fechaISO(0);
    ['#trf-desde', '#trf-hasta'].forEach((id) => q(id).addEventListener('change', function () {
      if (!q('#trf-desde').value) q('#trf-desde').value = inicioMes();
      if (!q('#trf-hasta').value) q('#trf-hasta').value = fechaISO(0);
      if (q('#trf-desde').value > q('#trf-hasta').value) {
        const d = q('#trf-desde').value; q('#trf-desde').value = q('#trf-hasta').value; q('#trf-hasta').value = d;
      }
      textosPeriodo();
      cargarHistorial();
    }));
    textosPeriodo();
    q('#trf-f-limpiar').addEventListener('click', function () {
      ['#trf-f-team', '#trf-f-sup', '#trf-f-agente'].forEach((id) => { q(id).value = ''; });
      pintarHistorial();
    });
    if (q('#trf-export')) q('#trf-export').addEventListener('click', abrirExportar);
    q('form.trf-form').addEventListener('submit', onSubmit);
    q('#trf-buscar').addEventListener('input', function () {
      clearTimeout(busqTimer);
      busqTimer = setTimeout(buscarVentas, 300);
    });
    // Botones de tipo (enviadas / recibidas): filtran lo ya cargado.
    panel.querySelectorAll('.trf-seg').forEach(function (grupo) {
      grupo.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          grupo.querySelectorAll('button').forEach(function (x) {
            const on = x === b;
            x.classList.toggle('trf-seg-on', on);
            x.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          filtroTipo = b.getAttribute('data-tipo');
          textosPeriodo();
          pintarHistorial();
          pintarRanking();
        });
      });
    });
  }

  // ── Mis transferencias ─────────────────────────────────────────
  // Fechas que se piden al servidor: las del Desde/Hasta del resumen (por defecto, el mes en curso).
  function rango() {
    const d = q('#trf-desde') && q('#trf-desde').value, h = q('#trf-hasta') && q('#trf-hasta').value;
    return { desde: d || inicioMes(), hasta: h || fechaISO(0) };
  }

  function inicioMes() { return fechaISO(0).slice(0, 8) + '01'; }

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  /** El periodo en palabras: «en noviembre» (mes en curso), «hoy», «el 05/11» o «del 01/11 al 15/11». */
  function textoPeriodo() {
    const { desde, hasta } = rango();
    const hoy = fechaISO(0), corta = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
    if (desde === inicioMes() && hasta === hoy) return 'en ' + MESES[new Date().getMonth()];
    if (desde === hasta) return desde === hoy ? 'hoy' : 'el ' + corta(desde);
    return 'del ' + corta(desde) + ' al ' + corta(hasta);
  }

  function textosPeriodo() {
    const p = textoPeriodo();
    q('#trf-res-sub').textContent = (filtroTipo === 'recibida' ? 'Las que te transfirieron ' : 'Las que enviaste ') + p + '.';
    q('#trf-hist-sub').textContent = 'Las ' + (filtroTipo === 'recibida' ? 'recibidas' : 'enviadas') + ' ' + p + ', según los filtros del resumen.';
    q('#trf-exito-sub').textContent = 'Clientes que transferiste y que terminaron en venta ' + p + '.';
    if (q('#trf-rank-sub')) q('#trf-rank-sub').textContent = 'Cuántas ' + (filtroTipo === 'recibida' ? 'recibió' : 'envió') + ' cada agente ' + p + '.';
  }

  function fechaISO(diasAtras) {
    const d = new Date();
    d.setDate(d.getDate() - diasAtras);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function fmtFecha(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function fmtTel(t) {
    const s = String(t || '');
    return s.length === 10 ? '(' + s.slice(0, 3) + ') ' + s.slice(3, 6) + '-' + s.slice(6) : s;
  }

  // ── Transferencias por agente (barras ordenadas de más a menos) ──
  let rankPedido = 0;
  let rankDatos = [];   // última respuesta de /ranking (enviadas y recibidas por agente)
  const RANK_TOP = 10;
  async function cargarRanking() {
    const box = q('#trf-rank-body');
    if (!box) return;
    const pedido = ++rankPedido;
    const qs = new URLSearchParams(Object.assign({ seccion: ORIGEN }, rango()));
    try {
      const r = await fetch('/api/transferencias/ranking?' + qs);
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Error');
      if (pedido === rankPedido) { rankDatos = j.agentes || []; pintarRanking(); }
    } catch (e) {
      if (pedido === rankPedido) box.innerHTML = '<div class="trf-vacio">No se pudo cargar el ranking</div>';
    }
  }
  /** Ranking con el filtro de tipo: enviadas (las que hizo) o recibidas (las que le llegaron),
   *  de más a menos. */
  function rankingActual() {
    const filas = rankDatos.map(function (a) {
      const env = filtroTipo !== 'recibida', rec = filtroTipo !== 'enviada';
      return { nombre: a.nombre, team: a.team,
        total: (env ? a.enviadas : 0) + (rec ? a.recibidas : 0),
        cerradas: (env ? a.enviadas_cerradas : 0) + (rec ? a.recibidas_cerradas : 0) };
    }).sort(function (x, y) { return y.total - x.total || y.cerradas - x.cerradas || x.nombre.localeCompare(y.nombre); });
    const max = filas.reduce((m, f) => Math.max(m, f.total), 0);
    const min = filas.reduce((m, f) => Math.min(m, f.total), Infinity);
    // Si el mínimo lo comparten muchos, se resume en una nota en vez de etiquetar cada fila.
    const enMin = filas.filter((f) => f.total === min).length;
    return { filas, max, min, enMin, marcarMin: max > min && enMin <= 3,
      que: filtroTipo === 'enviada' ? 'hechas' : filtroTipo === 'recibida' ? 'recibidas' : 'hechas y recibidas',
      cuando: textoPeriodo() };
  }

  function filasRanking(rk, lista) {
    return '<ol class="trf-rank-lista">' + lista.map(function (f, i) {
      const tags = [];
      if (rk.max && f.total === rk.max) tags.push('<span class="trf-rank-tag mas"><i class="ph ph-caret-up"></i> Más</span>');
      if (rk.marcarMin && f.total === rk.min) tags.push('<span class="trf-rank-tag menos"><i class="ph ph-caret-down"></i> Menos</span>');
      const ancho = rk.max ? Math.round(f.total * 100 / rk.max) : 0;
      const tip = f.nombre + ' · ' + f.team + ': ' + f.total + (f.total === 1 ? ' transferencia' : ' transferencias') +
        ', ' + f.cerradas + (f.cerradas === 1 ? ' cerrada' : ' cerradas');
      return '<li class="trf-rank-fila" title="' + esc(tip) + '">' +
        '<span class="trf-rank-pos">' + (i + 1) + '</span>' +
        '<span class="trf-rank-nom"><b>' + esc(f.nombre) + '</b>' + tags.join('') +
          '<small>' + esc(String(f.team).replace(/^TEAM\s+/i, '')) + '</small></span>' +
        '<span class="trf-rank-barra" aria-hidden="true"><i style="width:' + ancho + '%"></i></span>' +
        '<span class="trf-rank-num">' + f.total + '</span>' +
      '</li>';
    }).join('') + '</ol>';
  }

  function notaEmpate(rk) {
    return rk.max > rk.min && !rk.marcarMin
      ? '<div class="trf-rank-nota">' + rk.enMin + ' agentes empatan con lo mínimo: ' + rk.min + '.</div>' : '';
  }

  /** Gráfica de barras verticales: una barra por agente con movimiento, de más a menos.
   *  Una sola serie (el filtro Todas / Enviadas / Recibidas), en el azul del logo. */
  function pintarRanking() {
    const box = q('#trf-rank-body');
    const rk = rankingActual();
    q('#trf-rank-title').textContent = 'Transferencias por agente · ' + rk.que;
    if (!rk.filas.length) { box.innerHTML = '<div class="trf-vacio">Sin agentes en esta sección</div>'; return; }
    if (!rk.max) { box.innerHTML = '<p class="trf-sin-mov">Nadie tiene transferencias ' + rk.que + ' ' + rk.cuando + '.</p>'; return; }
    if (!COLA) {
      // Líneas: lista con barras al lado del formulario (los 10 primeros + «Ver todos»).
      box.innerHTML = notaEmpate(rk) + filasRanking(rk, rk.filas.slice(0, RANK_TOP)) +
        (rk.filas.length > RANK_TOP
          ? '<button type="button" class="trf-rank-ver" aria-haspopup="dialog">Ver todos (' + rk.filas.length + ' agentes)</button>' : '');
      const ver = box.querySelector('.trf-rank-ver');
      if (ver) ver.addEventListener('click', function () { abrirRankingTodos(ver); });
      return;
    }
    const con = rk.filas.filter((f) => f.total > 0);
    const ceros = rk.filas.length - con.length;
    // Las barras se reparten el ancho de la tarjeta (entre 30 y 72 px por agente); si no
    // caben, la gráfica se desplaza de lado. MARGEN deja sitio al primer nombre inclinado.
    const H = 200, IZQ = 34, ARR = 18, ABJ = 96, MARGEN = 64, DER = 24;
    const disponible = Math.max(0, (box.clientWidth || 600) - 8 - IZQ - MARGEN - DER);
    const slot = Math.max(30, Math.min(72, disponible / con.length));
    const BW = Math.round(Math.min(40, slot * 0.62)), GAP = slot - BW;
    // Escala con números redondos (4 líneas guía).
    const paso = Math.max(1, Math.ceil(rk.max / 4));
    const tope = paso * 4;
    const ancho = Math.max((box.clientWidth || 0) - 12, IZQ + MARGEN + con.length * slot + DER);
    const y = (v) => ARR + H - (v * H / tope);
    let svg = '';
    for (let k = 0; k <= 4; k++) {
      const v = paso * k, yy = y(v);
      svg += '<line class="trf-gb-guia" x1="' + IZQ + '" x2="' + (ancho - DER) + '" y1="' + yy + '" y2="' + yy + '"/>' +
        '<text class="trf-gb-eje" x="' + (IZQ - 8) + '" y="' + (yy + 4) + '" text-anchor="end">' + v + '</text>';
    }
    con.forEach(function (f, i) {
      const x = IZQ + MARGEN + i * slot + (slot - BW) / 2;
      const alto = Math.max(2, f.total * H / tope);
      const top = ARR + H - alto;
      const r = Math.min(4, alto / 2);
      // Barra con las esquinas de arriba redondeadas y anclada a la base.
      const d = 'M' + x + ',' + (ARR + H) + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top +
        'H' + (x + BW - r) + 'Q' + (x + BW) + ',' + top + ' ' + (x + BW) + ',' + (top + r) + 'V' + (ARR + H) + 'Z';
      const tip = f.nombre + ' · ' + String(f.team).replace(/^TEAM\s+/i, '') + '\n' + f.total +
        (f.total === 1 ? ' transferencia' : ' transferencias') + ', ' + f.cerradas + (f.cerradas === 1 ? ' cerrada' : ' cerradas');
      svg += '<g class="trf-gb-barra" tabindex="0" role="img" aria-label="' + esc(tip.replace('\n', ': ')) + '">' +
        '<title>' + esc(tip) + '</title>' +
        '<rect class="trf-gb-hit" x="' + (x - GAP / 2) + '" y="' + ARR + '" width="' + (BW + GAP) + '" height="' + H + '"/>' +
        '<path d="' + d + '"/>' +
        '<text class="trf-gb-val" x="' + (x + BW / 2) + '" y="' + (top - 5) + '" text-anchor="middle">' + f.total + '</text>' +
        '<text class="trf-gb-nom" transform="translate(' + (x + BW / 2 + 4) + ',' + (ARR + H + 10) + ') rotate(-45)" text-anchor="end">' +
          esc(f.nombre.length > 16 ? f.nombre.slice(0, 15) + '…' : f.nombre) + '</text>' +
      '</g>';
    });
    box.innerHTML =
      '<div class="trf-gb-scroll"><svg class="trf-gb" width="' + ancho + '" height="' + (ARR + H + ABJ) + '" ' +
        'viewBox="0 0 ' + ancho + ' ' + (ARR + H + ABJ) + '" aria-label="Transferencias por agente">' + svg + '</svg></div>' +
      '<div class="trf-gb-pie">' +
        (ceros ? '<span>' + ceros + (ceros === 1 ? ' agente sin transferencias' : ' agentes sin transferencias') + ' ' + rk.cuando + '.</span>' : '<span></span>') +
        '<button type="button" class="trf-rank-ver" aria-haspopup="dialog">Ver como lista</button>' +
      '</div>';
    const btn = box.querySelector('.trf-rank-ver');
    btn.addEventListener('click', function () { abrirRankingTodos(btn); });
  }

  let anchoRank = 0;
  window.addEventListener('resize', function () {
    const box = panel && q('#trf-rank-body');
    if (!box || !COLA || !rankDatos.length) return;
    if (Math.abs(box.clientWidth - anchoRank) > 20) { anchoRank = box.clientWidth; pintarRanking(); }
  });

  /** «Ver todos»: ventana con el ranking completo del filtro elegido; la lista tiene su propio scroll. */
  function abrirRankingTodos(origenBtn) {
    const rk = rankingActual();
    const fondo = document.createElement('div');
    fondo.className = 'trf-dlg-fondo';
    fondo.innerHTML =
      '<div class="trf-dlg trf-dlg-rank" role="dialog" aria-modal="true" aria-labelledby="trf-rkt-t">' +
        '<div class="trf-dlg-rank-cab">' +
          '<div><h3 class="trf-dlg-t" id="trf-rkt-t">Transferencias por agente · ' + esc(rk.que) + '</h3>' +
          '<p class="trf-dlg-sub">' + rk.filas.length + ' agentes, ' + esc(rk.cuando) + '.</p></div>' +
          '<button type="button" class="trf-dlg-x" aria-label="Cerrar"><i class="ph ph-x" aria-hidden="true"></i></button>' +
        '</div>' +
        notaEmpate(rk) +
        '<div class="trf-rank-scroll" tabindex="0" aria-label="Lista de agentes">' + filasRanking(rk, rk.filas) + '</div>' +
      '</div>';
    function cerrar() {
      document.removeEventListener('keydown', onKey, true);
      fondo.remove();
      if (origenBtn && document.contains(origenBtn)) origenBtn.focus();
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } }
    fondo.addEventListener('click', function (e) { if (e.target === fondo) cerrar(); });
    fondo.querySelector('.trf-dlg-x').addEventListener('click', cerrar);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(fondo);
    fondo.querySelector('.trf-dlg-x').focus();
  }

  /** Buscador: busca en todas las fechas por nombre del cliente o teléfono (el backend
   *  respeta lo que cada rol puede ver). Vacío → vuelve a la tabla del periodo. */
  async function buscarVentas() {
    const texto = q('#trf-buscar').value.trim();
    const pedido = ++busqPedido;
    const box = q('#trf-hist-body');
    if (texto.length < 2) {
      busqueda = '';
      encontradas = [];
      pintarHistorial();
      return;
    }
    busqueda = texto;
    box.innerHTML = '<div class="trf-vacio">Buscando…</div>';
    const qs = new URLSearchParams({ seccion: ORIGEN, buscar: texto });
    try {
      const r = await fetch('/api/transferencias?' + qs);
      const j = await r.json();
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Error');
      if (pedido !== busqPedido) return;
      encontradas = j.transferencias || [];
      pintarHistorial();
    } catch (e) {
      if (pedido === busqPedido) box.innerHTML = '<div class="trf-vacio">No se pudo hacer la búsqueda</div>';
    }
  }

  async function cargarHistorial() {
    cargarRanking();
    const box = q('#trf-hist-body');
    const qs = new URLSearchParams(Object.assign({ seccion: ORIGEN }, rango()));
    if (!busqueda) box.innerHTML = '<div class="trf-vacio">Cargando…</div>';
    try {
      const r = await fetch('/api/transferencias?' + qs);
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Error');
      historial = j.transferencias || [];
    } catch (e) {
      q('#trf-kpis').innerHTML = '';
      if (!busqueda) box.innerHTML = '<div class="trf-vacio">No se pudieron cargar tus transferencias</div>';
      return;
    }
    if (busqueda) { pintarKpis(filtrarTipo(historial)); buscarVentas(); } else pintarHistorial();
  }

  function filtrarTipo(lista) {
    return filtroTipo ? lista.filter((f) => f.direccion_tipo === filtroTipo) : lista;
  }

  function usuarioSesion() {
    try { return JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || '{}') || {}; } catch (e) { return {}; }
  }
  function esSupervisor() { return /supervisor/i.test(String(usuarioSesion().role || '')); }
  function miUsuario() { return String(usuarioSesion().username || '').toLowerCase(); }

  // Gestión = ve y exporta TODAS las transferencias (roles Administrador / Back office;
  // el backend revalida con transferencias.ver_todas y responde 403 si no lo es).
  function esGestion() {
    const r = String(usuarioSesion().role || '').toLowerCase();
    return /admin/.test(r) || /back\s*office/.test(r) || r === 'bo';
  }

  // Status que puede tener una transferencia (para el diálogo de exportación): los de
  // RESULTADOS más «Sin cerrar» (sin resultado todavía).
  const EXPORT_ESTADOS = Object.keys(RESULTADOS)
    .map((k) => ({ k: k, label: RESULTADOS[k].label }))
    .concat([{ k: 'pendiente', label: 'Sin cerrar (pendiente)' }]);

  /** Diálogo: elegir qué status exportar y descargar el .xlsx del periodo y tipo actuales. */
  function abrirExportar() {
    const { desde, hasta } = rango();
    const dir = filtroTipo === 'recibida' ? 'recibidas' : 'enviadas';
    const fondo = document.createElement('div');
    fondo.className = 'trf-dlg-fondo';
    fondo.innerHTML =
      '<div class="trf-dlg trf-dlg-export" role="dialog" aria-modal="true" aria-labelledby="trf-exp-t">' +
        '<div class="trf-dlg-rank-cab">' +
          '<div><h3 class="trf-dlg-t" id="trf-exp-t">Exportar a Excel</h3>' +
          '<p class="trf-dlg-sub">' + dir + ' · ' + corta(desde) + ' al ' + corta(hasta) +
            '. Elige los status a incluir.</p></div>' +
          '<button type="button" class="trf-dlg-x" aria-label="Cerrar"><i class="ph ph-x" aria-hidden="true"></i></button>' +
        '</div>' +
        '<div class="trf-exp-body">' +
          '<label class="trf-exp-op trf-exp-todos"><input type="checkbox" id="trf-exp-todos" checked> <b>Todos</b></label>' +
          EXPORT_ESTADOS.map((e) =>
            '<label class="trf-exp-op"><input type="checkbox" class="trf-exp-est" value="' + esc(e.k) + '" checked> ' +
              esc(e.label) + '</label>').join('') +
        '</div>' +
        '<div class="trf-dlg-msg" id="trf-exp-msg" role="status" aria-live="polite"></div>' +
        '<div class="trf-dlg-pie">' +
          '<button type="button" class="trf-pausa-btn trf-exp-cancel">Cancelar</button>' +
          '<button type="button" class="trf-pausa-btn trf-exp-ok">Descargar Excel</button>' +
        '</div>' +
      '</div>';
    const ests = () => Array.prototype.slice.call(fondo.querySelectorAll('.trf-exp-est'));
    function cerrar() {
      document.removeEventListener('keydown', onKey, true);
      fondo.remove();
      const b = q('#trf-export'); if (b && document.contains(b)) b.focus();
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } }
    fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(); });
    fondo.querySelector('.trf-dlg-x').addEventListener('click', cerrar);
    fondo.querySelector('.trf-exp-cancel').addEventListener('click', cerrar);
    const todos = fondo.querySelector('#trf-exp-todos');
    todos.addEventListener('change', () => ests().forEach((c) => { c.checked = todos.checked; }));
    ests().forEach((c) => c.addEventListener('change', () => {
      todos.checked = ests().every((x) => x.checked);
    }));
    const okBtn = fondo.querySelector('.trf-exp-ok');
    okBtn.addEventListener('click', async () => {
      const estados = ests().filter((c) => c.checked).map((c) => c.value);
      const msg = fondo.querySelector('#trf-exp-msg');
      if (!estados.length) { msg.textContent = 'Elige al menos un status.'; return; }
      okBtn.disabled = true; msg.textContent = 'Generando Excel…';
      const qs = new URLSearchParams({ seccion: ORIGEN, tipo: filtroTipo, desde: desde, hasta: hasta, estados: estados.join(',') });
      try {
        const r = await fetch('/api/transferencias/export.xlsx?' + qs, { credentials: 'include' });
        if (!r.ok) throw new Error('No se pudo exportar (' + r.status + ')');
        const blob = await r.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'transferencias_' + ORIGEN + '_' + fechaISO(0) + '.xlsx';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        cerrar();
      } catch (e) {
        okBtn.disabled = false;
        msg.textContent = (e && e.message) || 'No se pudo exportar.';
      }
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(fondo);
    fondo.querySelector('.trf-dlg-x').focus();
  }

  /** KPIs del periodo y del filtro (enviadas / recibidas) que se ven en la tabla. */
  function pintarKpis(filas) {
    const n = { total: filas.length, pendiente: 0 };
    VIGENTES.forEach((k) => { n[k] = 0; });
    filas.forEach(function (f) {
      if (VIGENTES.indexOf(f.resultado) >= 0) n[f.resultado]++;
      else n.pendiente++;   // sin resultado o con un status antiguo
    });
    const pct = (v) => (n.total ? Math.round(v * 100 / n.total) : 0) + '% del total';
    // Monedero: transferencias del periodo y del filtro (enviadas / recibidas)
    // cerradas como venta completada. Cada línea (o venta, si no llegó a Líneas) vale lo que
    // fijó el backend al cerrarla según lo que tardó (valor_linea: $1 / $0.50 / $0.25).
    function monedero(lista) {
      let vendidas = 0, monto = 0;
      lista.forEach(function (f) {
        if (f.resultado !== 'completada') return;
        const l = f.lineas || 1;
        vendidas += l;
        monto += l * (f.valor_linea == null ? PAGO_POR_VENTA : f.valor_linea);
      });
      const conLineas = lista.some((f) => f.resultado === 'completada' && f.lineas);
      return { dinero: '$' + monto.toFixed(2), detalle: vendidas +
        (conLineas ? (vendidas === 1 ? ' línea' : ' líneas') : (vendidas === 1 ? ' venta' : ' ventas')) };
    }
    const cifras = [
      { cls: 'tot', v: n.total, label: n.total === 1 ? 'transferencia' : 'transferencias' },
      { cls: 'ok',  v: n.completada, label: n.completada === 1 ? 'cerrada como venta' : 'cerradas como venta' },
      { cls: 'pend', v: n.pendiente, label: 'sin resultado' },
    ];
    // Supervisores: también pasan líneas, así que ven dos monederos: el del team (todo lo
    // de la lista) y el suyo (solo lo que transfirió él). La moneda animada entra al suyo.
    const sup = esSupervisor();
    if (sup) {
      const team = monedero(filas);
      const mio = monedero(filas.filter((f) => String(f.created_by || '').toLowerCase() === miUsuario()));
      cifras.push({ cls: 'mon team', v: team.dinero, label: 'monedero del team · ' + team.detalle });
      cifras.push({ cls: 'mon', id: 'trf-monedero', v: mio.dinero, label: 'mi monedero · ' + mio.detalle });
    } else {
      const m = monedero(filas);
      cifras.push({ cls: 'mon', id: 'trf-monedero', v: m.dinero, label: 'en el monedero · ' + m.detalle });
    }
    // Barra de resultados: un tramo por resultado, proporcional a cuántas hay.
    const tramos = VIGENTES.map((k) => ({ cls: RESULTADOS[k].cls, label: RESULTADOS[k].label, v: n[k] }))
      .concat([{ cls: 'pend', label: 'Sin resultado', v: n.pendiente }]);
    q('#trf-kpis').innerHTML =
      '<div class="trf-cifras' + (sup ? ' con-team' : '') + '">' + cifras.map(function (c) {
        const esMon = c.cls.indexOf('mon') === 0;
        return '<p class="trf-cifra ' + c.cls + '"' + (c.id ? ' id="' + c.id + '"' : '') + '>' +
          (esMon ? MONEDERO_SVG : '') + '<b>' + c.v + '</b><span>' + esc(c.label) + '</span></p>';
      }).join('') + '</div>' +
      (n.total
        ? '<div class="trf-barra-res" role="img" aria-label="' + esc(tramos.filter((t) => t.v).map((t) => t.label + ': ' + t.v).join(', ')) + '">' +
            tramos.filter((t) => t.v).map(function (t) {
              return '<i class="' + t.cls + '" style="flex-grow:' + t.v + '" title="' + esc(t.label + ': ' + t.v) + '"></i>';
            }).join('') + '</div>' +
          '<ul class="trf-leyenda">' + tramos.map(function (t) {
            return '<li class="' + t.cls + (t.v ? '' : ' cero') + '"><i aria-hidden="true"></i>' + esc(t.label) + ' <b>' + t.v + '</b></li>';
          }).join('') + '</ul>'
        : '<p class="trf-sin-mov">No hay transferencias ' + (filtroTipo === 'recibida' ? 'recibidas ' : 'enviadas ') + textoPeriodo() + '.</p>');
  }

  const SIN_TEAM = (t) => String(t || '').replace(/^TEAM\s+/i, '').trim();
  function valoresFiltro(f) {
    return {
      team: [SIN_TEAM(f.created_by_team), SIN_TEAM(f.team_destino)],
      sup: [String(f.created_by_supervisor || '').trim(), String(f.destino_supervisor || '').trim()],
      agente: [String(f.created_by_nombre || f.created_by || '').trim(), String(f.agente_destino_nombre || '').trim()],
    };
  }
  /** Team / supervisor / agente: vale si coincide quien transfirió o quien recibió. */
  function filtrarLista(lista) {
    const t = q('#trf-f-team').value, sp = q('#trf-f-sup').value, ag = q('#trf-f-agente').value;
    if (!t && !sp && !ag) return lista;
    return lista.filter(function (f) {
      const v = valoresFiltro(f);
      return (!t || v.team.indexOf(t) >= 0) && (!sp || v.sup.indexOf(sp) >= 0) && (!ag || v.agente.indexOf(ag) >= 0);
    });
  }
  /** Opciones de los selectores con lo que hay en la lista (conserva lo elegido). */
  function llenarFiltros(lista) {
    [['#trf-f-team', 'team'], ['#trf-f-sup', 'sup'], ['#trf-f-agente', 'agente']].forEach(function (par) {
      const sel = q(par[0]), actual = sel.value, set = new Set();
      lista.forEach((f) => valoresFiltro(f)[par[1]].forEach((x) => { if (x) set.add(x); }));
      if (actual) set.add(actual);
      const ops = Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
      sel.innerHTML = '<option value="">Todos</option>' + ops.map((x) => '<option>' + esc(x) + '</option>').join('');
      sel.value = actual;
    });
  }

  /** Transferencias exitosas: enviadas del periodo cerradas como «Venta completada».
   *  Cada línea (o la venta, si no llegó a Líneas) vale valor_linea, que fija el backend al
   *  cerrarla según lo que tardó ($1 hasta el día 15, $0.50 hasta el 22, $0.25 después). */
  function pintarExitosas() {
    const box = q('#trf-exito-body');
    if (!box) return;
    const dinero = (n) => '$' + n.toFixed(2);
    const dia = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('es', { day: 'numeric', month: 'short' }); };
    const filas = historial
      .filter((f) => f.direccion_tipo === 'enviada' && f.resultado === 'completada')
      .map(function (f) {
        const l = f.lineas || 1, v = f.valor_linea == null ? PAGO_POR_VENTA : f.valor_linea;
        const tardo = f.resultado_at ? Math.max(0, Math.floor((new Date(f.resultado_at) - new Date(f.created_at)) / 86400000)) : null;
        return { f: f, lineas: l, conLineas: !!f.lineas, valor: v, total: l * v, tardo: tardo };
      })
      .sort((a, b) => String(b.f.resultado_at || b.f.created_at).localeCompare(String(a.f.resultado_at || a.f.created_at)));
    const suma = filas.reduce((m, x) => m + x.total, 0);
    const varios = new Set(filas.map((x) => String(x.f.created_by || '').toLowerCase())).size > 1;
    const quien = varios ? 'Se ganaron' : 'Ganaste';
    q('#trf-exito-sub').textContent = (varios ? 'Clientes transferidos' : 'Clientes que transferiste') + ' que terminaron en venta ' + textoPeriodo() + '.';

    // Resumen en palabras + la regla de pago, para que se entienda de dónde sale cada monto.
    q('#trf-exito-total').innerHTML = filas.length
      ? '<p class="trf-exito-titular">' + quien + ' <b>' + dinero(suma) + '</b> con ' + filas.length +
          (filas.length === 1 ? ' venta' : ' ventas') + ' ' + esc(textoPeriodo()) + '</p>' +
        '<p class="trf-exito-regla"><i class="ph ph-info" aria-hidden="true"></i> Cada línea vendida paga <b>$1.00</b> si el cliente se cierra en los primeros 15 días, ' +
          '<b>$0.50</b> hasta el día 22 y <b>$0.25</b> después.</p>'
      : '';
    if (!filas.length) {
      box.innerHTML = '<div class="trf-vacio">Todavía no tienes clientes cerrados como venta ' + esc(textoPeriodo()) +
        '. Cuando un cliente que transferiste se cierre, aparecerá aquí con lo que te paga.</div>';
      return;
    }
    box.innerHTML = '<ul class="trf-exito-lista">' + filas.map(function (x) {
      const f = x.f;
      const cuanto = x.conLineas ? x.lineas + (x.lineas === 1 ? ' línea' : ' líneas') + ' × ' + dinero(x.valor) : '1 venta × ' + dinero(x.valor);
      const plazo = x.tardo == null ? '' : x.tardo === 0 ? ' · se cerró el mismo día' : ' · se cerró en ' + x.tardo + (x.tardo === 1 ? ' día' : ' días');
      return '<li class="trf-exito-item">' +
          '<div class="trf-exito-info">' +
            '<p class="trf-exito-cliente">' + esc(f.nombre_cliente) + ' <span>' + esc(fmtTel(f.telefono)) + '</span></p>' +
            '<p class="trf-exito-paso">' +
              (varios ? 'Transferido por <b>' + esc(f.created_by_nombre || f.created_by) + '</b> el ' : 'Lo transferiste el ') + esc(dia(f.created_at)) +
              ' · lo cerró <b>' + esc(f.agente_destino_nombre || '') + '</b>' + (f.team_destino ? ' (' + esc(SIN_TEAM(f.team_destino)) + ')' : '') +
              (f.resultado_at ? ' el ' + esc(dia(f.resultado_at)) : '') +
            '</p>' +
            '<p class="trf-exito-calc">' + cuanto + esc(plazo) + '</p>' +
          '</div>' +
          '<p class="trf-exito-monto"><b>+' + dinero(x.total) + '</b><span>' + (varios ? 'para quien transfirió' : 'para ti') + '</span></p>' +
        '</li>';
    }).join('') + '</ul>';
  }

  function pintarHistorial() {
    const box = q('#trf-hist-body');
    setTimeout(revisarMonedas, 400);   // una vez por visita, ya con el monedero pintado
    // Los KPIs son siempre del periodo; la tabla, del periodo o de la búsqueda.
    pintarKpis(filtrarTipo(historial));
    pintarExitosas();
    const origen = busqueda ? encontradas : historial;
    llenarFiltros(filtrarTipo(origen));
    const filas = filtrarLista(filtrarTipo(origen));
    if (!filas.length) {
      box.innerHTML = '<div class="trf-vacio">' + (busqueda
        ? 'Ninguna transferencia coincide con «' + esc(busqueda) + '»'
        : 'Sin transferencias en este periodo') + '</div>';
      return;
    }
    box.innerHTML = (busqueda
        ? '<div class="trf-busq-nota">' + filas.length + (filas.length === 1 ? ' resultado' : ' resultados') +
          ' para «' + esc(busqueda) + '» en todas las fechas' + (filas.length >= 500 ? ' (se muestran los 500 más recientes)' : '') + '</div>'
        : '') +
      '<div class="trf-tabla-wrap"><table class="trf-tabla"><thead><tr>' +
      '<th>Fecha</th><th>Tipo</th><th>Cliente</th><th>Teléfono</th><th>Motivo</th><th>De</th><th>Para</th><th>Resultado</th><th>Protegido</th>' +
      '</tr></thead><tbody>' +
      filas.map((f) => {
        const env = f.direccion_tipo === 'enviada';
        return '<tr>' +
          '<td data-l="Fecha" class="trf-nw">' + esc(fmtFecha(f.created_at)) + '</td>' +
          '<td data-l="Tipo"><span class="trf-chip ' + (env ? 'env' : 'rec') + '">' + (env ? 'Enviada' : 'Recibida') + '</span></td>' +
          '<td data-l="Cliente">' + recorte(f.nombre_cliente, 'span') + recorte(f.direccion, 'small', 1) + '</td>' +
          '<td data-l="Teléfono" class="trf-nw">' + (f.protegida_otro ? '<span class="trf-oculto-dato">' + ICONOS.ICO_CANDADO + ' Protegido</span>' : esc(fmtTel(f.telefono))) + '</td>' +
          // Motivo largo: caja de alto fijo con scroll propio, para que la fila no crezca.
          '<td data-l="Motivo" class="trf-motivo"><div class="trf-motivo-txt" tabindex="0" aria-label="Motivo de la llamada">' + esc(f.motivo) + '</div></td>' +
          '<td data-l="De">' + recorte(f.created_by_nombre || f.created_by, 'span') + recorte(f.created_by_team || '', 'small', 1) + '</td>' +
          // Reasignada: arriba quien la recibió y debajo «Reasignado a» quien la tiene ahora.
          '<td data-l="Para">' + (f.reasignada_de
            ? recorte(f.reasignada_de, 'span') +
              '<small class="trf-reasig-nota" title="' + esc('Reasignada por ' + (f.reasignada_por || '') + ' · ' + fmtFecha(f.reasignada_at) + (f.reasignada_motivo ? '\n' + f.reasignada_motivo : '')) + '">' +
                '<i class="fas fa-right-left"></i> Reasignado a ' + esc(f.agente_destino_nombre || '') + '</small>' +
              recorte(f.team_destino, 'small', 1)
            : recorte(f.agente_destino_nombre, 'span') + recorte(f.team_destino, 'small', 1)) +
            (f.puede_reasignar ? '<button type="button" class="trf-res-btn trf-reasig-btn" data-trf-reasig="' + esc(f.id) + '" title="Pasar la transferencia al agente que cerró la venta">' +
              '<i class="fas fa-right-left"></i> Reasignar</button>' : '') + '</td>' +
          '<td data-l="Resultado" class="trf-res-cel">' + celdaResultado(f) + '</td>' +
          '<td data-l="Protegido" class="trf-prot-cel">' + celdaProtegido(f) + '</td>' +
        '</tr>';
      }).join('') +
      '</tbody></table></div>';
    box.querySelectorAll('[data-trf-res]').forEach(function (b) {
      b.addEventListener('click', function () {
        const f = origen.find((x) => String(x.id) === b.getAttribute('data-trf-res'));
        if (f) abrirResultado(f);
      });
    });
    box.querySelectorAll('[data-trf-tomar]').forEach(function (b) {
      b.dataset.ok = '1';
      b.addEventListener('click', function () { tomarTransferencia(b); });
    });
    box.querySelectorAll('[data-trf-reasig]').forEach(function (b) {
      b.addEventListener('click', function () {
        const f = origen.find((x) => String(x.id) === b.getAttribute('data-trf-reasig'));
        if (f) dialogoReasignar(f);
      });
    });
    box.querySelectorAll('[data-trf-lin]').forEach(function (b) {
      b.addEventListener('click', function () {
        const f = origen.find((x) => String(x.id) === b.getAttribute('data-trf-lin'));
        if (f) dialogoLineas([f], false);
      });
    });
  }

  // Iconos de línea (el subconjunto de Phosphor de la página no trae estos).
  const svgIco = (d) => '<svg class="trf-svg" viewBox="0 0 256 256" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
  const ICONOS = {
    ICO_CANDADO: svgIco('M56 104h144a8 8 0 0 1 8 8v96a8 8 0 0 1-8 8H56a8 8 0 0 1-8-8v-96a8 8 0 0 1 8-8Zm32 0V72a40 40 0 0 1 80 0v32'),
    ICO_ABIERTO: svgIco('M56 104h144a8 8 0 0 1 8 8v96a8 8 0 0 1-8 8H56a8 8 0 0 1-8-8v-96a8 8 0 0 1 8-8Zm32 0V72a40 40 0 0 1 76-17'),
    ICO_CHECK: svgIco('M40 144l56 56L216 80'),
    ICO_TOMAR: svgIco('M128 40v136m-48-48 48 48 48-48M48 216h160'),
    ICO_PAUSA: svgIco('M96 56v144M160 56v144'),
    ICO_PLAY: svgIco('M88 48v160l120-80Z'),
  };

  // ── Monedero: moneda que entra cuando una venta transferida se completa ──
  // Para quien transfirió, al entrar a esta página y una sola vez por venta
  // (GET monedas-pendientes → animación → POST monedas-vistas).
  const MONEDERO_SVG =
    '<svg class="trf-monedero-ic" viewBox="0 0 150 110" aria-hidden="true">' +
      '<path d="M14 30 Q14 14 30 14 H120 Q136 14 136 30 V36 H14 Z" fill="#004e6b"/>' +
      '<rect x="48" y="22" width="54" height="7" rx="3.5" fill="#00293a"/>' +
      '<rect x="6" y="32" width="138" height="74" rx="12" fill="#007098"/>' +
      '<rect x="14" y="40" width="122" height="58" rx="8" fill="none" stroke="#5fb2cf" stroke-width="2" stroke-dasharray="5 5" opacity=".7"/>' +
      '<rect x="112" y="58" width="32" height="22" rx="8" fill="#004e6b"/>' +
      '<circle cx="126" cy="69" r="5" fill="#f2b705" stroke="#c98a00" stroke-width="1.5"/>' +
    '</svg>';
  const MONEDA_SVG =
    '<svg viewBox="0 0 40 40" aria-hidden="true"><g class="trf-moneda-cara">' +
      '<circle cx="20" cy="20" r="18" fill="#f2b705" stroke="#c98a00" stroke-width="2.5"/>' +
      '<circle cx="20" cy="20" r="12.5" fill="none" stroke="#c98a00" stroke-width="1.5" opacity=".6"/>' +
      '<text x="20" y="25.5" text-anchor="middle" font-size="15" font-weight="700" fill="#8a5d00">$</text>' +
    '</g></svg>';
  let monedasRevisadas = false;

  // Administradores: la primera vez que entran a esta página tras la actualización ven una
  // demostración de la moneda (con su sonido) y del aviso de asignación (con su alerta).
  const DEMO_ADMIN = 'crm_demo_transferencias_20261031';
  async function demoAdmin() {
    let u = {};
    try { u = JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || '{}'); } catch (e) { /* sin usuario */ }
    if (!/admin/i.test(String(u.role || ''))) return;
    try { if (localStorage.getItem(DEMO_ADMIN)) return; localStorage.setItem(DEMO_ADMIN, '1'); } catch (e) { return; }
    await animarMoneda({ cliente: 'Ejemplo: así entra una venta al monedero', monto: 1 });
    await new Promise((r) => setTimeout(r, 500));
    if (window.CRMAvisoTransferencias) window.CRMAvisoTransferencias.demo();
  }

  async function revisarMonedas() {
    if (monedasRevisadas) return;
    monedasRevisadas = true;
    await demoAdmin();
    let ventas;
    try {
      const r = await fetch('/api/transferencias/monedas-pendientes');
      if (!r.ok) return;
      ventas = (await r.json()).ventas || [];
    } catch (e) { return; }
    if (!ventas.length) return;
    // El monedero arranca SIN las ventas nuevas que ya cuenta (las del periodo y filtro
    // que se ven) y cada moneda que entra suma la suya hasta llegar al total real.
    const visibles = new Set(filtrarTipo(historial).map((f) => String(f.id)));
    ventas.forEach((v) => { v.suma = visibles.has(String(v.id)); });
    const b = q('#trf-monedero b');
    const total = b ? parseFloat(b.textContent.replace(/[^0-9.]/g, '')) || 0 : 0;
    let actual = total - ventas.filter((v) => v.suma).reduce((t, v) => t + v.monto, 0);
    if (b) b.textContent = '$' + Math.max(0, actual).toFixed(2);
    const tandas = ventas.slice(0, 5);   // más de 5: una por venta sería eterno
    if (ventas.length > 5) {
      const resto = ventas.slice(5);
      tandas.push({ cliente: resto.length + ' ventas más', monto: resto.reduce((t, v) => t + v.monto, 0),
        suma: resto.some((v) => v.suma), montoSuma: resto.filter((v) => v.suma).reduce((t, v) => t + v.monto, 0) });
    }
    for (const v of tandas) {
      await animarMoneda(v, function () {   // al entrar la moneda: sube la cifra
        const sumar = v.montoSuma != null ? v.montoSuma : (v.suma ? v.monto : 0);
        if (b && sumar) { contarHasta(b, actual, actual + sumar, 600); actual += sumar; }
      });
    }
    if (b) b.textContent = '$' + total.toFixed(2);
    fetch('/api/transferencias/monedas-vistas', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ventas.map((v) => v.id) }) }).catch(function () {});
  }

  // Sonido de dinero (clin-clin de monedas + campanita de caja), sintetizado una vez como WAV
  // para un <audio>: el navegador deja sonar un <audio> al llegar desde un clic en el mismo
  // sitio. Si aun así lo bloquea, suena con el primer clic o tecla en la página.
  let sonidoDinero = null;
  function urlSonidoDinero() {
    if (sonidoDinero) return sonidoDinero;
    const sr = 22050, dur = 0.95, n = Math.floor(sr * dur), d = new Float32Array(n);
    const tono = (f, t0, largo, vol, caida) => {
      for (let i = Math.floor(t0 * sr), k = 0; k < largo * sr && i < n; i++, k++) {
        const t = k / sr;
        d[i] += vol * Math.exp(-t * caida) * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.76 * t));
      }
    };
    tono(2637, 0.00, 0.18, 0.30, 28);   // clin
    tono(3136, 0.07, 0.18, 0.26, 28);   // clin
    tono(2794, 0.15, 0.16, 0.18, 30);
    tono(1568, 0.28, 0.65, 0.30, 6);    // campanita de caja
    tono(2093, 0.28, 0.65, 0.22, 6);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const txt = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); txt(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
    sonidoDinero = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    return sonidoDinero;
  }
  function sonarDinero() {
    try {
      const a = new Audio(urlSonidoDinero());
      a.volume = 0.8;
      a.play().catch(function () {
        const luego = function () {
          document.removeEventListener('pointerdown', luego, true);
          document.removeEventListener('keydown', luego, true);
          new Audio(urlSonidoDinero()).play().catch(function () {});
        };
        document.addEventListener('pointerdown', luego, true);
        document.addEventListener('keydown', luego, true);
      });
    } catch (e) { /* sin audio */ }
  }

  function contarHasta(el, desde, hasta, ms) {
    const t0 = performance.now();
    (function paso(t) {
      const p = Math.min(1, (t - t0) / ms);
      el.textContent = '$' + (desde + (hasta - desde) * (1 - Math.pow(1 - p, 3))).toFixed(2);
      if (p < 1) requestAnimationFrame(paso);
    })(t0);
  }

  function animarMoneda(v, alEntrar) {
    return new Promise(function (listo) {
      const caja = q('#trf-monedero');
      if (!caja) { listo(); return; }
      const ic = caja.querySelector('.trf-monedero-ic');
      const moneda = document.createElement('span');
      moneda.className = 'trf-moneda';
      moneda.innerHTML = MONEDA_SVG;
      const suma = document.createElement('span');
      suma.className = 'trf-moneda-suma';
      suma.textContent = '+$' + Number(v.monto || 0).toFixed(2) + ' · ' + (v.cliente || 'Venta completada');
      caja.appendChild(moneda);
      caja.appendChild(suma);
      const sinMov = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(function () {                    // la moneda entra por la ranura
        if (ic) { ic.classList.remove('rebota'); void ic.offsetWidth; ic.classList.add('rebota'); }
        suma.classList.add('sube');
        sonarDinero();
        if (alEntrar) alEntrar();
      }, sinMov ? 0 : 650);
      setTimeout(function () { moneda.remove(); suma.remove(); listo(); }, sinMov ? 1200 : 1700);
    });
  }

  // ── Protección de 24 h ─────────────────────────────────────────
  /** Celda «Protegido»: cuenta regresiva con candado mientras el agente asignado tiene la
   *  transferencia para él; «Libre» si venció sin resultado; «Gestionada» si ya lo tiene. */
  function celdaProtegido(f) {
    if (f.resultado) return '<span class="trf-prot gest">' + ICONOS.ICO_CHECK + ' Gestionada</span>';
    if (f.libre || !f.protegido_hasta) return chipLibre(f.id, f.tomable);
    return '<span class="trf-prot on" data-hasta="' + esc(f.protegido_hasta) + '"' + (f.tomable ? ' data-tomable="' + esc(f.id) + '"' : '') +
      ' title="Protegida para ' + esc(f.agente_destino_nombre || '') + '">' +
      ICONOS.ICO_CANDADO + ' <b>' + restante(f.protegido_hasta) + '</b></span>';
  }

  /** Candado abierto. Si el agente puede tomarla, el contador es un botón: al presionarlo
   *  se le asigna y vuelven a correr las 24 h. */
  function chipLibre(id, tomable) {
    return tomable
      ? '<button type="button" class="trf-prot libre trf-tomar" data-trf-tomar="' + esc(id) + '" title="Tomar esta transferencia: se te asigna y tienes 24 h">' +
          ICONOS.ICO_ABIERTO + ' 00:00:00</button>'
      : '<span class="trf-prot libre">' + ICONOS.ICO_ABIERTO + ' Libre</span>';
  }

  async function tomarTransferencia(b) {
    b.disabled = true;
    try {
      const r = await fetch('/api/transferencias/' + b.dataset.trfTomar + '/tomar', { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo tomar');
      mensaje('ok', j.message || 'La tomaste');
      cargarHistorial();
    } catch (e) {
      b.disabled = false;
      mensaje('err', e.message);
      cargarHistorial();
    }
  }

  function restante(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (ms <= 0) return '00:00:00';
    const t = Math.floor(ms / 1000), p = (n) => String(n).padStart(2, '0');
    return p(Math.floor(t / 3600)) + ':' + p(Math.floor(t / 60) % 60) + ':' + p(t % 60);
  }

  // Un solo reloj para todas las cuentas regresivas de la página.
  setInterval(function () {
    if (!panel || document.hidden) return;
    let vencio = false;
    panel.querySelectorAll('.trf-prot.on[data-hasta]').forEach(function (el) {
      const ms = new Date(el.dataset.hasta).getTime() - Date.now();
      if (ms <= 0) {
        el.outerHTML = chipLibre(el.dataset.tomable, !!el.dataset.tomable);
        vencio = true;
      } else {
        const b = el.querySelector('b');
        if (b) b.textContent = restante(el.dataset.hasta);
      }
    });
    if (vencio) panel.querySelectorAll('[data-trf-tomar]').forEach(function (b) {
      if (!b.dataset.ok) { b.dataset.ok = '1'; b.addEventListener('click', function () { tomarTransferencia(b); }); }
    });
  }, 1000);

  /** Texto de la tabla recortado a 2 líneas (o 1) con «…», para que un texto largo no
   *  estire la fila; el completo sale al pasar el mouse. */
  function recorte(txt, tag, lineas) {
    const t = String(txt == null ? '' : txt);
    if (!t) return '';
    return '<' + tag + ' class="trf-recorte' + (lineas === 1 ? ' l1' : '') + '" title="' + esc(t) + '">' + esc(t) + '</' + tag + '>';
  }

  function celdaResultado(f) {
    const r = RESULTADOS[f.resultado];
    // Nota, quién lo registró y cuándo van en el title de la etiqueta: así la celda tiene
    // siempre el mismo alto (etiqueta + botón) aunque la nota sea larga.
    const detalle = [f.resultado_nota, f.resultado_por ? f.resultado_por + ' · ' + fmtFecha(f.resultado_at) : '']
      .filter(Boolean).join('\n');
    const etiqueta = r ? r.label : 'Pendiente';
    let html = '<span class="trf-res-linea">' +
      '<span class="trf-res ' + (r ? r.cls : 'pend') + '" title="' + esc(etiqueta + (detalle ? '\n' + detalle : '')) + '">' +
        '<i class="fas ' + (r ? r.ic : 'fa-hourglass-half') + '"></i> ' + esc(etiqueta) + (detalle ? ' <i class="ph ph-note trf-res-hay-nota" aria-label="Tiene nota"></i>' : '') + '</span>' +
      (f.lineas ? '<small class="trf-res-lin" title="Líneas vendidas">' + f.lineas + (f.lineas === 1 ? ' línea' : ' líneas') + '</small>'
        : faltanLineas(f) ? '<small class="trf-falta trf-res-lin" title="Faltan las líneas"><i class="fas fa-triangle-exclamation"></i> Líneas</small>' : '') +
      (f.captura_url ? '<a class="trf-res-cap-ic" href="' + esc(f.captura_url) + '" target="_blank" rel="noopener" title="Ver captura" aria-label="Ver captura de la venta"><i class="fas fa-image"></i></a>' : '') +
    '</span>';
    if (f.puede_lineas && !f.puede_registrar) {
      html += '<button type="button" class="trf-res-btn" data-trf-lin="' + esc(f.id) + '" title="Indicar la cantidad de líneas vendidas">' +
        '<i class="fas fa-list-ol"></i> Indicar líneas</button>';
    }
    if (f.puede_registrar) {
      html += '<button type="button" class="trf-res-btn" data-trf-res="' + esc(f.id) + '" title="Registrar el resultado de la transferencia">' +
        '<i class="fas fa-pen-to-square"></i> ' + (f.resultado ? 'Actualizar' : 'Registrar') + '</button>';
    }
    return html;
  }

  // ── Diálogo de resultado ───────────────────────────────────────
  let dlg = null;          // <div class="trf-dlg-fondo">
  let dlgFila = null;      // transferencia que se está cerrando
  let dlgArchivo = null;   // File de la captura elegida o pegada
  let dlgPreview = null;   // object URL de la vista previa

  function crearDialogo() {
    dlg = document.createElement('div');
    dlg.className = 'trf-dlg-fondo trf-oculto';
    dlg.innerHTML =
      '<form class="trf-dlg" role="dialog" aria-modal="true" aria-labelledby="trf-dlg-t" novalidate>' +
        '<h3 class="trf-dlg-t" id="trf-dlg-t">Resultado de la transferencia</h3>' +
        '<p class="trf-dlg-sub" id="trf-dlg-sub"></p>' +
        '<fieldset class="trf-dlg-ops"><legend>Status <span class="trf-req">*</span></legend>' +
          VIGENTES.map(function (k) {
            const r = RESULTADOS[k];
            return '<label class="trf-op ' + r.cls + '"><input type="radio" name="trf-res" value="' + k + '">' +
              '<i class="fas ' + r.ic + '"></i><span>' + esc(r.label) + '</span></label>';
          }).join('') +
        '</fieldset>' +
        '<div class="trf-field trf-oculto" id="trf-lineas-campo">' +
          '<label for="trf-lineas">Cantidad de líneas <span class="trf-req" id="trf-lineas-req">*</span></label>' +
          '<select id="trf-lineas"><option value="">Selecciona</option>' +
            Array.from({ length: MAX_LINEAS }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('') +
          '</select>' +
          '<small class="trf-dlg-ayuda">Obligatoria para "Venta completada": se paga por línea al agente que transfirió ($1 si se cierra dentro de 15 días, $0.50 hasta el día 22, $0.25 después).</small>' +
        '</div>' +
        '<div class="trf-field">' +
          '<label>Captura de la venta <span class="trf-req" id="trf-cap-req">*</span></label>' +
          '<label class="trf-drop" tabindex="0">' +
            '<input type="file" accept="image/*" id="trf-cap-in" hidden>' +
            '<span class="trf-drop-txt"><i class="fas fa-cloud-arrow-up"></i> Elige la imagen o pégala aquí con Ctrl+V</span>' +
            '<img class="trf-drop-img trf-oculto" alt="Vista previa de la captura">' +
          '</label>' +
          '<small class="trf-dlg-ayuda" id="trf-cap-ayuda"></small>' +
        '</div>' +
        '<div class="trf-field">' +
          '<label for="trf-res-nota">Nota (opcional)</label>' +
          '<textarea id="trf-res-nota" maxlength="500" placeholder="Ej. el cliente pidió que le llamen el viernes"></textarea>' +
        '</div>' +
        '<div class="trf-msg" role="status" aria-live="polite"></div>' +
        '<div class="trf-dlg-acc">' +
          '<button type="button" class="trf-btn-sec" data-trf-cerrar>Cancelar</button>' +
          '<button type="submit" class="trf-btn"><i class="fas fa-floppy-disk"></i> Guardar resultado</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(dlg);

    const d = (sel) => dlg.querySelector(sel);
    d('form').addEventListener('submit', guardarResultado);
    d('[data-trf-cerrar]').addEventListener('click', cerrarResultado);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) cerrarResultado(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && dlg && !dlg.classList.contains('trf-oculto')) cerrarResultado();
    });
    dlg.querySelectorAll('input[name="trf-res"]').forEach(function (r) {
      r.addEventListener('change', pintarRequisitoCaptura);
    });
    d('#trf-cap-in').addEventListener('change', function (e) { elegirCaptura(e.target.files[0]); });
    d('.trf-drop').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d('#trf-cap-in').click(); }
    });
    dlg.addEventListener('paste', function (e) {
      const it = Array.prototype.find.call((e.clipboardData || {}).items || [], (x) => x.type.indexOf('image/') === 0);
      if (it) { e.preventDefault(); elegirCaptura(it.getAsFile()); }
    });
  }

  function msgDlg(tipo, texto) {
    const el = dlg.querySelector('.trf-msg');
    el.className = 'trf-msg ' + tipo;
    el.textContent = texto;
  }

  function elegirCaptura(file) {
    if (!file) return;
    if (file.type.indexOf('image/') !== 0) { msgDlg('err', 'La captura debe ser una imagen'); return; }
    if (file.size > 10 * 1024 * 1024) { msgDlg('err', 'La imagen supera 10 MB'); return; }
    dlgArchivo = file;
    if (dlgPreview) URL.revokeObjectURL(dlgPreview);
    dlgPreview = URL.createObjectURL(file);
    const img = dlg.querySelector('.trf-drop-img');
    img.src = dlgPreview;
    img.classList.remove('trf-oculto');
    dlg.querySelector('.trf-drop-txt').innerHTML = '<i class="fas fa-rotate"></i> Cambiar imagen';
    msgDlg('', '');
  }

  function resultadoElegido() {
    const r = dlg.querySelector('input[name="trf-res"]:checked');
    return r ? r.value : '';
  }

  /** Las transferencias que llegaron a Líneas muestran la cantidad de líneas; solo la
   *  venta completada la exige (y es la única que la guarda). */
  function llegoALineas() {
    return !!dlgFila && dlgFila.seccion_origen === 'residencial';
  }
  function pideLineas() {
    return resultadoElegido() === 'completada' && llegoALineas();
  }

  function pintarRequisitoCaptura() {
    dlg.querySelector('#trf-lineas-campo').classList.toggle('trf-oculto', !llegoALineas());
    dlg.querySelector('#trf-lineas-req').style.visibility = pideLineas() ? 'visible' : 'hidden';
    const obligatoria = resultadoElegido() === 'completada' && !(dlgFila && dlgFila.captura_url);
    dlg.querySelector('#trf-cap-req').style.visibility = obligatoria ? 'visible' : 'hidden';
    dlg.querySelector('#trf-cap-ayuda').textContent = dlgFila && dlgFila.captura_url
      ? 'Ya hay una captura guardada; sube otra solo si quieres reemplazarla.'
      : 'Obligatoria para "Venta completada".';
  }

  function abrirResultado(f) {
    if (!dlg) crearDialogo();
    dlgFila = f;
    dlgArchivo = null;
    if (dlgPreview) { URL.revokeObjectURL(dlgPreview); dlgPreview = null; }
    dlg.querySelector('form').reset();
    dlg.querySelector('.trf-drop-img').classList.add('trf-oculto');
    dlg.querySelector('.trf-drop-txt').innerHTML = '<i class="fas fa-cloud-arrow-up"></i> Elige la imagen o pégala aquí con Ctrl+V';
    dlg.querySelector('#trf-dlg-sub').textContent = f.nombre_cliente + ' · ' + fmtTel(f.telefono);
    if (f.resultado) {
      const r = dlg.querySelector('input[name="trf-res"][value="' + f.resultado + '"]');
      if (r) r.checked = true;
    }
    dlg.querySelector('#trf-res-nota').value = f.resultado_nota || '';
    dlg.querySelector('#trf-lineas').value = f.lineas ? String(f.lineas) : '';
    msgDlg('', '');
    pintarRequisitoCaptura();
    dlg.classList.remove('trf-oculto');
    const primero = dlg.querySelector('input[name="trf-res"]:checked') || dlg.querySelector('input[name="trf-res"]');
    primero.focus();
  }

  function cerrarResultado() {
    if (!dlg) return;
    dlg.classList.add('trf-oculto');
    if (dlgPreview) { URL.revokeObjectURL(dlgPreview); dlgPreview = null; }
    dlgFila = null;
    dlgArchivo = null;
  }

  async function guardarResultado(ev) {
    ev.preventDefault();
    const resultado = resultadoElegido();
    if (!resultado) { msgDlg('err', 'Elige el status'); return; }
    const lineas = pideLineas() ? parseInt(dlg.querySelector('#trf-lineas').value, 10) || 0 : null;
    if (lineas === 0) {
      msgDlg('err', 'Elige la cantidad de líneas vendidas');
      dlg.querySelector('#trf-lineas').focus();
      return;
    }
    if (resultado === 'completada' && !dlgArchivo && !dlgFila.captura_url) {
      msgDlg('err', 'Sube la captura donde se ve la venta cerrada');
      return;
    }
    const btn = dlg.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      let capturaUrl = null;
      if (dlgArchivo) {
        msgDlg('', '');
        const fd = new FormData();
        fd.append('file', dlgArchivo, dlgArchivo.name || 'captura.png');
        const up = await fetch('/api/files/upload', { method: 'POST', body: fd });
        const uj = await up.json().catch(() => ({}));
        if (!up.ok || !uj.data) throw new Error(typeof uj.detail === 'string' ? uj.detail : 'No se pudo subir la captura');
        capturaUrl = uj.data.url;
      }
      const r = await fetch('/api/transferencias/' + encodeURIComponent(dlgFila.id) + '/resultado', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resultado: resultado,
          captura_url: capturaUrl,
          nota: dlg.querySelector('#trf-res-nota').value.trim(),
          lineas: lineas,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo guardar el resultado');
      cerrarResultado();
      cargarHistorial();
      // Venta cerrada: celebración navideña (js/componentes/guirnalda-navidad.js; solo en temporada).
      if (resultado === 'completada' && window.celebrarVenta) window.celebrarVenta();
    } catch (e) {
      msgDlg('err', e.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ── Aviso: ventas completadas sin cantidad de líneas ───────────
  function faltanLineas(f) {
    return f.resultado === 'completada' && f.seccion_origen === 'residencial' && !f.lineas;
  }

  /** Bloquea la página hasta que el agente de Líneas indique las líneas de cada venta
   *  completada que recibió sin ellas (registradas antes de existir el campo). */
  async function avisoLineasPendientes() {
    let filas;
    try {
      const r = await fetch('/api/transferencias/lineas-pendientes');
      const j = await r.json();
      if (!r.ok) return;
      filas = j.transferencias || [];
    } catch (e) { return; }
    if (filas.length) dialogoLineas(filas, true);
  }

  /** Diálogo para indicar las líneas de una o varias ventas completadas. Obligatorio (el
   *  aviso) no se puede cerrar; si no, lleva Cancelar (botón "Indicar líneas" de la fila). */
  // ── Reasignar: pasa la transferencia al agente que de verdad cerró la venta ──
  // Solo supervisores y administración (el servidor lo vuelve a comprobar).
  async function dialogoReasignar(f) {
    const fondo = document.createElement('div');
    fondo.className = 'trf-dlg-fondo';
    fondo.innerHTML =
      '<form class="trf-dlg" role="dialog" aria-modal="true" aria-labelledby="trf-reasig-t" novalidate>' +
        '<h3 class="trf-dlg-t" id="trf-reasig-t"><i class="fas fa-right-left"></i> Reasignar transferencia</h3>' +
        '<p class="trf-dlg-sub">' + esc(f.nombre_cliente || '') + ' · hoy la tiene <b>' + esc(f.agente_destino_nombre || 'nadie') + '</b>' +
          (f.resultado ? ' (' + esc((RESULTADOS[f.resultado] || {}).label || f.resultado) + ')' : '') +
          '. Pásala al agente que cerró la venta: el resultado y la venta cuentan para él.</p>' +
        '<div class="trf-field"><label for="trf-reasig-ag">Agente que la cerró</label><select id="trf-reasig-ag" data-trf-reasig-ag required><option value="">Cargando agentes…</option></select></div>' +
        '<div class="trf-field trf-reasig-mot"><label for="trf-reasig-mot">Motivo (opcional)</label><input id="trf-reasig-mot" type="text" maxlength="300" data-trf-reasig-mot placeholder="Ej.: el cliente volvió a llamar y la cerró otro agente"></div>' +
        '<div class="trf-msg" role="status" aria-live="polite"></div>' +
        '<div class="trf-dlg-acc">' +
          '<button type="button" class="trf-btn-sec" data-trf-cerrar>Cancelar</button>' +
          '<button type="submit" class="trf-btn" disabled><i class="fas fa-right-left"></i> Reasignar</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(fondo);
    const cerrar = () => fondo.remove();
    fondo.querySelector('[data-trf-cerrar]').addEventListener('click', cerrar);
    fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(); });
    fondo.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
    const sel = fondo.querySelector('[data-trf-reasig-ag]');
    const msg = fondo.querySelector('.trf-msg');
    const btn = fondo.querySelector('button[type="submit"]');
    sel.focus();
    try {
      const r = await fetch('/api/transferencias/' + encodeURIComponent(f.id) + '/candidatos');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudieron cargar los agentes');
      const teams = j.teams || [];
      sel.innerHTML = '<option value="">' + (teams.length ? 'Elige el agente' : 'No hay agentes disponibles') + '</option>' +
        teams.map(function (t) {
          return '<optgroup label="' + esc(t.team) + '">' + t.agentes.map(function (a) {
            return '<option value="' + esc(a.id) + '">' + esc(a.nombre) + '</option>';
          }).join('') + '</optgroup>';
        }).join('');
      btn.disabled = !teams.length;
    } catch (e) {
      sel.innerHTML = '<option value="">—</option>';
      msg.className = 'trf-msg err';
      msg.textContent = e.message;
    }
    fondo.querySelector('form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (!sel.value) { msg.className = 'trf-msg err'; msg.textContent = 'Elige el agente que cerró la venta'; sel.focus(); return; }
      btn.disabled = true;
      msg.className = 'trf-msg';
      try {
        const r = await fetch('/api/transferencias/' + encodeURIComponent(f.id) + '/reasignar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agente_id: parseInt(sel.value, 10), motivo: fondo.querySelector('[data-trf-reasig-mot]').value.trim() || null }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo reasignar');
        cerrar();
        mensaje('ok', j.message || 'Transferencia reasignada');
        cargarHistorial();
        if (typeof cargarRanking === 'function') cargarRanking();
      } catch (e) {
        btn.disabled = false;
        msg.className = 'trf-msg err';
        msg.textContent = e.message;
      }
    });
  }

  function dialogoLineas(filas, obligatorio) {

    const fondo = document.createElement('div');
    fondo.className = 'trf-dlg-fondo';
    const opciones = '<option value="">Líneas</option>' +
      Array.from({ length: MAX_LINEAS }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('');
    fondo.innerHTML =
      '<form class="trf-dlg trf-aviso" role="alertdialog" aria-modal="true" aria-labelledby="trf-aviso-t" aria-describedby="trf-aviso-sub" novalidate>' +
        '<h3 class="trf-dlg-t" id="trf-aviso-t"><i class="fas fa-triangle-exclamation"></i> Completa la cantidad de líneas</h3>' +
        '<p class="trf-dlg-sub" id="trf-aviso-sub">' + (obligatorio
          ? 'Tienes ' + filas.length + (filas.length === 1 ? ' venta completada' : ' ventas completadas') + ' de transferencias sin la cantidad de líneas. '
          : 'Esta venta completada no tiene la cantidad de líneas. ') +
          'Se paga por línea al agente que transfirió: indica las líneas de cada cliente para recalcularlo.</p>' +
        '<ul class="trf-aviso-lista">' + filas.map(function (f) {
          return '<li class="trf-aviso-fila">' +
            '<div class="trf-aviso-cli"><b>' + esc(f.nombre_cliente) + '</b>' +
              '<small>' + esc(fmtTel(f.telefono)) + ' · ' + esc(fmtFecha(f.created_at)) + '</small>' +
              '<small>Transferida por ' + esc(f.created_by_nombre || '') +
                (f.agente_destino_nombre ? ' a ' + esc(f.agente_destino_nombre) : '') + '</small>' +
              (f.captura_url ? '<a class="trf-res-cap" href="' + esc(f.captura_url) + '" target="_blank" rel="noopener"><i class="fas fa-image"></i> Ver captura</a>' : '') +
            '</div>' +
            '<select data-trf-lineas="' + esc(f.id) + '" aria-label="Cantidad de líneas de ' + esc(f.nombre_cliente) + '">' + opciones + '</select>' +
          '</li>';
        }).join('') + '</ul>' +
        '<div class="trf-msg" role="status" aria-live="polite"></div>' +
        '<div class="trf-dlg-acc">' +
          (obligatorio ? '' : '<button type="button" class="trf-btn-sec" data-trf-cerrar>Cancelar</button>') +
          '<button type="submit" class="trf-btn"><i class="fas fa-floppy-disk"></i> Guardar líneas</button>' +
        '</div>' +
      '</form>';
    document.body.appendChild(fondo);
    if (obligatorio) {
      // Sin Cancelar ni cierre con Esc o clic fuera: es obligatorio.
      fondo.addEventListener('keydown', function (e) { if (e.key === 'Escape') e.stopPropagation(); }, true);
    } else {
      fondo.querySelector('[data-trf-cerrar]').addEventListener('click', () => fondo.remove());
      fondo.addEventListener('click', (e) => { if (e.target === fondo) fondo.remove(); });
      fondo.addEventListener('keydown', (e) => { if (e.key === 'Escape') fondo.remove(); });
    }
    const msg = fondo.querySelector('.trf-msg');
    fondo.querySelector('select').focus();

    fondo.querySelector('form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      const sels = Array.prototype.slice.call(fondo.querySelectorAll('[data-trf-lineas]'));
      const vacio = sels.find((x) => !x.value);
      if (vacio) {
        msg.className = 'trf-msg err';
        msg.textContent = 'Indica la cantidad de líneas de todos los clientes';
        vacio.focus();
        return;
      }
      const btn = fondo.querySelector('button[type="submit"]');
      btn.disabled = true;
      msg.className = 'trf-msg';
      try {
        for (const sel of sels) {
          const r = await fetch('/api/transferencias/' + encodeURIComponent(sel.getAttribute('data-trf-lineas')) + '/lineas', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lineas: parseInt(sel.value, 10) }),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudieron guardar las líneas');
          sel.closest('li').remove();   // guardada: si falla otra, no se reenvía
        }
        fondo.remove();
        cargarHistorial();
      } catch (e) {
        msg.className = 'trf-msg err';
        msg.textContent = e.message;
        btn.disabled = false;
      }
    });
  }

  function mensaje(tipo, texto) {
    const el = q('.trf-msg');
    el.className = 'trf-msg ' + tipo;
    el.textContent = texto;
  }

  async function cargarDestinos() {
    const sel = q('#trf-team');
    if (!sel) return;   // con cola no se elige destino
    try {
      const r = await fetch('/api/transferencias/destinos?origen=' + ORIGEN);
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Error');
      destinos = j.teams || [];
    } catch (e) {
      destinos = null;   // se reintenta la próxima vez que se abra la pestaña
      sel.innerHTML = '<option value="">No se pudieron cargar los teams</option>';
      return;
    }
    sel.innerHTML = '<option value="">Selecciona un team</option>' +
      destinos.map((t) => '<option value="' + esc(t.team) + '">' + esc(t.team) + '</option>').join('');
  }

  function onTeamChange() {
    const sel = q('#trf-agente');
    if (!sel) return;
    const t = (destinos || []).find((x) => x.team === q('#trf-team').value);
    if (!t) {
      sel.innerHTML = '<option value="">Primero elige un team</option>';
      sel.disabled = true;
      return;
    }
    sel.innerHTML = '<option value="">Selecciona el agente</option>' +
      t.agentes.map((a) => '<option value="' + a.id + '">' + esc(a.nombre) + '</option>').join('');
    sel.disabled = false;
  }

  async function onSubmit(ev) {
    ev.preventDefault();
    const tel = q('#trf-telefono').value.replace(/\D/g, '');
    if (tel.length < 7 || tel.length > 15) {
      mensaje('err', 'Número de teléfono inválido');
      q('#trf-telefono').focus();
      return;
    }
    const body = {
      origen: ORIGEN,
      telefono: tel,
      motivo: q('#trf-motivo').value.trim(),
      nombre_cliente: q('#trf-nombre').value.trim(),
      direccion: q('#trf-direccion').value.trim(),
      team_destino: COLA ? '' : q('#trf-team').value,
      agente_destino_id: COLA ? 0 : parseInt(q('#trf-agente').value, 10) || 0,
    };
    if (!body.motivo || !body.nombre_cliente || !body.direccion || (!COLA && (!body.team_destino || !body.agente_destino_id))) {
      mensaje('err', 'Completa todos los campos');
      return;
    }
    const btn = q('.trf-btn');
    btn.disabled = true;
    try {
      const r = await fetch('/api/transferencias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo guardar');
      q('form.trf-form').reset();
      onTeamChange();
      mensaje('ok', COLA && j.agente
        ? 'Transferencia registrada y asignada a ' + j.agente + ' (' + String(j.team || '').replace(/^TEAM\s+/i, '') + ').'
        : 'Transferencia registrada');
      cargarHistorial();
      if (COLA) cargarCola();
    } catch (e) {
      mensaje('err', e.message);
    } finally {
      btn.disabled = false;
    }
  }

  // ── Cola de agentes de la sección que recibe ───────────────────
  // Lista vertical: el primero recibe la próxima transferencia y, al recibirla, baja al
  // final. Cada fila se identifica por el id del agente, así al cambiar el orden las filas
  // se deslizan a su nuevo lugar (técnica FLIP) en vez de redibujarse de golpe.
  let colaTimer = null;
  let colaPausar = false;    // JONATHAN F y administradores: pausa
  let colaPedido = 0;
  const sinAnimar = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function haceCuanto(iso) {
    if (!iso) return 'Sin transferencias aún';
    const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (min < 1) return 'Recibió hace un momento';
    if (min < 60) return 'Recibió hace ' + min + ' min';
    const h = Math.floor(min / 60);
    if (h < 24) return 'Recibió hace ' + h + ' h';
    return 'Recibió hace ' + Math.floor(h / 24) + ' d';
  }

  async function cargarCola() {
    const lista = q('#trf-cola-lista');
    if (!lista) return;
    const pedido = ++colaPedido;
    let agentes;
    try {
      const r = await fetch('/api/transferencias/cola?seccion=' + DESTINO);
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Error');
      agentes = j.agentes || [];
      colaPausar = !!j.puede_pausar;
    } catch (e) {
      if (pedido === colaPedido && !lista.children.length) {
        lista.innerHTML = '<li class="trf-cola-vacia">No se pudo cargar la cola.</li>';
      }
      return;
    }
    if (pedido !== colaPedido) return;
    pintarCola(lista, agentes);
  }

  // Status del agente: solo DISPO (y sin pausa) recibe transferencias.
  const ESTADOS = [['dispo', 'DISPO'], ['launch', 'LUNCH'], ['no_dispo', 'NO DISPO']];
  function recibe(a) { return !a.pausado && (a.estado || 'dispo') === 'dispo'; }
  function tagEstado(a) {
    if (a.pausado) return '<span class="trf-cola-tag pausa">En pausa</span>';
    if (a.estado === 'launch') return '<span class="trf-cola-tag est-launch">LUNCH</span>';
    if (a.estado === 'no_dispo') return '<span class="trf-cola-tag est-nodispo">NO DISPO</span>';
    return '';
  }
  /** JONATHAN F y administradores: cambiar el status de cualquier agente desde su fila. */
  function selEstadoFila(a) {
    return '<select class="trf-estado-sel" data-estado-id="' + a.id + '" aria-label="Status de ' + esc(a.nombre) + '">' +
      ESTADOS.map((e) => '<option value="' + e[0] + '"' + ((a.estado || 'dispo') === e[0] ? ' selected' : '') + '>' + e[1] + '</option>').join('') +
      '</select>';
  }
  async function cambiarEstado(estado, id) {
    try {
      const r = await fetch('/api/transferencias/cola/estado', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(id ? { estado: estado, id: id } : { estado: estado }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo cambiar el status');
    } catch (e) { mensaje('err', e.message); }
    cargarMiCola();
    cargarCola();
  }
  function enlazarEstadoFila(lista) {
    lista.querySelectorAll('[data-estado-id]').forEach(function (sel) {
      sel.addEventListener('change', function () { sel.disabled = true; cambiarEstado(sel.value, parseInt(sel.dataset.estadoId, 10)); });
    });
  }

  function pintarCola(lista, agentes) {
    const asigna = q('#trf-asigna');
    const btn = q('.trf-btn');
    // Solo los conectados: un agente desconectado no puede recibir transferencias.
    agentes = agentes.filter((a) => a.conectado !== false);
    // En pausa: siguen en la lista con su lugar, pero la transferencia va al primero sin pausa.
    if (!agentes.some(recibe)) {
      if (!agentes.length) lista.innerHTML = '<li class="trf-cola-vacia">Ningún agente de ' + esc(DESTINO_LABEL) + ' está conectado.</li>';
      if (asigna) asigna.innerHTML = '<i class="ph ph-warning" aria-hidden="true"></i> Nadie de ' + esc(DESTINO_LABEL) + ' está conectado y en DISPO: no se puede transferir ahora.';
      if (btn) btn.disabled = true;
      if (!agentes.length) return;
    } else if (btn) btn.disabled = false;
    const sig = agentes.find(recibe);
    if (asigna && sig) {
      asigna.innerHTML = '<span>Se asignará a</span> <b>' + esc(sig.nombre) + '</b> <small>' +
        esc(String(sig.team).replace(/^TEAM\s+/i, '')) + '</small>';
    }
    // FLIP: posición antes del cambio, por id de agente.
    const antes = {};
    lista.querySelectorAll('li[data-id]').forEach((li) => { antes[li.dataset.id] = li.getBoundingClientRect().top; });
    const previos = {};
    lista.querySelectorAll('li[data-id]').forEach((li) => { previos[li.dataset.id] = li; });
    lista.innerHTML = '';
    agentes.forEach(function (a, i) {
      const li = previos[a.id] || document.createElement('li');
      li.dataset.id = a.id;
      li.className = 'trf-cola-fila' + (a === sig ? ' sig' : '') + (recibe(a) ? '' : ' pausado');
      li.innerHTML = '<span class="trf-cola-pos">' + (i + 1) + '</span>' +
        '<span class="trf-cola-nom"><b>' + esc(a.nombre) + '</b><small>' +
          esc(String(a.team).replace(/^TEAM\s+/i, '')) + ' · ' + esc(haceCuanto(a.ultima)) + '</small></span>' +
        '<span class="trf-cola-acc">' +
          (!recibe(a) ? tagEstado(a)
            : a === sig ? '<span class="trf-cola-tag">Siguiente</span>' : '') +
          (colaPausar ? selEstadoFila(a) + btnPausaFila(a) : '') +
        '</span>';
      lista.appendChild(li);
    });
    enlazarPausaFila(lista);
    enlazarEstadoFila(lista);
    if (sinAnimar) return;
    lista.querySelectorAll('li[data-id]').forEach(function (li) {
      const y0 = antes[li.dataset.id];
      const dy = y0 === undefined ? 0 : y0 - li.getBoundingClientRect().top;
      if (y0 === undefined) {
        li.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'ease-out' });
      } else if (dy) {
        li.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    });
  }

  // ── Tu lugar en la cola (Líneas) ──────────────────────────────
  // La cola de la propia sección: solo lectura, resalta al agente que mira la página.
  let miColaPedido = 0;

  async function cargarMiCola() {
    const lista = q('#trf-micola-lista');
    if (!lista) return;
    const pedido = ++miColaPedido;
    let j;
    try {
      const r = await fetch('/api/transferencias/cola?seccion=' + ORIGEN);
      j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Error');
    } catch (e) {
      if (pedido === miColaPedido && !lista.children.length) {
        lista.innerHTML = '<li class="trf-cola-vacia">No se pudo cargar la cola.</li>';
      }
      return;
    }
    if (pedido !== miColaPedido) return;
    pintarMiCola(lista, (j.agentes || []).filter((a) => a.conectado !== false), parseInt(j.yo, 10) || 0, !!j.mi_pausa, !!j.puede_pausar, j.mi_estado || 'dispo', !!j.sin_volver_a_dispo);
  }

  /** JONATHAN F y administradores: botón Pausar / Quitar pausa en la fila de cualquier agente. */
  function btnPausaFila(a) {
    return '<button type="button" class="trf-cola-subir trf-pausa-fila" data-pausa-id="' + a.id + '" data-pausar="' + (a.pausado ? '0' : '1') + '"' +
      ' title="' + (a.pausado ? 'Quitar la pausa de ' : 'Poner en pausa a ') + esc(a.nombre) + ' (al quitarla pasa al final de la fila)">' +
      (a.pausado ? 'Quitar pausa' : 'Pausar') + '</button>';
  }

  function enlazarPausaFila(lista) {
    lista.querySelectorAll('[data-pausa-id]').forEach(function (b) {
      b.addEventListener('click', async function () {
        b.disabled = true;
        const r = await fetch('/api/transferencias/cola/pausa', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: parseInt(b.dataset.pausaId, 10), pausar: b.dataset.pausar === '1' }) });
        if (!r.ok) { b.disabled = false; mensaje('err', 'No se pudo cambiar la pausa'); return; }
        cargarMiCola();
        cargarCola();
      });
    });
  }

  function pintarMiCola(lista, agentes, yo, enPausa, admin, miEstado, sinVolver) {
    const resumen = q('#trf-micola-yo');
    const pos = agentes.findIndex((a) => a.id === yo);
    // Los que están en pausa no reciben: no cuentan como «faltan».
    const antes = pos > 0 ? agentes.slice(0, pos).filter(recibe).length : 0;
    const suspendido = miEstado !== 'dispo';
    // Agentes de Líneas: una vez en LUNCH o NO DISPO, solo su supervisor los devuelve a DISPO.
    const bloqueaDispo = suspendido && sinVolver;
    if (resumen) {
      let html;
      if (enPausa) {
        resumen.className = 'trf-micola-yo pausa';
        html = '<b>' + (pos >= 0 ? pos + 1 : '–') + '</b><span>Estás en pausa' +
          '<small>Conservas tu lugar; no recibirás transferencias mientras estés en pausa.</small></span>';
      } else if (suspendido) {
        resumen.className = 'trf-micola-yo pausa';
        html = '<b>' + (pos >= 0 ? pos + 1 : '–') + '</b><span>Estás en ' + (miEstado === 'launch' ? 'LUNCH' : 'NO DISPO') +
          '<small>' + (bloqueaDispo ? 'No recibirás transferencias. Solo tu supervisor puede devolverte a DISPO.'
            : 'No recibirás transferencias hasta que cambies tu status a DISPO.') + '</small></span>';
      } else if (pos >= 0 && antes === 0) {
        resumen.className = 'trf-micola-yo sig';
        html = '<b>' + (pos + 1) + '</b><span>Eres el siguiente<small>La próxima transferencia de ' + esc(DESTINO_LABEL) + ' es para ti.</small></span>';
      } else if (pos > 0) {
        resumen.className = 'trf-micola-yo';
        html = '<b>' + (pos + 1) + '</b><span>Vas en el lugar ' + (pos + 1) + ' de ' + agentes.length +
          '<small>' + (antes === 1 ? 'Falta 1 transferencia' : 'Faltan ' + antes + ' transferencias') + ' para tu turno.</small></span>';
      } else {
        resumen.className = 'trf-micola-yo fuera';
        html = '<span>No estás en la cola<small>Solo entran los agentes de ' + ORIGEN_LABEL + ' conectados al CRM.</small></span>';
      }
      // JONATHAN F y los administradores (puede_pausar) ponen o quitan la pausa; los agentes solo la ven.
      if (admin && (enPausa || pos >= 0)) {
        html += '<button type="button" class="trf-pausa-btn' + (enPausa ? ' on' : '') + '" data-pausar="' + (enPausa ? '0' : '1') + '"' +
          ' title="' + (enPausa ? 'Volver a recibir transferencias (pasa al final de la fila)' : 'Almuerzo o te levantas del puesto: no recibe transferencias') + '">' +
          (enPausa ? ICONOS.ICO_PLAY : ICONOS.ICO_PAUSA) + (enPausa ? 'Quitar pausa' : 'Pausa') + '</button>';
      }
      // Status: lo elige cada agente (DISPO recibe; LUNCH y NO DISPO quedan suspendidos).
      html += '<div class="trf-estado" role="group" aria-label="Tu status">' +
        ESTADOS.map((e) => '<button type="button" class="trf-estado-btn e-' + e[0] + '" data-estado="' + e[0] + '" aria-pressed="' +
          (miEstado === e[0]) + '"' + (bloqueaDispo && e[0] === 'dispo' ? ' disabled title="Solo tu supervisor puede devolverte a DISPO"' : '') +
          '>' + e[1] + '</button>').join('') + '</div>';
      resumen.innerHTML = html;
      resumen.querySelectorAll('[data-estado]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.getAttribute('aria-pressed') === 'true') return;
          if (b.disabled) return;
          resumen.querySelectorAll('[data-estado]').forEach((x) => { x.disabled = true; });
          cambiarEstado(b.dataset.estado);
        });
      });
      const btnPausa = resumen.querySelector('[data-pausar]');
      if (btnPausa) btnPausa.addEventListener('click', async function () {
        btnPausa.disabled = true;
        try {
          const r = await fetch('/api/transferencias/cola/pausa', { method: 'POST',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pausar: btnPausa.dataset.pausar === '1' }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo cambiar la pausa');
        } catch (e) {
          mensaje('err', e.message);
        }
        cargarMiCola();
        cargarCola();
      });
    }
    if (!agentes.length) {
      lista.innerHTML = '<li class="trf-cola-vacia">Ningún agente de ' + ORIGEN_LABEL + ' está conectado.</li>';
      return;
    }
    const sigId = (agentes.find(recibe) || {}).id;
    lista.innerHTML = agentes.map(function (a, i) {
      const mio = a.id === yo;
      return '<li class="trf-cola-fila' + (a.id === sigId ? ' sig' : '') + (mio ? ' yo' : '') + (recibe(a) ? '' : ' pausado') + '"' + (mio ? ' aria-current="true"' : '') + '>' +
        '<span class="trf-cola-pos">' + (i + 1) + '</span>' +
        '<span class="trf-cola-nom"><b>' + esc(a.nombre) + '</b><small>' +
          esc(String(a.team).replace(/^TEAM\s+/i, '')) + ' · ' + esc(haceCuanto(a.ultima)) + '</small></span>' +
        '<span class="trf-cola-acc">' +
          (mio ? '<span class="trf-cola-tag tu">Tú' + (a.pausado ? ' · en pausa' : a.estado === 'launch' ? ' · LUNCH' : a.estado === 'no_dispo' ? ' · NO DISPO' : '') + '</span>'
            : !recibe(a) ? tagEstado(a)
            : a.id === sigId ? '<span class="trf-cola-tag">Siguiente</span>' : '') +
          (admin && !mio ? selEstadoFila(a) + btnPausaFila(a) : '') +
        '</span>' +
      '</li>';
    }).join('');
    enlazarPausaFila(lista);
    enlazarEstadoFila(lista);
    // La fila propia, a la vista dentro de la lista (sin mover la página).
    const fila = lista.querySelector('.yo');
    if (fila) lista.scrollTop = Math.max(0, fila.offsetTop - lista.offsetTop - lista.clientHeight / 2 + fila.offsetHeight / 2);
  }

  // Con la conexión en vivo (js/core/notificaciones.js) el servidor avisa {type:'cola'} cuando
  // la cola cambia y solo entonces se recarga; antes cada agente la pedía cada 8 s. Sin
  // conexión en vivo se vuelve a preguntar cada COLA_MS, y con ella igual cada COLA_VIVO_MS
  // por si algún aviso no llega (la conexión puede cortarse sin que la pestaña se entere).
  // Con las notificaciones en vivo la cola se refresca con cada aviso «cola»; esto es
  // solo un respaldo. (Antes 20 s: un tercio de todo el tráfico del servidor.)
  const COLA_VIVO_MS = 60000;
  function vigilarCola() {
    if (!COLA) return;
    let ultima = 0, pendiente = null, enlazado = false;
    const cargar = function () { ultima = Date.now(); cargarCola(); cargarMiCola(); };
    const enVivo = function () { return !!(window.CRMNotificaciones && CRMNotificaciones.enVivo()); };
    // notificaciones.js lo inyecta la barra superior: puede llegar después que esta página.
    const enlazar = function () {
      if (enlazado || !window.CRMNotificaciones) return;
      enlazado = true;
      CRMNotificaciones.on('cola', function () {
        if (document.hidden || pendiente) return;
        // Un poco de espera al azar: así no piden todos los agentes en el mismo instante.
        pendiente = setTimeout(function () { pendiente = null; cargar(); }, 300 + Math.random() * 1200);
      });
      CRMNotificaciones.onEstado(function (vivo) { if (vivo && !document.hidden) cargar(); });
    };
    enlazar();
    cargar();
    clearInterval(colaTimer);
    colaTimer = setInterval(function () {
      enlazar();
      if (document.hidden) return;
      if (Date.now() - ultima >= (enVivo() ? COLA_VIVO_MS : COLA_MS)) cargar();
    }, COLA_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) cargar(); });
  }

  // ── Pestañas ───────────────────────────────────────────────────
  let actual = null;
  let salidaTimer = null;

  function sinMovimiento() {
    return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function ocultar(p, si) {
    p.classList.toggle(p.hasAttribute('data-trf-reserve') ? 'trf-invisible' : 'trf-oculto', si);
  }

  /** Desplaza la píldora de fondo bajo la pestaña activa. */
  function moverPildora(animar) {
    document.querySelectorAll('.trf-tabs').forEach(function (tabs) {
      const on = tabs.querySelector('.trf-tab-on');
      let pill = tabs.querySelector('.trf-pill');
      if (!on) return;
      if (!pill) {
        pill = document.createElement('span');
        pill.className = 'trf-pill';
        pill.setAttribute('aria-hidden', 'true');
        tabs.insertBefore(pill, tabs.firstChild);
        tabs.classList.add('trf-tabs-pill');
      }
      pill.classList.toggle('trf-pill-anim', !!animar);
      pill.style.width = on.offsetWidth + 'px';
      pill.style.transform = 'translateX(' + (on.offsetLeft - pill.offsetLeft) + 'px)';
    });
  }

  function activar(tab, animar) {
    if (tab === actual) return;
    actual = tab;
    animar = animar && !sinMovimiento();

    document.querySelectorAll('[data-trf-tab]').forEach(function (b) {
      const on = b.getAttribute('data-trf-tab') === tab;
      b.classList.toggle('trf-tab-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    moverPildora(animar);

    const paneles = Array.prototype.slice.call(document.querySelectorAll('[data-trf-panel]'));
    const entran = paneles.filter((p) => p.getAttribute('data-trf-panel') === tab);
    const salen = paneles.filter((p) => p.getAttribute('data-trf-panel') !== tab);

    function mostrarEntrantes() {
      salen.forEach(function (p) { p.classList.remove('trf-sale'); ocultar(p, true); });
      entran.forEach(function (p) {
        ocultar(p, false);
        if (!animar) return;
        p.classList.remove('trf-entra');
        void p.offsetWidth;   // reinicia la animación si se cambia rápido de pestaña
        p.classList.add('trf-entra');
      });
    }

    clearTimeout(salidaTimer);
    entran.forEach(function (p) { p.classList.remove('trf-sale'); });
    if (animar) {
      salen.forEach(function (p) { p.classList.remove('trf-entra'); p.classList.add('trf-sale'); });
      salidaTimer = setTimeout(mostrarEntrantes, SALIDA_MS);
    } else {
      mostrarEntrantes();
    }

    if (tab === 'transferencia') {
      if (!destinos) cargarDestinos();
      cargarHistorial();   // cada vez: pudieron transferirte llamadas mientras tanto
    }
    const hash = tab === 'transferencia' ? '#transferencia' : '';
    if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
  }

  // ── Fuera de transferencias (JONATHAN F y administradores) ──
  function fechaCorta(iso) {
    const p = String(iso || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso;
  }
  async function cargarExcluidos() {
    const sec = q('#trf-excl');
    if (!sec) return;
    let j;
    try {
      const r = await fetch('/api/transferencias/excluidos');
      if (!r.ok) return;
      j = await r.json();
      if (j.permitido === false) return;   // no gestiona la cola: la sección sigue oculta
    } catch (e) { return; }
    sec.hidden = false;
    const sel = q('#trf-excl-agente');
    const elegido = sel.value;
    const porTeam = {};
    (j.agentes || []).forEach((a) => { (porTeam[a.team] = porTeam[a.team] || []).push(a); });
    sel.innerHTML = '<option value="">Elige un agente…</option>' + Object.keys(porTeam).map((t) =>
      '<optgroup label="' + esc(t.replace(/^TEAM\s+/i, '')) + '">' +
        porTeam[t].map((a) => '<option value="' + a.id + '">' + esc(a.nombre) + '</option>').join('') +
      '</optgroup>').join('');
    if (elegido && sel.querySelector('option[value="' + elegido + '"]')) sel.value = elegido;
    const hasta = q('#trf-excl-hasta');
    hasta.min = j.hoy;
    const lista = q('#trf-excl-lista');
    const ex = j.excluidos || [];
    q('#trf-excl-n').textContent = ex.length ? ex.length + (ex.length === 1 ? ' agente fuera' : ' agentes fuera') : 'Nadie fuera';
    q('#trf-excl-n').classList.toggle('hay', ex.length > 0);
    lista.innerHTML = ex.length ? ex.map((x) =>
      '<li class="trf-excl-fila">' +
        '<span class="trf-cola-nom"><b>' + esc(x.nombre) + '</b><small>' + esc(String(x.team).replace(/^TEAM\s+/i, '')) +
          (x.motivo ? ' · ' + esc(x.motivo) : '') + '</small></span>' +
        '<span class="trf-cola-tag est-nodispo">Hasta ' + esc(fechaCorta(x.hasta)) + '</span>' +
        '<button type="button" class="trf-cola-subir" data-excl-quitar="' + x.id + '" title="Que ' + esc(x.nombre) +
          ' vuelva ya a la cola">Devolver</button>' +
      '</li>').join('') : '<li class="trf-cola-vacia">Nadie está fuera de transferencias.</li>';
    lista.querySelectorAll('[data-excl-quitar]').forEach(function (b) {
      b.addEventListener('click', async function () {
        b.disabled = true;
        try {
          const r = await fetch('/api/transferencias/excluidos/' + parseInt(b.dataset.exclQuitar, 10), { method: 'DELETE' });
          if (!r.ok) throw new Error();
        } catch (e) { mensaje('err', 'No se pudo devolver al agente a la cola'); }
        cargarExcluidos(); cargarCola(); cargarMiCola();
      });
    });
  }
  function enlazarExcluidos() {
    const f = q('#trf-excl-form');
    if (!f) return;
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      const btn = f.querySelector('button');
      btn.disabled = true;
      try {
        const r = await fetch('/api/transferencias/excluidos', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: parseInt(q('#trf-excl-agente').value, 10), hasta: q('#trf-excl-hasta').value,
            motivo: q('#trf-excl-motivo').value }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'No se pudo sacar al agente');
        f.reset();
      } catch (err) { mensaje('err', err.message); }
      btn.disabled = false;
      cargarExcluidos(); cargarCola(); cargarMiCola();
    });
  }

  // ── Reporte de status (modal) — supervisores: su team; JONATHAN F / admin: los 3 teams ──
  // No es una sección más en la página: un botón en la cabecera de la cola abre esta ventana.
  let fechaReporte = fechaISO(0);   // YYYY-MM-DD; por defecto hoy
  let hoyReporte = fechaISO(0);
  let repPedido = 0;
  let repFondo = null;              // el modal cuando está abierto (si no, null)
  let repAgentes = [];              // última respuesta, para cambiar de sección sin volver a pedir
  let repSeccion = 'residencial';   // sección activa dentro del modal

  function fmtDur(seg) {
    seg = Math.max(0, Math.round(seg || 0));
    const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
    if (h) return h + 'h ' + (m ? m + 'm' : '');
    if (m) return m + 'm';
    return seg ? seg + 's' : '—';
  }
  function fmtHora(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { return '—'; }
  }
  const DIAS_SEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  function fechaLargaRep(iso) {
    const p = String(iso || '').split('-');
    if (p.length !== 3) return iso;
    const d = new Date(+p[0], +p[1] - 1, +p[2]);
    return (iso === hoyReporte ? 'Hoy · ' : '') + DIAS_SEM[d.getDay()] + ' ' + p[2] + '/' + p[1];
  }

  /** Pide el reporte del día elegido. Revela el botón si el backend lo permite; pinta la
   *  tabla solo si el modal está abierto. */
  async function cargarReporte() {
    const pedido = ++repPedido;
    let j;
    try {
      const r = await fetch('/api/transferencias/reporte?fecha=' + encodeURIComponent(fechaReporte));
      if (!r.ok) return;
      j = await r.json();
    } catch (e) { return; }
    if (j.permitido === false) return;   // agente normal: ni botón ni reporte
    const btn = document.getElementById('trf-rep-abrir');
    if (btn) btn.hidden = false;
    if (pedido !== repPedido) return;
    if (j.hoy) hoyReporte = j.hoy;
    if (j.fecha) fechaReporte = j.fecha;
    if (repFondo) pintarReporte(j.agentes || []);
  }

  const REP_SECS = [['residencial', 'Residencial'], ['lineas', 'Líneas']];

  function pintarReporte(agentes) {
    if (!repFondo) return;
    repAgentes = agentes || [];
    const f = repFondo.querySelector('#trf-rep-fecha');
    if (f) f.textContent = fechaLargaRep(fechaReporte);
    const sig = repFondo.querySelector('#trf-rep-sig');
    if (sig) sig.disabled = fechaReporte >= hoyReporte;
    // Si la sección activa no tiene agentes, salta a la primera que sí tenga.
    const conDatos = REP_SECS.filter((sx) => repAgentes.some((a) => a.seccion === sx[0])).map((sx) => sx[0]);
    if (conDatos.length && conDatos.indexOf(repSeccion) < 0) repSeccion = conDatos[0];
    pintarReporteSeccion();
  }

  /** Pinta el toggle Residencial / Líneas y la tabla de la sección activa. */
  function pintarReporteSeccion() {
    const body = repFondo && repFondo.querySelector('#trf-rep-body');
    if (!body) return;
    if (!repAgentes.length) {
      body.innerHTML = '<div class="trf-cola-vacia">Sin datos para este día.</div>';
      return;
    }
    const cel = (seg, n, cls) => '<td class="trf-rep-num ' + cls + '"><b>' + fmtDur(seg) + '</b>' +
      (n ? '<small>' + n + (n === 1 ? ' vez' : ' veces') + '</small>' : '') + '</td>';
    // Toggle de secciones (solo las que tienen agentes).
    const tabs = REP_SECS.map(function (sx) {
      const n = repAgentes.filter((a) => a.seccion === sx[0]).length;
      if (!n) return '';
      const on = sx[0] === repSeccion;
      return '<button type="button" class="trf-rep-tab e-' + sx[0] + (on ? ' trf-seg-on' : '') + '" ' +
        'data-rep-sec="' + sx[0] + '" aria-pressed="' + on + '">' + sx[1] +
        '<span class="trf-rep-tab-n">' + n + '</span></button>';
    }).join('');
    // Tabla de la sección activa.
    const lista = repAgentes.filter((a) => a.seccion === repSeccion);
    let rows = '', teamActual = '';
    lista.forEach(function (a) {
      const team = String(a.team || '').replace(/^TEAM\s+/i, '');
      if (team !== teamActual) {
        teamActual = team;
        rows += '<tr class="trf-rep-grupo"><td colspan="7">' + esc(team) + '</td></tr>';
      }
      rows += '<tr>' +
        '<td class="trf-rep-nom">' + esc(a.nombre) + '</td>' +
        cel(a.dispo_seg, a.dispo_n, 'e-dispo') + cel(a.launch_seg, a.launch_n, 'e-launch') +
        cel(a.no_dispo_seg, a.no_dispo_n, 'e-nodispo') + cel(a.pausa_seg, a.pausa_n, 'e-pausa') +
        '<td class="trf-rep-con">' + fmtHora(a.primera) + '</td>' +
        '<td class="trf-rep-con">' + fmtHora(a.ultima) + '</td>' +
      '</tr>';
    });
    const tabla = lista.length
      ? '<div class="trf-rep-scroll"><table class="trf-rep-tabla">' +
          '<thead><tr><th>Agente</th><th>DISPO</th><th>LUNCH</th><th>NO DISPO</th><th>PAUSA</th>' +
            '<th>1ª conexión</th><th>Última</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="trf-cola-vacia">Sin datos en esta sección.</div>';
    body.innerHTML = (tabs ? '<div class="trf-seg trf-rep-tabs" role="group" aria-label="Sección">' + tabs + '</div>' : '') + tabla;
    body.querySelectorAll('[data-rep-sec]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.repSec === repSeccion) return;
        repSeccion = b.dataset.repSec;
        pintarReporteSeccion();
      });
    });
  }

  function navReporte(delta) {
    const p = fechaReporte.split('-');
    const d = new Date(+p[0], +p[1] - 1, +p[2]);
    d.setDate(d.getDate() + delta);
    const z = (n) => String(n).padStart(2, '0');
    const nueva = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
    if (nueva > hoyReporte) return;   // no se navega al futuro
    fechaReporte = nueva;
    const body = repFondo && repFondo.querySelector('#trf-rep-body');
    if (body) body.innerHTML = '<div class="trf-cola-vacia">Cargando…</div>';
    cargarReporte();
  }

  function abrirReporte(origenBtn) {
    if (repFondo) return;
    const fondo = document.createElement('div');
    fondo.className = 'trf-dlg-fondo';
    fondo.innerHTML =
      '<div class="trf-dlg trf-dlg-rep" role="dialog" aria-modal="true" aria-labelledby="trf-rep-title">' +
        '<div class="trf-dlg-rank-cab trf-rep-cab">' +
          '<div><h3 class="trf-dlg-t" id="trf-rep-title">Reporte de status</h3>' +
          '<p class="trf-dlg-sub">Tiempo y veces en cada status, y la conexión al CRM, por agente.</p></div>' +
          '<div class="trf-rep-nav" role="group" aria-label="Día del reporte">' +
            '<button type="button" id="trf-rep-ant" class="trf-rep-btn" aria-label="Día anterior"><i class="ph ph-caret-left" aria-hidden="true"></i></button>' +
            '<span class="trf-rep-fecha" id="trf-rep-fecha" aria-live="polite"></span>' +
            '<button type="button" id="trf-rep-sig" class="trf-rep-btn" aria-label="Día siguiente"><i class="ph ph-caret-right" aria-hidden="true"></i></button>' +
          '</div>' +
          '<button type="button" class="trf-dlg-x" aria-label="Cerrar"><i class="ph ph-x" aria-hidden="true"></i></button>' +
        '</div>' +
        '<div class="trf-rep-body" id="trf-rep-body" aria-live="polite"><div class="trf-cola-vacia">Cargando…</div></div>' +
      '</div>';
    function cerrar() {
      document.removeEventListener('keydown', onKey, true);
      repFondo = null;
      fondo.remove();
      if (origenBtn && document.contains(origenBtn)) origenBtn.focus();
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } }
    fondo.addEventListener('click', function (e) { if (e.target === fondo) cerrar(); });
    fondo.querySelector('.trf-dlg-x').addEventListener('click', cerrar);
    fondo.querySelector('#trf-rep-ant').addEventListener('click', function () { navReporte(-1); });
    fondo.querySelector('#trf-rep-sig').addEventListener('click', function () { navReporte(1); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(fondo);
    repFondo = fondo;
    fondo.querySelector('.trf-dlg-x').focus();
    cargarReporte();
  }

  function enlazarReporte() {
    const btn = document.getElementById('trf-rep-abrir');
    if (btn) btn.addEventListener('click', function () { abrirReporte(btn); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    panel = document.getElementById('trf-panel');
    if (!panel) return;
    render();
    enlazarExcluidos();
    cargarExcluidos();
    enlazarReporte();
    cargarReporte();
    // Página propia (sin pestañas): el formulario se ve directamente.
    if (!document.querySelector('[data-trf-tab]')) {
      panel.classList.remove('trf-oculto');
      cargarDestinos();
      cargarHistorial();
      if (window.CRMNotificaciones) {
        window.CRMNotificaciones.on('transferencias_libres', cargarHistorial);
        window.CRMNotificaciones.on('transferencia_asignada', cargarHistorial);   // aparece en la lista al instante
        // El reporte de hoy se refresca cuando cambia la cola (alguien cambió de status o pausa).
        window.CRMNotificaciones.on('cola', function () { if (repFondo && fechaReporte === hoyReporte) cargarReporte(); });
      }
      vigilarCola();
      if (ORIGEN === 'lineas') avisoLineasPendientes();
      return;
    }
    if (ORIGEN === 'lineas') avisoLineasPendientes();
    document.querySelectorAll('[data-trf-tab]').forEach(function (b) {
      b.addEventListener('click', function () { activar(b.getAttribute('data-trf-tab'), true); });
    });
    document.querySelectorAll('[data-trf-panel]').forEach(function (p) {
      p.addEventListener('animationend', function () { p.classList.remove('trf-entra'); });
    });
    activar(location.hash === '#transferencia' ? 'transferencia' : 'lead', false);
    // La fuente de iconos puede cambiar el ancho de las pestañas al terminar de cargar.
    window.addEventListener('load', function () { moverPildora(false); });
    window.addEventListener('resize', function () { moverPildora(false); });
  });
})();
