// Проверка собранной программы перед выпуском: автообновление и защита на месте.
const fs = require('fs'), path = require('path');
const res = path.join(__dirname, '..', 'dist', 'win-unpacked', 'resources');
const fail = (m) => { console.log('::error::' + m); process.exit(1); };
const upd = path.join(res, 'app-update.yml');
if (!fs.existsSync(path.join(res,'xv-files.json'))) fail('нет списка файлов для проверки обновления');
if (!fs.existsSync(upd)) fail('нет app-update.yml — автообновление не заработает');
console.log(fs.readFileSync(upd, 'utf8'));
let asar = null;
for (const n of ['@electron/asar', 'asar']) { try { asar = require(n); break; } catch (e) {} }
if (!asar) fail('модуль asar не найден — содержимое app.asar не проверено');
const list = asar.listPackage(path.join(res, 'app.asar')).map((x) => x.replace(/\\/g, '/'));
for (const f of ['/license/public.key', '/license.html', '/Что нового.txt', '/node_modules/electron-updater/package.json', '/update-guard.js', '/live-wait.js', '/live.js', '/vkdvr.js', '/replay-time.js', '/tag-intervals.js', '/meeting.js', '/meeting-window.js', '/review.css', '/themes.css', '/theme.js', '/vk-links.js', '/vendor/hls.min.js']) if (!list.includes(f)) fail('в сборке нет ' + f);
console.log('защита, «Что нового» и модуль обновлений на месте');

if (process.env.GITHUB_ACTIONS === 'true') require('./check-upgrade')();
