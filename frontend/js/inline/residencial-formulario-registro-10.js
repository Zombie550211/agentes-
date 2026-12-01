// residencial-formulario-registro-10.js — extraído del <script> en línea de residencial/formulario-registro.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
(function () {
  var EXPIRY = new Date('2026-04-08T23:59:59');
  if (new Date() > EXPIRY) return;

  function showStarlinkAnnouncement() {
    /* ── keyframes ── */
    if (!document.getElementById('sl-ann-kf')) {
      var kf = document.createElement('style');
      kf.id = 'sl-ann-kf';
      kf.textContent = [
        '@keyframes sl-fadein{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:scale(1)}}',
        '@keyframes sl-star{0%,100%{opacity:.15}50%{opacity:.7}}',
        '@keyframes sl-pulse{0%,100%{box-shadow:0 0 0 0 rgba(56,189,248,.45)}70%{box-shadow:0 0 0 10px rgba(56,189,248,0)}}',
        '@keyframes sl-badge{0%{transform:scale(1)}50%{transform:scale(1.08)}100%{transform:scale(1)}}'
      ].join('');
      document.head.appendChild(kf);
    }

    var overlay = document.createElement('div');
    overlay.id = 'sl-ann-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(2,8,23,.75);z-index:110000;display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(6px);font-family:system-ui,sans-serif;';

    overlay.innerHTML = [
      /* ── card ── */
      '<div style="background:#0c1830;border-radius:22px;max-width:500px;width:100%;overflow:hidden;box-shadow:0 32px 80px rgba(0,0,0,.7);animation:sl-fadein .4s cubic-bezier(.16,1,.3,1) both;border:1px solid rgba(56,189,248,.18);">',

        /* header */
        '<div style="background:linear-gradient(135deg,#0f2554 0%,#0e3a6e 50%,#0b4a7a 100%);padding:28px 28px 22px;text-align:center;position:relative;overflow:hidden;">',
          /* stars bg */
          '<div style="position:absolute;inset:0;pointer-events:none;">',
            '<span style="position:absolute;top:12%;left:8%;font-size:.55rem;color:#fff;animation:sl-star 2.1s infinite;">✦</span>',
            '<span style="position:absolute;top:30%;left:18%;font-size:.4rem;color:#7dd3fc;animation:sl-star 3.3s infinite .4s;">✦</span>',
            '<span style="position:absolute;top:15%;right:10%;font-size:.5rem;color:#fff;animation:sl-star 2.7s infinite .9s;">✦</span>',
            '<span style="position:absolute;top:55%;right:6%;font-size:.35rem;color:#bae6fd;animation:sl-star 1.9s infinite .2s;">✦</span>',
            '<span style="position:absolute;top:70%;left:6%;font-size:.45rem;color:#7dd3fc;animation:sl-star 2.5s infinite 1s;">✦</span>',
            '<span style="position:absolute;top:8%;left:50%;font-size:.4rem;color:#fff;animation:sl-star 3s infinite .5s;">✦</span>',
          '</div>',
          '<div style="font-size:3rem;margin-bottom:10px;filter:drop-shadow(0 0 18px rgba(56,189,248,.6));">🛰️</div>',
          '<div style="display:inline-block;background:linear-gradient(90deg,#38bdf8,#818cf8);color:#fff;font-size:.65rem;font-weight:800;letter-spacing:.12em;padding:3px 12px;border-radius:99px;margin-bottom:10px;animation:sl-badge 2s ease-in-out infinite;">COMUNICADO OFICIAL</div>',
          '<div style="font-size:1.4rem;font-weight:900;color:#fff;letter-spacing:.04em;text-shadow:0 2px 16px rgba(56,189,248,.5);">NUEVO PRODUCTO</div>',
          '<div style="font-size:2rem;font-weight:900;background:linear-gradient(90deg,#38bdf8,#7dd3fc,#bae6fd);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;letter-spacing:.06em;line-height:1.1;">STARLINK</div>',
          '<div style="font-size:.75rem;color:#7dd3fc;margin-top:6px;opacity:.85;">A partir de hoy iniciamos la venta oficial</div>',
        '</div>',

        /* body */
        '<div style="padding:20px 24px 10px;overflow-y:auto;max-height:52vh;color:#e2e8f0;">',

          /* comisión */
          '<div style="background:linear-gradient(90deg,rgba(56,189,248,.12),rgba(56,189,248,.04));border:1px solid rgba(56,189,248,.25);border-radius:12px;padding:12px 16px;margin-bottom:12px;display:flex;align-items:center;gap:12px;">',
            '<span style="font-size:1.6rem;">💰</span>',
            '<div>',
              '<div style="font-size:.72rem;font-weight:800;color:#38bdf8;text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px;">Comisión Starlink</div>',
              '<div style="font-size:.82rem;color:#cbd5e1;">Tabla de comisiones — Puntaje: <strong style="color:#38bdf8;font-size:1rem;">0.35</strong></div>',
            '</div>',
          '</div>',

          /* bono lanzamiento */
          '<div style="background:linear-gradient(90deg,rgba(251,146,60,.13),rgba(251,146,60,.04));border:1px solid rgba(251,146,60,.3);border-radius:12px;padding:12px 16px;margin-bottom:12px;">',
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">',
              '<span style="font-size:1.4rem;">🔥</span>',
              '<span style="font-size:.72rem;font-weight:800;color:#fb923c;text-transform:uppercase;letter-spacing:.08em;">Bono Especial de Lanzamiento</span>',
            '</div>',
            '<div style="font-size:.8rem;color:#cbd5e1;line-height:1.6;">',
              'Los <strong style="color:#fbbf24;">primeros 5 agentes</strong> en vender Starlink recibirán:<br>',
              '<span style="color:#4ade80;font-weight:700;">➡ $10 dólares adicionales por cada venta</span><br>',
              '<span style="color:#94a3b8;font-size:.73rem;">• Se paga en efectivo &nbsp;• Al cierre de las primeras ventas &nbsp;• Solo los primeros 5 vendedores</span>',
            '</div>',
          '</div>',

          /* proceso */
          '<div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 16px;margin-bottom:12px;">',
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">',
              '<span style="font-size:1.2rem;">⚙️</span>',
              '<span style="font-size:.72rem;font-weight:800;color:#a5b4fc;text-transform:uppercase;letter-spacing:.08em;">Proceso de Venta</span>',
            '</div>',
            '<ol style="margin:0;padding-left:18px;font-size:.78rem;color:#cbd5e1;line-height:2;">',
              '<li>Crear el ID del cliente</li>',
              '<li>Subir la información a <strong style="color:#a5b4fc;">FastGem</strong></li>',
              '<li>Enviar a <strong style="color:#a5b4fc;">Procesamiento</strong></li>',
              '<li>Procesamiento realiza: cierre del paquete, toma de datos y tarjeta de crédito</li>',
            '</ol>',
          '</div>',

          /* política datos */
          '<div style="background:linear-gradient(90deg,rgba(239,68,68,.1),rgba(239,68,68,.03));border:1px solid rgba(239,68,68,.25);border-radius:12px;padding:12px 16px;margin-bottom:12px;">',
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">',
              '<span style="font-size:1.2rem;">⚠️</span>',
              '<span style="font-size:.72rem;font-weight:800;color:#f87171;text-transform:uppercase;letter-spacing:.08em;">Política de Datos — Importante</span>',
            '</div>',
            '<div style="font-size:.78rem;color:#fca5a5;line-height:1.9;">',
              '❌ No solicitar datos personales sensibles<br>',
              '❌ No tomar tarjetas de crédito<br>',
              '❌ No guardar información bancaria<br>',
              '❌ No procesar pagos directamente<br>',
              '<span style="color:#94a3b8;">Esto lo maneja <strong style="color:#f87171;">únicamente Procesamiento</strong></span>',
            '</div>',
          '</div>',

          /* cobertura */
          '<div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 16px;margin-bottom:4px;">',
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">',
              '<span style="font-size:1.2rem;">🌎</span>',
              '<span style="font-size:.72rem;font-weight:800;color:#a5b4fc;text-transform:uppercase;letter-spacing:.08em;">Cobertura Starlink</span>',
            '</div>',
            '<div style="font-size:.78rem;color:#cbd5e1;line-height:1.8;">',
              '➡ Verificar con el departamento de <strong style="color:#38bdf8;">Lealtad</strong><br>',
              '➡ Como disponibilidad normal (<strong style="color:#38bdf8;">dispo</strong>)<br>',
              '<span style="color:#94a3b8;">Validar cobertura <strong>antes</strong> de ofrecer el producto</span>',
            '</div>',
          '</div>',

        '</div>',

        /* footer */
        '<div style="padding:16px 24px 20px;border-top:1px solid rgba(255,255,255,.07);">',
          '<button id="sl-ann-close" style="width:100%;background:linear-gradient(90deg,#0ea5e9,#6366f1);color:#fff;border:none;border-radius:12px;padding:13px;font-size:.92rem;font-weight:800;cursor:pointer;letter-spacing:.03em;animation:sl-pulse 2s infinite;">🛰️ Entendido — ¡A vender Starlink!</button>',
          '<div style="text-align:center;font-size:.65rem;color:#475569;margin-top:8px;">Este anuncio se muestra hasta el 8 de abril de 2026</div>',
        '</div>',

      '</div>'
    ].join('');

    document.body.appendChild(overlay);

    document.getElementById('sl-ann-close').addEventListener('click', function () {
      overlay.style.transition = 'opacity .25s';
      overlay.style.opacity = '0';
      setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 260);
    });

    /* click en overlay cierra */
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) document.getElementById('sl-ann-close').click();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(showStarlinkAnnouncement, 800); });
  } else {
    setTimeout(showStarlinkAnnouncement, 800);
  }
})();
