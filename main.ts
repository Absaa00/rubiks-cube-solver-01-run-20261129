// Rubik's Cube 3x3x3 solver for make.fun rubiks-cube-solver-01-run-20261129.
//
// Written fresh in this session: a Kociemba two-phase solver (the published
// algorithm; the move definitions are the competition's own, from the kit's
// generator/subject/cube.mjs header) with node-budgeted improvement search
// over six views (three phase-1 axes x the cube and its inverse), so the two
// executions of a run always write the same bytes: every budget is counted
// in search nodes, never in wall-clock time, and no randomness is used.
//
// Input:  /input/<id>/cube.txt (54-letter Kociemba facelet string, faces U R F D L B)
// Output: /output/<id>/solution.txt (moves separated by spaces, half-turn metric)
//   via MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR when set (local runs).
// Node 22 runs `node /bot/main.ts`; plain JavaScript in a .ts file, stdlib only.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- the cube
// Faces U R F D L B = 0..5. Corners URF UFL ULB UBR DFR DLF DBL DRB = 0..7.
// Edges UR UF UL UB DR DF DL DB FR FL BL BR = 0..11.
// A face turn is a cubie permutation + orientation deltas: applying turn t to
// a cube c gives newCp[to] = c.cp[t.cp[to]], newCo[to] = (c.co[t.cp[to]] +
// t.co[to]) % 3 (and the same shape for edges, mod 2). These six turns are
// the competition's move definitions: a clockwise quarter turn of the face as
// seen looking at it.
const TURNS = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const FACES = 'URFDLB';
const MOVE_NAME = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
// Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// The moves allowed after a move of face `last` (6 = none yet): no face twice
// running, and opposite faces only in the order U D, R L, F B, so a sequence
// is never counted twice with its commuting neighbours swapped.
function allowedMoves(last, moves) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  NEXT1[last] = allowedMoves(last, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  NEXT2[last] = allowedMoves(last, MOVES2);
}

// A cube in cubie form: cp/co (8 corners), ep/eo (12 edges).
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function applyFace(c, face) {
  const t = TURNS[face];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[t.cp[i]]; co[i] = (c.co[t.cp[i]] + t.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[t.ep[i]]; eo[i] = (c.eo[t.ep[i]] + t.eo[i]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}
// Apply move number m (face * 3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
  return c;
}
function applyMoves(c, moves) {
  for (const m of moves) applyMove(c, m);
  return c;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet tables from the competition's net: the three facelets of each
// corner position and the two of each edge position, in the order the
// facelet string reads them (faces U R F D L B, nine facelets each, row by
// row as the face is seen from outside, U up, F at the bottom of U and at
// the top of D).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}
// The inverse cube: undoing it solves the cube it came from, and vice versa.
function invertCube(c) {
  const inv = solvedCube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
// Invert a move sequence: reverse it and flip every quarter turn.
function invertMoves(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const p = m % 3;
    out.push(p === 1 ? m : ((m / 3) | 0) * 3 + (2 - p));
  }
  return out;
}

// ---------------------------------------------------------------- rotations
// A whole-cube rotation is a 3D rotation: every facelet has a position and an
// outward normal, and the rotation moves both. The net fixes the geometry:
// U is read with F at the bottom, F with U at the top, D with F at the top,
// and R, L, B as seen from outside with U up. (Checked against the kit's
// CORNER_FACELET table: U1 is the ULB corner, U9 the URF corner, and so on.)
const FACELET_POS = [];
const FACELET_NRM = [];
{
  const defs = [
    { n: [0, 1, 0], pos: (r, c) => [c - 1, 1, r - 1] }, // U
    { n: [1, 0, 0], pos: (r, c) => [1, 1 - r, 1 - c] }, // R
    { n: [0, 0, 1], pos: (r, c) => [c - 1, 1 - r, 1] }, // F
    { n: [0, -1, 0], pos: (r, c) => [c - 1, -1, 1 - r] }, // D
    { n: [-1, 0, 0], pos: (r, c) => [-1, 1 - r, c - 1] }, // L
    { n: [0, 0, -1], pos: (r, c) => [1 - c, 1 - r, -1] }, // B
  ];
  for (let face = 0; face < 6; face++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        FACELET_POS.push(defs[face].pos(r, c));
        FACELET_NRM.push(defs[face].n);
      }
    }
  }
}
const FACELET_KEY = new Map();
for (let i = 0; i < 54; i++) FACELET_KEY.set(FACELET_POS[i].join(',') + '|' + FACELET_NRM[i].join(','), i);
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceOfNormal(n) {
  for (let f = 0; f < 6; f++) if (FACE_NORMALS[f][0] === n[0] && FACE_NORMALS[f][1] === n[1] && FACE_NORMALS[f][2] === n[2]) return f;
  return -1;
}
// A rotation is named by where the three axes go: ix, iy, iz are the images
// of +x, +y, +z. Returns {perm, faceMap}: perm moves facelets (the rotated
// string has old facelet i at position perm[i]), faceMap turns a move of the
// rotated cube back into the move of the original cube (same power).
function buildRotation(ix, iy, iz) {
  const rot = (v) => [v[0] * ix[0] + v[1] * iy[0] + v[2] * iz[0], v[0] * ix[1] + v[1] * iy[1] + v[2] * iz[1], v[0] * ix[2] + v[1] * iy[2] + v[2] * iz[2]];
  const inv = (w) => [w[0] * ix[0] + w[1] * ix[1] + w[2] * ix[2], w[0] * iy[0] + w[1] * iy[1] + w[2] * iy[2], w[0] * iz[0] + w[1] * iz[1] + w[2] * iz[2]];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) perm[i] = FACELET_KEY.get(rot(FACELET_POS[i]).join(',') + '|' + rot(FACELET_NRM[i]).join(','));
  const faceMap = new Array(6);
  for (let f = 0; f < 6; f++) faceMap[f] = faceOfNormal(inv(FACE_NORMALS[f]));
  // Relabelling the faces the same way: the old face whose normal is n now
  // sits where the normal R(n) is, so its letter becomes that face's letter.
  // Without it the rotated string's centres are permuted and name no cube.
  const relabel = new Array(6);
  for (let f = 0; f < 6; f++) relabel[f] = faceOfNormal(rot(FACE_NORMALS[f]));
  return { perm, faceMap, relabel };
}
// The three phase-1 axes: U/D as is, R/L brought up, F/B brought up.
const ROTATIONS = [
  buildRotation([1, 0, 0], [0, 1, 0], [0, 0, 1]), // identity
  buildRotation([0, 1, 0], [-1, 0, 0], [0, 0, 1]), // R becomes U
  buildRotation([1, 0, 0], [0, 0, -1], [0, 1, 0]), // F becomes U
];
function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[rot.perm[i]] = FACES[rot.relabel[FACES.indexOf(s[i])]];
  return out.join('');
}
function mapMoves(moves, faceMap) {
  return moves.map((m) => faceMap[(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------- coordinates
function cnk(n, k) {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) { s *= i; s /= j; }
  return s;
}
function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
// Rank of sorted positions p[0] < ... < p[k-1] among the n-choose-k sets.
function combRank(p, k) {
  let r = 0;
  for (let i = 0; i < k; i++) r += cnk(p[i], i + 1);
  return r;
}
// Positions of the rank-th k-set (combinadic: largest c with C(c, i+1) <= rank).
function combUnrank(rank, k) {
  const p = new Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let c = i;
    while (cnk(c + 1, i + 1) <= rank) c++;
    p[i] = c;
    rank -= cnk(c, i + 1);
  }
  return p;
}
// Lehmer rank of the order `seq` holds, against the sorted `values`.
function lehmerRank(seq, values) {
  const n = seq.length;
  const rest = values.slice();
  let r = 0;
  for (let i = 0; i < n; i++) {
    const j = rest.indexOf(seq[i]);
    r = r * (n - i) + j;
    rest.splice(j, 1);
  }
  return r;
}
function lehmerUnrank(rank, values) {
  const n = values.length;
  const rest = values.slice();
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = factorial(n - 1 - i);
    const j = (rank / f) | 0;
    rank -= j * f;
    out[i] = rest[j];
    rest.splice(j, 1);
  }
  return out;
}

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_FRTOBR = 11880;
const N_C6 = 20160;
const N_E6 = 20160;
const N_E3 = 1320;

function twistOf(c) {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
  return v;
}
function twistSet(c, idx) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = idx % 3; idx = (idx / 3) | 0; parity += c.co[i]; }
  c.co[7] = (3 - (parity % 3)) % 3;
}
function flipOf(c) {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
  return v;
}
function flipSet(c, idx) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = idx % 2; idx = (idx / 2) | 0; parity += c.eo[i]; }
  c.eo[11] = (2 - (parity % 2)) % 2;
}
// The four E-slice edges are FR FL BL BR = 8..11. The slice coordinate
// ranks the reversed positions of those edges, so the solved set
// {8,9,10,11} ranks 0: phase 1 ends exactly where this coordinate is 0.
function slicePosOf(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return combRank([11 - pos[3], 11 - pos[2], 11 - pos[1], 11 - pos[0]], 4);
}
function slicePermOf(c) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) seq.push(c.ep[i]);
  return lehmerRank(seq, [8, 9, 10, 11]);
}
function frToBrOf(c) {
  return slicePosOf(c) * 24 + slicePermOf(c);
}
function frToBrSet(c, idx) {
  const q = combUnrank((idx / 24) | 0, 4);
  const pos = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  const order = lehmerUnrank(idx % 24, [8, 9, 10, 11]);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  for (let k = 0; k < 4; k++) c.ep[pos[k]] = order[k];
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = rest.shift();
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
function corner6Of(c) {
  const pos = [];
  const seq = [];
  for (let i = 0; i < 8; i++) if (c.cp[i] <= 5) { pos.push(i); seq.push(c.cp[i]); }
  return combRank(pos, 6) * 720 + lehmerRank(seq, [0, 1, 2, 3, 4, 5]);
}
function corner6Set(c, idx) {
  const pos = combUnrank((idx / 720) | 0, 6);
  const order = lehmerUnrank(idx % 720, [0, 1, 2, 3, 4, 5]);
  for (let i = 0; i < 8; i++) c.cp[i] = -1;
  for (let k = 0; k < 6; k++) c.cp[pos[k]] = order[k];
  const rest = [6, 7];
  for (let i = 0; i < 8; i++) if (c.cp[i] === -1) c.cp[i] = rest.shift();
  for (let i = 0; i < 8; i++) c.co[i] = 0;
}
// The six U/D edges 0..5 among the eight U/D positions 0..7: only meaningful
// in the phase-1 subgroup, where the slice edges sit in positions 8..11.
function urToDfOf(c) {
  const pos = [];
  const seq = [];
  for (let i = 0; i < 8; i++) if (c.ep[i] <= 5) { pos.push(i); seq.push(c.ep[i]); }
  return combRank(pos, 6) * 720 + lehmerRank(seq, [0, 1, 2, 3, 4, 5]);
}
function urToDfSet(c, idx) {
  const pos = combUnrank((idx / 720) | 0, 6);
  const order = lehmerUnrank(idx % 720, [0, 1, 2, 3, 4, 5]);
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  for (let k = 0; k < 6; k++) c.ep[pos[k]] = order[k];
  const rest = [6, 7];
  for (let i = 0; i < 8; i++) if (c.ep[i] === -1) c.ep[i] = rest.shift();
  for (let i = 8; i < 12; i++) c.ep[i] = i;
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
function edge3Of(c, lo) {
  const pos = [];
  const seq = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= lo && c.ep[i] <= lo + 2) { pos.push(i); seq.push(c.ep[i]); }
  return combRank(pos, 3) * 6 + lehmerRank(seq, [lo, lo + 1, lo + 2]);
}
function edge3Set(c, idx, lo) {
  const pos = combUnrank((idx / 6) | 0, 3);
  const order = lehmerUnrank(idx % 6, [lo, lo + 1, lo + 2]);
  const rest = [];
  for (let e = 0; e < 12; e++) if (e < lo || e > lo + 2) rest.push(e);
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  for (let k = 0; k < 3; k++) c.ep[pos[k]] = order[k];
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = rest.shift();
  for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
const T = {};
function buildMoveTable(size, set, get) {
  const table = new Int32Array(size * 18);
  const c = solvedCube();
  for (let i = 0; i < size; i++) {
    const base = solvedCube();
    set(base, i);
    for (let face = 0; face < 6; face++) {
      const cc = { cp: base.cp.slice(), co: base.co.slice(), ep: base.ep.slice(), eo: base.eo.slice() };
      for (let k = 0; k < 3; k++) {
        applyFace(cc, face);
        table[i * 18 + face * 3 + k] = get(cc);
      }
    }
  }
  return table;
}
function buildPrune(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  table[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(N_TWIST, (c, i) => twistSet(c, i), (c) => twistOf(c));
  T.flip = buildMoveTable(N_FLIP, (c, i) => flipSet(c, i), (c) => flipOf(c));
  T.frToBr = buildMoveTable(N_FRTOBR, (c, i) => frToBrSet(c, i), (c) => frToBrOf(c));
  T.corner6 = buildMoveTable(N_C6, (c, i) => corner6Set(c, i), (c) => corner6Of(c));
  T.urToDf = buildMoveTable(N_E6, (c, i) => urToDfSet(c, i), (c) => urToDfOf(c));
  T.urToUl = buildMoveTable(N_E3, (c, i) => edge3Set(c, i, 0), (c) => edge3Of(c, 0));
  T.ubToDf = buildMoveTable(N_E3, (c, i) => edge3Set(c, i, 3), (c) => edge3Of(c, 3));
  // Merge the two three-edge coordinates into the six-edge one: in the
  // subgroup the two triples live in the eight U/D positions, so each is
  // under 336 there; a pair that claims one position twice is impossible.
  T.merge = new Int32Array(336 * 336).fill(-1);
  const a = solvedCube();
  const b = solvedCube();
  for (let x = 0; x < 336; x++) {
    edge3Set(a, x, 0);
    for (let y = 0; y < 336; y++) {
      edge3Set(b, y, 3);
      const ep = new Array(12).fill(-1);
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] <= 2) {
          if (b.ep[i] >= 3 && b.ep[i] <= 5) { bad = true; break; }
          ep[i] = a.ep[i];
        } else if (b.ep[i] >= 3 && b.ep[i] <= 5) {
          ep[i] = b.ep[i];
        }
      }
      if (bad) continue;
      const rest = [6, 7, 8, 9, 10, 11];
      for (let i = 0; i < 12; i++) if (ep[i] === -1) ep[i] = rest.shift();
      const cc = solvedCube();
      cc.ep = ep;
      T.merge[x * 336 + y] = urToDfOf(cc);
    }
  }
  const all18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // The joint corner/edge orientation distance (ignoring the slice): the
  // third leg of the phase-1 bound. The two slice tables above see only one
  // orientation each; this one sees both together, and the max of the three
  // prunes the phase-1 enumeration several-fold.
  T.flipTwist = buildPrune(N_FLIP * N_TWIST, all18, (i, m) => {
    const twist = i % N_TWIST;
    const flip = (i / N_TWIST) | 0;
    return T.flip[flip * 18 + m] * N_TWIST + T.twist[twist * 18 + m];
  });
  T.sliceFlip = buildPrune(N_FLIP * N_SLICE, all18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frToBr[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceTwist = buildPrune(N_TWIST * N_SLICE, all18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frToBr[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2's pruning: (corner permutation, slice permutation, parity) and
  // (edge permutation, slice permutation, parity). In phase 2 the slice
  // edges stay in positions 8..11, so FRtoBR there is just its permutation.
  const p2 = (isCorner, i, m) => {
    const parity = i % 2;
    const slice = (((i / 2) | 0) % 24);
    const coord = ((i / 2 / 24) | 0);
    const table = isCorner ? T.corner6 : T.urToDf;
    const nc = table[coord * 18 + m];
    const ns = T.frToBr[slice * 18 + m];
    const np = parity ^ ((m % 3 === 1) ? 0 : 1);
    return (nc * 24 + ns) * 2 + np;
  };
  T.sliceCornerParity = buildPrune(N_C6 * 24 * 2, MOVES2, (i, m) => p2(true, i, m));
  T.sliceEdgeParity = buildPrune(N_E6 * 24 * 2, MOVES2, (i, m) => p2(false, i, m));
  T.ready = true;
}

// ---------------------------------------------------------------- the search
// Two-phase search (Kociemba's algorithm) in two passes per view. Pass A
// enumerates every phase-1 sequence up to a depth cap once and keeps the
// leaves: the phase-1 moves, the phase-2 coordinates at the leaf, and the
// phase-2 lower bound there. Pass B sweeps the total length upward from the
// smallest bound any leaf offers and, for each total, runs phase 2 at the
// exact depth the total leaves for it, leaves best-first. A leaf's phase-2
// search is capped in nodes, so one hard leaf cannot eat the budget. Every
// budget is counted in search nodes, never in seconds, so a run is
// byte-identical every time.
const MAX_LEN = 22;
const NODES_PER_VIEW = 20000000;
const LEAF_NODE_CAP = 100000;

function solveView(cube, nodeBudget, cap, d1Max) {
  initTables();
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const slice0 = (frToBrOf(cube) / 24) | 0;
  const parity0 = cornerParity(cube);
  const corner60 = corner6Of(cube);
  const urToUl0 = edge3Of(cube, 0);
  const ubToDf0 = edge3Of(cube, 3);
  const fr0 = frToBrOf(cube);
  const path = new Int8Array(32);
  let best = null;
  let bestLen = cap;
  let spent = 0;
  let stop = false;
  let leafAborted = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[flip * N_SLICE + slice], T.sliceTwist[twist * N_SLICE + slice], T.flipTwist[flip * N_TWIST + twist]);
  const dist2 = (e6, c6, fr, parity) =>
    Math.max(T.sliceEdgeParity[(e6 * 24 + fr) * 2 + parity], T.sliceCornerParity[(c6 * 24 + fr) * 2 + parity]);

  // ---- pass A: enumerate phase-1 leaves, once each ----
  const leaves = [];
  function leafCoords(d1) {
    let c6 = corner60;
    let fr = fr0;
    let parity = parity0;
    let e3a = urToUl0;
    let e3b = ubToDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      c6 = T.corner6[c6 * 18 + m];
      fr = T.frToBr[fr * 18 + m];
      parity = parity ^ ((m % 3 === 1) ? 0 : 1);
      e3a = T.urToUl[e3a * 18 + m];
      e3b = T.ubToDf[e3b * 18 + m];
    }
    const e6 = T.merge[e3a * 336 + e3b];
    if (e6 < 0) return null;
    const fr2 = fr % 24;
    return { d1, moves: Array.from(path.subarray(0, d1)), e6, c6, fr: fr2, parity, d2min: dist2(e6, c6, fr2, parity) };
  }
  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    const dv = dist1(flip, twist, slice);
    if (dv > togo) return;
    if (depth + dv + 4 >= bestLen) return;
    if (togo === 0) {
      if (dv === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        const leaf = leafCoords(depth);
        if (leaf !== null && depth + leaf.d2min < bestLen) leaves.push(leaf);
      }
      return;
    }
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.frToBr[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }
  // A leaf at depth d1 can only improve the cap when d1 + its phase-2
  // distance is under it, and a phase-2 distance under 4 is all but
  // impossible off the solved cube, so depths past cap - 5 cannot help and
  // neither can a branch that is already too far along to get there.
  const d1Cap = Math.min(d1Max, bestLen - 5);
  for (let d1 = 0; d1 <= d1Cap && d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);

  // ---- pass B: sweep totals upward, leaves best-first ----
  function phase2(depth, togo, e6, c6, fr, parity, last, leafStart) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (spent - leafStart > LEAF_NODE_CAP) { leafAborted = true; return false; }
    const d = dist2(e6, c6, fr, parity);
    if (togo === 0) return d === 0;
    if (d > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.urToDf[e6 * 18 + m], T.corner6[c6 * 18 + m], T.frToBr[fr * 18 + m], parity ^ ((m % 3 === 1) ? 0 : 1), (m / 3) | 0, leafStart)) return true;
      if (stop || leafAborted) return false;
    }
    return false;
  }
  leaves.sort((a, b) => (a.d1 + a.d2min - (b.d1 + b.d2min)) || (a.d1 - b.d1));
  const dead = new Set();
  let minBound = Infinity;
  for (const l of leaves) if (l.d1 + l.d2min < minBound) minBound = l.d1 + l.d2min;
  for (let total = minBound; total < bestLen && !stop; total++) {
    for (let li = 0; li < leaves.length && !stop; li++) {
      if (dead.has(li)) continue;
      const l = leaves[li];
      if (l.d1 + l.d2min > total) continue;
      const d2 = total - l.d1;
      if (d2 > 14) continue;
      for (let i = 0; i < l.d1; i++) path[i] = l.moves[i];
      const start = spent;
      leafAborted = false;
      const last = l.d1 === 0 ? 6 : (l.moves[l.d1 - 1] / 3) | 0;
      if (phase2(l.d1, d2, l.e6, l.c6, l.fr, l.parity, last, start)) {
        best = Array.from(path.subarray(0, total));
        bestLen = total;
        break;
      }
      if (leafAborted) dead.add(li);
    }
    if (best !== null) break;
  }
  return { moves: best, nodes: spent, leaves: leaves.length };
}

// Solve one cube over six views: three phase-1 axes, each on the cube and on
// its inverse (a solution of the inverse, inverted, solves the cube). Views
// share the best length found so far as their cap, so later views only look
// for strictly shorter solutions. The identity views search deepest; the
// rotated views enumerate one phase-1 depth less, which costs a tenth of the
// nodes for nearly the same leaves. Each view has the same fixed node budget.
function solveCube(facelets) {
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  let best = null;
  let bestLen = MAX_LEN + 1;
  const views = [
    { rot: ROTATIONS[0], inverse: false, d1Max: 12 },
    { rot: ROTATIONS[0], inverse: true, d1Max: 12 },
    { rot: ROTATIONS[1], inverse: false, d1Max: 12 },
    { rot: ROTATIONS[1], inverse: true, d1Max: 11 },
    { rot: ROTATIONS[2], inverse: false, d1Max: 11 },
    { rot: ROTATIONS[2], inverse: true, d1Max: 11 },
  ];
  for (const v of views) {
    const target = v.inverse ? invertCube(cube) : cube;
    const turned = fromFacelets(rotateFacelets(toFacelets(target), v.rot));
    if (turned === null) continue;
    const r = solveView(turned, NODES_PER_VIEW, bestLen, v.d1Max);
    if (r.moves !== null && r.moves.length < bestLen) {
      let moves = mapMoves(r.moves, v.rot.faceMap);
      if (v.inverse) moves = invertMoves(moves);
      best = moves;
      bestLen = moves.length;
    }
    if (bestLen <= 15) break;
  }
  if (best === null) {
    // Safety net: the same search with a larger budget and the full cap. A
    // 16-18 move scramble always has a solution within 22 moves; this only
    // fires when every view's budget ran out before finding any.
    const r = solveView(cube, NODES_PER_VIEW * 4, MAX_LEN + 1, 11);
    if (r.moves !== null) best = r.moves;
  }
  return best;
}

// ---------------------------------------------------------------- the driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(MOVE_NAME).join(' ') + '\n');
}
