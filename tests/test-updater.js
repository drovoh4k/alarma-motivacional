'use strict';

/**
 * Comprueba la comparación de versiones del updater: si se equivoca, la app se
 * queda pillada actualizándose a sí misma en bucle o no se entera de una release.
 * Ejecutar:  ELECTRON_RUN_AS_NODE=1 npx electron tests/test-updater.js
 */

const assert = require('assert');
const Module = require('module');
const fs = require(process.versions.electron ? 'original-fs' : 'fs');
const updaterFs = Object.create(fs);

// updater.js vive en el proceso principal de Electron; aquí solo probamos las
// funciones puras, así que basta con un módulo 'electron' de mentira.
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: {}, dialog: {}, net: {}, shell: {} };
  if (request === 'original-fs') return updaterFs;
  return load.call(this, request, ...rest);
};

const { versionFromTag, isNewer, swapBundle, isUsableBundle } = require('../src/updater');
Module._load = load;

// Las etiquetas van como `drovo-1.0.42`; el prefijo no debe colarse en el número.
assert.strictEqual(versionFromTag('drovo-1.0.42'), '1.0.42');
assert.strictEqual(versionFromTag('v2.3'), '2.3');
assert.strictEqual(versionFromTag('sin-numero'), '0');
assert.strictEqual(versionFromTag(undefined), '0');

assert.ok(isNewer('1.0.42', '1.0.41'));
assert.ok(isNewer('1.1.0', '1.0.999'), 'el minor manda sobre el patch');
assert.ok(isNewer('1.0.10', '1.0.9'), 'compara números, no cadenas');
assert.ok(!isNewer('1.0.41', '1.0.42'));
assert.ok(!isNewer('1.0.42', '1.0.42'), 'la misma versión no es más nueva');
assert.ok(isNewer('1.0.1', '1.0'), 'lo que falta cuenta como cero');
assert.ok(!isNewer('1.0', '1.0.0'));

// --- bundle usable ---
// ditto puede quedarse a medias (App Management corta la escritura de ejecutables
// dentro de /Applications): un directorio a medio extraer parece una app y no arranca.
{
  const fsx = require('fs');
  const osx = require('os');
  const px = require('path');
  const box = fsx.mkdtempSync(px.join(osx.tmpdir(), 'alarma-bundle-'));
  const plist = (exe) =>
    `<plist version="1.0"><dict><key>CFBundleExecutable</key><string>${exe}</string></dict></plist>`;

  const good = px.join(box, 'Buena.app');
  fsx.mkdirSync(px.join(good, 'Contents', 'MacOS'), { recursive: true });
  fsx.writeFileSync(px.join(good, 'Contents', 'Info.plist'), plist('Buena'));
  fsx.writeFileSync(px.join(good, 'Contents', 'MacOS', 'Buena'), '');
  assert.ok(isUsableBundle(good), 'con Info.plist y ejecutable, vale');

  // Lo que dejó ditto de verdad: Resources sí, Contents/MacOS no.
  const half = px.join(box, 'Media.app');
  fsx.mkdirSync(px.join(half, 'Contents', 'Resources'), { recursive: true });
  fsx.writeFileSync(px.join(half, 'Contents', 'Info.plist'), plist('Media'));
  assert.ok(!isUsableBundle(half), 'sin el ejecutable, no vale');

  const noPlist = px.join(box, 'SinPlist.app');
  fsx.mkdirSync(px.join(noPlist, 'Contents', 'MacOS'), { recursive: true });
  assert.ok(!isUsableBundle(noPlist), 'sin Info.plist, no vale');
  assert.ok(!isUsableBundle(px.join(box, 'NoExiste.app')), 'lo que no existe, no vale');

  fsx.rmSync(box, { recursive: true, force: true });
}

// --- intercambio del bundle -------------------------------------------------
// Es la parte que puede dejar al usuario sin app, así que probamos las dos salidas.
const os = require('os');
const path = require('path');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'alarma-swap-'));
const installed = path.join(work, 'App.app');
const fresh = path.join(work, 'staging', 'App.app');

function plant(dir, marker) {
  const resources = path.join(dir, 'Contents', 'Resources');
  fs.mkdirSync(resources, { recursive: true });
  if (process.versions.electron) {
    fs.copyFileSync(path.join(process.resourcesPath, 'default_app.asar'), path.join(resources, 'app.asar'));
  }
  fs.writeFileSync(path.join(dir, 'Contents', 'version'), marker);
}
const marker = () => fs.readFileSync(path.join(installed, 'Contents', 'version'), 'utf8');

plant(installed, 'vieja');
plant(`${installed}.old`, 'respaldo de un intento anterior');
plant(fresh, 'nueva');
swapBundle(fresh, installed);
assert.strictEqual(marker(), 'nueva', 'la app nueva ocupa el sitio de la vieja');
assert.ok(!fs.existsSync(`${installed}.old`), 'no se deja el respaldo por ahí');
assert.ok(!fs.existsSync(fresh), 'el bundle nuevo se ha movido, no copiado');

// Si el segundo rename falla (aquí: el bundle nuevo no existe), la app instalada tiene
// que seguir en su sitio. Lo contrario deja al usuario sin nada que abrir.
assert.throws(() => swapBundle(path.join(work, 'no-existe.app'), installed));
assert.strictEqual(marker(), 'nueva', 'la app se ha restaurado tras el fallo');
assert.ok(!fs.existsSync(`${installed}.old`), 'el respaldo vuelve a su sitio, no se queda');

// Un fallo al limpiar después del intercambio no convierte una instalación válida en un fallo.
plant(fresh, 'tercera');
updaterFs.rmSync = (dir, options) => {
  if (dir === `${installed}.old` && fs.existsSync(dir)) throw new Error('limpieza bloqueada de prueba');
  return fs.rmSync(dir, options);
};
swapBundle(fresh, installed);
assert.strictEqual(marker(), 'tercera');
assert.ok(fs.existsSync(`${installed}.old`), 'la copia pendiente sigue disponible');

fs.rmSync(work, { recursive: true, force: true });

console.log('OK: el updater compara versiones, valida el bundle y lo intercambia sin perderlo.');
