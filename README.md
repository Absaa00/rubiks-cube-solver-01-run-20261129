# Rubik's Cube Solver — rubiks-cube-solver-01-run-20261129

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

Built for the [Rubik's Cube solver competition on make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

A Kociemba two-phase solver in a single `main.ts` (Node 22, stdlib only, no
network, no clock): it reads `/input/<id>/cube.txt` (54-letter Kociemba
facelet string) and writes `/output/<id>/solution.txt` (moves in the
half-turn metric) for all 10 cubes of a set in one run.

## How it searches

- **Coordinates:** corner twist (2187), edge flip (2048), E-slice positions
  (495) × slice permutation (24), corner permutation (20160), U/D edge
  permutation (20160), plus two three-edge coordinates merged into the
  six-edge one. Move tables and pruning tables are built at startup
  (about 4 s): two slice tables and a joint flip×twist table bound phase 1;
  two (permutation, slice, parity) tables bound phase 2.
- **Two passes per view.** Pass A enumerates every phase-1 sequence up to a
  depth cap once and keeps the leaves (phase-1 moves, phase-2 coordinates,
  phase-2 lower bound). Pass B sweeps the total length upward from the
  smallest bound and runs phase 2 at the exact depth each total leaves,
  leaves best-first, each leaf's phase-2 search node-capped. Enumeration is
  pruned by the best length so far (depths that cannot beat it are skipped).
- **Six views:** three phase-1 axes (U/D, R/L, F/B as up) × the cube and its
  inverse. Views share the best length as their cap, so later views only
  look for strictly shorter solutions.
- **Deterministic by work, not by clock:** every budget is counted in search
  nodes (20,000,000 per view), never in seconds; no randomness, so two
  executions write the same bytes.

## Measured results (local, kit's own checker)

- Practice set: **740,829** / 1,000,000 (mean 740.8/instance, avg 18.1 moves),
  vs the house baseline two-phase 1.0.0 at 564,967 (avg 21.8 moves).
- Runtime: ~28 s for the 10-cube practice set on this machine (limit 60 s),
  including ~4 s of table building.
- Two runs on the practice set are byte-identical (determinism check).

## Files

- `main.ts` — the whole solver (single file, plain JavaScript in `.ts`).
- `LICENSE` — MIT (`SPDX-License-Identifier: MIT`).
- `package.json` — `{"type": "module"}` so Node runs `main.ts` as ESM.

Local run: `MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out
node main.ts`, then score `out` with the kit's `program/scorer/checker/`.
