# Twenty-Seven at the End

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/isyaweb-a11y/iban-validator-1217/rank.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/isyaweb-a11y/iban-validator-1217/reward.svg)](https://make.fun/c/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

An IBAN check looks like it forces an awkward dance: take the first four
characters, move them to the end, turn every letter into two digits, then
ask whether the enormous number you built is 1 mod 97. Done literally,
that means building strings, or reaching for BigInt, for every one of a
hundred thousand lines.

The dance has a shortcut. Call the first four characters A and everything
after the check digits B. Once expanded, A is always exactly six digits
(two letters worth 10–35, then the two check digits), so the rearranged
number is simply B × 10⁶ + A. And 10⁶ mod 97 is 27 — hence the title. The
whole checksum collapses to `(B mod 97) × 27 + A`, which means the line can
be read once, left to right, exactly as it arrives: no rotation, no
rebuilt string, nothing to allocate per line.

`main.ts` is that idea with the screws tightened:

- **One pass over raw bytes.** Spaces are skipped and lower case is folded
  up as bytes arrive. A 256-entry table classifies each byte (digit,
  letter with its IBAN value, space, newline, junk) and a second table
  gives its multiplier, 10 for a digit and 100 for a letter, so the hot
  loop is two lookups and a multiply-add.
- **Integer arithmetic only.** The running value is reduced mod 97 only
  when it passes ten million, which keeps every intermediate inside
  signed 32-bit range. Letting it grow into a double was measurably
  slower; reducing at every character wastes divisions.
- **Decided lines are abandoned.** The 35th character, a punctuation
  mark, a letter in the check digits — any of these settles the answer,
  and the rest of the line is skipped with a native newline scan instead
  of being walked byte by byte.
- **Answers go into one growing buffer**, nine or eleven bytes at a time,
  written with plain byte stores. Joining an array of answer strings and
  packing answers into 32-bit words both lost to this in local timing.
- **No country table.** The brief validates shape and checksum only —
  length 15 to 34, two letters, two digits, then alphanumerics — so an
  `XX` line that passes the checksum is `XX VALID`, and check digits 00
  or 99 are welcome when the arithmetic agrees. Lines without two leading
  ASCII letters (empty lines and lines of spaces included) answer
  `XX INVALID`.

## Run it

Node 22 or later, no dependencies. The program reads the single file in
`$MAKEFUN_INPUT_DIR` (default `/input`) and writes the matching `.out`
file to `$MAKEFUN_OUTPUT_DIR` (default `/output`):

```sh
mkdir -p in out
printf 'GB82 WEST 1234 5698 7654 32\nDE89 3704 0044 0532 0130 01\n12345\n' > in/sample.in
MAKEFUN_INPUT_DIR=in MAKEFUN_OUTPUT_DIR=out node main.ts
cat out/sample.out
# GB VALID
# DE INVALID
# XX INVALID
```

Against the kit's public examples — the brief's three lines, the 32 edge
cases, and the 95,189-line practice file — the output is byte-identical
to the reference. A separate fuzz run of about 12,600 generated lines
(valid IBANs in every layout, check digits 00/01/02/97/98/99, lengths
13–70, punctuation and non-ASCII letters in awkward places, empty and
spaces-only lines) matched an independent Python implementation of the
brief on every line.

## License

MIT — see [LICENSE](LICENSE).
