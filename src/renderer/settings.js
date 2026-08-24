'use strict';

const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']; // índice = getDay()
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // mostramos Lun..Dom

let state = null;
let videos = []; // se relee de la carpeta, no se guarda en config.json

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 1800);
}

function renderDays() {
  const box = $('days');
  box.innerHTML = '';
  for (const d of ORDER) {
    const el = document.createElement('div');
    el.className = 'day' + (state.alarm.days.includes(d) ? ' on' : '');
    el.textContent = DAY_LABELS[d];
    el.addEventListener('click', () => {
      const i = state.alarm.days.indexOf(d);
      if (i >= 0) state.alarm.days.splice(i, 1);
      else state.alarm.days.push(d);
      renderDays();
    });
    box.appendChild(el);
  }
}

function renderVideos() {
  const list = $('videoList');
  const empty = $('videoEmpty');
  list.innerHTML = '';
  empty.style.display = videos.length ? 'none' : 'block';

  for (const v of videos) {
    const li = document.createElement('li');
    li.className = 'video-item' + (v.name === state.selectedVideo ? ' selected' : '');

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'selVideo';
    radio.className = 'video-radio';
    radio.checked = v.name === state.selectedVideo;
    radio.addEventListener('change', () => {
      state.selectedVideo = v.name;
      renderVideos();
    });

    const info = document.createElement('div');
    info.style.flex = '1';
    info.style.minWidth = '0';
    const name = document.createElement('div');
    name.className = 'video-name';
    name.textContent = v.name;
    const p = document.createElement('div');
    p.className = 'video-path';
    p.textContent = v.path;
    info.appendChild(name);
    info.appendChild(p);

    li.appendChild(radio);
    li.appendChild(info);
    list.appendChild(li);
  }
}

/** Relee la carpeta de vídeos y repinta. */
async function refreshVideos() {
  videos = await window.api.listVideos();
  if (!videos.some((v) => v.name === state.selectedVideo)) {
    state.selectedVideo = videos.length ? videos[0].name : null;
  }
  renderVideos();
  $('nextAlarm').textContent = nextAlarmText();
}

async function renderAudioOutputs() {
  const select = $('audioOutput');
  const selected = state.audioOutputId || 'default';
  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter((device) => device.kind === 'audiooutput');
  select.replaceChildren(new Option('Salida predeterminada', 'default'));
  outputs.forEach((device, index) => {
    select.add(new Option(device.label || `Salida de audio ${index + 1}`, device.deviceId));
  });
  select.value = outputs.some((device) => device.deviceId === selected) ? selected : 'default';
}

function nextAlarmText() {
  if (!state.alarm.enabled) return 'La alarma está desactivada.';
  if (!videos.length) return '⚠️ Copia un vídeo en la carpeta para que la alarma funcione.';
  const days =
    state.alarm.days.length === 7
      ? 'todos los días'
      : ORDER.filter((d) => state.alarm.days.includes(d))
          .map((d) => DAY_LABELS[d])
          .join(', ') || 'ningún día';
  return `Sonará a las ${state.alarm.time} · ${days}`;
}

function renderAll() {
  $('time').value = state.alarm.time;
  $('enabled').checked = state.alarm.enabled;
  $('volume').value = state.volume;
  $('volumeVal').textContent = `${state.volume}%`;
  renderAudioOutputs().catch(() => {});
  $('minWatch').value = state.minWatchSeconds;
  $('launchAtLogin').checked = state.launchAtLogin;
  $('nextAlarm').textContent = nextAlarmText();
  renderDays();
  renderVideos();
}

function collect() {
  state.alarm.time = $('time').value || '07:00';
  state.alarm.enabled = $('enabled').checked;
  state.volume = parseInt($('volume').value, 10);
  state.audioOutputId = $('audioOutput').value || 'default';
  state.minWatchSeconds = Math.max(0, parseInt($('minWatch').value, 10) || 0);
  state.launchAtLogin = $('launchAtLogin').checked;
  return state;
}

function wire() {
  $('time').addEventListener('input', () => {
    state.alarm.time = $('time').value;
    $('nextAlarm').textContent = nextAlarmText();
  });
  $('enabled').addEventListener('change', () => {
    state.alarm.enabled = $('enabled').checked;
    $('nextAlarm').textContent = nextAlarmText();
  });
  $('volume').addEventListener('input', () => {
    $('volumeVal').textContent = `${$('volume').value}%`;
  });
  navigator.mediaDevices.addEventListener('devicechange', () => renderAudioOutputs().catch(() => {}));

  $('openFolder').addEventListener('click', () => window.api.openVideosFolder());

  // Al volver a la ventana releemos la carpeta: si has copiado o borrado
  // vídeos por fuera, la lista se actualiza sola.
  window.addEventListener('focus', () => refreshVideos().catch(() => {}));

  $('save').addEventListener('click', async () => {
    state = await window.api.saveConfig(collect());
    renderAll();
    toast('Guardado ✓');
  });

  $('test').addEventListener('click', async () => {
    // Guardamos antes para probar con la configuración actual.
    state = await window.api.saveConfig(collect());
    await window.api.testAlarm();
  });

  $('minimize').addEventListener('click', () => window.api.hideWindow());

  window.api.onConfigChanged((cfg) => {
    state = cfg;
    renderAll();
  });
}

(async function init() {
  state = await window.api.getConfig();
  videos = await window.api.listVideos();
  if (!videos.some((v) => v.name === state.selectedVideo)) {
    state.selectedVideo = videos.length ? videos[0].name : null;
  }
  wire();
  renderAll();
})();
