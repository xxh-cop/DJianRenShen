/** 离线像素素材工具：RGBA 画布、基础绘制与 PNG 编码。 */
import { deflateSync, inflateSync } from 'node:zlib';

export type RGBA = [number, number, number, number];

export function hex(value: string, alpha = 255): RGBA {
  const n = parseInt(value.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    // 与原 generate-art 保持同一 zlib 默认级别，角色图重建字节不变。
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export class PixelCanvas {
  readonly data: Uint8Array;

  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8Array(width * height * 4);
  }

  pixel(x: number, y: number, color: RGBA): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || color[3] === 0) return;
    const i = (y * this.width + x) * 4;
    const a = color[3] / 255;
    this.data[i] = Math.round(color[0] * a + this.data[i] * (1 - a));
    this.data[i + 1] = Math.round(color[1] * a + this.data[i + 1] * (1 - a));
    this.data[i + 2] = Math.round(color[2] * a + this.data[i + 2] * (1 - a));
    this.data[i + 3] = Math.max(this.data[i + 3], color[3]);
  }

  rect(x: number, y: number, w: number, h: number, color: RGBA): void {
    for (let py = Math.round(y); py < Math.round(y + h); py++) {
      for (let px = Math.round(x); px < Math.round(x + w); px++) this.pixel(px, py, color);
    }
  }

  /** 图集打包：直接复制源像素（含透明通道），不做 alpha 混合。 */
  blit(source: PixelCanvas, dx: number, dy: number): void {
    const x0 = Math.round(dx);
    const y0 = Math.round(dy);
    for (let sy = 0; sy < source.height; sy++) {
      const ty = y0 + sy;
      if (ty < 0 || ty >= this.height) continue;
      for (let sx = 0; sx < source.width; sx++) {
        const tx = x0 + sx;
        if (tx < 0 || tx >= this.width) continue;
        const sourceIndex = (sy * source.width + sx) * 4;
        const targetIndex = (ty * this.width + tx) * 4;
        this.data[targetIndex] = source.data[sourceIndex];
        this.data[targetIndex + 1] = source.data[sourceIndex + 1];
        this.data[targetIndex + 2] = source.data[sourceIndex + 2];
        this.data[targetIndex + 3] = source.data[sourceIndex + 3];
      }
    }
  }

  outline(x: number, y: number, w: number, h: number, color: RGBA, thickness = 1): void {
    this.rect(x, y, w, thickness, color);
    this.rect(x, y + h - thickness, w, thickness, color);
    this.rect(x, y, thickness, h, color);
    this.rect(x + w - thickness, y, thickness, h, color);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: RGBA, thickness = 1): void {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      this.rect(x, y, thickness, thickness, color);
    }
  }

  clear(x: number, y: number, w: number, h: number): void {
    for (let py = Math.round(y); py < y + h; py++) {
      for (let px = Math.round(x); px < x + w; px++) {
        if (px < 0 || py < 0 || px >= this.width || py >= this.height) continue;
        const i = (py * this.width + px) * 4;
        this.data[i + 3] = 0;
      }
    }
  }

  png(): Buffer {
    return encodePng(this.width, this.height, this.data);
  }
}

/** 对 RGBA 像素做稳定 FNV-1a 哈希；不依赖 JSON / PNG 压缩结果。 */
export function hashPixels(data: Uint8Array): string {
  let hash = 2166136261;
  for (const byte of data) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

/** 仅用于离线校验：解析本工具输出的 8-bit RGBA PNG，返回完整像素数据（Uint8Array，RGBA 每帧 width×height×4，无过滤器）。 */
export function decodePngFull(buffer: Buffer): { width: number; height: number; data: Uint8Array; nonTransparent: number } {
  if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('不是 PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6) throw new Error('仅支持 8-bit RGBA PNG');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  let nonTransparent = 0;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    if (raw[row] !== 0) throw new Error('校验器仅支持无过滤器 PNG');
    for (let x = 0; x < width; x++) {
      const src = row + 1 + x * 4;
      const dst = (y * width + x) * 4;
      out[dst] = raw[src];
      out[dst + 1] = raw[src + 1];
      out[dst + 2] = raw[src + 2];
      out[dst + 3] = raw[src + 3];
      if (raw[src + 3] > 0) nonTransparent++;
    }
  }
  return { width, height, data: out, nonTransparent };
}

/** 仅用于离线校验：解析本工具输出的 8-bit RGBA PNG，返回非透明像素数。 */
export function decodePngAlpha(buffer: Buffer): { width: number; height: number; nonTransparent: number } {
  const full = decodePngFull(buffer);
  return { width: full.width, height: full.height, nonTransparent: full.nonTransparent };
}

export function scaleNearest(source: PixelCanvas, factor: number): PixelCanvas {
  const out = new PixelCanvas(source.width * factor, source.height * factor);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const i = (y * source.width + x) * 4;
      const color: RGBA = [source.data[i], source.data[i + 1], source.data[i + 2], source.data[i + 3]];
      out.rect(x * factor, y * factor, factor, factor, color);
    }
  }
  return out;
}
