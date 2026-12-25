// The presenter paints into an empty, same-origin child. No desktop capture,
// local media paths, second player, or IPC stream of screenshots.
const prefix = 'xv-audience-';

function externalDisplays(win, screen) {
  const local = screen.getDisplayMatching(win.getBounds());
  return screen.getAllDisplays().filter(d => d.id !== local.id && d.id !== -1);
}

function installAudienceWindow(win, screen) {
  const host = win.webContents;
  let audience;
  host.setWindowOpenHandler(({url, frameName}) => {
    if (url !== 'about:blank' || !frameName?.startsWith(prefix) ||
        !host.getURL().endsWith('/index.html') || audience) return {action: 'deny'};
    const target = frameName.slice(prefix.length);
    const display = externalDisplays(win, screen).find(d => String(d.id) === target);
    if (!display && target !== 'window') return {action: 'deny'};
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        show: false, backgroundColor: '#000000', autoHideMenuBar: true,
        ...(display ? {...display.bounds, frame: false} : {width: 860, height: 515}),
        webPreferences: {nodeIntegration: false, contextIsolation: true}
      }
    };
  });
  host.on('did-create-window', (child, {frameName}) => {
    audience = child;
    const target = frameName.slice(prefix.length);
    const close = () => { if (!child.isDestroyed()) child.destroy(); };
    const removed = (_, display) => { if (String(display.id) === target) close(); };
    if (process.platform !== 'darwin') child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    child.webContents.on('will-navigate', event => event.preventDefault());
    screen.on('display-removed', removed);
    win.once('closed', close);
    const throttled = host.getBackgroundThrottling();
    host.setBackgroundThrottling(false);
    child.once('closed', () => {
      audience = null;
      win.removeListener('closed', close);
      screen.removeListener('display-removed', removed);
      if (!host.isDestroyed()) host.setBackgroundThrottling(throttled);
    });
    const display = externalDisplays(win, screen).find(d => String(d.id) === target);
    if (target !== 'window' && !display) return close();
    if (display) {
      child.setBounds(display.bounds);
      if (process.platform === 'darwin') child.setSimpleFullScreen(true);
      else child.setFullScreen(true);
    }
    child.showInactive();
  });
}

module.exports = {externalDisplays, installAudienceWindow};
