# dsh-skill-review

[中文](README.md) | English

MIT · Node ≥ 24.9 · DSH 0.2.2 & 0.2.3 · GitHub Release / dshmarket

Local-first **skill observability & deterministic workflow suite** for DeepSeek Harness (DSH): turn "which skills are actually used, failing, duplicated, or bloated?" into **auditable, drill-down local facts** — Overview → Skill → Session → Usage Instance → Before/After Compare.

The core stays 100% factual (zero black-box scoring, zero LLM calls, read-only session logs, zero outbound network), paired with deterministic workflows (catalog revision diff, one-click diagnostic prompts, redacted reports, `dsh-skills-manager` deep links, Cordis service, and standalone CLI).

## Highlights

- **RFC 8878 Structural Zstd Decoder + Parallel Workers**: parses frame and block headers structurally (immune to embedded `28 b5 2f fd` magic bytes inside payloads, recovers torn final frames) with single-context streaming decompression. Indexes 835 real sessions (~340 MB compressed) in ~4.4s; incremental refreshes complete in <200ms.
- **Zero-dependency Node 24 `node:sqlite` Index**: WAL mode, `PRAGMA application_id` / `user_version` disposable derived schema, FTS5 full-text search, no 400-session cap, instant restart boot.
- **Three Native DSH Host Surfaces** (`@deepseek-ai/dsh-client-ui-primitives` + verified `--dsw-*` tokens):
  - **Full Precision Telemetry Workbench** (`main` + `sidebar.panellist`): 7 drill-down views, SVG weekly bar & turn/skill swimlane charts, virtualized 5,000+ row tables, `⌘K` Quick Jump, bilingual zh/en localization.
  - **Live Right-Sidebar Companion** (`sidebar.right.pane.tab` + SSE `/stream`): real-time skill exposures, loads, failures, duplicates, and estimated tokens for the active conversation.
  - **Native Plugin Settings Card** (`plugins.bundle.config`): toggle sidecar capture, auto-refresh, sidebar tab, and optional read-only Agent Tool live without restarting DSH.
- **Ecosystem Data Foundation & Standalone CLI**:
  - Typed Cordis Service (`ctx.provide('skillReview', ...)`) + harness-agnostic `./core` and `./schema` subpath exports.
  - Optional read-only Agent Tool `skill_review_facts` (off by default).
  - Standalone CLI `dsh-skill-review` (`scan`, `audit`, `compare`, `prompt`) with CI exit gate (`--fail-on-failures`).

## Installation

### In DSH Web / Desktop

Open **Plugins → Add Plugin** (or `dshmarket`), search `dsh-skill-review`, install and enable.

### Via `dsh` CLI

```bash
# Install the prebuilt GitHub Release tarball:
dsh plugin --profile web add https://github.com/facadefish/dsh-skill-review/releases/download/v1.0.1/dsh-skill-review-1.0.1.tgz
```

### Standalone CLI

Install the CLI from the release tarball:

```bash
npm install -g ./dsh-skill-review-1.0.1.tgz
dsh-skill-review scan --json
dsh-skill-review audit --format md --out report.md
dsh-skill-review audit --format html --locale en --out report.html
dsh-skill-review audit --format json --fail-on-failures
dsh-skill-review compare --split-at 2026-11-20 --json
dsh-skill-review prompt --kind untriggered --locale en
```

## Privacy & Security Boundary

- **DSH host admission**: every HTTP route calls `connection.requestRejection(req)` first. A host `403` is unconditional; browser requests without a DSH host session get `401`; local CLI calls and an explicit Bearer token remain usable on DSH 0.2.2.
- **Cross-site guard**: a mismatched `Origin` or `Sec-Fetch-Site: cross-site` is rejected with `403` before routing.
- **Optional Bearer token**: `http.requireToken` enables a lazily generated 256-bit token (`0600` file under `<dshHome>/skill-review/token`). The bundled UI stores a pasted token only in the current tab's `sessionStorage` and sends it as `Authorization: Bearer` for REST, SSE and report downloads.
- See [docs/privacy-and-auth.md](docs/privacy-and-auth.md) for the full threat model.

## Development & Verification

```bash
npm install
npm run typecheck
npm run build
npm run test:ci      # typecheck + build + 146 tests + pack:check
npm run benchmark    # read-only benchmark on local ~/.dsh/sessions
```

## License

MIT — see [LICENSE](LICENSE).
