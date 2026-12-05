/**
 * Lightweight, zero-dependency ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level L, Versions 1-9).
 * Supports compact ER SBAR handoff payloads up to 230 UTF-8 bytes.
 */

interface QrVersionSpec {
  version: number;
  size: number;
  maxBytes: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignmentCenters: number[];
}

const QR_VERSIONS_L: QrVersionSpec[] = [
  { version: 1, size: 21, maxBytes: 17, totalCodewords: 26, ecPerBlock: 7, blocks: 1, alignmentCenters: [] },
  { version: 2, size: 25, maxBytes: 32, totalCodewords: 44, ecPerBlock: 10, blocks: 1, alignmentCenters: [6, 18] },
  { version: 3, size: 29, maxBytes: 53, totalCodewords: 70, ecPerBlock: 15, blocks: 1, alignmentCenters: [6, 22] },
  { version: 4, size: 33, maxBytes: 78, totalCodewords: 100, ecPerBlock: 20, blocks: 1, alignmentCenters: [6, 26] },
  { version: 5, size: 37, maxBytes: 106, totalCodewords: 134, ecPerBlock: 26, blocks: 1, alignmentCenters: [6, 30] },
  { version: 6, size: 41, maxBytes: 134, totalCodewords: 172, ecPerBlock: 18, blocks: 2, alignmentCenters: [6, 34] },
  { version: 7, size: 45, maxBytes: 154, totalCodewords: 196, ecPerBlock: 20, blocks: 2, alignmentCenters: [6, 22, 38] },
  { version: 8, size: 49, maxBytes: 192, totalCodewords: 242, ecPerBlock: 24, blocks: 2, alignmentCenters: [6, 24, 42] },
  { version: 9, size: 53, maxBytes: 230, totalCodewords: 292, ecPerBlock: 30, blocks: 2, alignmentCenters: [6, 26, 46] },
];

// Precomputed 15-bit format strings for ECC Level L (01) and masks 0..7 (with BCH + 0x5412 mask)
const FORMAT_BITS_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

// Precomputed 18-bit version info strings for versions 7..9
const VERSION_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
};

function gfMul(a: number, b: number): number {
  let res = 0;
  let x = a;
  let y = b;
  while (y > 0) {
    if ((y & 1) !== 0) res ^= x;
    x <<= 1;
    if ((x & 0x100) !== 0) x ^= 0x11d;
    y >>= 1;
  }
  return res;
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ (poly[j] ?? 0);
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, root);
    }
    poly = next;
    root = gfMul(root, 2);
  }
  return poly;
}

function rsComputeEcc(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Array<number>(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rem[0] ?? 0);
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i++) {
      rem[i] = (rem[i] ?? 0) ^ gfMul(gen[i + 1] ?? 0, factor);
    }
  }
  return rem;
}

function encodeByteData(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const totalDataCw = spec.totalCodewords - spec.ecPerBlock * spec.blocks;
  const bits: number[] = [];

  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode 0100 (Byte), count is 8 bits for versions 1-9
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxDataBits = totalDataCw * 8;
  const terminatorLen = Math.min(4, maxDataBits - bits.length);
  pushBits(0, terminatorLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) {
      val = (val << 1) | (bits[i + j] ?? 0);
    }
    dataCw.push(val);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCw.length < totalDataCw) {
    dataCw.push(padBytes[padIdx % 2] ?? 0xec);
    padIdx++;
  }

  const blockDataLen = Math.floor(totalDataCw / spec.blocks);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];

  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCw.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }

  const interleaved: number[] = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      interleaved.push(dataBlocks[b]?.[i] ?? 0);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      interleaved.push(ecBlocks[b]?.[i] ?? 0);
    }
  }

  return interleaved;
}

function buildMatrix(spec: QrVersionSpec, codewords: number[]): boolean[][] {
  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const isFunc = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      const row = modules[r];
      const fRow = isFunc[r];
      if (row && fRow) {
        row[c] = dark;
        fRow[c] = true;
      }
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const isBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const isOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, !isBorder && (isOuter || isCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (const cr of centers) {
    for (const cc of centers) {
      const overlapsTopLeft = cr <= 8 && cc <= 8;
      const overlapsTopRight = cr <= 8 && cc >= n - 9;
      const overlapsBottomLeft = cr >= n - 9 && cc <= 8;
      if (overlapsTopLeft || overlapsTopRight || overlapsBottomLeft) continue;

      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark =
            Math.max(Math.abs(dr), Math.abs(dc)) === 2 || (dr === 0 && dc === 0);
          setFunc(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = n - 8; i < n; i++) {
    setFunc(8, i, false);
  }
  for (let i = n - 7; i < n; i++) {
    setFunc(i, 8, false);
  }
  setFunc(n - 8, 8, true);

  // Version info (versions 7-9)
  const vBits = VERSION_BITS[spec.version];
  if (vBits !== undefined) {
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Zigzag placement
  const allBits: number[] = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) {
      allBits.push((cw >>> b) & 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunc[r]?.[c]) {
          const row = modules[r];
          if (row) {
            row[c] = (allBits[bitIdx] ?? 0) === 1;
          }
          bitIdx++;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate masks 0..7 to pick lowest penalty score
  let bestMask = 0;
  let bestScore = Infinity;

  const maskFn = (mask: number, r: number, c: number): boolean => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  const applyMaskAndFormat = (grid: boolean[][], mask: number) => {
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!isFunc[r]?.[c] && maskFn(mask, r, c)) {
          const row = grid[r];
          if (row) row[c] = !row[c];
        }
      }
    }

    const setCell = (r: number, c: number, val: boolean) => {
      const row = grid[r];
      if (row) row[c] = val;
    };

    const fmt = FORMAT_BITS_L[mask] ?? FORMAT_BITS_L[0] ?? 0x77c4;
    for (let i = 0; i < 6; i++) {
      const bit = ((fmt >>> i) & 1) === 1;
      setCell(8, i, bit);
      setCell(n - 1 - i, 8, bit);
    }
    setCell(8, 7, ((fmt >>> 6) & 1) === 1);
    setCell(n - 7, 8, ((fmt >>> 6) & 1) === 1);
    setCell(8, 8, ((fmt >>> 7) & 1) === 1);
    setCell(7, 8, ((fmt >>> 8) & 1) === 1);
    for (let i = 7; i < 15; i++) {
      const bit = ((fmt >>> i) & 1) === 1;
      setCell(8, n - 15 + i, bit);
    }
    for (let i = 9; i < 15; i++) {
      const bit = ((fmt >>> i) & 1) === 1;
      setCell(14 - i, 8, bit);
    }
  };

  for (let m = 0; m < 8; m++) {
    const candidate = modules.map((row) => [...row]);
    applyMaskAndFormat(candidate, m);
    let score = 0;
    for (let r = 0; r < n; r++) {
      let runLen = 1;
      for (let c = 1; c < n; c++) {
        if (candidate[r]?.[c] === candidate[r]?.[c - 1]) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runLen = 1;
        }
      }
    }
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
    }
  }

  applyMaskAndFormat(modules, bestMask);
  return modules;
}

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
  truncated: boolean;
  byteLength: number;
}

/**
 * Generates a scannable QR matrix from a UTF-8 string.
 * Truncates safely at 230 UTF-8 bytes (Version 9-L max) if input exceeds capacity.
 */
export function generateQrMatrix(text: string): QrMatrixResult {
  const encoder = new TextEncoder();
  let bytes = encoder.encode(text);
  let truncated = false;

  if (bytes.length > 230) {
    bytes = bytes.slice(0, 227);
    const ellipsis = encoder.encode("...");
    const combined = new Uint8Array(bytes.length + ellipsis.length);
    combined.set(bytes, 0);
    combined.set(ellipsis, bytes.length);
    bytes = combined;
    truncated = true;
  }

  const spec =
    QR_VERSIONS_L.find((v) => bytes.length <= v.maxBytes) ??
    QR_VERSIONS_L[QR_VERSIONS_L.length - 1]!;

  const codewords = encodeByteData(bytes, spec);
  const modules = buildMatrix(spec, codewords);

  return {
    size: spec.size,
    modules,
    truncated,
    byteLength: bytes.length,
  };
}
