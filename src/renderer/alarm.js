'use strict';

const $ = (id) => document.getElementById(id);

let phrase = '';
let minWatch = 10;
let startedAt = Date.now();
let videoAudio = null;

function updateClock() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  $('clock').textContent = `${hh}:${mm}`;
}

function setMessage(text) {
  const el = $('message');
  el.textContent = text;
  // Reinicia la animación.
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

async function playEmergencyBeeps(audioOutputId) {
  const audio = new AudioContext();
  if (audioOutputId && typeof audio.setSinkId === 'function') {
    await audio.setSinkId(audioOutputId).catch(() => {});
  }
  const master = audio.createGain();
  const compressor = audio.createDynamicsCompressor();
  master.gain.value = 2.5;
  compressor.threshold.value = -18;
  compressor.knee.value = 0;
  compressor.ratio.value = 20;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  master.connect(compressor).connect(audio.destination);
  const start = audio.currentTime + 0.05;

  for (const harmonic of [1, 2]) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(220 * harmonic, start);
    for (let i = 0; i < 3; i += 1) {
      const at = start + i * 3;
      oscillator.frequency.exponentialRampToValueAtTime(520 * harmonic, at + 1.5);
      oscillator.frequency.exponentialRampToValueAtTime(220 * harmonic, at + 3);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.8, start + 0.03);
    gain.gain.setValueAtTime(0.8, start + 9);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 9.1);
    oscillator.connect(gain).connect(master);
    oscillator.start(start);
    oscillator.stop(start + 9.1);
  }

  await new Promise((resolve) => setTimeout(resolve, 9200));
  await audio.close();
}

async function amplifyVideo(video, audioOutputId) {
  const audio = new AudioContext();
  if (audioOutputId && typeof audio.setSinkId === 'function') {
    await audio.setSinkId(audioOutputId);
  }
  const source = audio.createMediaElementSource(video);
  const gain = audio.createGain();
  const compressor = audio.createDynamicsCompressor();
  gain.gain.value = 2.5;
  compressor.threshold.value = -14;
  compressor.knee.value = 6;
  compressor.ratio.value = 12;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  source.connect(gain).connect(compressor).connect(audio.destination);
  await audio.resume();
  return audio;
}

function scheduleEmergencyRepeat(video, audioOutputId) {
  setTimeout(async () => {
    video.pause();
    await playEmergencyBeeps(audioOutputId).catch(() => {});
    await video.play().catch(() => {});
    scheduleEmergencyRepeat(video, audioOutputId);
  }, 60000);
}

// Cuenta atrás hasta que se puede pulsar "Quiero salir".
function tickExitButton() {
  const btn = $('exitBtn');
  const elapsed = (Date.now() - startedAt) / 1000;
  const remaining = Math.ceil(minWatch - elapsed);
  if (remaining > 0) {
    btn.disabled = true;
    btn.textContent = `Quiero salir (${remaining}s)`;
  } else {
    btn.disabled = false;
    btn.textContent = 'Quiero salir';
  }
}

async function showNewMessage() {
  try {
    const msg = await window.api.newMessage();
    if (msg) setMessage(msg);
  } catch (_) {
    /* ignore */
  }
}

function openChallenge() {
  $('challenge').classList.remove('hidden');
  $('phrase').textContent = phrase;
  const input = $('phraseInput');
  input.value = '';
  input.focus();
  $('error').classList.add('hidden');
}

function closeChallenge() {
  $('challenge').classList.add('hidden');
  showNewMessage(); // premiamos con otra dosis de motivación
}

async function tryDismiss() {
  const typed = $('phraseInput').value;
  const res = await window.api.dismiss(typed);
  if (res && res.ok) {
    // El proceso principal cerrará la ventana. Mostramos algo mientras.
    document.body.style.opacity = '0.2';
    return;
  }
  const err = $('error');
  err.textContent = 'No coincide. ' + (res && res.message ? res.message : '¡Concéntrate y vuelve a intentarlo!');
  err.classList.remove('hidden');
  const input = $('phraseInput');
  input.value = '';
  input.focus();
}

async function init() {
  const data = await window.api.alarmData();
  if (data) {
    phrase = data.phrase || '';
    minWatch = Number.isFinite(data.minWatchSeconds) ? data.minWatchSeconds : 10;
    if (data.message) setMessage(data.message);
    const video = $('video');
    video.src = data.videoUrl;
    video.volume = 1.0;
    video.muted = false;
    videoAudio = await amplifyVideo(video, data.audioOutputId || 'default').catch(() => null);
    if (!videoAudio && typeof video.setSinkId === 'function') {
      await video.setSinkId(data.audioOutputId || 'default').catch(() => {});
    }
    const tryPlay = () => video.play().catch(() => {});
    await playEmergencyBeeps(data.audioOutputId || 'default').catch(() => {});
    startedAt = Date.now();
    tryPlay();
    video.addEventListener('canplay', tryPlay, { once: true });
    scheduleEmergencyRepeat(video, data.audioOutputId || 'default');
  }

  updateClock();
  setInterval(updateClock, 1000);
  tickExitButton();
  setInterval(tickExitButton, 250);

  // Cambia el mensaje motivacional cada 8 segundos.
  setInterval(showNewMessage, 8000);

  $('exitBtn').addEventListener('click', () => {
    openChallenge();
    showNewMessage();
  });
  $('cancelBtn').addEventListener('click', closeChallenge);
  $('confirmBtn').addEventListener('click', tryDismiss);

  const input = $('phraseInput');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tryDismiss();
  });
  // Nada de copiar/pegar: hay que escribirla de verdad.
  input.addEventListener('paste', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}

init();
