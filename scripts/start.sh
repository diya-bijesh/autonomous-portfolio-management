#!/bin/sh
set -e
echo "Evaluating seed ${APM_SEED:-42}: ${APM_SCENARIOS:-baseline,stress}"
bun run src/api/src/cli.ts --seed "${APM_SEED:-42}" --scenario "${APM_SCENARIOS:-baseline,stress}"

bun run src/api/src/server.ts &
api=$!
(cd src/web && exec bun --bun next start -p 3000) &
web=$!
echo "UI ready at http://localhost:3000 (API at http://localhost:4000/api)"
trap 'kill $api $web 2>/dev/null' INT TERM
wait $api $web
