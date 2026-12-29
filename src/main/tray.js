'use strict';
// The menu of the tray icon, as a menu template.
//   trayItems(d)   the lines of the menu
// The menu has 8 lines. The other settings stand on the Settings page of the main window.
// d: values and functions of main.js, see the call there. The update lines of the main window open its Settings page, which
// shows the result.
const keyText = (k) => String(k || '').replace(/Control/g, 'Ctrl');

function updateItem(d) {
  const u = d.update;
  return u.available ? { label: 'Install update ' + u.available.version + ' and restart', click: d.installUpdate } : { label: 'Check for updates (v' + u.current + ')', click: d.checkUpdate };
}
function trayItems(d) {
  return [
    { label: 'Show / hide (' + keyText(d.hotkeys.visible) + ')', click: d.toggleVisible },
    ...(d.toggleCraft ? [{ label: 'Craft (' + keyText(d.hotkeys.craft) + ')', click: d.toggleCraft }] : []),
    { label: 'Atlas (' + keyText(d.hotkeys.trees) + ')', click: d.toggleTrees },
    { label: 'Price check on item copy', type: 'checkbox', checked: d.priceOn, click: (mi) => d.setPriceOn(!!mi.checked) },
    { label: 'Ctrl+D copies the item', type: 'checkbox', checked: d.copyKeyOn, enabled: d.priceOn, click: (mi) => d.setCopyKey(!!mi.checked) },
    { type: 'separator' },
    updateItem(d),
    { label: 'Quit', click: d.quit }
  ];
}

module.exports = { trayItems, keyText };
