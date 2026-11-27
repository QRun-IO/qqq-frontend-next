# tests/real-backend

Helper scripts that drive a running sample backend.

## Quickstart acceptance

There is no quickstart helper in this directory. The retired `check-quickstart.mjs` expected the
`Next`, `Confirm & Submit` and `Greet Interactive Complete` controls, which the published UI does not
have (setup is `Submit`, and the results screen ends in `Return`); see
[QRun-IO/qqq#926](https://github.com/QRun-IO/qqq/issues/926).

The authoritative quickstart acceptance command is `qqq-sample-project/acceptance/quickstart/run-public.mjs`
in the QQQ repository (see its README, "Real launcher lifecycle runner"). It runs the public launcher end to
end, including the selected-record greeting process (`Submit`, results, `Return` to the originating record).
