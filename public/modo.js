'use strict';
/* Modo claro / oscuro / automático. Se guarda en este dispositivo. */
(function () {
  var CLAVE = 'cuentas_modo';
  function guardado() {
    try { var v = localStorage.getItem(CLAVE); return v === 'oscuro' || v === 'auto' ? v : 'claro'; } catch (e) { return 'claro'; }
  }
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function resuelto(m) { return m === 'oscuro' || (m === 'auto' && mq && mq.matches) ? 'oscuro' : 'claro'; }
  function aplicar() { document.documentElement.setAttribute('data-modo', resuelto(guardado())); }
  window.modoPanel = {
    get: guardado,
    set: function (m) { try { localStorage.setItem(CLAVE, m); } catch (e) { /* sin almacenamiento */ } aplicar(); },
  };
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', aplicar); else if (mq.addListener) mq.addListener(aplicar); }
  aplicar();
})();
