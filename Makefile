.PHONY: build run check test soak smoke sprites art sound clean

# One self-contained page: out/index.html
build: node_modules
	node tools/build.mjs

# Hot-reloading dev server, opened in Firefox
run: node_modules
	node tools/dev.mjs

# Type-check
check: node_modules
	npx tsc --noEmit

# Simulation tests (no browser needed)
test:
	node --test test/*.test.ts

# Thousands of CPU-against-CPU rounds (a couple of minutes); `make test` plays a few hundred
soak:
	SOAK=5000 node --test test/ai.test.ts

# Play the built page in headless Chrome and save screenshots to out/shots/
smoke: build
	node tools/smoke.mjs

# Re-slice art/raw/ into src/assets/
sprites:
	uv run tools/process_art.py

# Generate any missing raw art (needs OPENAI_API_KEY in .env), then slice it
art:
	uv run tools/gen_art.py
	uv run tools/process_art.py

# Generate any missing sound effects and music (needs ELEVENLABS_API_KEY in .env)
sound:
	uv run tools/gen_sound.py

clean:
	rm -rf out .dev

node_modules: package.json
	npm install --no-audit --no-fund
	@touch node_modules
