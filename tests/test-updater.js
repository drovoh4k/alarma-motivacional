'use strict';

/**
 * Comprueba la comparación de versiones del updater: si se equivoca, la app se
 * queda pillada actualizándose a sí misma en bucle o no se entera de una release.
 * Ejecutar:  node tests/test-updater.js
 */

const assert = require('assert');
const Module = require('module');

// updater.js vive en el proceso principal de Electron; aquí solo probamos las
// funciones puras, así que basta con un módulo 'electron' de mentira.
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: {}, dialog: {}, net: {}, shell: {} };
  return load.call(this, request, ...rest);
};

const { versionFromTag, isNewer } = require('../src/updater');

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

console.log('OK: el updater compara bien las versiones.');
