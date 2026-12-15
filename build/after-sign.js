// The standard NSIS section uninstalls first. Keep its UAC, shortcuts, registry,
// uninstaller generation and launch code. Only change the order for upgrades.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function replaceOnce(source, anchor, code) {
  const parts = source.split(anchor);
  if (parts.length !== 2) throw new Error('Unsupported NSIS template: ' + anchor);
  return parts.join(code);
}

function extendSection(source) {
  const start = '!insertmacro uninstallOldVersion SHELL_CONTEXT';
  const unpack = 'SetOutPath $INSTDIR';
  const commit = '!insertmacro registryAddInstallInfo';
  const order = [start, unpack, '!insertmacro installApplicationFiles', commit].map(x => source.indexOf(x));
  if (order.some((v,i) => v < 0 || (i && v <= order[i-1]))) throw new Error('Unsupported NSIS template layout');
  source = replaceOnce(source, start, '!include "xv-stage.nsh"\n${If} $xvUpdate == 0\n'+start);
  source = replaceOnce(source, unpack, '${EndIf}\n'+unpack);
  source = replaceOnce(source, commit, '!include "xv-commit.nsh"\n'+commit);
  // Never force-close another window during an unattended update.
  return replaceOnce(source, '  ${ifNot} ${UAC_IsInnerInstance}', '  ${ifNot} ${UAC_IsInnerInstance}\n  ${andIfNot} ${Silent}\n  ${andIfNot} ${isUpdated}');
}

// All installed payload files are checked against the build output before the switch.
// The elevate helper and uninstaller are added later by the NSIS target.
function checks(dir) {
  const lines = [], files = [];
  let bytes = 0;
  function walk(folder) {
    for (const entry of fs.readdirSync(folder, {withFileTypes:true})) {
      const file = path.join(folder,entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      const rel = path.relative(dir,file).split(path.sep).join('\\');
      if (!entry.isFile() || /["$\r\n`]/.test(rel)) throw new Error('Invalid build path: ' + rel);
      files.push(rel);
      const data = fs.readFileSync(file);
      bytes += data.length;
      const sha = crypto.createHash('sha256').update(data).digest('hex');
      lines.push('${StdUtils.HashFile} $0 "SHA2-256" "$INSTDIR\\' + rel + '"',
                 'StrCmp $0 "' + sha + '" +2', 'Goto xvInvalid');
    }
  }
  walk(dir);
  return {bytes,files,verify:lines.join('\n')};
}

// electron-builder #7921: NSIS can crash (0xc0000005) while dereferencing
// SHGetKnownFolderPath before customInit. Keep the existing fallback and
// leave both InstallLocation and the user's explicit /D choice intact.
function safeUserPath(source) {
  const block = /      System::Store S\r?\n[\s\S]*?      System::Store L\r?\n/g;
  const calls = source.match(block);
  if (calls?.length !== 1 || !calls[0].includes('SHGetKnownFolderPath') ||
      !source.includes('StrCpy $0 "$LocalAppData\\Programs"')) throw Error('Unsupported user installation template');
  return source.replace(block,'');
}

function prepareWindows(ctx) {
  const nsis = require('app-builder-lib/out/targets/nsis/nsisUtil');
  const src = nsis.nsisTemplatesDir;
  const out = fs.mkdtempSync(path.join(path.dirname(ctx.appOutDir),'xv-nsis-'));
  fs.cpSync(src,out,{recursive:true});
  const multiUser = path.join(out,'multiUser.nsh');
  fs.writeFileSync(multiUser,safeUserPath(fs.readFileSync(multiUser,'utf8')));
  const section = path.join(out,'installSection.nsh');
  const {bytes,files,verify} = checks(ctx.appOutDir);
  fs.writeFileSync(path.join(ctx.appOutDir,'resources','xv-files.json'),JSON.stringify({bytes,files}));
  fs.writeFileSync(section,extendSection(fs.readFileSync(section,'utf8')));
  for (const name of ['xv-stage.nsh','xv-commit.nsh']) fs.copyFileSync(path.join(__dirname,name),path.join(out,name));
  fs.writeFileSync(path.join(out,'xv-checks.nsh'),verify);
  // Temp holds both compressed and extracted data. Reserve margin for filesystem overhead.
  const space = require('../update-guard').requiredSpace(bytes);
  fs.writeFileSync(path.join(out,'xv-size.nsh'),[
    '!define XV_TARGET_BYTES '+space.target,
    '!define XV_TEMP_BYTES '+space.temp,
    '!define XV_COMBINED_BYTES '+space.combined
  ].join('\n'));
  nsis.nsisTemplatesDir = out;
}

exports.default = async ctx => {
  if (ctx.electronPlatformName === 'win32') prepareWindows(ctx);
  if (ctx.electronPlatformName === 'darwin') await require('./mac-adhoc-sign').default(ctx);
};
exports.checks = checks;
exports.extendSection = extendSection;
exports.safeUserPath = safeUserPath;
