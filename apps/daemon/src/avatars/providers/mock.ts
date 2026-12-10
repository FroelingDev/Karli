import { deflateSync } from "node:zlib";
import type {
  AnimateRequest,
  AvatarGenerationProvider,
  AvatarMedia,
  EditImageRequest,
  GenerateStillsRequest,
  GeneratedStill,
} from "../provider.js";

/**
 * Offline provider for tests and UI work. It returns small solid-colour PNGs
 * and a placeholder "video" so the whole pipeline runs without a key or cost.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export function solidPng(size: number, rgb: [number, number, number]): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function colourFor(seed: number): [number, number, number] {
  return [(seed * 67) % 256, (seed * 131 + 80) % 256, (seed * 29 + 140) % 256];
}

export interface MockProviderOptions {
  /** Fail this many animate calls before succeeding (to exercise retries). */
  failAnimateTimes?: number;
  delayMs?: number;
}

export class MockAvatarProvider implements AvatarGenerationProvider {
  readonly id = "mock";
  readonly label = "Offline mock (no cost)";
  readonly pricing = { stillUsd: 0, editUsd: 0, videoUsdPerSecond: 0, notes: ["Placeholder media only."] };
  readonly calls = { stills: 0, edits: 0, animations: 0 };
  private failuresLeft: number;

  constructor(private readonly options: MockProviderOptions = {}) {
    this.failuresLeft = options.failAnimateTimes ?? 0;
  }

  /** Makes the next n animate calls fail. */
  failNextAnimations(n: number): void {
    this.failuresLeft = n;
  }

  private async pause(): Promise<void> {
    if (this.options.delayMs) await new Promise((r) => setTimeout(r, this.options.delayMs));
  }

  async generateStills(request: GenerateStillsRequest): Promise<GeneratedStill[]> {
    await this.pause();
    this.calls.stills += request.count;
    const base = request.seed ?? 1;
    return Array.from({ length: request.count }, (_, i) => ({
      data: solidPng(32, colourFor(base + i)),
      mimeType: "image/png",
      seed: base + i,
    }));
  }

  async editImage(_request: EditImageRequest): Promise<AvatarMedia> {
    await this.pause();
    this.calls.edits += 1;
    return { data: solidPng(32, [200, 180, 120]), mimeType: "image/png" };
  }

  async animate(request: AnimateRequest): Promise<AvatarMedia> {
    await this.pause();
    this.calls.animations += 1;
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error("mock animate failure");
    }
    const text = `mock-video:${request.durationS}s:${request.prompt.slice(0, 40)}`;
    return { data: Buffer.from(text, "utf8"), mimeType: "video/mp4" };
  }
}
