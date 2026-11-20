# dsh-skill-review

[中文](README.md) | English

MIT · Node ≥ 24.9 · DSH 0.2.2 (0.2.1 line in `legacy/`) · private, not published

Turn "are DSH skills actually being used?" into **drill-down local facts**: overview → skill → session → usage instance. Every number is derived from your own session logs; the plugin captures events on the side and never rewrites them or phones home.

> If you have ever wondered why a catalog of twenty skills keeps collapsing to the same two — this plugin answers exposure vs. real loads, failures, duplicates, and per-instance evidence.

## Features

- **Side capture, zero intrusion** — subscribes to `session/event` and appends raw events to its own data directory.
- **Incremental index** — parses events into session facts, keeps a revision, refreshes only changed logs.
- **Four drill-down levels** — overview, skill, session, usage instance; each level answers one question.
- **Read-only API** — `/api/dsh-skill-review/*`; no write, delete, or execute entry points.
- **Local first** — loopback only; cross-site browser requests get `403`; optional Bearer-token mode.
- **Verifiable baseline** — a synthetic multi-frame zstd corpus pins seven totals and fifteen per-session fields.

## Install / Update

This repository is **plugin source**, not a standalone service; the package is `private` and not published to npm.

### In the DSH web or desktop app

1. Open **Settings → Plugins**.
2. Choose "Add from local directory" and point it at this repository root (use `link:` during development).
3. Let DSH load the bundle; a "Skill Review" entry appears when it succeeds.

### Install by dsh version (recommended)

The repository ships two version lines (0.2.2 and 0.2.1); the installer detects the local dsh version and picks the matching plugin build:

```bash
node install/run.mjs --profile web --dry-run   # preview the plan
node install/run.mjs --profile web             # detect → select → remove old, then add
```

The matrix lives in `install/targets.json`; see `docs/version-distribution.md`.

### With the `dsh` CLI

```bash
dsh plugin --profile web add link:<absolute repo path>
# or from an npm pack snapshot:
dsh plugin --profile web add file:<repo>/.tmp/dsh-skill-review-0.2.0.tgz
```

This is equivalent to `pnpm add <spec>` inside `~/.dsh/profiles/web` plus registering the bundle name. Hot reload applies immediately when available; otherwise restart DSH.

## Usage

| Entry | Question it answers | How to open |
| --- | --- | --- |
| Overview | How many sessions, skills, loads, failures? | sidebar entry or `#/overview` |
| Skills | Which skills were exposed, which were actually loaded? | `#/skills` |
| Skill detail | Trigger rate, failure rate, duplicate loads for one skill | click a skill name |
| Sessions | Did the catalog change in this session, how many loads? | `#/sessions` |
| Session detail | Timeline, compaction, changed files, blank stretches | click a session title |
| Instance | Who triggered this load, with what arguments, and did it fail? | click an instance |

Two rules that are easy to get wrong:

- **Exposure ≠ usage** — `catalog` only means the skill appeared in the injected list; `load` requires a real `skill` tool call.
- **Republish is judged by catalog hash** — a changed catalog (even one description line) counts once, not per message.

## ⚙️ Settings

| Key | Default | Meaning |
| --- | --- | --- |
| `dataDir` | `<dshHome>/skill-review` | capture and index directory |
| `sessionsRoot` | `<dshHome>/sessions` | session log root |
| `capture.enabled` | `true` | subscribe and append events |
| `ai.enabled` | `false` | allow model summaries |
| `index.autoRefresh` | `true` | refresh the index automatically |
| `index.maxSessions` | unlimited | cap sessions per index pass |
| `http.requireToken` | `false` | require `Authorization: Bearer <token>` |
| `http.token` | empty | explicit token (tests) |
| `http.tokenFile` | `<dshHome>/skill-review/token` | token file path |

`dshHome` comes from `DSH_HOME`, falling back to `~/.dsh`.

## Routes

```
#/overview
#/skills
#/sessions
#/skill/<name>
#/session/<session id>
#/instance/<session id>/<instance id>
```

Read-only API prefix: `/api/dsh-skill-review` (`status`, `overview`, `skills`, `skill`, `sessions`, `session`, `instance`, `export`); `POST /refresh` only triggers reindexing.

## Privacy and threat model

- Bind to loopback only; never expose this service to the internet or a reverse proxy.
- Cross-site browser requests are rejected: mismatched `Origin` → `403`, `Sec-Fetch-Site: cross-site` → `403`; requests without `Origin` (curl, scripts) pass.
- Optional token mode: every non-`OPTIONS` request must carry a Bearer token; if none is configured, the first request lazily generates a 64-hex token at `~/.dsh/skill-review/token` with mode `0600`.
- **This is not a sandbox.** Origin/token checks stop other websites in your browser and processes that do not know the token; they cannot stop a local process running as the same user, which can already read `~/.dsh`. Token mode raises the bar only.

See [docs/privacy-and-auth.md](docs/privacy-and-auth.md) for the full matrix.

## Notes

- Historical sessions cannot be backfilled; capture-only fields show "plugin was not installed at the time".
- Rates always carry numerator and denominator; a zero denominator renders "unavailable", never `0`.
- "Inferred" tiers are heuristics, shown with their basis — not facts.
- Upgrading from the previous insight-named version: on first start the plugin copies the old data directory to `<dshHome>/skill-review` once and keeps the old directory as a backup; if the copy fails it falls back to the old directory. See [docs/compatibility.md](docs/compatibility.md).

## Docs

- [docs/architecture.md](docs/architecture.md) — data flow, module boundaries, invariants.
- [docs/compatibility.md](docs/compatibility.md) — DSH/Node versions, platforms, data directory, rename migration.
- [docs/upgrade-dsh-0.2.1-to-0.2.2.md](docs/upgrade-dsh-0.2.1-to-0.2.2.md) — 0.2.1 → 0.2.2 breaking-change audit and fixes.
- [docs/version-distribution.md](docs/version-distribution.md) — two version lines and version-aware installation.
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md) — auth matrix and threat model.
- [docs/specs/](docs/specs/) — frozen design and implementation specs.
- [docs/explainer.html](docs/explainer.html) — one-page visual explainer.

## Development

```bash
npm test          # full suite, parallel by default
npm run test:ci   # full suite, concurrency 1 (same as CI)
node scan-skills.mjs  # read-only scan of local logs, prints seven totals
```

Every test file owns its own `.tmp/<name>/` root; `tests/e2e-corpus.test.mjs` runs the real indexer over four multi-frame zstd sessions; `tests/guard-*.test.mjs` keep frozen hashes frozen, the file whitelist tight, and `~/.dsh` untouched. `tests/verify-real.mjs` requires an explicit `--reference <snapshot>`.

## License

MIT — see [LICENSE](LICENSE).
