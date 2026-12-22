// Fastest Phone Normalizer.
//
// Reads the single file in /input, normalizes every line to E.164
// (or INVALID) by the seven steps in the brief, and writes the
// answers to the matching file in /output.
//
// Version 3: one pass over the raw bytes. Digits of the current line
// collect in a small reused array, answers are written straight
// into one output buffer, and no per-line strings are built. The
// calling-code table is folded into switch statements grouped by
// rule, so looking a code up is a jump, not a search. Each byte is
// classified by one table lookup: 0-9 for a digit (its value), then
// NOISE, LF, PLUS, LETTER and OTHER for everything else.
//
// A code's "info" packs its rules into one integer:
//   bits 6..11  national lengths allowed (bit n set = n allowed)
//   bit 12      the country has trunk prefix 0
//   bit 13      a national number may begin with 0 (Italy, +39)
//   bit 14      a national number must begin 2-9 (North America, +1)

import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// If the tail starting at buf[start] (a letter or #) is a well
// formed extension, return the index of the line end after it
// (the LF, or the end of the buffer). Otherwise return -1.
// A marker is x, ext, ext., extension or #, in any letter case,
// then blanks, 1 to 6 digits, blanks, and the end of the line.
function extensionEnd(buf, start, n) {
  let j = start;
  const first = buf[j];
  if (first === 35) {
    j += 1; // #
  } else if ((first | 32) === 120) {
    j += 1; // x
  } else if ((first | 32) === 101) {
    // e: must continue "xt", then either "ension", a dot, or stop.
    if ((buf[j + 1] | 32) !== 120 || (buf[j + 2] | 32) !== 116) return -1;
    if (
      (buf[j + 3] | 32) === 101 && (buf[j + 4] | 32) === 110 &&
      (buf[j + 5] | 32) === 115 && (buf[j + 6] | 32) === 105 &&
      (buf[j + 7] | 32) === 111 && (buf[j + 8] | 32) === 110
    ) {
      j += 9; // extension
    } else if (buf[j + 3] === 46) {
      j += 4; // ext.
    } else {
      j += 3; // ext
    }
  } else {
    return -1; // any other letter starts no marker
  }
  while (j < n && (buf[j] === 32 || buf[j] === 9)) j++;
  let count = 0;
  while (j < n && buf[j] >= 48 && buf[j] <= 57) {
    j++;
    count++;
  }
  if (count < 1 || count > 6) return -1;
  while (j < n && (buf[j] === 32 || buf[j] === 9)) j++;
  if (j < n && buf[j] === 13) j++; // the CR of a CR LF line end
  if (j < n && buf[j] !== 10) return -1;
  return j;
}

const NOISE = 10, LF = 11, PLUS = 12, LETTER = 13, OTHER = 14;
const CLASS = new Uint8Array(128).fill(OTHER);
for (let d = 0; d <= 9; d++) CLASS[48 + d] = d;
for (const b of [32, 9, 45, 46, 47, 40, 41, 13]) CLASS[b] = NOISE;
CLASS[10] = LF;
CLASS[43] = PLUS;
CLASS[35] = LETTER;
for (let b = 65; b <= 90; b++) CLASS[b] = LETTER;
for (let b = 97; b <= 122; b++) CLASS[b] = LETTER;

// Grading hands the test over in /input and expects /output. The
// argument fallback only serves local runs, where those do not exist.
let inDir = "/input";
let outDir = "/output";
let name;
try {
  name = readdirSync(inDir)[0];
} catch {
  inDir = process.argv[2];
  outDir = process.argv[3];
  name = readdirSync(inDir)[0];
}
const buf = readFileSync(inDir + "/" + name);
const n = buf.length;

let out = Buffer.allocUnsafe(n + 1024);
let o = 0;

const dig = new Uint8Array(64); // digit values of the current line
let nd = 0; // how many digits
let plus = false;
let bad = false;

function writeInvalid() {
  out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
  out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
}

// Decide the current line from dig/nd/plus/bad and append its answer.
function emit() {
  if (o + 24 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2 + 1024);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  if (bad || nd === 0) {
    writeInvalid();
    return;
  }

  // Step 3: the international prefix, first case that fits.
  let start = 0;
  if (!plus) {
    if (dig[0] === 0) {
      if (nd >= 2 && dig[1] === 0) start = 2; // 00
      else if (nd >= 3 && dig[1] === 1 && dig[2] === 1) start = 3; // 011
      else { writeInvalid(); return; } // a bare trunk 0
    } else if (nd === 10 && dig[0] >= 2) {
      // A North American national number.
      out[o++] = 43; out[o++] = 49;
      for (let k = 0; k < 10; k++) out[o++] = dig[k] + 48;
      out[o++] = 10;
      return;
    }
  }

  // Step 4: the calling code. No code begins with another, so a
  // two-digit match settles it and three digits are tried only
  // when two do not match.
  const rest = nd - start;
  if (rest <= 0) { writeInvalid(); return; }
  let info = 0;
  let codeLen = 0;
  if (dig[start] === 1) {
    info = 17408; // +1: length 10, no trunk, first digit 2-9
    codeLen = 1;
  } else if (rest >= 2) {
    const two = dig[start] * 10 + dig[start + 1];
    switch (two) {
      case 20: case 60: case 64: case 82:
        info = 5888; break; // trunk, 8/9/10
      case 27: case 31: case 33: case 40: case 41: case 61: case 94:
        info = 4608; break; // trunk, 9
      case 30: case 52:
        info = 1024; break; // no trunk, 10
      case 32: case 51: case 66:
        info = 4864; break; // trunk, 8/9
      case 34: case 48: case 56:
        info = 512; break; // no trunk, 9
      case 39:
        info = 12224; break; // Italy: no trunk, 6-11, may begin 0
      case 44: case 81: case 84: case 92:
        info = 5632; break; // trunk, 9/10
      case 45: case 47: case 65:
        info = 256; break; // no trunk, 8
      case 46:
        info = 4992; break; // trunk, 7/8/9
      case 49:
        info = 8128; break; // trunk, 6-11
      case 55: case 86:
        info = 7168; break; // trunk, 10/11
      case 90: case 91:
        info = 5120; break; // trunk, 10
    }
    if (info !== 0) {
      codeLen = 2;
    } else if (rest >= 3) {
      const three = two * 10 + dig[start + 2];
      switch (three) {
        case 212: case 254: case 380: case 966:
          info = 4608; break; // trunk, 9
        case 234:
          info = 5376; break; // trunk, 8/10
        case 351: case 420:
          info = 512; break; // no trunk, 9
        case 353:
          info = 4992; break; // trunk, 7/8/9
        case 852:
          info = 256; break; // no trunk, 8
        case 886: case 971: case 972:
          info = 4864; break; // trunk, 8/9
      }
      if (info !== 0) codeLen = 3;
    }
  }
  if (codeLen === 0) { writeInvalid(); return; }

  // Step 5: drop one trunk 0 where the table gives one.
  let natStart = start + codeLen;
  let natLen = nd - natStart;
  if ((info & 4096) !== 0 && natLen > 0 && dig[natStart] === 0) {
    natStart++;
    natLen--;
  }

  // Step 6: length and first digit of the national number.
  if (natLen < 6 || natLen > 11 || ((info >> natLen) & 1) === 0) {
    writeInvalid();
    return;
  }
  if (dig[natStart] === 0 && (info & 8192) === 0) {
    writeInvalid();
    return;
  }
  if ((info & 16384) !== 0 && dig[natStart] < 2) {
    writeInvalid();
    return;
  }

  // Step 7: +, calling code, national number.
  out[o++] = 43;
  for (let k = start; k < start + codeLen; k++) out[o++] = dig[k] + 48;
  for (let k = natStart; k < nd; k++) out[o++] = dig[k] + 48;
  out[o++] = 10;
}

let i = 0;
while (i < n) {
  const b = buf[i++];
  const cls = CLASS[b];
  if (cls <= 9) {
    dig[nd++] = cls; // a line holds at most 64 characters
  } else if (cls === LF) {
    emit();
    nd = 0; plus = false; bad = false;
  } else if (cls === NOISE) {
    // spaces, tabs, - . / ( ) and the CR of a CR LF end: dropped
  } else if (cls === PLUS) {
    if (plus || nd > 0) {
      bad = true;
      while (i < n && buf[i] !== 10) i++;
    } else {
      plus = true;
    }
  } else if (cls === LETTER) {
    const end = extensionEnd(buf, i - 1, n);
    if (end === -1) {
      bad = true;
      while (i < n && buf[i] !== 10) i++;
    } else {
      i = end; // the tail is dropped; the line end comes next
    }
  } else {
    bad = true;
    while (i < n && buf[i] !== 10) i++;
  }
}
// A last line with no LF (not expected, but safe): it exists
// exactly when the file is non-empty and does not end with LF.
if (n > 0 && buf[n - 1] !== 10) emit();

const outName = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";
writeFileSync(outDir + "/" + outName, out.subarray(0, o));
