// Bulk IBAN checksum validator.
//
// One pass over the raw bytes of the single input file. Spaces are skipped
// and a-z is folded to A-Z as bytes arrive, so no line is ever materialised
// as a string and nothing is allocated per line; answers are written into
// one growing buffer. Everything lives inside run() so the hot variables
// are plain locals rather than module bindings.
//
// The mod-97 trick that keeps this to a single left-to-right pass: moving
// the first four characters to the end means the rearranged number is
// B * 10^6 + A, where B is everything after the check digits (letters
// expanded to two digits each) and A is the first four characters expanded
// (always exactly six digits: two letters worth 10-35, then two digits).
// 10^6 mod 97 is 27, so the checksum is (B mod 97) * 27 + A, all mod 97.
// B is accumulated as we scan and reduced only once it passes ten million:
// that keeps every intermediate inside signed 32-bit range (the next step
// multiplies by at most 100), so the arithmetic stays in fast integer land
// and the division instruction stays out of the per-character path. No
// BigInt, no regular expression, no country table: the brief checks none
// of those, and each of them costs more than it saves here.
//
// Measured locally against the kit's 95k-line practice case (repeated 10x
// to drown out Node's start-up): reducing at 10^12 instead, so the running
// value becomes a double, was clearly slower, as were joining an array of
// answer strings and writing the answer as two 32-bit words.

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

function run() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = readdirSync(inDir)[0];
  const buf = readFileSync(inDir + '/' + name);
  const a = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const n = a.length;

  // Byte classification in one table: digits map to 0-9, letters (either
  // case) to their IBAN value 10-35, space to -1, newline to -2 and
  // everything else (punctuation, bytes of a multi-byte UTF-8 letter, ...)
  // to -3. A second table gives the multiplier each byte contributes to
  // the running number: 10 for a digit, 100 for a letter. Two lookups
  // replace a chain of range checks and a branch.
  const T = new Int8Array(256).fill(-3);
  const M = new Uint8Array(256);
  for (let d = 0; d < 10; d++) {
    T[48 + d] = d;
    M[48 + d] = 10;
  }
  for (let l = 0; l < 26; l++) {
    T[65 + l] = 10 + l;
    T[97 + l] = 10 + l;
    M[65 + l] = 100;
    M[97 + l] = 100;
  }
  T[32] = -1;
  T[10] = -2;

  // Answers are 9 or 11 bytes for input lines that are usually much
  // longer, so the input size is a generous first guess; a file of empty
  // lines is the exception, and the buffer doubles if it ever fills.
  let out = Buffer.allocUnsafe(Math.min(n * 11 + 11, Math.max(n + 11, 1048576)));
  let u = new Uint8Array(out.buffer, out.byteOffset, out.length);
  let o = 0;

  function writeAnswer(c0, c1, valid) {
    if (o + 11 > u.length) {
      const bigger = Buffer.allocUnsafe(u.length * 2 + 11);
      bigger.set(out.subarray(0, o));
      out = bigger;
      u = new Uint8Array(out.buffer, out.byteOffset, out.length);
    }
    u[o] = c0;
    u[o + 1] = c1;
    if (valid) {
      u[o + 2] = 32; u[o + 3] = 86; u[o + 4] = 65; u[o + 5] = 76;
      u[o + 6] = 73; u[o + 7] = 68; u[o + 8] = 10;
      o += 9;
    } else {
      u[o + 2] = 32; u[o + 3] = 73; u[o + 4] = 78; u[o + 5] = 86;
      u[o + 6] = 65; u[o + 7] = 76; u[o + 8] = 73; u[o + 9] = 68;
      u[o + 10] = 10;
      o += 11;
    }
  }

  // Once a line's answer is decided there is nothing to gain from looking
  // at the rest of it character by character; memchr finds the newline.
  // (Inlined at each site so the scan position stays a plain local.)
  let i = 0;
  while (i < n) {
    let b = 0;
    let code = 0;
    let v0 = 0;
    let v1 = 0;
    let c0 = 88;
    let c1 = 88;
    let d2 = -1;
    let d3 = -1;
    let bad = false;
    let ended = false;

    // Fast path: the common shape, two letters and two check digits with
    // no spaces among them (compact and grouped-by-four lines both start
    // this way). Anything else falls through to the careful path below,
    // which re-reads from the same position. Reading past the end of a
    // typed array gives undefined, whose table lookup is undefined too,
    // so the length guard is what decides; nothing throws.
    const b0 = a[i];
    const b1 = a[i + 1];
    const b2 = a[i + 2];
    const b3 = a[i + 3];
    if (i + 3 < n && T[b0] >= 10 && T[b1] >= 10 &&
        (T[b2] >>> 0) <= 9 && (T[b3] >>> 0) <= 9) {
      v0 = T[b0];
      v1 = T[b1];
      d2 = T[b2];
      d3 = T[b3];
      c0 = b0 >= 97 ? b0 - 32 : b0;
      c1 = b1 >= 97 ? b1 - 32 : b1;
      i += 4;
    } else {
      // First non-space character.
      while (i < n && a[i] === 32) i++;
      if (i >= n) { writeAnswer(88, 88, false); break; } // spaces, no LF
      b = a[i];
      if (b === 10) { i++; writeAnswer(88, 88, false); continue; }
      code = T[b];
      if (code < 10) {
        writeAnswer(88, 88, false);
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        continue;
      }
      v0 = code;
      c0 = b >= 97 ? b - 32 : b;
      i++;

      // Second non-space character; both must be ASCII letters for a CC.
      while (i < n && a[i] === 32) i++;
      if (i >= n) { writeAnswer(88, 88, false); break; }
      b = a[i];
      if (b === 10) { i++; writeAnswer(88, 88, false); continue; }
      code = T[b];
      if (code < 10) {
        writeAnswer(88, 88, false);
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        continue;
      }
      v1 = code;
      c1 = b >= 97 ? b - 32 : b;
      i++;

      // The two check digits. Anything else here (a letter included)
      // fails the pattern, but the CC is already known.
      for (let k = 0; k < 2 && !bad && !ended; k++) {
        while (i < n && a[i] === 32) i++;
        if (i >= n) { bad = true; ended = true; break; }
        b = a[i];
        if (b === 10) { i++; bad = true; ended = true; break; }
        code = T[b];
        if (code < 0 || code > 9) { bad = true; break; }
        if (k === 0) d2 = code; else d3 = code;
        i++;
      }
      if (bad) {
        writeAnswer(c0, c1, false);
        if (!ended) {
          const j = buf.indexOf(10, i);
          i = j < 0 ? n : j + 1;
        }
        continue;
      }
    }

    // Everything after the check digits: accumulate B, count the length.
    // The 35th character settles the line on its own, so a long line is
    // abandoned to the newline scan instead of being walked to its end.
    let rem = 0;
    let count = 4;
    bad = false;
    while (i < n) {
      b = a[i++];
      code = T[b];
      if (code >= 0) {
        if (++count > 34) { bad = true; break; }
        rem = rem * M[b] + code;
        if (rem > 10000000) rem %= 97;
      } else if (code === -1) {
        continue;
      } else if (code === -2) {
        break;
      } else {
        bad = true;
        break;
      }
    }
    if (bad) {
      writeAnswer(c0, c1, false);
      const j = buf.indexOf(10, i);
      i = j < 0 ? n : j + 1;
      continue;
    }
    const head = v0 * 10000 + v1 * 100 + d2 * 10 + d3;
    const valid = count >= 15 && ((rem % 97) * 27 + head) % 97 === 1;
    writeAnswer(c0, c1, valid);
  }

  const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
  const outPath = outDir + '/' + outName;
  try {
    writeFileSync(outPath, out.subarray(0, o));
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(outPath, out.subarray(0, o));
    } else {
      throw e;
    }
  }
}

run();
