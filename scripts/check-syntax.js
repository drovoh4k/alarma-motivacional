'use strict';

// Comprueba la sintaxis de todos los .js del proyecto sin ejecutarlos.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const roots = ['src', 'scripts', 'tests'];
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.js')) files.push(p);
  }
}

let failed = 0;
for (const root of roots) {
  const abs = path.join(__dirname, '..', root);
  if (fs.existsSync(abs)) walk(abs);
}

for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    console.log('  ✓', path.relative(process.cwd(), f));
  } catch (err) {
    failed++;
    console.error('  ✗', path.relative(process.cwd(), f));
    console.error(String(err.stderr || err.message));
  }
}

if (failed) {
  console.error(`\n${failed} fichero(s) con errores de sintaxis.`);
  process.exit(1);
}
console.log(`\n${files.length} ficheros OK.`);
