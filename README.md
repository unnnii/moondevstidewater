# Tidewater Studio

A one-page release site for a short film, plus an AI "idea machine" that packages the release for YouTube. Built as one project: the film page uses the idea machine for its own copy, and the tool is open for anyone to package their own song or film.

Live: [unnnii.github.io/moondevstidewater](https://unnnii.github.io/moondevstidewater/)  
Repo: [github.com/unnnii/moondevstidewater](https://github.com/unnnii/moondevstidewater)

## How to use

### The release page
Open `/`. The five-scene strip at the bottom previews each scene on hover (or focus); click it to pin the strip open, then click a scene to select it. **Play teaser** opens the 12-second in-page teaser. The header condenses once you scroll past the hero; **Trailer**, **Credits** and **Links** jump to their sections, and **Idea machine** opens the studio.

### The idea machine
Open [the live studio](https://unnnii.github.io/moondevstidewater/studio.html) (or `/studio` when running locally) and:

1. **Pick an engine.** *Local* uses Ollama on this machine — no key, nothing leaves the computer. *API key* lets you paste your own Anthropic/OpenAI-compatible key. *Preview* shows fixed sample copy if no model is available.
2. **Describe the release** in a sentence (for example, "a synthpop song about leaving a small coastal town at dawn"), choose a release type and a tone, then press **Generate package** (or `⌘`/`Ctrl` + `Enter`).
3. **Use the output.** Every block has **Copy**; **Punchier** rewrites a single block without regenerating the rest. **Copy all** copies the whole package.
4. **Your key stays in the tab.** It is sent only with the request and is never stored by the server. Engine preferences (never the key) persist in `localStorage`.

The layout is responsive down to small phones, including the reel, teaser, credits, links, engine controls and output.

The GitHub Pages build is static, so it uses the **Preview** engine: generated copy is a fixed sample and nothing leaves the browser. Local Ollama and API-key generation need the Node server (`npm start`).

## Pages
- **`/` — release page.** Full-bleed key art with a five-scene reel, a teaser/trailer player, synopsis, end-credit index and release links. The reel previews scenes on hover; the player opens a 12-second in-page teaser unless a real trailer ID is set.
- **`/studio` — idea machine.** Describe a song or film, pick a tone, and get a logline, three YouTube titles, a description, hashtags and a thumbnail concept. Every field can be copied or rewritten ("Punchier"). On the static Pages build this file is `studio.html` and runs in Preview mode.
- **`POST /api/generate`** — server-side proxy for the local model or a user-supplied API key.

## Engines
The idea machine is local-first. Pick an engine at the top of the form:

1. **Local** — uses [Ollama](https://ollama.com) at `http://127.0.0.1:11434`. The server auto-detects installed models and prefers a small one (`llama3.2:1b` if present).
   - Install Ollama, then `ollama pull llama3.2:1b` (about 1.3 GB; `qwen2.5:1.5b` and `gemma3:1b` also work well).
   - Set `OLLAMA_URL` if Ollama runs elsewhere, and `OLLAMA_MODEL` to pin a model.
2. **API key** — the end user pastes their own key in the studio. Supports Anthropic, OpenAI, or any OpenAI-compatible base URL (LM Studio, OpenRouter, a private gateway). The key is held in the tab and sent only with the request; it is never written to disk or logged.
3. **Preview** — fixed sample text so the UI can be shown with no model and no key.

If a server-side `ANTHROPIC_API_KEY` is configured, "API key" also works without the visitor entering one.

## Run
1. `git clone https://github.com/unnnii/moondevstidewater.git && cd moondevstidewater`
2. Node 20.19+ — no dependencies, so `npm install` is not needed.
3. Optional: [install Ollama](https://ollama.com) and pull a model, e.g. `ollama pull llama3.2:3b` (about 2 GB; `llama3.2:1b` is faster and lighter).
4. Optional: `cp .env.example .env` to add `ANTHROPIC_API_KEY`, `OLLAMA_URL` or `PORT`. The server starts without a `.env` file.
5. `npm start`, then open http://localhost:3000

Ollama is optional. Without it, the studio falls back to **Preview** until a key is entered.

If a server is already running, restart it after pulling changes so `/api/config` and `/api/models` pick up the new engine settings.

## Deploy
The release page is published to GitHub Pages from the `gh-pages` branch, which holds a static copy of `public/` (`index.html`, `studio.html`, `style.css`, `favicon.svg`, `api/config`). After editing `public/`, push the new contents to `gh-pages` to update the live site.

The full app is a single small Node server (`server.js`) that serves `public/` and proxies model requests, so any Node host works too (Render, Railway, Fly.io, a VPS). There is no build step.

1. Create a Node web service from the repo; the start command is `npm start`, which works with platform-injected variables and no `.env` file.
2. Set `PORT` if the host requires it. Add `ANTHROPIC_API_KEY` only if you want a server-side fallback — otherwise visitors bring their own key.
3. Local Ollama only makes sense on the visitor's machine. On a hosted server, point `OLLAMA_URL` at a reachable Ollama instance or rely on the API-key/preview engines.

Never commit `.env`; it is ignored by git. `.env.example` documents the available variables.

## Customize the film
- Set `RELEASE.trailerId` in `public/index.html` to embed a YouTube trailer. Leave it empty to use the built-in teaser.
- Replace the copy, credits, links and contact details in `public/index.html`.
- The key art is five local SVG scenes (`#scene1`–`#scene5`) in the same file. No external images or font files, so the page works offline and loads fast.
- Design tokens live at the top of `public/style.css`.

## Design notes
- Black-and-white editorial system: Helvetica, micro uppercase labels, oversized display type, hairline rules, full-bleed imagery.
- Fixed header that condenses after the hero, a bottom scene strip that expands on hover, and a pinned release lockup — a deliberate nod to production-company portfolio sites.
- All motion respects `prefers-reduced-motion`; the reel is keyboard-accessible with arrow keys.

## Backend notes
- Engines: `local` (Ollama), `anthropic`, `openai` (OpenAI-compatible, custom base URL), `preview`.
- Inputs are capped: 500 characters of topic, 80 for model names, 250 for keys, 300 for base URLs, 10 KB per request.
- Per-IP limit: 12 requests per minute.
- Models are asked for JSON only; fences and stray prose are stripped before parsing, and malformed output returns a clear error.
- Local models can be slow on the first call while the weights load; the timeout is 120 seconds.
- User keys are used per request and never persisted server-side.

## Next
Streaming results, saved packages, a real thumbnail preview, and a YouTube upload step.
