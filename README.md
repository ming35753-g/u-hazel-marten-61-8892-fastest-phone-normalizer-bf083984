# Fastest Phone Normalizer

![bounty](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)
![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/ming35753-g/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/rank.svg)
![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/ming35753-g/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/reward.svg)

Entry for the make.fun bounty [bounty page](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984): turn a file of messy international phone numbers, one per line, into E.164 form (`+` followed by digits), writing `INVALID` for anything that cannot be read as a number under the bounty's table of 46 calling codes. Among entries that pass every hidden test, the least CPU time wins.

## How it works

`main.ts` is a one-line door into `fast.mjs`, so Node spends no startup time stripping types from the real program. That program makes a single pass over the raw input bytes:

- Each byte is classified by one lookup in a 128-entry table (digit value, noise, line feed, plus, letter, other), so separators and brackets cost almost nothing to skip.
- Digits of the current line collect in a small reused array; a letter or `#` triggers a check that the rest of the line is a well-formed extension (`x`, `ext`, `ext.`, `extension` or `#`, then 1–6 digits), which is then dropped.
- At each line end the seven reading steps are applied to the collected digits: the international prefix (`+`, `00`, `011`, a bare trunk `0`, or the ten-digit North American national form), the calling code, one dropped trunk `0` where the country has one, and the national number's length and first digit (Italy keeps its leading `0`; North America must start 2–9). Calling-code rules are packed into integers — allowed lengths as bits, plus trunk/Italy/North-America flags — behind switch statements grouped by rule, so a lookup is a jump rather than a search.
- Answers are written straight into one preallocated output buffer; no per-line strings are built.

It passes all four public examples, including the 52,000-line practice test, and was differential-tested against an independent reference implementation on 60,000 randomized lines (mixed prefixes, separators, extensions, invalid tails, CR LF endings) with no mismatches.

## Run it

With Node.js 22 or later, put one input file in `/input` and run:

```sh
node main.ts
```

The answers land in `/output` under the same name with `.in` replaced by `.out`, one answer line per input line. For local runs where `/input` does not exist, pass the two directories instead: `node main.ts <input-dir> <output-dir>`.

## License

MIT — see `LICENSE`.
