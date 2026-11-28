'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const config = require('../src/config');

// Se ejecuta en la página real, con el preload de producción.
async function editSettings() {
  const days = document.getElementById('days');
  if (!days.firstElementChild) {
    await new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(days, { childList: true });
    });
  }
  if (document.getElementById('save')) throw new Error('Sigue apareciendo el botón Guardar');
  function edit(id, value, event = 'input') {
    const input = document.getElementById(id);
    input.value = value;
    input.dispatchEvent(new Event(event, { bubbles: true }));
  }

  edit('time', '08:17');
  days.firstElementChild.click();
  document.getElementById('enabled').click();
  document.querySelectorAll('#videoList input')[1].click();
  document.getElementById('audioOutput').add(new Option('Altavoz de prueba', 'altavoz'));
  edit('audioOutput', 'altavoz', 'change');
  edit('minWatch', '');
  edit('minWatch', '25');
  document.getElementById('launchAtLogin').click();
  while (!(await window.api.getConfig()).launchAtLogin) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  edit('volume', '58');
  edit('volume', '42');
  document.getElementById('test').click();
}

async function run() {
  const patches = [];
  ipcMain.handle('config:get', () => config.load());
  ipcMain.handle('videos:list', () => ['a.mp4', 'b.mp4'].map((name) => ({ name, path: name })));
  ipcMain.handle('config:save', (_event, patch) => {
    patches.push(patch);
    return config.save(patch);
  });
  const tested = new Promise((resolve) => {
    ipcMain.handle('alarm:test', () => { resolve(config.load()); });
  });
  const win = new BrowserWindow({
    show: false,
    webPreferences: { preload: path.join(__dirname, '../src/preload.js'), backgroundThrottling: false }
  });
  await win.loadFile(path.join(__dirname, '../src/renderer/settings.html'));
  await win.webContents.executeJavaScript(`(${editSettings})()`);
  assert.deepEqual(await tested, {
    alarm: { time: '08:17', days: [0, 2, 3, 4, 5, 6], enabled: false },
    selectedVideo: 'b.mp4', volume: 42, audioOutputId: 'altavoz', minWatchSeconds: 25, launchAtLogin: true
  });
  assert.ok(patches.every((patch) => Object.keys(patch).length === 1 && patch.minWatchSeconds !== 0));
  console.log('OK: cada ajuste se guarda al tocarlo y Probar alarma usa los cambios más recientes.');
}

if (process.versions.electron) {
  app.setPath('userData', process.env.ALARMA_CONFIG_DIR);
  app.dock?.hide();
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.whenReady().then(run).then(() => app.exit(0)).catch((err) => {
    console.error(err);
    app.exit(1);
  });
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alarma-ajustes-'));
  try {
    require('node:child_process').execFileSync(require('electron'), [__filename], {
      env: { ...process.env, ALARMA_CONFIG_DIR: dir }, stdio: 'inherit', timeout: 15000
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
