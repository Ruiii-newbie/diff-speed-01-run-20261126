# diff-speed-01 — faster drop-in for makefun-diff 1.0.0

Entry for the make.fun competition `diff-speed-01-run-20261126`
("Diff two texts faster, 27 November 2026").

`solve.js` (Node 22, no dependencies, no network) returns exactly what
makefun-diff 1.0.0 returns for every `{ old, new }`: the `makefun-diff/1`
patch of the two texts. `main.ts` is the kit's own driver: it reads every
case from `/input/cases.json`, answers each one alone with `run()` from
`solve.js`, and writes `/output/answers.json`.

## How it works

The reference spends its time building a linked list of path objects for
every step of Myers's greedy search. This entry keeps the exact same
search — same common prefix/suffix trim, same greedy diagonals, same
tie-break (the deletion wins when both moves reach the same point into
the old text), no pruning of edge diagonals — but runs it on typed
arrays with no per-step allocation:

1. **Intern** every line of both texts to a small integer id once, so the
   search compares integers instead of strings.
2. **Search** with one `Int32Array` per edit depth holding the furthest
   old-line count reached on each diagonal (stored as `x + 1`, so a fresh
   array already reads as "never reached"). No objects are built while
   the search runs.
3. **Rebuild** the edit script by walking the stored depths backwards,
   replaying the same move choice at each depth, then render the patch
   with the reference's own hunk rules (3 lines of context, runs at most
   6 kept lines apart share a hunk).

## Verification

- Practice set (4 cases, ~21k–32k lines each): all 4 answers identical
  to the reference and to the kit's `expected.json`.
- 32 fresh cases drawn from the kit's own generator with new seeds: all
  identical to the reference.
- 445 further differential tests against the reference (edge cases:
  empty texts, identical texts, no trailing newline, `\r` lines,
  duplicate lines; plus randomized small and large structured inputs):
  all identical.
- Speed on the practice set: ~0.51 s total for the 4 cases
  (~2.7x faster than the house baseline's ~1.4 s on this machine).
