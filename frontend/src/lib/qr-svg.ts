// Trinh tao ma QR ISO 18004 Version 5-L (37x37, toi da 106 byte UTF-8) khong can thu vien ngoai.

const QR_SIZE = 37;
const DATA_CW = 108;
const EC_CW = 26;

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(ecLen: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Uint8Array(gen.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], factor);
    }
    gen = next;
  }
  return gen;
}

const RS_GEN_26 = buildRsGenerator(EC_CW);

function computeEcCodewords(data: Uint8Array): Uint8Array {
  const work = new Uint8Array(data.length + EC_CW);
  work.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = work[i];
    if (coef === 0) continue;
    for (let j = 0; j < RS_GEN_26.length; j += 1) {
      work[i + j] ^= gfMul(RS_GEN_26[j], coef);
    }
  }
  return work.slice(data.length);
}

function encodeDataCodewords(bytes: Uint8Array): Uint8Array {
  const limited = bytes.length > 106 ? bytes.slice(0, 106) : bytes;
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let b = count - 1; b >= 0; b -= 1) {
      bits.push((val >> b) & 1);
    }
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(limited.length, 8);
  for (const byte of limited) pushBits(byte, 8);
  const maxBits = DATA_CW * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(DATA_CW);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let k = 0; k < 8; k += 1) val = (val << 1) | bits[i + k];
    out[byteIdx++] = val;
  }
  const padBytes = [0xec, 0x11];
  for (let p = 0; byteIdx < DATA_CW; p += 1) {
    out[byteIdx++] = padBytes[p & 1];
  }
  return out;
}

function computeFormatBits(mask: number): number {
  const data = (0b01 << 3) | (mask & 0b111); // Error correction L = 01
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >> bit) & 1) rem ^= 0x537 << (bit - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function createBaseMatrix(): { grid: Int8Array[]; reserved: boolean[][] } {
  const grid = Array.from({ length: QR_SIZE }, () => new Int8Array(QR_SIZE));
  const reserved = Array.from({ length: QR_SIZE }, () => new Array<boolean>(QR_SIZE).fill(false));

  const setFixed = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= QR_SIZE || c >= QR_SIZE) return;
    grid[r][c] = dark ? 1 : 0;
    reserved[r][c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const dark =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(top + dr, left + dc, dark);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, QR_SIZE - 7);
  placeFinder(QR_SIZE - 7, 0);

  // Alignment pattern cho Version 5 tai (30, 30)
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFixed(30 + dr, 30 + dc, dark);
    }
  }

  for (let i = 8; i < QR_SIZE - 8; i += 1) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }
  setFixed(QR_SIZE - 8, 8, true);

  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) reserved[8][QR_SIZE - 1 - i] = true;
  for (let i = 0; i < 7; i += 1) reserved[QR_SIZE - 1 - i][8] = true;

  return { grid, reserved };
}

function writeFormatInfo(grid: Int8Array[], mask: number) {
  const fmt = computeFormatBits(mask);
  const bit = (idx: number) => (fmt >> idx) & 1;
  for (let i = 0; i < 6; i += 1) grid[8][i] = bit(14 - i);
  grid[8][7] = bit(8);
  grid[8][8] = bit(7);
  grid[7][8] = bit(6);
  for (let i = 0; i < 6; i += 1) grid[5 - i][8] = bit(5 - i);
  for (let i = 0; i < 8; i += 1) grid[8][QR_SIZE - 1 - i] = bit(14 - i);
  for (let i = 0; i < 7; i += 1) grid[QR_SIZE - 7 + i][8] = bit(6 - i);
}

function applyMask(base: Int8Array[], reserved: boolean[][], mask: number): Int8Array[] {
  const g = base.map((row) => new Int8Array(row));
  const cond = (r: number, c: number) => {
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
  for (let r = 0; r < QR_SIZE; r += 1) {
    for (let c = 0; c < QR_SIZE; c += 1) {
      if (!reserved[r][c] && cond(r, c)) g[r][c] ^= 1;
    }
  }
  writeFormatInfo(g, mask);
  return g;
}

function penaltyScore(grid: Int8Array[]): number {
  let score = 0;
  for (let r = 0; r < QR_SIZE; r += 1) {
    let run = 1;
    for (let c = 1; c < QR_SIZE; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < QR_SIZE; c += 1) {
    let run = 1;
    for (let r = 1; r < QR_SIZE; r += 1) {
      if (grid[r][c] === grid[r - 1][c]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  return score;
}

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
  svgPath: string;
}

export function buildQrMatrix(text: string): QrMatrixResult {
  const utf8 = new TextEncoder().encode(text.trim() || " ");
  const data = encodeDataCodewords(utf8);
  const ec = computeEcCodewords(data);
  const allBytes = new Uint8Array(DATA_CW + EC_CW);
  allBytes.set(data, 0);
  allBytes.set(ec, DATA_CW);

  const { grid, reserved } = createBaseMatrix();
  let bitIdx = 0;
  const totalBits = allBytes.length * 8;
  let up = true;
  for (let col = QR_SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < QR_SIZE; i += 1) {
      const r = up ? QR_SIZE - 1 - i : i;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (!reserved[r][c] && bitIdx < totalBits) {
          grid[r][c] = (allBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
      }
    }
    up = !up;
  }

  let bestGrid = applyMask(grid, reserved, 0);
  let bestScore = penaltyScore(bestGrid);
  for (let m = 1; m < 8; m += 1) {
    const cand = applyMask(grid, reserved, m);
    const sc = penaltyScore(cand);
    if (sc < bestScore) {
      bestScore = sc;
      bestGrid = cand;
    }
  }

  const parts: string[] = [];
  const modules = bestGrid.map((row, r) => {
    const boolRow: boolean[] = [];
    for (let c = 0; c < QR_SIZE; c += 1) {
      const dark = row[c] === 1;
      boolRow.push(dark);
      if (dark) parts.push(`M${c + 2},${r + 2}h1v1h-1z`);
    }
    return boolRow;
  });

  return {
    size: QR_SIZE + 4,
    modules,
    svgPath: parts.join(""),
  };
}
