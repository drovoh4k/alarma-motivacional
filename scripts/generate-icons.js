'use strict';

/**
 * Genera los iconos de la app sin dependencias externas:
 *  - assets/icon.png            (512, icono a color para ventana / dock / dmg)
 *  - build/icon.png             (copia para electron-builder)
 *  - assets/trayTemplate.png    (22, glifo negro para la barra de menús)
 *  - assets/trayTemplate@2x.png (44, versión retina)
 *
 * Dibuja un despertador y escribe el PNG a mano (codificador RGBA mínimo).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------------------------------------------------------------- PNG encoder
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtro "none"
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- lienzo
class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
  set(x, y, r, g, b, a) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const sa = a / 255;
    const da = this.data[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) {
      this.data[i] = this.data[i + 1] = this.data[i + 2] = this.data[i + 3] = 0;
      return;
    }
    this.data[i] = (r * sa + this.data[i] * da * (1 - sa)) / oa;
    this.data[i + 1] = (g * sa + this.data[i + 1] * da * (1 - sa)) / oa;
    this.data[i + 2] = (b * sa + this.data[i + 2] * da * (1 - sa)) / oa;
    this.data[i + 3] = oa * 255;
  }
}

function downsample(src, f) {
  const w = src.w / f;
  const h = src.h / f;
  const out = new Canvas(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < f; dy++) {
        for (let dx = 0; dx < f; dx++) {
          const i = ((y * f + dy) * src.w + (x * f + dx)) * 4;
          const sa = src.data[i + 3];
          r += src.data[i] * sa;
          g += src.data[i + 1] * sa;
          b += src.data[i + 2] * sa;
          a += sa;
        }
      }
      const oi = (y * w + x) * 4;
      if (a > 0) {
        out.data[oi] = r / a;
        out.data[oi + 1] = g / a;
        out.data[oi + 2] = b / a;
      }
      out.data[oi + 3] = a / (f * f);
    }
  }
  return out;
}

// ---------------------------------------------------------------- primitivas
function disc(cv, cx, cy, rad, col) {
  for (let y = Math.floor(cy - rad); y <= cy + rad; y++)
    for (let x = Math.floor(cx - rad); x <= cx + rad; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) cv.set(x, y, col[0], col[1], col[2], col[3]);
}

function ring(cv, cx, cy, rOut, rIn, col) {
  for (let y = Math.floor(cy - rOut); y <= cy + rOut; y++)
    for (let x = Math.floor(cx - rOut); x <= cx + rOut; x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      if (d2 <= rOut * rOut && d2 >= rIn * rIn) cv.set(x, y, col[0], col[1], col[2], col[3]);
    }
}

function seg(cv, x0, y0, x1, y1, width, col) {
  const minX = Math.floor(Math.min(x0, x1) - width);
  const maxX = Math.ceil(Math.max(x0, x1) + width);
  const minY = Math.floor(Math.min(y0, y1) - width);
  const maxY = Math.ceil(Math.max(y0, y1) + width);
  const dx = x1 - x0, dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      let t = l2 ? ((x - x0) * dx + (y - y0) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const px = x0 + t * dx, py = y0 + t * dy;
      if ((x - px) ** 2 + (y - py) ** 2 <= (width / 2) ** 2) cv.set(x, y, col[0], col[1], col[2], col[3]);
    }
}

function roundRectGrad(cv, x, y, w, h, rad, top, bottom) {
  for (let py = Math.floor(y); py < y + h; py++) {
    const t = (py - y) / h;
    const col = [
      Math.round(top[0] + (bottom[0] - top[0]) * t),
      Math.round(top[1] + (bottom[1] - top[1]) * t),
      Math.round(top[2] + (bottom[2] - top[2]) * t),
      255
    ];
    for (let px = Math.floor(x); px < x + w; px++) {
      const cx = Math.min(Math.max(px, x + rad), x + w - rad);
      const cy = Math.min(Math.max(py, y + rad), y + h - rad);
      if ((px - cx) ** 2 + (py - cy) ** 2 <= rad * rad) cv.set(px, py, col[0], col[1], col[2], col[3]);
    }
  }
}

// ---------------------------------------------------------------- despertador
function drawClock(cv, cx, cy, R, col) {
  const stroke = R * 0.14;
  // Campanas superiores (45°)
  disc(cv, cx - R * 0.72, cy - R * 0.72, R * 0.26, col);
  disc(cv, cx + R * 0.72, cy - R * 0.72, R * 0.26, col);
  // Patas inferiores
  seg(cv, cx - R * 0.55, cy + R * 0.7, cx - R * 0.85, cy + R * 0.98, stroke, col);
  seg(cv, cx + R * 0.55, cy + R * 0.7, cx + R * 0.85, cy + R * 0.98, stroke, col);
  // Aro del cuerpo
  ring(cv, cx, cy, R, R * 0.8, col);
  // Manecillas
  seg(cv, cx, cy, cx, cy - R * 0.55, stroke, col); // minutero
  seg(cv, cx, cy, cx + R * 0.4, cy - R * 0.18, stroke, col); // horario
  disc(cv, cx, cy, R * 0.1, col);
}

// ---------------------------------------------------------------- generación
function makeColorIcon(size) {
  const SS = 4;
  const cv = new Canvas(size * SS, size * SS);
  const S = size * SS;
  roundRectGrad(cv, 0, 0, S, S, S * 0.22, [255, 138, 61], [255, 77, 94]);
  drawClock(cv, S / 2, S / 2, S * 0.3, [255, 255, 255, 255]);
  return downsample(cv, SS);
}

function makeTrayIcon(size) {
  const SS = 4;
  const cv = new Canvas(size * SS, size * SS);
  const S = size * SS;
  // Glifo negro sobre transparente (macOS lo recolorea como plantilla).
  drawClock(cv, S / 2, S * 0.52, S * 0.34, [0, 0, 0, 255]);
  return downsample(cv, SS);
}

function write(file, canvas) {
  fs.writeFileSync(file, encodePNG(canvas.w, canvas.h, canvas.data));
  console.log('  ✓', path.relative(process.cwd(), file), `(${canvas.w}x${canvas.h})`);
}

function main() {
  const assets = path.join(__dirname, '..', 'assets');
  const build = path.join(__dirname, '..', 'build');
  fs.mkdirSync(assets, { recursive: true });
  fs.mkdirSync(build, { recursive: true });

  console.log('Generando iconos…');
  const colorIcon = makeColorIcon(512);
  write(path.join(assets, 'icon.png'), colorIcon);
  write(path.join(build, 'icon.png'), colorIcon);
  write(path.join(assets, 'trayTemplate.png'), makeTrayIcon(22));
  write(path.join(assets, 'trayTemplate@2x.png'), makeTrayIcon(44));
  console.log('Listo.');
}

main();
