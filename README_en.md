<p align="center">
  <img src="icon.svg" alt="dsh-skill-review icon: bar chart and magnifier" width="96" height="96">
</p>

<h1 align="center">dsh-skill-review</h1>

<p align="center">
  <b>You installed 88 skills. Which ones did the model actually use, why did the others fail, and did your rewrite help?</b><br>
  <sub>Local-first skill telemetry plugin and standalone CLI for DeepSeek Harness (DSH). The core reports facts only: no scoring, no model calls, no rewriting of session logs, no outbound network.</sub>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <b>English</b>
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="release" src="https://img.shields.io/github/v/release/facadefish/dsh-skill-review?color=success">
  <img alt="ci" src="https://github.com/facadefish/dsh-skill-review/actions/workflows/ci.yml/badge.svg">
  <img alt="node" src="https://img.shields.io/badge/node-%3E%3D24.9-339933?logo=node.js&logoColor=white">
  <img alt="dsh" src="https://img.shields.io/badge/DSH-0.2.2%20%7C%200.2.3%20%7C%200.3-4a6cf7">
  <img alt="tests" src="https://img.shields.io/badge/tests-153-blue">
</p>

<p align="center">
  <img src="docs/images/overview-dark.webp" alt="Overview page: four KPIs for sessions, skills, loads and trigger rate, with a weekly load trend and a skill ranking table" width="860">
</p>

<p align="center"><sub>Overview page (1440px, dark theme). The data is neutral sample data, not anyone's real sessions.</sub></p>

<a id="toc"></a>

## Contents

| | | |
|:--|:--|:--|
| [Why](#why) | [Features](#features) | [Quick start](#quickstart) |
| [Usage](#usage) | [How it works](#how) | [Privacy](#privacy) |
| [FAQ](#faq) | [Limitations](#limits) | [Development](#dev) |

<a id="why"></a>

## Why

DSH loads skills on demand: the catalog is injected into context and the model decides whether to call one. That leaves three ordinary questions unanswered —
**is this skill ever used, is a failure the skill's fault or the host's, and did my rewritten description change anything?**

Before, the only answer was to dig through multi-frame zstd logs under `~/.dsh/sessions/` and count events by hand.

| Before | With this plugin |
|:--|:--|
| Decompress and grep multi-frame zstd logs to count calls | One overview page: sessions, skills, loads, trigger rate — every ratio carries its numerator and denominator |
| Hunt through sessions to find where a skill failed | Skill → session → single usage instance, three drill-down levels, raw events at every step |
| Judge a description rewrite by feel | Compare view: trigger rate, failure rate, duplicate loads and catalog description diff, side by side |
| Describe the symptoms to an agent | Copy a deterministic diagnostic prompt and inspect the facts yourself first |

<a id="features"></a>

## Features

- **Protocol-level multi-frame decoding with parallel indexing** — scans zstd frame and block headers per RFC 8878, so an embedded `28 b5 2f fd` inside a payload can't be mistaken for a frame boundary, and a torn final frame from an interrupted write still recovers. `worker_threads` fan-out plus single-context streaming decompression: 835 real sessions (~340 MB) cold-index in about **4.4s**, incremental refreshes finish in **< 200 ms**.
- **Zero-dependency `node:sqlite` derived index** — WAL, FTS5, `PRAGMA application_id` / `user_version`, no native modules, no 400-session cap, ready in milliseconds after a restart. A schema change rebuilds the whole index instead of migrating it.
- **Three native host surfaces** — full telemetry workbench (`main` + `sidebar.panellist`: 7 drill-down views, SVG trend and swimlane charts, virtual scrolling, `⌘K` quick jump), live right-sidebar companion (`sidebar.right.pane.tab` + SSE), and a native plugin settings card (`plugins.bundle.config`) that applies changes without a restart.
- **Deterministic workflows, zero black-box scoring** — before/after and time-window comparison, structured diagnostic prompts, and redacted report export (Markdown, static HTML, JSON) that masks local paths and UUIDs.
- **Open data foundation and standalone CLI** — typed Cordis service (`ctx.provide('skillReview', ...)`), `./core` and `./schema` subpath exports, an optional read-only agent tool `skill_review_facts` (off by default), and the `dsh-skill-review` CLI (`scan`, `audit`, `compare`, `prompt`) with `--fail-on-failures` for CI gating.

<a id="quickstart"></a>

## Quick start

**Requirements**: Node ≥ 24.9 (uses native `node:sqlite`, `node:zlib` and `node:worker_threads`) and DSH `0.2.2`, `0.2.3` or `0.3.x`. Audited against the `0.3.0-rc.4` sources and loaded in a real Cordis / WebServer composition. No network access and no API key.

### 1. In DSH Web / Desktop (recommended)

Open **Plugins → Add Plugin** (or the `dshmarket` store), search for `dsh-skill-review`, install and enable it.

### 2. With the `dsh` CLI

```bash
# Prebuilt GitHub Release tarball (no build-script approval needed)
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.0.1/dsh-skill-review-1.0.1.tgz

# Link a local checkout (run npm run build first)
dsh plugin --profile web add link:<absolute path to the repo>
```

### 3. Standalone CLI (offline, read-only audits)

```bash
npm install -g ./dsh-skill-review-1.0.1.tgz   # after downloading the release tarball
dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures   # CI gate: non-zero exit on failures
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale en
```

<a id="usage"></a>

## Usage

Open the workbench and drill down from overview to skills, sessions and single instances. Every view links back up, and the compare view is one click away.

**1. Overview** answers "is anything being used at all". Sessions, skills, loads and trigger rate all carry numerator and denominator; when the denominator is zero the UI says "Unavailable" instead of inventing a 0%.

**2. Skill list** is an eight-column ledger you can sort by exposures, loads, failures, trigger rate or injected size.

![Skill list: an eight-column ledger with one row per skill, sortable by exposures, loads, failures, trigger rate and injected size](docs/images/skills-dark.webp)

**3. Single skill dossier** spreads eight notes across exposures, triggered sessions, loads, failures, trigger rate, injected characters, estimated tokens and source, with an instance ledger and co-occurring skills below.

![Single skill page: the excel skill was exposed in 8 sessions, loaded 12 times and never failed, with an instance ledger and co-occurring skills below](docs/images/skill-dark.webp)

**4. Single session chronicle** puts catalog injections, model invocations, results and context compactions on one timeline.

![Single session page: 18 turns, 4 skill loads, 0 failures, with a timeline of catalog injection, model invocation, result and context compaction](docs/images/session-dark.webp)

**5. Single instance** is the full dossier of one call: trigger mode (model or user), injected characters, estimated tokens and the evidence tier.

![Single instance page: trigger mode, injected characters, token estimate and evidence tier for one skill call](docs/images/instance-dark.webp)

**6. Compare** takes a split point (a version or a date) and puts trigger rate, failure rate, duplicate loads and catalog description diffs side by side.

> The right-sidebar companion reads the same facts as the workbench, so you can watch the current conversation while you chat. Turn it off in the plugin settings card if you don't want it.

<a id="how"></a>

## How it works

```text
~/.dsh/sessions/*.jsonl.zstd   (read-only, never write-locked)
        │  RFC 8878 structural frame scan + worker_threads parallel decode
        ▼
Open Skill Telemetry Schema v1   exposure (catalog) · load · instance
        │
        ├── node:sqlite derived index (WAL + FTS5, rebuildable at any time)
        ├── HTTP + SSE API  /api/dsh-skill-review/*
        └── Cordis service · optional read-only agent tool · standalone CLI
```

Three sentences: **facts are read only from session logs** (exposure and load are two different facts and are never mixed); **the index is a disposable derivative** (a schema change rebuilds it, the logs are never touched); **the UI only looks facts up** (the API returns `{ kind, source, reason, at }`, wording and colours are resolved client-side, so evidence stays stable code rather than Chinese prose).

Routes and API:

- Hash routes: `#/overview`, `#/skills`, `#/skill/<name>`, `#/sessions`, `#/session/<session id>`, `#/instance/<session id>/<instance id>`, `#/compare`, `#/compare/<name>`
- Read-only HTTP + SSE: `GET /status`, `/overview`, `/skills`, `/skill`, `/sessions`, `/session`, `/instance`, `/compare`, `/prompt`, `/report`, `/export`, `/job`, `/config`, `/stream`
- Control endpoints: `POST /refresh`, `POST /config`, `POST /dev/rebuild`

<a id="privacy"></a>

## Privacy

- **Session logs are strictly read-only**: the indexer never takes the host's session write lock. `tests/guard-sessions.test.mjs` uses a write probe to prove zero writes under `~/.dsh/sessions`; capture only appends inside the plugin's own data directory.
- **Host admission**: every HTTP route calls `connection.requestRejection(req)` on DSH 0.2.x or `connection.admit(req)` on 0.3 first. A host rejection is an unconditional `403`; browser requests without a host session get `401`; local CLI calls and an explicit Bearer token keep working.
- **Cross-site guard**: a mismatched `Origin` or `Sec-Fetch-Site: cross-site` is rejected with `403` before routing.
- **Optional Bearer token**: with `http.requireToken`, a lazily generated 256-bit token (`0600` file at `<dshHome>/skill-review/token`) is required. The bundled UI shows an unlock card on `401` and keeps the token in the current tab's `sessionStorage`, sending it as `Authorization: Bearer` for REST, SSE and report downloads.
- **Exports are redacted**: report exports mask local paths and UUIDs. The full threat model is in [docs/privacy-and-auth.md](docs/privacy-and-auth.md).

<a id="faq"></a>

## FAQ

**Does it modify my session logs or project files?**
No. Logs are read-only, the index lives under `<dshHome>/skill-review/`, and the plugin never rewrites sessions, configuration or project files. A test guards this (`tests/guard-sessions.test.mjs`).

**Does it need network access or an API key?**
No. Everything runs locally, with no outbound requests and no model calls.

**Where is the data, and what happens if I uninstall?**
By default under `<dshHome>/skill-review/`: `index.sqlite` (a disposable derived index), `capture/` (append-only sidecar capture) and an optional `token`. Deleting that directory clears everything; your session logs are unaffected.

**Why is there no "skill score" or "optimization advice"?**
Because a score can't be recomputed or falsified. This tool reports facts and their denominators; to decide what to change, copy the diagnostic prompt and hand it to an agent — the decision stays yours.

**Will I lose data after upgrading DSH or this plugin?**
Nothing is lost, but the index is rebuilt. When `INDEX_SCHEMA_VERSION` changes the old database is treated as unreadable and fully rebuilt from the session logs on the next refresh; the logs themselves are untouched.

**I installed it but see no UI.**
Check that DSH is within `0.2.2`–`0.3.x`, that the bundle is enabled, then restart the host. If it still doesn't appear, check what `GET /api/dsh-skill-review/status` returns.

<a id="limits"></a>

## Limitations

- **Single machine only**: it observes local DSH session logs. There is no multi-machine aggregation and no remote reporting — a design choice, not a backlog item.
- **Narrow host range**: DSH `0.2.2`, `0.2.3` and `0.3.x` (`engines.dsh` is `>=0.2.2-rc.1 <0.4.0-0`); `0.2.1` and older are no longer supported.
- **macOS is not in CI**: the matrix is `ubuntu-latest` + `windows-latest` on Node 24. macOS is expected to work (POSIX paths match) but is not covered by CI.
- **No index migration**: a schema change means a full rebuild, so a large corpus pays a one-off indexing cost (835 sessions took about 4.4s here).
- **No judgement**: no scoring, no "which skill is better" ranking, no automatic configuration changes, no model summarisation.
- **Screenshots can lag the UI**: the images under `docs/specs/` come from the v1.0 visual-redesign review, so later changes (such as localised timeline event codes) may postdate them.

<a id="dev"></a>

## Development

```bash
git clone https://github.com/facadefish/dsh-skill-review.git
cd dsh-skill-review
npm install
npm run typecheck    # strict TypeScript check
npm run build        # esbuild build of lib/* and .d.ts
npm run test:ci      # gate: typecheck + build + 153 tests + pack:check
npm run benchmark    # read-only benchmark on your local ~/.dsh/sessions
```

CI runs `npm run test:ci` on `ubuntu-latest` and `windows-latest` with Node 24, and fails if the prebuilt `lib/` drifts from source.

Docs:

- [docs/architecture.md](docs/architecture.md) — five-layer data flow, module boundaries, seven invariants
- [docs/compatibility.md](docs/compatibility.md) — host version range, index schema, upgrade and release checklist
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md) — authentication matrix and threat model
- [docs/decisions/2026-11-25-observer-facts.md](docs/decisions/2026-11-25-observer-facts.md) — decision record for the core semantics
- [CONTRIBUTING.md](CONTRIBUTING.md) — the three rules to read before a PR

<a id="license"></a>

## License

MIT — see [LICENSE](LICENSE).

## Star History

<a href="https://star-history.com/#facadefish/dsh-skill-review&Date">
  <img src="https://api.star-history.com/svg?repos=facadefish/dsh-skill-review&type=Date" alt="dsh-skill-review star history" width="600">
</a>
