const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {externalDisplays,installAudienceWindow} = require('../meeting-window');

function browser() {
  const win = new EventEmitter();
  const host = win.webContents = new EventEmitter();
  host.setWindowOpenHandler = fn => { host.open = fn; };
  host.getURL = () => 'file:///xVision/index.html';
  host.getBackgroundThrottling = () => host.throttled;
  host.setBackgroundThrottling = value => { host.throttled = value; };
  host.throttled = true;
  host.isDestroyed = win.isDestroyed = () => !!win.destroyed;
  win.destroy = () => { win.destroyed = true; win.emit('closed'); };
  win.getBounds = () => win.bounds;
  win.setBounds = value => { win.bounds = value; };
  win.setFullScreen = win.setSimpleFullScreen = value => { win.full = value; };
  win.setMenuBarVisibility = () => {};
  win.showInactive = () => { win.shown = true; };
  return win;
}
function setup() {
  const win = browser();
  const screen = new EventEmitter();
  const local = {id:11}, external = {id:22,bounds:{x:-1920,y:0,width:1920,height:1080}};
  screen.getDisplayMatching = () => local;
  screen.getAllDisplays = () => [external,local,{id:-1}];
  installAudienceWindow(win,screen);
  const host = win.webContents;
  const open = (id,url='about:blank') => host.open({url,frameName:'xv-audience-'+id});
  const create = id => {
    const child = browser();
    host.emit('did-create-window', child, {frameName:'xv-audience-'+id});
    return child;
  };
  return {screen,win,host,local,external,open,create};
}

test('the team display excludes the coach’s screen and rejects unrelated windows', () => {
  const {win,screen,external,open,host} = setup();
  assert.deepEqual(externalDisplays(win,screen),[external]);
  for (const id of [-1,11,0,90,'other']) assert.equal(open(id).action,'deny');
  assert.equal(open(22,'https://example.org/').action,'deny');
  assert.equal(open('window','file:///xVision/coach.html').action,'deny');
  assert.equal(host.open({url:'about:blank',frameName:'other'}).action,'deny');
  host.getURL = () => 'file:///xVision/license.html';
  assert.equal(open('window').action,'deny');
});

test('projector to the left of the coach opens fullscreen and detaches safely', () => {
  const {win,screen,local,external,open,create,host} = setup();
  const options = open(22).overrideBrowserWindowOptions;
  assert.equal(options.frame,false);
  assert.equal(options.x,-1920);
  assert.equal(options.webPreferences.nodeIntegration,false);
  const child = create(22);
  assert.deepEqual(child.getBounds(),external.bounds);
  assert.ok(child.full && child.shown);
  assert.equal(host.throttled,false);
  assert.equal(open('window').action,'deny');
  assert.equal(child.webContents.open({url:'about:blank'}).action,'deny');
  screen.emit('display-removed',{},local);
  assert.equal(child.isDestroyed(),false);
  screen.emit('display-removed',{},external);
  assert.ok(child.isDestroyed());
  assert.equal(screen.listenerCount('display-removed'),0);
  assert.equal(win.listenerCount('closed'),0);
  assert.equal(host.throttled,true);
  assert.equal(open('window').action,'allow');
});

test('a disconnected monitor never falls back to exposing the host, a call window needs no second display', () => {
  const {win,screen,local,open,create,host} = setup();
  assert.equal(open(22).action,'allow');
  screen.getAllDisplays = () => [local];
  const missing = create(22);
  assert.ok(missing.isDestroyed() && !missing.shown);
  assert.equal(open(22).action,'deny');
  assert.equal(open('window').action,'allow');
  host.throttled = false;
  const call = create('window');
  assert.ok(call.shown && !call.full);
  call.destroy();
  assert.equal(host.throttled,false);
  const next = create('window');
  win.destroy();
  assert.ok(next.isDestroyed());
  assert.equal(screen.listenerCount('display-removed'),0);
});
