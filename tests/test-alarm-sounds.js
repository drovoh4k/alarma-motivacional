'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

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
      assert.ok(delay >= 6000 && delay <= 12000, 'el intervalo debe estar entre 6 y 12 segundos');
      repeat = callback;
    }
  });
  const file = path.join(__dirname, '..', 'src', 'renderer', 'alarm.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), renderer, { filename: file });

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
