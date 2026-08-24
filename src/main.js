'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  protocol,
  net,
  nativeImage,
  screen,
  shell
} = require('electron');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { pathToFileURL } = require('url');

const config = require('./config');
const updater = require('./updater');
const { MESSAGES, EXIT_PHRASES, pick } = require('./messages');

// --------------------------------------------------------------------------
// Esquema privilegiado para servir vídeos locales al <video> de la ventana de
// alarma sin desactivar la seguridad web. media://local/<ruta-codificada>
// --------------------------------------------------------------------------
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
      bypassCSP: true
    }
  }
]);

function mediaUrl(filePath) {
  return `media://local/${encodeURIComponent(filePath)}`;
}

// --------------------------------------------------------------------------
// Estado global
// --------------------------------------------------------------------------
let tray = null;
let settingsWin = null;
let alarmWin = null;
let blackoutWins = []; // ventanas negras que cubren las pantallas secundarias
let alarmLocked = false; // true mientras la alarma no se puede cerrar
let currentAlarm = null; // { phrase, message, videoPath, minWatchSeconds }
let previousVolume = null; // volumen del sistema antes de la alarma
let lastFireKey = null; // evita que la alarma se dispare dos veces el mismo minuto

const SMOKE = process.env.SMOKE === '1'; // arranque de prueba (auto-cierra)

// --------------------------------------------------------------------------
// Instancia única (una alarma no debe duplicarse)
// --------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showSettings());
}

// --------------------------------------------------------------------------
// Control del volumen del sistema (macOS vía AppleScript)
// --------------------------------------------------------------------------
function run(cmd) {
  return new Promise((resolve) => {
    exec(cmd, (err, stdout) => resolve(err ? null : (stdout || '').trim()));
  });
}

async function getSystemVolume() {
  if (process.platform !== 'darwin') return null;
  const out = await run("osascript -e 'output volume of (get volume settings)'");
  const n = parseInt(out, 10);
  return Number.isFinite(n) ? n : null;
}

async function setSystemVolume(vol) {
  if (process.platform !== 'darwin') return;
  const v = Math.max(0, Math.min(100, Math.round(vol)));
  await run(`osascript -e 'set volume output volume ${v}'`);
  await run("osascript -e 'set volume without output muted'");
}

// --------------------------------------------------------------------------
// Ventana de configuración
// --------------------------------------------------------------------------
function createSettingsWindow() {
  settingsWin = new BrowserWindow({
    width: 760,
    height: 720,
    minWidth: 620,
    minHeight: 560,
    title: 'Alarma Motivacional',
    show: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#12141c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));

  settingsWin.once('ready-to-show', () => {
    if (!SMOKE) settingsWin.show();
  });

  // Cerrar la ventana la esconde en la bandeja (no cierra la app).
  settingsWin.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      settingsWin.hide();
    }
  });

  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

function showSettings() {
  // Sin icono en el Dock la app nunca está «al frente», así que `win.focus()` por su
  // cuenta enseña la ventana pero deja el teclado en la app anterior. Hay que activar
  // la app entera o no se puede escribir en los campos.
  app.focus({ steal: true });
  if (!settingsWin) {
    createSettingsWindow();
    settingsWin.once('ready-to-show', () => settingsWin.show());
  } else {
    settingsWin.show();
    settingsWin.focus();
  }
}

// --------------------------------------------------------------------------
// Ventana de alarma (pantalla completa, modo kiosco)
// --------------------------------------------------------------------------
// Pone en negro TODAS las pantallas menos la principal, para que no se puedan
// usar como vía de escape. Son ventanas que no aceptan foco (focusable:false),
// así que nunca le roban el teclado a la pantalla principal (donde se escribe la
// frase para salir).
function createBlackoutWindows() {
  const primaryId = screen.getPrimaryDisplay().id;
  for (const d of screen.getAllDisplays()) {
    if (d.id === primaryId) continue;
    const b = d.bounds;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      show: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      backgroundColor: '#000000',
      webPreferences: { contextIsolation: true, nodeIntegration: false }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.loadFile(path.join(__dirname, 'renderer', 'blackout.html'));
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.showInactive(); // mostrar sin activar (sin robar foco)
        win.moveTop();
      }
    });
    win.on('close', (e) => {
      if (alarmLocked) e.preventDefault();
    });
    blackoutWins.push(win);
  }
}

function raiseBlackouts() {
  for (const w of blackoutWins) {
    if (!w.isDestroyed()) w.moveTop();
  }
}

function closeBlackouts() {
  for (const w of blackoutWins) {
    try {
      if (!w.isDestroyed()) w.destroy();
    } catch (err) {
      /* ignore */
    }
  }
  blackoutWins = [];
}

async function triggerAlarm() {
  if (alarmWin) return; // ya está sonando

  const cfg = config.load();
  const video = config.resolveVideo(cfg);

  if (!video) {
    // Sin vídeos configurados: abrimos ajustes y avisamos.
    showSettings();
    dialog.showMessageBox(settingsWin, {
      type: 'warning',
      title: 'No hay vídeos',
      message: 'La alarma se ha activado pero la carpeta de vídeos está vacía.',
      detail: `Copia al menos un vídeo motivacional en:\n${config.videosDir()}`
    });
    return;
  }

  currentAlarm = {
    phrase: pick(EXIT_PHRASES),
    message: pick(MESSAGES),
    videoPath: video.path,
    audioOutputId: cfg.audioOutputId,
    minWatchSeconds: cfg.minWatchSeconds
  };

  // Subimos el volumen del sistema al máximo configurado (guardando el previo).
  previousVolume = await getSystemVolume();
  await setSystemVolume(cfg.volume);

  alarmLocked = true;
  refreshTrayMenu(); // deshabilita «Salir» y «Buscar actualizaciones…» mientras suena

  // Cubrimos toda la pantalla principal. Dimensionar la ventana a los límites del
  // display garantiza que lo tape todo aunque el modo kiosco tarde o falle.
  const bounds = screen.getPrimaryDisplay().bounds;

  alarmWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    show: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: true,
    hasShadow: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });

  // Máxima pegajosidad: por encima de todo, incluso del dock y la barra de menús.
  alarmWin.setAlwaysOnTop(true, 'screen-saver');
  alarmWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  alarmWin.loadFile(path.join(__dirname, 'renderer', 'alarm.html'));

  // Mostramos solo cuando el contenido está listo (evita la ventana en blanco).
  // Una ventana sin marco, del tamaño de la pantalla y a nivel "screen-saver"
  // tapa todo (dock y barra de menús incluidos) de forma más fiable en macOS
  // multi-monitor que pasar { fullscreen:true, kiosk:true } en el constructor.
  alarmWin.once('ready-to-show', () => {
    if (!alarmWin) return;
    alarmWin.show();
    // Traemos la app al frente robando el foco: si la alarma salta mientras usas
    // otra app, el teclado debe ir a ESTA ventana (para escribir la frase de salida).
    app.focus({ steal: true });
    alarmWin.focus();
    alarmWin.moveTop();
    raiseBlackouts();
  });

  // Ponemos en negro el resto de pantallas (anti-escape en multi-monitor).
  createBlackoutWindows();

  // Si el usuario consigue cambiar de app con la alarma bloqueada, recuperamos foco.
  alarmWin.on('blur', () => {
    if (alarmLocked && alarmWin) {
      // Si consigues cambiar de app (Cmd+Tab…), recuperamos el frente y el foco.
      app.focus({ steal: true });
      alarmWin.show();
      alarmWin.focus();
      alarmWin.moveTop();
      raiseBlackouts();
    }
  });

  // Bloquear cierre mientras siga bloqueada.
  alarmWin.on('close', (e) => {
    if (alarmLocked) e.preventDefault();
  });

  alarmWin.on('closed', () => {
    alarmWin = null;
  });

  // Bloquear atajos de teclado de escape (Esc, Cmd+Q/W/H/M/Tab) mientras esté bloqueada.
  alarmWin.webContents.on('before-input-event', (e, input) => {
    if (!alarmLocked) return;
    const key = (input.key || '').toLowerCase();
    const combo = input.meta || input.control;
    if (key === 'escape') e.preventDefault();
    if (combo && ['q', 'w', 'h', 'm', 'tab'].includes(key)) e.preventDefault();
  });
}

async function dismissAlarm() {
  alarmLocked = false;
  refreshTrayMenu();
  // Restauramos el volumen previo del sistema.
  if (previousVolume !== null) {
    await setSystemVolume(previousVolume);
    previousVolume = null;
  }
  closeBlackouts();
  if (alarmWin) {
    alarmWin.close();
    alarmWin = null;
  }
  currentAlarm = null;
}

// --------------------------------------------------------------------------
// Programador: comprueba cada segundo si toca disparar la alarma
// --------------------------------------------------------------------------
function startScheduler() {
  setInterval(() => {
    if (alarmWin) return; // ya sonando
    const cfg = config.load();
    if (!cfg.alarm.enabled) return;

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const current = `${hh}:${mm}`;

    if (current === cfg.alarm.time && cfg.alarm.days.includes(now.getDay())) {
      const key = `${now.toDateString()} ${current}`;
      if (lastFireKey !== key) {
        lastFireKey = key;
        triggerAlarm();
      }
    }
  }, 1000);
}

// --------------------------------------------------------------------------
// Bandeja del sistema (tray)
// --------------------------------------------------------------------------
function buildTrayIcon() {
  const p = path.join(__dirname, '..', 'assets', 'trayTemplate.png');
  const img = nativeImage.createFromPath(p);
  if (!img.isEmpty()) {
    img.setTemplateImage(true); // macOS adapta el color al modo claro/oscuro
    return img;
  }
  // Respaldo mínimo si el icono no existe todavía.
  return nativeImage.createEmpty();
}

function refreshTrayMenu() {
  if (!tray) return;
  const cfg = config.load();
  const state = cfg.alarm.enabled ? `⏰ ${cfg.alarm.time}` : 'desactivada';
  const menu = Menu.buildFromTemplate([
    { label: `Alarma: ${state}`, enabled: false },
    { type: 'separator' },
    { label: 'Abrir configuración', click: () => showSettings() },
    {
      label: cfg.alarm.enabled ? 'Desactivar alarma' : 'Activar alarma',
      click: () => {
        const c = config.load();
        c.alarm.enabled = !c.alarm.enabled;
        config.save(c);
        broadcastConfig(c);
        refreshTrayMenu();
      }
    },
    { label: 'Probar alarma ahora', click: () => triggerAlarm() },
    { type: 'separator' },
    { label: `Versión ${app.getVersion()}`, enabled: false },
    {
      label: 'Buscar actualizaciones…',
      enabled: !alarmLocked,
      click: () => checkForUpdates({ silent: false })
    },
    { type: 'separator' },
    {
      label: 'Salir',
      click: () => {
        if (alarmLocked) return; // no se puede salir con la alarma sonando
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(buildTrayIcon());
  tray.setToolTip('Alarma Motivacional');
  refreshTrayMenu();
}

// La descarga de una actualización pesa más de 100 MB: enseñamos el progreso al lado
// del icono de la bandeja en vez de abrir otra ventana. `null` lo borra.
function checkForUpdates(opts) {
  // Con la alarma sonando, no: el diálogo sería modal por encima del kiosco, o sea una
  // vía de escape sin escribir la frase. Y reiniciar a media alarma tampoco ayuda.
  if (alarmLocked) return Promise.resolve();

  return updater.checkForUpdates({
    ...opts,
    onProgress: (fraction) => {
      if (!tray || tray.isDestroyed()) return;
      if (fraction === null) tray.setTitle('');
      else if (typeof fraction === 'number') tray.setTitle(`⬇ ${Math.round(fraction * 100)}%`);
      else tray.setTitle('⬇ …');
    }
  });
}

// --------------------------------------------------------------------------
// Comunicación con las ventanas (IPC)
// --------------------------------------------------------------------------
function broadcastConfig(cfg) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('config:changed', cfg);
  }
}

function registerIpc() {
  ipcMain.handle('config:get', () => config.load());

  ipcMain.handle('config:save', (_e, incoming) => {
    const saved = config.save(incoming);
    try {
      app.setLoginItemSettings({ openAtLogin: !!saved.launchAtLogin });
    } catch (err) {
      console.error('No se pudo configurar el inicio automático:', err);
    }
    refreshTrayMenu();
    return saved;
  });

  ipcMain.handle('videos:list', () => config.listVideos());

  ipcMain.handle('videos:openFolder', async () => {
    const dir = config.videosDir();
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('alarm:test', () => {
    triggerAlarm();
    return true;
  });

  ipcMain.handle('window:hide', () => {
    if (settingsWin) settingsWin.hide();
    return true;
  });

  // ---- Ventana de alarma ----
  ipcMain.handle('alarm:data', () => {
    if (!currentAlarm) return null;
    return {
      videoUrl: mediaUrl(currentAlarm.videoPath),
      message: currentAlarm.message,
      phrase: currentAlarm.phrase,
      audioOutputId: currentAlarm.audioOutputId,
      minWatchSeconds: currentAlarm.minWatchSeconds
    };
  });

  ipcMain.handle('alarm:newMessage', () => pick(MESSAGES));

  ipcMain.handle('alarm:dismiss', (_e, typed) => {
    if (!currentAlarm) return { ok: true };
    const norm = (s) =>
      (s || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    if (norm(typed) === norm(currentAlarm.phrase)) {
      dismissAlarm();
      return { ok: true };
    }
    return { ok: false, message: pick(MESSAGES) };
  });
}

// --------------------------------------------------------------------------
// Ciclo de vida de la app
// --------------------------------------------------------------------------
// Evitar que se cierre al no haber ventanas (es una app de bandeja).
app.on('window-all-closed', (e) => {
  e.preventDefault();
});

// Bloquear la salida mientras la alarma esté sonando.
app.on('before-quit', (e) => {
  if (alarmLocked) {
    e.preventDefault();
    return;
  }
  app.isQuitting = true;
});

app.on('activate', () => showSettings());

app.whenReady().then(() => {
  // Fuera del Dock: esto es una app de bandeja. En la build empaquetada lo hace
  // LSUIElement desde el Info.plist (sin parpadeo al arrancar); esta llamada es para
  // que `npm start` se comporte igual en desarrollo.
  if (app.dock) app.dock.hide();

  // Servir vídeos locales de forma segura.
  protocol.handle('media', async (request) => {
    try {
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const response = await net.fetch(pathToFileURL(filePath).href, { headers: request.headers });
      const headers = new Headers(response.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(response.body, { status: response.status, headers });
    } catch (err) {
      return new Response('No encontrado', { status: 404 });
    }
  });

  // Aplicar inicio automático según configuración.
  const cfg = config.load();
  try {
    app.setLoginItemSettings({ openAtLogin: !!cfg.launchAtLogin });
  } catch (err) {
    /* no crítico */
  }

  registerIpc();
  createTray();
  createSettingsWindow();
  startScheduler();

  // Comprobación silenciosa al arrancar: solo molesta si hay algo nuevo. Con retraso
  // para no competir con el arranque (ni saltar durante el humo de las pruebas).
  if (!SMOKE) setTimeout(() => checkForUpdates({ silent: true }), 5000);

  if (SMOKE) {
    // Arranque de prueba: verificamos que todo carga y salimos.
    setTimeout(() => {
      console.log('SMOKE OK: la app arrancó correctamente.');
      app.isQuitting = true;
      app.exit(0);
    }, 2500);
  }
});
