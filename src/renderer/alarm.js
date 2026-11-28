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

function scheduleIntro(audio, master, start) {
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
  return 9.1;
}

// Cada nota multiplica la frecuencia base; un cero deja un silencio.
const REPEAT_PATTERNS = [
  { wave: 'square', beat: 0.15, notes: [1, 1, 1, 0, 1.5, 0, 0] },
  { wave: 'sawtooth', beat: 0.42, notes: [1, 1.67] },
  { wave: 'square', beat: 0.14, notes: [1, 1.25, 1.5, 2, 0] },
  { wave: 'sawtooth', beat: 0.24, notes: [2, 1.5, 1.25, 1, 0, 0] }
];

function nextRepeatPattern(previousPattern) {
  const choices = REPEAT_PATTERNS.filter((pattern) => pattern !== previousPattern);
  return choices[Math.floor(Math.random() * choices.length)];
}

function scheduleVariation(audio, master, start, pattern) {
  const baseHz = 320 + Math.random() * 340;
  const beat = pattern.beat * (0.8 + Math.random() * 0.5);
  const steps = Math.ceil((5 + Math.random() * 3) / beat);
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = pattern.wave;
  gain.gain.value = 0;
  oscillator.connect(gain).connect(master);
  for (let i = 0; i < steps; i++) {
    const note = pattern.notes[i % pattern.notes.length];
    if (!note) continue;
    const at = start + i * beat;
    oscillator.frequency.setValueAtTime(baseHz * note, at);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.8, at + 0.01);
    gain.gain.setValueAtTime(0.8, at + beat * 0.7);
    gain.gain.linearRampToValueAtTime(0, at + beat * 0.8);
  }
  oscillator.start(start);
  oscillator.stop(start + steps * beat);
  return steps * beat;
}

async function playEmergencyBeeps(audioOutputId, pattern) {
  const audio = new AudioContext();
  try {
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
    const duration = pattern
      ? scheduleVariation(audio, master, start, pattern)
      : scheduleIntro(audio, master, start);
    await new Promise((resolve) => setTimeout(resolve, (duration + 0.1) * 1000));
  } finally {
    await audio.close();
  }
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

function scheduleEmergencyRepeat(video, audioOutputId, previousPattern) {
  setTimeout(async () => {
    const pattern = nextRepeatPattern(previousPattern);
    video?.pause();
    await playEmergencyBeeps(audioOutputId, pattern).catch(() => {});
    video?.play().catch(() => {});
    scheduleEmergencyRepeat(video, audioOutputId, pattern);
  }, 6000 + Math.random() * 6000);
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
    const output = data.audioOutputId || 'default';
    const video = data.videoUrl ? $('video') : null;
    if (video) {
      video.src = data.videoUrl;
      video.volume = 1.0;
      video.muted = false;
      videoAudio = await amplifyVideo(video, output).catch(() => null);
      if (!videoAudio && typeof video.setSinkId === 'function') {
        await video.setSinkId(output).catch(() => {});
      }
    }
    await playEmergencyBeeps(output).catch(() => {});
    startedAt = Date.now();
    if (video) {
      const tryPlay = () => video.play().catch(() => {});
      tryPlay();
      video.addEventListener('canplay', tryPlay, { once: true });
    }
    scheduleEmergencyRepeat(video, output);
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
