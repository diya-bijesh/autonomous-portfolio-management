IMAGE := yubi-portfolio-agents

.PHONY: run build evaluate test dev typecheck clean

## Build the container and run everything: evaluation report, then UI on :3000.
run: build
	docker run --rm -it -p 3000:3000 -p 4000:4000 -e APM_SEED=$${APM_SEED:-42} -e APM_SCENARIOS=$${APM_SCENARIOS:-baseline,stress} $(IMAGE)

build:
	docker build -t $(IMAGE) .

## Run the evaluation locally (no Docker): all six scenarios, exits non-zero on any failed check.
evaluate:
	bun install --frozen-lockfile
	bun run evaluate -- --scenario all --seed $${APM_SEED:-42}

test:
	bun install --frozen-lockfile
	bun test tests

typecheck:
	bun run typecheck

dev:
	bun install --frozen-lockfile
	bun run evaluate -- --scenario baseline,stress
	bun run dev

clean:
	rm -rf data src/web/.next
