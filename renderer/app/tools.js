'use strict';
// Craft and Atlas have page files of their own. Under the navigation bar they cover this page. This text shows when the
// page runs in an own window. nav.open: that window exists.
(() => {
  const K = window.Kit;
  function text(name, title, nav) {
    if (!(nav.own && nav.own[name])) return '';
    const open = !!(nav.open && nav.open[name]);
    return K.head(title) + K.line(title + (open ? ' is open in an own window.' : ' runs in an own window. It is closed.')) +
      K.row(K.act('showWindow', open ? 'Show the window' : 'Open the window', { page: name }) + K.act('ownWindow', 'Open it here', { page: name, on: false }));
  }
  const page = (name, title) => ({ frame: () => '<section id="' + name + 'Own"></section>', parts: (sec, ctx) => ({ [name + 'Own']: text(name, title, ctx.nav) }) });
  window.Pages.craft = page('craft', 'Craft');
  window.Pages.atlas = page('atlas', 'Atlas');
})();
