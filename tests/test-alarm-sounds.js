'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const file = path.join(__dirname, '..', 'src', 'renderer', 'alarm.js');
const script = new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });

test('la alarma mantiene su entrada y varía las repeticiones con y sin vídeo', async () => {
  let repeat;
  let plays = 0;
  let pauses = 0;
  const element = {
    addEventListener() {},
    async play() { plays++; },
    pause() { pauses++; }
  };
  const api = { alarmData: () => new Promise(() => {}) };
  const renderer = vm.createContext({
    window: { api },
    document: { getElementById: () => element, addEventListener() {} },
    setInterval() {},
    setTimeout(callback, delay) {
      assert.ok(delay >= 2000 && delay <= 4000, 'el intervalo debe estar entre 2 y 4 segundos');
      repeat = callback;
    }
  });
  script.runInContext(renderer);

  const sounds = [];
  renderer.playEmergencyBeeps = async (output, pattern) => {
    assert.equal(output, 'altavoz');
    sounds.push(pattern);
  };
  renderer.amplifyVideo = async () => ({});
  for (const videoUrl of [null, 'media://local/prueba.mp4']) {
    api.alarmData = async () => ({ videoUrl, audioOutputId: 'altavoz' });
    sounds.length = 0;
    repeat = null;
    await renderer.init();
    assert.deepEqual(sounds, [undefined], 'la introducción siempre es la misma');
    for (let i = 1; i <= 10; i++) {
      const callback = repeat;
      repeat = null;
      await callback();
      assert.equal(sounds.length, i + 1);
      assert.ok(sounds[i], 'después de la introducción suena una variación');
      assert.notDeepEqual(sounds[i], sounds[i - 1], 'dos ráfagas consecutivas deben ser distintas');
    }
    assert.equal(pauses, videoUrl ? 10 : 0);
    assert.equal(plays, videoUrl ? 11 : 0);
  }
});

test('cada patrón programa dos voces distintas y las detiene antes de reanudar el vídeo', () => {
  const renderer = vm.createContext({ window: { api: { alarmData: () => new Promise(() => {}) } } });
  script.runInContext(renderer);
  for (const pattern of vm.runInContext('REPEAT_PATTERNS', renderer)) {
    const voices = [];
    const audio = {
      createGain: () => ({
        connect() {},
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
      }),
      createOscillator() {
        const voice = {
          notes: [],
          frequency: {
            setValueAtTime(hz) { voice.notes.push(hz); },
            exponentialRampToValueAtTime() {}
          },
          connect() {},
          start(at) { this.startAt = at; },
          stop(at) { this.endAt = at; }
        };
        voices.push(voice);
        return voice;
      }
    };
    const start = 0.05;
    const duration = renderer.scheduleVariation(audio, {}, start, pattern);
    assert.equal(voices.length, 2);
    assert.ok(voices[0].notes.length > 1);
    assert.equal(voices[0].notes.length, voices[1].notes.length);
    assert.ok(voices[0].notes.every((hz, i) => hz > 0 && hz < voices[1].notes[i]));
    for (const voice of voices) {
      assert.equal(voice.startAt, start);
      assert.equal(voice.endAt, start + duration);
    }
  }
});
