'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');

/**
 * Todo vive en una única carpeta que el usuario puede abrir y tocar a mano:
 *
 *   ~/.config/alarma_motivacional/
 *     config.json      ajustes
 *     videos/          los vídeos; se leen del disco en cada arranque
 *
 * Los vídeos NO se indexan en config.json: basta con copiarlos (o borrarlos)
 * de la carpeta y la app los verá.
 */

const VIDEO_EXTS = ['.mp4', '.m4v', '.webm', '.ogv', '.mov'];

const DEFAULTS = {
  alarm: {
    time: '07:00', // HH:MM en formato 24h
    days: [0, 1, 2, 3, 4, 5, 6], // 0=Domingo ... 6=Sábado
    enabled: true
  },
  selectedVideo: null, // nombre de archivo dentro de videos/
  volume: 100, // volumen del sistema al sonar (0-100)
  audioOutputId: 'default',
  minWatchSeconds: 10, // segundos antes de poder intentar salir
  launchAtLogin: false // el usuario lo activa cuando quiera desde la casilla
};

function configDir() {
  return process.env.ALARMA_CONFIG_DIR || path.join(os.homedir(), '.config', 'alarma_motivacional');
}

function videosDir() {
  return path.join(configDir(), 'videos');
}

function configPath() {
  return path.join(configDir(), 'config.json');
}

function ensureDirs() {
  fs.mkdirSync(videosDir(), { recursive: true }); // crea también el padre
}

/** Lee la carpeta de vídeos en el momento. Sin caché, sin índice. */
function listVideos() {
  try {
    return fs
      .readdirSync(videosDir(), { withFileTypes: true })
      .filter((e) => e.isFile() && VIDEO_EXTS.includes(path.extname(e.name).toLowerCase()))
      .map((e) => ({ name: e.name, path: path.join(videosDir(), e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  } catch (err) {
    return [];
  }
}

/** El vídeo elegido, o el primero de la carpeta si el elegido ya no está. */
function resolveVideo(cfg) {
  const videos = listVideos();
  return videos.find((v) => v.name === cfg.selectedVideo) || videos[0] || null;
}

function deepMerge(base, override) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!override || typeof override !== 'object') return out;
  for (const key of Object.keys(override)) {
    const b = base ? base[key] : undefined;
    const o = override[key];
    if (o && typeof o === 'object' && !Array.isArray(o) && b && typeof b === 'object') {
      out[key] = deepMerge(b, o);
    } else if (o !== undefined) {
      out[key] = o;
    }
  }
  return out;
}

function load({ forUpdate = false } = {}) {
  ensureDirs();
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return deepMerge(DEFAULTS, parsed);
  } catch (err) {
    if (forUpdate && err.code !== 'ENOENT') throw err;
    // Primer arranque o fichero corrupto: devolvemos los valores por defecto.
    return deepMerge(DEFAULTS, {});
  }
}

function save(patch, current = load({ forUpdate: true })) {
  const merged = deepMerge(current, patch);
  const file = configPath();
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(merged, null, 2), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (err) {
    fs.rmSync(temporary, { force: true });
    throw err;
  }
  return merged;
}

module.exports = {
  load,
  save,
  configPath,
  configDir,
  videosDir,
  listVideos,
  resolveVideo,
  DEFAULTS,
  VIDEO_EXTS
};
