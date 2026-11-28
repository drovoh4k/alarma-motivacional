'use strict';

const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']; // índice = getDay()
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // mostramos Lun..Dom

let state = null;
let videos = []; // se relee de la carpeta, no se guarda en config.json
let lastSave = Promise.resolve();

const $ = (id) => document.getElementById(id);

async function save(changes) {
  if (changes.alarm) {
    Object.assign(state.alarm, changes.alarm);
    $('nextAlarm').textContent = nextAlarmText();
  } else {
    Object.assign(state, changes);
  }
  const request = window.api.saveConfig(changes);
  lastSave = request;
  try {
    await request;
    if (lastSave === request) $('saveStatus').textContent = 'Cambios guardados';
  } catch {
    $('saveStatus').textContent = 'No se pudo guardar el ajuste.';
    const latest = lastSave;
    const saved = await window.api.getConfig().catch(() => null);
    if (saved && lastSave === latest) {
      state = saved;
      renderAll();
      lastSave = Promise.resolve();
    }
  }
}

function renderDays() {
  const box = $('days');
  box.innerHTML = '';
  for (const d of ORDER) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'day' + (state.alarm.days.includes(d) ? ' on' : '');
    el.setAttribute('aria-pressed', String(state.alarm.days.includes(d)));
    el.textContent = DAY_LABELS[d];
    el.addEventListener('click', () => {
      const active = !state.alarm.days.includes(d);
      const days = active ? [...state.alarm.days, d] : state.alarm.days.filter((day) => day !== d);
      el.classList.toggle('on', active);
      el.setAttribute('aria-pressed', String(active));
      save({ alarm: { days } });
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
      save({ selectedVideo: v.name });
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
  const devices = await navigator.mediaDevices.enumerateDevices();
  const selected = state.audioOutputId || 'default';
  const outputs = devices.filter((device) => device.kind === 'audiooutput');
  select.replaceChildren(new Option('Salida predeterminada', 'default'));
  outputs.forEach((device, index) => {
    select.add(new Option(device.label || `Salida de audio ${index + 1}`, device.deviceId));
  });
  select.value = outputs.some((device) => device.deviceId === selected) ? selected : 'default';
}

function nextAlarmText() {
  if (!state.alarm.enabled) return 'La alarma está desactivada.';
  const days =
    state.alarm.days.length === 7
      ? 'todos los días'
      : ORDER.filter((d) => state.alarm.days.includes(d))
          .map((d) => DAY_LABELS[d])
          .join(', ') || 'ningún día';
  const mode = videos.length ? '' : ' · solo sonido';
  return `Sonará a las ${state.alarm.time} · ${days}${mode}`;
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

function wire() {
  $('time').addEventListener('input', () => {
    if ($('time').value) save({ alarm: { time: $('time').value } });
  });
  $('time').addEventListener('blur', () => {
    $('time').value = state.alarm.time;
  });
  $('enabled').addEventListener('change', () => save({ alarm: { enabled: $('enabled').checked } }));
  $('volume').addEventListener('input', () => {
    $('volumeVal').textContent = `${$('volume').value}%`;
    save({ volume: $('volume').valueAsNumber });
  });
  $('audioOutput').addEventListener('change', () => save({ audioOutputId: $('audioOutput').value }));
  const minWatch = $('minWatch');
  minWatch.addEventListener('input', () => {
    const seconds = minWatch.valueAsNumber;
    if (Number.isInteger(seconds) && seconds >= Number(minWatch.min) && seconds <= Number(minWatch.max)) {
      save({ minWatchSeconds: seconds });
    }
  });
  minWatch.addEventListener('blur', () => { minWatch.value = state.minWatchSeconds; });
  $('launchAtLogin').addEventListener('change', () => save({ launchAtLogin: $('launchAtLogin').checked }));
  navigator.mediaDevices.addEventListener('devicechange', () => renderAudioOutputs().catch(() => {}));

  $('openFolder').addEventListener('click', () => window.api.openVideosFolder());

  // Al volver a la ventana releemos la carpeta: si has copiado o borrado
  // vídeos por fuera, la lista se actualiza sola.
  window.addEventListener('focus', () => refreshVideos().catch(() => {}));

  $('test').addEventListener('click', async () => {
    try {
      await lastSave;
    } catch {
      return;
    }
    await window.api.testAlarm();
  });

  $('minimize').addEventListener('click', () => window.api.hideWindow());

  window.api.onConfigChanged((cfg) => {
    state.alarm.enabled = cfg.alarm.enabled;
    $('enabled').checked = cfg.alarm.enabled;
    $('nextAlarm').textContent = nextAlarmText();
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
