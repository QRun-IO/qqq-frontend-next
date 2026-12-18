# Widget URL fuzzing

The [Vitest corpus](../../src/lib/utils/safe-url.fuzz.test.ts) uses seed 20261217 and generates up to 47 atoms per case, including Unicode, encoded separators, dot segments and reserved URL characters. It checks canonical internal and external links against the browser URL parser. Protocol-relative paths, path normalization into another host, credentialed URLs, script schemes, backslashes and ASCII control characters must fail closed.

Every pushed PR branch and main run 512 iterations through `pnpm test` in the [Maven build](../../.gitea/workflows/build.yaml). The extended job runs 20,000 on Mondays and gates the version-tag release. Before each minor or major release, run the extended command from a clean candidate checkout with the locked dependencies. The failure message includes the zero-based case number.

```sh
pnpm install --frozen-lockfile
QQQ_LONG_FUZZ=1 pnpm exec vitest run src/lib/utils/safe-url.fuzz.test.ts
```

## Failure handling

Stop release on a failure. Replay the reported case with the same seed and budget, reduce it to the smallest synthetic input that still fails and add a regression test before fixing the parser. Report possible disclosure or access failures through [the private security channel](../../SECURITY.md). Never include real user data or tokens in the corpus or CI logs.
