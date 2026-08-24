'use strict';

/**
 * Verifica el comportamiento de la alarma en pantalla completa y de las pantallas
 * en negro (multi-monitor), y se CIERRA SOLO a los 4 segundos.
 *
 *  - Crea la ventana de alarma en la pantalla principal (sin kiosk, método fiable).
 *  - Crea una ventana NEGRA (focusable:false) como las de las pantallas secundarias.
 *  - Comprueba que la negra se muestra pero NO roba el foco a la principal
 *    (imprescindible para poder escribir la frase de salida).
 *
 * Ejecutar:  ./node_modules/.bin/electron tests/test-alarm-window.js
 */

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

app.whenReady().then(() => {
  ipcMain.handle('alarm:data', () => null);
  ipcMain.handle('alarm:newMessage', () => 'Prueba multi-pantalla…');
  ipcMain.handle('alarm:dismiss', () => ({ ok: true }));

  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const b = primary.bounds;

  // Ventana de alarma (pantalla principal).
  const alarm = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  alarm.setAlwaysOnTop(true, 'screen-saver');
  alarm.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'alarm.html'));

  // Ventana NEGRA (como las pantallas secundarias). En una máquina real se crea
  // una por cada pantalla que no sea la principal; aquí forzamos una para probar.
  const black = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    show: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  black.setAlwaysOnTop(true, 'screen-saver');
  black.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'blackout.html'));

  alarm.once('ready-to-show', () => {
    alarm.show();
    app.focus({ steal: true });
    alarm.focus();
    alarm.moveTop();
  });
  black.once('ready-to-show', () => {
    black.showInactive();
    black.moveTop();
  });

  setTimeout(() => {
    const alarmFocused = alarm.isFocused();
    const blackVisible = black.isVisible();
    const blackFocused = black.isFocused();
    console.log('DISPLAYS=' + displays.length);
    console.log('ALARM_VISIBLE=' + alarm.isVisible());
    console.log('ALARM_FOCUSED=' + alarmFocused);
    console.log('BLACKOUT_VISIBLE=' + blackVisible);
    console.log('BLACKOUT_FOCUSED=' + blackFocused);
    // La negra debe verse; la principal debe conservar el foco; la negra NO.
    const ok = blackVisible && alarmFocused && !blackFocused;
    console.log(ok ? 'MULTISCREEN_TEST_PASS' : 'MULTISCREEN_TEST_FAIL');
    app.exit(0);
  }, 4000);
});

app.on('window-all-closed', () => {});
