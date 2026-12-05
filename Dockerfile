# syntax=docker/dockerfile:1
# Bun 1.3.14, pinned by digest so the build is byte-for-byte reproducible.
FROM oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4

ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    API_URL=http://127.0.0.1:4000 \
    APM_DB=/app/data/apm.sqlite
WORKDIR /app

# Dependencies first (cached layer). --frozen-lockfile fails the build if bun.lock is stale.
COPY package.json bun.lock bunfig.toml ./
COPY src/engine/package.json src/engine/
COPY src/api/package.json src/api/
COPY src/web/package.json src/web/
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY tests ./tests
RUN cd src/web && bun --bun next build

EXPOSE 3000 4000
# Runs the evaluation (prints the invariant report, fails fast on any broken check),
# then serves the API on :4000 and the UI on :3000.
CMD ["sh", "scripts/start.sh"]
