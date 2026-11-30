const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const files = fs.readdirSync(__dirname).filter(name => name.endsWith('.js')).sort();
console.log('xVision tests on ' + process.platform + '/' + process.arch);
const result = spawnSync(process.execPath, ['--test', ...files.map(name => path.join(__dirname, name))], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
