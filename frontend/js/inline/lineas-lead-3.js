// lineas-lead-3.js — extraído del <script> en línea de lineas/lead.html.
// Externalizado para poder quitar 'unsafe-inline' de script-src en la CSP.
/* ── Imagen del Lead ── */
    var _llImgFile = null;

    function _llImgSelect(e) {
      var file = e.target.files[0];
      if (file) _llImgSetPreview(file);
    }

    function _llImgDrop(e) {
      e.preventDefault();
      document.getElementById('ll-img-zone').classList.remove('encima');
      var file = e.dataTransfer.files[0];
      if (file && file.type.startsWith('image/')) _llImgSetPreview(file);
    }

    function _llImgSetPreview(file) {
      _llImgFile = file;
      var reader = new FileReader();
      reader.onload = function(ev) {
        var preview = document.getElementById('ll-img-preview');
        preview.src = ev.target.result;
        preview.style.display = 'block';
        document.getElementById('ll-img-placeholder').style.display = 'none';
        document.getElementById('ll-img-hint').style.display = 'block';
        document.getElementById('ll-img-remove').style.display = 'block';
      };
      reader.readAsDataURL(file);
    }

    function _llImgRemove() {
      _llImgFile = null;
      document.getElementById('ll-img-input').value = '';
      var preview = document.getElementById('ll-img-preview');
      preview.src = '';
      preview.style.display = 'none';
      document.getElementById('ll-img-placeholder').style.display = 'flex';
      document.getElementById('ll-img-hint').style.display = 'none';
      document.getElementById('ll-img-remove').style.display = 'none';
    }

    function _llImgLightbox() {
      var src = document.getElementById('ll-img-preview').src;
      if (!src) return;
      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:99999;display:flex;align-items:center;justify-content:center;cursor:zoom-out;padding:20px;';
      var big = document.createElement('img');
      big.src = src;
      big.alt = 'Imagen del lead';
      big.style.cssText = 'max-width:92vw;max-height:90vh;box-shadow:0 8px 40px rgba(0,0,0,.5);';
      overlay.appendChild(big);
      overlay.onclick = function(){ document.body.removeChild(overlay); };
      document.body.appendChild(overlay);
    }

    async function _llUploadImg() {
      if (!_llImgFile) return '';
      var formData = new FormData();
      formData.append('file', _llImgFile);
      var res = await fetch('/api/files/upload', {
        method: 'POST',
        credentials: 'include',
        headers: {},
        body: formData
      });
      if (!res.ok) throw new Error('Error subiendo imagen');
      var data = await res.json();
      return (data.data && data.data.url) || data.file_path || data.url || '';
    }

// ── Manejadores migrados de onclick/onkeydown/onchange del HTML (CSP sin unsafe-inline) ──
document.addEventListener('DOMContentLoaded', function () {
  var zona = document.getElementById('ll-img-zone');
  if (zona) {
    zona.addEventListener('click', function () { document.getElementById('ll-img-input').click(); });
    zona.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        document.getElementById('ll-img-input').click();
      }
    });
  }
  var prev = document.getElementById('ll-img-preview');
  if (prev) prev.addEventListener('click', function (event) { event.stopPropagation(); _llImgLightbox(); });
  var rem = document.getElementById('ll-img-remove');
  if (rem) rem.addEventListener('click', function (event) { event.stopPropagation(); _llImgRemove(); });
  var inp = document.getElementById('ll-img-input');
  if (inp) inp.addEventListener('change', function (event) { _llImgSelect(event); });
});
