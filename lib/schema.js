/* dsh-skill-review v1.0.0 | MIT | https://github.com/facadefish/dsh-skill-review#readme */

// src/schema/telemetry.ts
var TELEMETRY_SPEC_VERSION = "1.0.0";
var INDEX_SCHEMA_VERSION = 6;
var TELEMETRY_JSON_SCHEMA = Object.freeze({
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://github.com/facadefish/dsh-skill-review/schema/telemetry-v1.json",
  title: "Open Skill Telemetry Manifest v1",
  type: "object",
  required: ["schemaVersion", "builtAt", "totals", "sessions", "skills"],
  properties: {
    specVersion: { type: "string" },
    schemaVersion: { type: "integer", minimum: 1 },
    builtAt: { type: "number" },
    captureSince: { type: ["number", "null"] },
    registryHash: { type: ["string", "null"] },
    totals: {
      type: "object",
      required: ["sessions", "skills", "loads", "userLoads", "failures", "completed", "chars", "injectedChars"]
    },
    sessions: { type: "array" },
    skills: { type: "array" }
  }
});
function validateManifest(value) {
  const errors = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["manifest must be an object"] };
  const m = value;
  if (typeof m.schemaVersion !== "number") errors.push("schemaVersion must be a number");
  if (typeof m.builtAt !== "number") errors.push("builtAt must be a number");
  if (!m.totals || typeof m.totals !== "object") {
    errors.push("totals must be an object");
  } else {
    const t = m.totals;
    for (const key of ["sessions", "skills", "loads", "userLoads", "failures", "completed", "chars", "injectedChars"]) {
      if (typeof t[key] !== "number" || !Number.isFinite(t[key])) {
        errors.push(`totals.${key} must be a finite number`);
      }
    }
  }
  if (!Array.isArray(m.sessions)) errors.push("sessions must be an array");
  if (!Array.isArray(m.skills)) errors.push("skills must be an array");
  return { ok: errors.length === 0, errors };
}
export {
  INDEX_SCHEMA_VERSION,
  TELEMETRY_JSON_SCHEMA,
  TELEMETRY_SPEC_VERSION,
  validateManifest
};
