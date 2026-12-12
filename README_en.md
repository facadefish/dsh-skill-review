# dsh-skill-review

[中文](README.md) | English

MIT · Node ≥ 24.9 · DSH 0.2.2 & 0.2.3 · npm / GitHub Release / dshmarket

Local-first **skill observability & deterministic workflow suite** for DeepSeek Harness (DSH): turn "which skills are actually used, failing, duplicated, or bloated?" into **auditable, drill-down local facts** — Overview → Skill → Session → Usage Instance → Before/After Compare.

The core stays 100% factual (zero black-box scoring, zero LLM calls, read-only session logs, zero outbound network), paired with deterministic workflows (catalog revision diff, one-click diagnostic prompts, redacted reports, `dsh-skills-manager` deep links, Cordis service, and standalone CLI).

## Highlights

- **RFC 8878 Structural Zstd Decoder + Parallel Workers**: parses frame and block headers structurally (immune to embedded `28 b5 2f fd` magic bytes inside payloads, recovers torn final frames) with single-context streaming decompression. Indexes 835 real sessions (~340 MB compressed) in ~4.4s; incremental refreshes complete in <200ms.
- **Zero-dependency Node 24 `node:sqlite` Index**: WAL mode, `PRAGMA application_id` / `user_version` disposable derived schema, FTS5 full-text search, no 400-session cap, instant restart boot.
- **Four Native DSH Host Surfaces** (`@deepseek-ai/dsh-client-ui-primitives` + `--dsw-*` tokens):
  - **Full Precision Telemetry Workbench** (`main` + `sidebar.panellist`): 7 drill-down views, SVG weekly bar & turn/skill swimlane charts, virtualized 5,000+ row tables, `⌘K` Quick Jump, bilingual zh/en localization.
  - **Live Right-Sidebar Companion** (`sidebar.right.pane.tab` + SSE `/stream`): real-time skill exposures, loads, failures, duplicates, and estimated tokens for the active conversation.
  - **Session Panel Summary Card** (`conversation.session.panel.section`).
  - **Native Plugin Settings Card** (`plugins.bundle.config`): toggle sidecar capture, auto-refresh, sidebar surfaces, and optional read-only Agent Tool live without restarting DSH.
- **Ecosystem Data Foundation & Standalone CLI**:
  - Typed Cordis Service (`ctx.provide('skillReview', ...)`) + harness-agnostic `./core` and `./schema` subpath exports.
  - Optional read-only Agent Tool `skill_review_facts` (off by default).
  - Standalone CLI `dsh-skill-review` (`scan`, `audit`, `compare`, `prompt`) with CI exit gate (`--fail-on-failures`).

## Installation

### In DSH Web / Desktop

Open **Plugins → Add Plugin** (or `dshmarket`), search `dsh-skill-review`, install and enable.

### Via `dsh` CLI

```bash
dsh plugin --profile web add dsh-skill-review
# Or install the prebuilt GitHub Release tarball:
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/latest/download/dsh-skill-review-1.0.0.tgz
```

### Standalone CLI

```bash
npx dsh-skill-review scan --json
npx dsh-skill-review audit --format md --out report.md
npx dsh-skill-review audit --format html --locale en --out report.html
npx dsh-skill-review audit --format json --fail-on-failures
npx dsh-skill-review compare --split-at 2026-11-20 --json
npx dsh-skill-review prompt --kind untriggered --locale en
```

## Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm run test:ci      # typecheck + build + 136 tests + pack:check
npm run benchmark    # read-only benchmark on local ~/.dsh/sessions
```

## License

MIT — see [LICENSE](LICENSE).
