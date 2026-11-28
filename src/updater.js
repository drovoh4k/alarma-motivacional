'use strict';

/**
 * Actualizaciones dentro de la app, contra las releases de este repositorio.
 *
 * Las builds van firmadas ad-hoc (sin Developer ID), así que Squirrel.Mac —y con él
 * electron-updater— rechazaría el paquete: valida que la firma del binario nuevo
 * cumpla el requisito designado del que ya está corriendo, y una firma ad-hoc va
 * atada al cdhash, que cambia en cada build. De ahí que el reemplazo se haga a mano:
 * se descarga el .zip de la release, se descomprime en el temporal y se cambia el
 * bundle de sitio con dos `rename` en el mismo volumen.
 *
 * El descomprimido NO puede ir dentro de /Applications: App Management corta la
 * escritura de contenido ejecutable ahí dentro, y `ditto` se queda a medias justo antes
 * de `Contents/MacOS`. Descomprimir fuera y mover el bundle ya terminado de una pieza
 * evita esa escritura; si el `rename` tampoco pasa, se cae a abrir el .dmg.
 */

const { app, dialog, net, shell } = require('electron');
// Al mover o borrar bundles, app.asar debe tratarse como un archivo físico.
const fs = require('original-fs');
const os = require('os');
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

/**
 * Dónde descomprimir. El temporal del usuario, si cae en el mismo volumen que la app:
 * `rename` solo intercambia dentro de un volumen, y es lo que hace que el cambio sea
 * instantáneo en vez de una copia. Si por lo que sea no coinciden, al lado de la app,
 * asumiendo que ahí la escritura puede chocar con App Management.
 */
function makeStagingDir(bundle) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alarma-update-'));
  try {
    if (fs.statSync(tmp).dev === fs.statSync(path.dirname(bundle)).dev) return tmp;
  } catch (err) {
    /* nos quedamos con el plan B */
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const beside = path.join(path.dirname(bundle), `.alarma-update-${process.pid}`);
  fs.rmSync(beside, { recursive: true, force: true });
  fs.mkdirSync(beside, { recursive: true });
  return beside;
}

/**
 * ¿Nos deja macOS mover la app instalada? Es lo único que predice si el reemplazo va a
 * funcionar: los permisos POSIX dicen que sí aunque App Management diga que no. Lo
 * comprobamos moviéndola y devolviéndola en el acto, antes de tragarnos 170 MB para nada.
 */
function canReplaceBundle(bundle) {
  const probe = `${bundle}.probe`;
  try {
    fs.rmSync(probe, { recursive: true, force: true });
    fs.renameSync(bundle, probe);
  } catch (err) {
    return false;
  }
  fs.renameSync(probe, bundle); // si esto falla la app se queda sin nombre: que se vea
  return true;
}

/** Restos de un intento anterior que se fue al garete. Se ignoran los que no se dejen. */
function sweepLeftovers(bundle) {
  const dir = path.dirname(bundle);
  const targets = [`${bundle}.old`, `${bundle}.probe`];
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.alarma-update-')) targets.push(path.join(dir, name));
    }
  } catch (err) {
    /* da igual */
  }
  for (const t of targets) {
    try {
      fs.rmSync(t, { recursive: true, force: true });
    } catch (err) {
      /* si no se deja, tampoco pasa nada */
    }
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
    const bundle = bundlePath();
    sweepLeftovers(bundle); // restos de un intento anterior, antes de empezar otro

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
    // Antes de ofrecer nada: ¿nos deja macOS mover la app? Si no, no tiene sentido
    // descargarse 170 MB para acabar mandando al usuario al instalador igualmente.
    const canInstall = Boolean(zip) && bundleIsWritable() && canReplaceBundle(bundle);

    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Hay una versión nueva',
      message: `Alarma Motivacional ${latest} está disponible.`,
      detail: `Tienes la ${current}.${
        canInstall
          ? ''
          : '\n\nmacOS no deja que la app se reemplace a sí misma donde está instalada, ' +
            'así que hay que descargar el instalador y arrastrarla a Aplicaciones.'
      }`,
      buttons: canInstall
        ? ['Instalar y reiniciar', 'Ver la release', 'Ahora no']
        : ['Descargar el instalador', 'Ver la release', 'Ahora no'],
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

/**
 * Un .app solo cuenta si trae Info.plist y su ejecutable. Un descomprimido a medias deja
 * un directorio que parece una app y no lo es; instalarlo encima de la buena dejaría al
 * usuario con algo que no arranca.
 */
function isUsableBundle(dir) {
  try {
    const plist = fs.readFileSync(path.join(dir, 'Contents', 'Info.plist'), 'utf8');
    const m = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
    if (!m) return false;
    return fs.statSync(path.join(dir, 'Contents', 'MacOS', m[1])).isFile();
  } catch (err) {
    return false;
  }
}

/** La primera .app usable del árbol (algunos zips la envuelven en una carpeta). */
function findApp(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.endsWith('.app') && isUsableBundle(full)) return full;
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
  try {
    fs.rmSync(backup, { recursive: true, force: true });
  } catch (err) {
    // El intercambio ya terminó. sweepLeftovers reintentará la limpieza al comprobar actualizaciones.
    console.warn('No se pudo borrar el respaldo de la actualización:', err.message);
  }
}

async function install(zipUrl, version, onProgress) {
  const bundle = bundlePath();
  const staging = makeStagingDir(bundle);
  const archive = path.join(staging, 'update.zip');

  try {
    onProgress(0);
    await download(zipUrl, archive, onProgress);
    onProgress(undefined); // descomprimir 170 MB tarda; que no parezca que se ha colgado

    await exec('/usr/bin/ditto', ['-x', '-k', archive, staging]);
    const fresh = findApp(staging);
    if (!fresh) {
      throw new Error('El archivo descargado no trae una copia completa de la app.');
    }

    // El zip viene de la propia app, así que no lleva cuarentena; la quitamos por si
    // acaso para que macOS no bloquee el primer arranque tras actualizar.
    await exec('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', fresh]).catch(() => {});

    swapBundle(fresh, bundle);
    relaunch(bundle);
  } catch (err) {
    showInstallFailed(err, version);
  } finally {
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch (rmErr) {
      // Que no se pueda limpiar no debe tapar el error de verdad.
      console.error('No se pudo borrar el temporal de la actualización:', rmErr.message);
    }
  }
}

/**
 * Ofrecer siempre el .dmg: el reemplazo automático puede chocar con protecciones del
 * sistema, pero arrastrar la app a Aplicaciones funciona siempre.
 */
async function showInstallFailed(err, version) {
  const blocked = ['EPERM', 'EACCES', 'EROFS'].includes(err.code) || /EPERM|EACCES/.test(err.message);
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'No se pudo instalar la actualización',
    message: err.message,
    detail: blocked
      ? 'macOS no deja que la app se reemplace a sí misma donde está instalada. Descarga ' +
        `la ${version} y arrástrala a Aplicaciones; también puedes autorizar la app en ` +
        'Ajustes del Sistema → Privacidad y seguridad → Gestión de apps.'
      : `Descarga la ${version} y arrástrala a Aplicaciones.`,
    buttons: ['Descargar el instalador', 'Ahora no'],
    defaultId: 0,
    cancelId: 1
  });
  if (response === 0) shell.openExternal(`https://github.com/${REPO}/releases/latest`);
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

module.exports = { checkForUpdates, versionFromTag, isNewer, swapBundle, isUsableBundle };
