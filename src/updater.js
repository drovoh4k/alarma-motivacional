'use strict';

/**
 * Actualizaciones dentro de la app, contra las releases de este repositorio.
 *
 * Las builds van firmadas ad-hoc (sin Developer ID), así que Squirrel.Mac —y con él
 * electron-updater— rechazaría el paquete: valida que la firma del binario nuevo
 * cumpla el requisito designado del que ya está corriendo, y una firma ad-hoc va
 * atada al cdhash, que cambia en cada build. De ahí que el reemplazo se haga a mano:
 * se descarga el .zip de la release, se descomprime al lado de la .app y se cambia
 * el bundle de sitio con dos `rename` en el mismo volumen.
 */

const { app, dialog, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const REPO = 'drovoh4k/alarma-motivacional';
const LATEST_RELEASE = `https://api.github.com/repos/${REPO}/releases/latest`;

let busy = false;

// ---------------------------------------------------------------- utilidades

function exec(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} falló: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout);
    });
  });
}

/** Las etiquetas se publican como `drovo-1.0.42`: nos quedamos con el número. */
function versionFromTag(tag) {
  const m = /[0-9]+(?:\.[0-9]+)*/.exec(tag || '');
  return m ? m[0] : '0';
}

function isNewer(remote, local) {
  const r = remote.split('.').map(Number);
  const l = local.split('.').map(Number);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const a = r[i] || 0;
    const b = l[i] || 0;
    if (a !== b) return a > b;
  }
  return false;
}

/** La .app instalada: execPath es <bundle>/Contents/MacOS/<binario>. */
function bundlePath() {
  return path.resolve(process.execPath, '..', '..', '..');
}

/**
 * Reemplazarse a sí misma solo tiene sentido si podemos reescribir el bundle: una
 * app en /Applications sin permisos, o abierta desde un .dmg de solo lectura, no puede.
 */
function bundleIsWritable() {
  const bundle = bundlePath();
  try {
    fs.accessSync(bundle, fs.constants.W_OK);
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK);
    return bundle.endsWith('.app');
  } catch (err) {
    return false;
  }
}

function assetUrl(assets, ext) {
  const hit = (assets || []).find((a) => (a.name || '').toLowerCase().endsWith(ext));
  return hit ? hit.browser_download_url : null;
}

// ------------------------------------------------------------------ consulta

async function fetchLatest() {
  const res = await net.fetch(LATEST_RELEASE, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store'
  });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);
  return res.json();
}

/**
 * @param {object}   opts
 * @param {boolean}  opts.silent      no avisa si ya está al día o si falla la consulta
 * @param {function} opts.onProgress  0..1 mientras descarga, undefined si no se sabe
 *                                    cuánto queda, y null cuando ya no hay nada en curso
 */
async function checkForUpdates({ silent = false, onProgress = () => {} } = {}) {
  if (busy) return;
  if (!app.isPackaged) {
    if (!silent) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Actualizaciones',
        message: 'Estás ejecutando la app desde el código fuente.',
        detail: 'Las actualizaciones automáticas solo funcionan en la app instalada.'
      });
    }
    return;
  }

  busy = true;
  try {
    const release = await fetchLatest();
    const latest = versionFromTag(release.tag_name);
    const current = app.getVersion();

    if (!isNewer(latest, current)) {
      if (!silent) {
        await dialog.showMessageBox({
          type: 'info',
          title: 'Todo al día',
          message: `Ya tienes la última versión (${current}).`
        });
      }
      return;
    }

    const zip = assetUrl(release.assets, '.zip');
    const dmg = assetUrl(release.assets, '.dmg');
    const page = release.html_url;
    const canInstall = Boolean(zip) && bundleIsWritable();

    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Hay una versión nueva',
      message: `Alarma Motivacional ${latest} está disponible.`,
      detail: `Tienes la ${current}.${
        canInstall ? '' : '\n\nNo puedo reemplazar la app desde aquí; descárgala a mano.'
      }`,
      buttons: canInstall
        ? ['Instalar y reiniciar', 'Ver la release', 'Ahora no']
        : ['Descargar', 'Ver la release', 'Ahora no'],
      defaultId: 0,
      cancelId: 2
    });

    if (response === 1) {
      if (page) shell.openExternal(page);
      return;
    }
    if (response !== 0) return;

    if (!canInstall) {
      if (dmg || page) shell.openExternal(dmg || page);
      return;
    }

    await install(zip, latest, onProgress);
  } catch (err) {
    if (!silent) {
      dialog.showMessageBox({
        type: 'warning',
        title: 'No se pudo comprobar si hay actualizaciones',
        message: err.message,
        detail: `Puedes descargarla a mano en https://github.com/${REPO}/releases`
      });
    }
  } finally {
    onProgress(null);
    busy = false;
  }
}

// ----------------------------------------------------------------- instalación

async function download(url, dest, onProgress) {
  const res = await net.fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`La descarga falló (HTTP ${res.status}).`);

  const total = Number(res.headers.get('content-length')) || 0;
  let done = 0;
  const body = Readable.fromWeb(res.body);
  // Sin content-length no podemos dar un porcentaje: avisamos de que no se sabe en vez
  // de dejar un 0 % clavado durante toda la descarga.
  if (!total) onProgress(undefined);
  body.on('data', (chunk) => {
    done += chunk.length;
    if (total) onProgress(done / total);
  });
  await pipeline(body, fs.createWriteStream(dest));
}

/** La primera .app que aparezca en el árbol (algunos zips la envuelven en una carpeta). */
function findApp(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.endsWith('.app')) return full;
    const nested = findApp(full);
    if (nested) return nested;
  }
  return null;
}

/**
 * Cambia el bundle instalado por el nuevo con dos `rename` en el mismo volumen. Si el
 * segundo falla, devolvemos el viejo a su sitio: un fallo a medias no puede dejar al
 * usuario sin app.
 */
function swapBundle(fresh, bundle) {
  const backup = `${bundle}.old`;
  fs.rmSync(backup, { recursive: true, force: true });
  fs.renameSync(bundle, backup);
  try {
    fs.renameSync(fresh, bundle);
  } catch (err) {
    fs.renameSync(backup, bundle);
    throw err;
  }
  fs.rmSync(backup, { recursive: true, force: true });
}

async function install(zipUrl, version, onProgress) {
  const bundle = bundlePath();
  // Todo en el mismo volumen que la app: `rename` solo intercambia dentro de un
  // volumen, y es lo que hace que el cambio sea instantáneo en vez de una copia.
  const staging = path.join(path.dirname(bundle), `.alarma-update-${process.pid}`);
  const archive = path.join(staging, 'update.zip');

  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });

  try {
    onProgress(0);
    await download(zipUrl, archive, onProgress);
    onProgress(undefined); // descomprimir 170 MB tarda; que no parezca que se ha colgado

    await exec('/usr/bin/ditto', ['-x', '-k', archive, staging]);
    const fresh = findApp(staging);
    if (!fresh) throw new Error('El archivo descargado no contiene ninguna .app.');

    // El zip viene de la propia app, así que no lleva cuarentena; la quitamos por si
    // acaso para que macOS no bloquee el primer arranque tras actualizar.
    await exec('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', fresh]).catch(() => {});

    swapBundle(fresh, bundle);
    relaunch(bundle);
  } catch (err) {
    dialog.showMessageBox({
      type: 'warning',
      title: 'No se pudo instalar la actualización',
      message: err.message,
      detail:
        `Si macOS ha bloqueado el cambio, autoriza la app en Ajustes del Sistema → ` +
        `Privacidad y seguridad → Gestión de apps. También puedes instalar la versión ` +
        `${version} a mano desde https://github.com/${REPO}/releases`
    });
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Reabrimos el bundle nuevo cuando este proceso ya no existe, para que la instancia
 * nueva no pelee con la vieja por el mismo bundle id (la app usa instancia única).
 */
function relaunch(bundle) {
  const script =
    'while /bin/kill -0 "$1" >/dev/null 2>&1; do /bin/sleep 0.2; done; /usr/bin/open "$2"';
  // La ruta viaja como argumento: un path con $, ` o " no debe interpretarse.
  spawn('/bin/sh', ['-c', script, 'alarma-relaunch', String(process.pid), bundle], {
    detached: true,
    stdio: 'ignore'
  }).unref();

  app.isQuitting = true;
  app.quit();
}

module.exports = { checkForUpdates, versionFromTag, isNewer, swapBundle };
