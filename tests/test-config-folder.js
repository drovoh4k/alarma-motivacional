'use strict';

/**
 * Comprueba que los vídeos salen de la carpeta y NO de config.json.
 * Ejecutar:  node tests/test-config-folder.js
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alarma-test-'));
process.env.ALARMA_CONFIG_DIR = dir;

const config = require('../src/config');

// 1) Primer arranque: crea la carpeta, sin vídeos, valores por defecto.
let cfg = config.load();
assert.ok(fs.existsSync(config.videosDir()), 'debe crear videos/');
assert.deepStrictEqual(config.listVideos(), []);
assert.strictEqual(config.resolveVideo(cfg), null);
assert.strictEqual(cfg.alarm.time, '07:00');

// 2) Copiar ficheros a mano en la carpeta basta: se ven sin tocar config.json.
fs.writeFileSync(path.join(config.videosDir(), 'b.mp4'), '');
fs.writeFileSync(path.join(config.videosDir(), 'a.mov'), '');
fs.writeFileSync(path.join(config.videosDir(), 'notas.txt'), ''); // extensión ignorada
assert.deepStrictEqual(
  config.listVideos().map((v) => v.name),
  ['a.mov', 'b.mp4'],
  'ordenados y filtrados por extensión'
);

// 3) El seleccionado se guarda por nombre; si desaparece, cae en el primero.
cfg = config.save({ ...cfg, selectedVideo: 'b.mp4' });
assert.strictEqual(config.resolveVideo(config.load()).name, 'b.mp4');
assert.ok(
  !JSON.parse(fs.readFileSync(config.configPath(), 'utf8')).videos,
  'config.json no debe indexar los vídeos'
);

fs.unlinkSync(path.join(config.videosDir(), 'b.mp4'));
assert.strictEqual(config.resolveVideo(config.load()).name, 'a.mov', 'respaldo al primero');

fs.rmSync(dir, { recursive: true, force: true });
console.log('OK: la carpeta manda, config.json no indexa vídeos.');
