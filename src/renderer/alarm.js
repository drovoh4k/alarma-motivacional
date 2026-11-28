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

// interval separa las dos voces, glide desplaza cada nota y tail fija cómo decae.
// En la secuencia de notas, un cero deja un silencio.
const REPEAT_PATTERNS = [
  // Zumbador: las frecuencias cercanas producen un batimiento rápido.
  { wave: 'square', interval: 1.065, glide: 1, tail: 1, beat: 0.11, notes: [1, 1, 0, 1, 1, 1, 1.3] },
  // Claxon bitonal: dos alturas alternas con un tritono superpuesto.
  { wave: 'square', interval: Math.SQRT2, glide: 1, tail: 1, beat: 0.32, notes: [1, 1.6, 1, 1.6, 0] },
  // Timbre metálico: parciales inarmónicos y caída rápida tras cada golpe.
  { wave: 'square', interval: 2.43, glide: 0.98, tail: 0.65, beat: 0.17, notes: [1, 1.2, 1, 1.55, 0, 1.55] },
  // Sirena: cada pulso barre casi una octava antes del siguiente.
  { wave: 'sawtooth', interval: 1.075, glide: 1.9, tail: 0.9, beat: 0.29, notes: [1, 0.75, 1.18, 0, 1] }
];

function nextRepeatPattern(previousPattern) {
  const choices = REPEAT_PATTERNS.filter((pattern) => pattern !== previousPattern);
  return choices[Math.floor(Math.random() * choices.length)];
}

function scheduleVariation(audio, master, start, pattern) {
  const baseHz = 580 + Math.random() * 220;
  const beat = pattern.beat * (0.8 + Math.random() * 0.5);
  const steps = Math.ceil((5 + Math.random() * 3) / beat);
  const gain = audio.createGain();
  gain.gain.value = 0;
  gain.connect(master);
  const voices = [1, pattern.interval].map((ratio) => {
    const oscillator = audio.createOscillator();
    oscillator.type = pattern.wave;
    oscillator.connect(gain);
    return { oscillator, ratio };
  });
  const level = 0.8 / Math.sqrt(voices.length);
  for (let i = 0; i < steps; i++) {
    const note = pattern.notes[i % pattern.notes.length];
    if (!note) continue;
    const at = start + i * beat;
    for (const { oscillator, ratio } of voices) {
      const hz = baseHz * note * ratio;
      oscillator.frequency.setValueAtTime(hz, at);
      oscillator.frequency.exponentialRampToValueAtTime(hz * pattern.glide, at + beat * 0.85);
    }
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(level * pattern.tail, at + beat * 0.82);
    gain.gain.linearRampToValueAtTime(0, at + beat * 0.9);
  }
  for (const { oscillator } of voices) {
    oscillator.start(start);
    oscillator.stop(start + steps * beat);
  }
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
  }, 2000 + Math.random() * 2000);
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
