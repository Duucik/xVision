// Filesystem access is native so Electron treats app.asar as one ordinary file.
const path = require('node:path');
const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const margin = 128 * 1024 * 1024;

function requiredSpace(bytes) {
  return { target: bytes + margin, temp: 2 * bytes + margin, combined: 3 * bytes + margin };
}

// Estimate from this installation. The incoming installer checks the exact new
// unpacked size on the actual volumes before touching the current version.
function checkSpace(target, temp, bytes, stat = fs.statfsSync) {
  const size = requiredSpace(bytes);
  const win = path.win32;
  const drive = p => win.parse(p).root.toLowerCase();
  const checks = drive(target) === drive(temp)
    ? [[target, size.combined]] : [[target, size.target], [temp, size.temp]];
  for (const [dir, required] of checks) {
    const {bavail, bsize} = stat(dir);
    if (bavail * bsize < required) {
      return 'На диске ' + win.parse(dir).root + ' требуется ' +
        (Math.ceil(required / 1024 ** 3 * 10) / 10).toFixed(1) + ' ГБ свободного места для обновления. Освободите место и повторите проверку.';
    }
  }
  return '';
}

function updateGuard({target, temp, size, updater, log, busy, check = checkSpace}) {
  let suspended = false, ending = false, pending = null;
  function reason() {
    if (ending || suspended) return 'Windows завершает работу или переходит в спящий режим.';
    if (busy()) return 'Сначала завершите запись или загрузку матча.';
    try {
      if (!pending?.downloadedFile || !fs.statSync(pending.downloadedFile).isFile()) return 'Установщик недоступен. Проверьте обновления ещё раз.';
      return check(target, temp, size);
    } catch (e) {
      log('проверка перед установкой', e);
      return 'Не удалось проверить файл обновления или место на диске.';
    }
  }
  function approve() {
    const error = reason();
    if (error) log('установка отложена',error);
    return error;
  }
  return {
    downloaded(info) { pending = info; },
    suspend() { suspended = true; },
    resume() { suspended = false; },
    ending() { ending = true; },
    approve,
    onQuit() {
      if (pending && approve()) updater.autoInstallOnAppQuit = false;
    }
  };
}

function plainDir(dir) {
  const st = fs.lstatSync(dir);
  return st.isDirectory() && !st.isSymbolicLink();
}

// Cleanup is allowed only after the actual UI rendered, and only for known
// product files in the exact sibling just created by this installation.
// Do not recurse into unknown folders or follow directory links.
function confirmUpdate(dir, version, log) {
  const marker = path.join(dir,'.xv-activated');
  if (!fs.existsSync(marker) || !/^\d+\.\d+\.\d+$/.test(version)) return;
  const previous = dir + '.xv-previous-' + version;
  try {
    if (!plainDir(dir) || !plainDir(previous) || fs.readFileSync(marker,'ascii') !== version) return;
    if (!fs.existsSync(path.join(previous,'xVision ITAA.exe')) ||
        !fs.existsSync(path.join(previous,'resources','app.asar'))) return;
    const manifest = JSON.parse(fs.readFileSync(path.join(dir,'resources','xv-files.json'),'utf8'));
    const files = [...manifest.files, 'resources\\xv-files.json', 'resources\\elevate.exe',
      'resources\\app-update.yml', 'Uninstall xVision ITAA.exe', 'uninstallerIcon.ico', '.xv-activated'];
    const known = new Set(files.map(x => x.split('\\').join(path.sep)));
    const dirs = new Set();
    for (const file of known) {
      if (path.isAbsolute(file) || path.normalize(file) !== file || file.split(path.sep).includes('..') || file.includes(':')) throw Error('Invalid manifest');
      for (let d=path.dirname(file); d!=='.'; d=path.dirname(d)) dirs.add(d);
    }
    function clean(root, rel) {
      for (const item of fs.readdirSync(root,{withFileTypes:true})) {
        const name = path.join(rel,item.name), full = path.join(root,item.name);
        if (item.isSymbolicLink()) continue;
        if (item.isDirectory() && dirs.has(name) && plainDir(full)) clean(full,name);
        else if (item.isFile() && known.has(name)) fs.unlinkSync(full);
      }
      if (!fs.readdirSync(root).length) fs.rmdirSync(root);
    }
    log('первый запуск подтверждён',version);
    clean(previous,'');
    fs.unlinkSync(marker);
    if (fs.existsSync(previous)) log('сохранены дополнительные файлы в',previous);
  } catch (e) { log('не удалось завершить очистку предыдущей версии',e); }
}

module.exports = {requiredSpace, checkSpace, updateGuard, confirmUpdate};
