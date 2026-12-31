<p align="center">
  <img src="icon.svg" alt="dsh-skill-review icon" width="96" height="96">
</p>

<h1 align="center">dsh-skill-review</h1>

<p align="center">
  <b>See which skills have usage evidence, which need repair, and which repeatedly consume catalog space without being called.</b><br>
  <sub>A local skill-usage efficiency plugin and standalone CLI for DeepSeek Harness (DSH). Deterministic dispositions, explicit ratios, and drill-down evidence; no black-box scores or automatic file changes.</sub>
</p>

<p align="center"><a href="./README.md">简体中文</a> · <b>English</b></p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="release" src="https://img.shields.io/github/v/release/facadefish/dsh-skill-review?color=success">
  <img alt="ci" src="https://github.com/facadefish/dsh-skill-review/actions/workflows/ci.yml/badge.svg">
  <img alt="node" src="https://img.shields.io/badge/node-%3E%3D24.9-339933?logo=node.js&logoColor=white">
  <img alt="dsh" src="https://img.shields.io/badge/DSH-0.2.2%20%7C%200.2.3%20%7C%200.3%20%7C%200.4-4a6cf7">
</p>

## What it answers

DSH injects skill names and descriptions into a catalog, then the model loads skills on demand. Call counts alone cannot distinguish “never had an opportunity” from “repeatedly exposed but never used.” This plugin combines the current registry with session logs and produces five stable dispositions:

| Disposition | Rule | How to use it |
| --- | --- | --- |
| **Repair `repair`** | Explicit failures exist | Inspect paths, permissions, frontmatter, and invocation policy |
| **Review `review`** | Exposed in at least **5 sessions**, with zero model and user calls | Use catalog character cost to consider disabling, narrowing, or clarifying the skill |
| **Observe `observe`** | Fewer than 5 exposed sessions, or only incomplete calls | Collect more evidence before drawing a conclusion |
| **Unexposed `unexposed`** | No catalog exposure and no calls | Check why it is absent from catalogs; absence does not prove it is unnecessary |
| **Used `keep`** | Completed calls exist with no failures | Evidence of actual use, not a permanent keep decision |

Failures take precedence. The threshold has one core definition and is returned by the API. The client translates stable codes and never recalculates dispositions.

## Action queues and evidence

- **Action overview**: all five counts, review-candidate catalog characters, and four queues for review, repair, used, and unexposed skills.
- **Skill list**: sort by action priority, exposure, loads, failures, or catalog characters; filter by disposition or name.
- **Skill detail**: the reason, exposure and trigger ratios, catalog cost, description revision diff, failure reasons, and usage instances.
- **Sessions and instances**: drill down to the original catalog, invocation, and result evidence when a decision needs verification.
- **Compare**: compare trigger and failure facts across date or version windows.

### What catalog characters mean

`catalogChars` accumulates `name.length + description.length` for a skill in every catalog event, including repeated injection of the same catalog. It excludes catalog framing, is not a token count, and is not a guaranteed saving. It prioritizes zero-call skills that repeatedly occupy catalog entries.

`registered=true` means the skill appears in any current workspace registry snapshot. Registry-only skills appear as `unexposed` instead of disappearing merely because they are absent from logs.

## Install

**Requirements**: Node ≥ 24.9 and DSH `0.2.2`, `0.2.3`, `0.3.x`, or `0.4.x`. Everything runs locally; no API key is needed.

### DSH Web / Desktop

Open **Plugins → Add Plugin** (or `dshmarket`), search for `dsh-skill-review`, then install and enable it.

### DSH CLI

```bash
# Prebuilt GitHub Release package
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.2.0/dsh-skill-review-1.2.0.tgz

# Local source (run npm run build first)
dsh plugin --profile web add link:<absolute repository path>
```

An upgrade rebuilds the disposable index. Original session logs are unchanged.

## Standalone CLI

```bash
npm install -g ./dsh-skill-review-1.2.0.tgz

dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale en
```

`scan` reports all five dispositions and review-candidate catalog characters. Reports and the UI share the same rules. Without a host registry, the CLI classifies log evidence only. `untriggered` remains as a compatible diagnostic-prompt kind, but its input is the `review` disposition.

## How it works

```text
~/.dsh/sessions/*.jsonl.zstd (read-only) + current skill registry (all cwd snapshots)
        │
        ▼
RFC 8878 multi-frame decode → catalog / invocation / result facts → node:sqlite derived index
        │
        ▼
skillAggregates() + classifySkill() (single metrics and disposition layer)
        │
        ├── HTTP + SSE /api/dsh-skill-review/*
        ├── DSH workbench / right sidebar / settings card
        ├── Cordis service / optional read-only agent tool
        └── Standalone CLI and redacted reports
```

Main interfaces:

- Hash routes: `#/overview`, `#/skills`, `#/skill/<name>`, `#/sessions`, `#/session/<id>`, `#/instance/<id>/<instance>`, `#/compare`
- Data: `GET /overview` (`summary / queues / rules`), `/skills`, `/skill`, `/sessions`, `/session`, `/instance`, `/compare`, `/prompt`, `/report`, `/export`, `/status`
- Controls: `POST /refresh`, `POST /config`, `POST /dev/rebuild`

`INDEX_SCHEMA_VERSION = 7`. The index is disposable and rebuilds when its schema changes.

## Privacy

- Session logs are strictly read-only. The index and sidecar capture write only under `<dshHome>/skill-review/`.
- Host admission, Origin and cross-site checks, and optional Bearer authentication run before routing.
- Reports and default exports redact local paths and session UUIDs. Raw export requires explicit `/export?raw=1`.
- The runtime makes no model calls or outbound requests and never edits skill or project files automatically.

See [docs/privacy-and-auth.md](docs/privacy-and-auth.md).

## Limitations

- Dispositions are deterministic decision support. They cannot predict future tasks or prove the quality of a skill's content.
- Only local logs and available current registry snapshots are covered; there is no multi-machine aggregation.
- DSH `0.2.2`, `0.2.3`, `0.3.x`, and `0.4.x` are supported. macOS is not in CI.
- Multiple host instances must not write to the same data directory.
- Description diffs and invocation evidence do not establish causation between a rewrite and later behavior.

## Development

```bash
npm install
npm run typecheck
npm run build
npm run test:ci
npm run benchmark
```

Documentation:

- [docs/architecture.md](docs/architecture.md) — data flow, disposition contract, and module boundaries
- [docs/decisions/2026-12-30-skill-disposition.md](docs/decisions/2026-12-30-skill-disposition.md) — current product decision and thresholds
- [docs/compatibility.md](docs/compatibility.md) — host compatibility and index upgrades
- [docs/privacy-and-auth.md](docs/privacy-and-auth.md) — authentication and privacy
- [CONTRIBUTING.md](CONTRIBUTING.md) — verification and PR requirements

## License

MIT — see [LICENSE](LICENSE).
