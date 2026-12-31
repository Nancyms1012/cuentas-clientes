'use strict';
/* Botón "Ver / Ocultar" en los campos de contraseña. window.verClave(raiz) también sirve para ventanas creadas después. */
(function () {
  function envolver(input) {
    if (input.dataset.verClave) return;
    input.dataset.verClave = '1';
    const caja = document.createElement('div');
    caja.className = 'pass-fila';
    input.parentNode.insertBefore(caja, input);
    caja.appendChild(input);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pass-ver'; b.textContent = 'Ver';
    b.setAttribute('aria-label', 'Mostrar contraseña');
    b.addEventListener('click', () => {
      const ver = input.type === 'password';
      input.type = ver ? 'text' : 'password';
      b.textContent = ver ? 'Ocultar' : 'Ver';
      b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      input.focus();
    });
    caja.appendChild(b);
  }
  window.verClave = function (raiz) { (raiz || document).querySelectorAll('input[type=password]').forEach(envolver); };
  window.verClave(document);
})();
