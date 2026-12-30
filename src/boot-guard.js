/**
 * Script clásico, sin módulos: funciona aunque el resto no llegue a cargar.
 * Evita la pantalla negra muda. Si algo falla, dice qué.
 */
(function () {
  var LIMIT = 15000;

  function show(title, detail) {
    var box = document.getElementById('boot');
    if (!box || document.documentElement.classList.contains('is-ready')) return;
    box.classList.add('is-failed');
    box.lastElementChild.textContent = title;
    if (!detail) return;
    var small = box.querySelector('small') || box.appendChild(document.createElement('small'));
    small.textContent = String(detail).slice(0, 200);
  }

  window.addEventListener(
    'error',
    function (event) {
      var target = event.target;
      if (target && target.tagName === 'SCRIPT') show('No se pudo descargar la app. Recarga la página.', target.src);
      else if (event.message) show('La app no pudo arrancar. Envía esta captura.', event.message);
    },
    true,
  );

  setTimeout(function () {
    show('Está tardando más de lo normal. Comprueba la conexión y recarga la página.');
  }, LIMIT);
})();
