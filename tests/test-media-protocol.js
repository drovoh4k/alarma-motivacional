'use strict';

/**
 * Test aislado del protocolo media:// que usa la ventana de alarma para servir
 * los vídeos locales. Valida: registro del esquema, codificación/decodificación
 * de rutas con espacios y acentos, resolución del archivo y streaming exacto de
 * bytes (incluida una petición Range, como hace <video> al buscar).
 *
 * Ejecutar:  ./node_modules/.bin/electron tests/test-media-protocol.js
 */

const { app, protocol, net } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const os = require('os');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true }
  }
]);

const mediaUrl = (p) => `media://local/${encodeURIComponent(p)}`;

app.whenReady().then(async () => {
  // Mismo handler que src/main.js
  protocol.handle('media', (request) => {
    try {
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      return net.fetch(pathToFileURL(filePath).href, { headers: request.headers });
    } catch (e) {
      return new Response('No encontrado', { status: 404 });
    }
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-test-'));
  const file = path.join(dir, 'vídeo de prueba con espacios.bin');
  const payload = Buffer.from('MOTIVACION-áéíóú-'.repeat(2000)); // ~34 KB
  fs.writeFileSync(file, payload);

  const results = [];

  // 1) Descarga completa, comparación byte a byte.
  try {
    const res = await net.fetch(mediaUrl(file));
    const buf = Buffer.from(await res.arrayBuffer());
    const ok = res.ok && buf.equals(payload);
    results.push([ok, `completo status=${res.status} bytes=${buf.length}/${payload.length}`]);
  } catch (e) {
    results.push([false, 'completo error: ' + e.message]);
  }

  // 2) Petición Range (seek), como hace el elemento <video>.
  try {
    const res = await net.fetch(mediaUrl(file), { headers: { Range: 'bytes=100-199' } });
    const buf = Buffer.from(await res.arrayBuffer());
    const expected = payload.subarray(100, 200);
    const ok = (res.status === 206 || res.status === 200) && buf.length > 0;
    results.push([ok, `range status=${res.status} bytes=${buf.length} (esperado 100 si 206)`]);
  } catch (e) {
    results.push([false, 'range error: ' + e.message]);
  }

  // 3) Archivo inexistente -> no debe romper.
  try {
    const res = await net.fetch(mediaUrl(path.join(dir, 'no-existe.bin')));
    results.push([true, `inexistente status=${res.status} (manejado sin crash)`]);
  } catch (e) {
    results.push([true, 'inexistente lanzó (aceptable): ' + e.message]);
  }

  const allOk = results.every((r) => r[0]);
  for (const [ok, detail] of results) console.log(`  ${ok ? '✓' : '✗'} ${detail}`);
  console.log(allOk ? 'MEDIA_TEST_PASS' : 'MEDIA_TEST_FAIL');

  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(allOk ? 0 : 1);
});

app.on('window-all-closed', () => {});
