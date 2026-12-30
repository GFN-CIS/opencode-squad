import { expect, test } from "vitest";
import {
  buildRoster,
  diffRoster,
  NOTES_CLOSE,
  NOTES_OPEN,
  panelProblems,
  parseAgentFile,
} from "../src/roster.js";
import { validateRoster } from "../src/roster-schema.js";

const FILE = [
  "---",
  "# generated-by: opencode-squad squad-draft",
  "description: cheap long-context coder",
  "mode: subagent",
  "model: zai-coding-plan/glm-5.3",
  "variant: high",
  "steps: 40",
  "hidden: true",
  "---",
  "",
  "ROLE PROMPT with model: not-a-key",
  "",
  NOTES_OPEN,
  "always write files with the write tool",
  NOTES_CLOSE,
].join("\n");

// description is plugin-owned (derived from model_data.json), so it is never
// read back into the roster.
test("parseAgentFile reads the frontmatter and the fenced notes, ignoring the body", () => {
  expect(parseAgentFile(FILE)).toEqual({
    modelId: "zai-coding-plan/glm-5.3",
    entry: {
      variant: "high",
      steps: 40,
      notes: "always write files with the write tool",
    },
  });
});

test("parseAgentFile returns an empty entry for a file with no frontmatter", () => {
  expect(parseAgentFile("just a body\nmodel: x/y")).toEqual({ modelId: undefined, entry: {} });
});

test("parseAgentFile reads a quoted model and variant without the quotes, LF or CRLF", () => {
  for (const eol of ["\n", "\r\n"]) {
    const text = ["---", 'model: "p/m#high"', "steps: 7", "disabled: true", "---", "body"].join(
      eol,
    );
    expect(parseAgentFile(text)).toEqual({
      modelId: "p/m",
      entry: { variant: "high", steps: 7, disable: true },
    });
  }
});

test("parseAgentFile reads a pre-0.4.1 header (unquoted description, not YAML) line by line", () => {
  const legacy = [
    "---",
    "# generated-by: opencode-squad squad-draft",
    "description: Per-model grunt. Owner rule: no secrets.",
    "mode: subagent",
    "model: p/m#high",
    "steps: 9",
    "---",
    "body",
  ].join("\n");
  expect(parseAgentFile(legacy)).toEqual({ modelId: "p/m", entry: { variant: "high", steps: 9 } });
});

test("parseAgentFile ignores a leading BOM", () => {
  expect(parseAgentFile("\uFEFF---\nmodel: p/m\n---\n").modelId).toBe("p/m");
});

test("buildRoster groups by role, keyed and sorted by model id", () => {
  const { roster, conflicts } = buildRoster([
    { role: "grunt", modelId: "z/last", entry: {} },
    { role: "drill", modelId: "a/first", entry: { variant: "max" } },
    { role: "grunt", modelId: "a/first", entry: { variant: "high" } },
  ]);
  expect(conflicts).toEqual([]);
  expect(roster).toEqual({
    grunts: { "a/first": { variant: "high" }, "z/last": {} },
    drills: { "a/first": { variant: "max" } },
  });
});

// The whole point of the tree: one model, two agents, two different levels.
// The previous flat shape could not express this at all.
test("a model can carry a different variant per role", () => {
  const { roster } = buildRoster([
    { role: "grunt", modelId: "a/b", entry: { variant: "high" } },
    { role: "drill", modelId: "a/b", entry: { variant: "max" } },
  ]);
  expect(roster.grunts["a/b"].variant).toBe("high");
  expect(roster.drills["a/b"].variant).toBe("max");
});

test("diffRoster works per AGENT, so removed is exactly the files that would go", () => {
  const current = {
    grunts: { "a/keep": {}, "a/retune": { variant: "low" }, "a/drop": {} },
    drills: { "a/keep": {} },
  };
  const next = {
    grunts: { "a/keep": {}, "a/retune": { variant: "high" }, "a/new": {} },
    drills: {},
  };
  expect(diffRoster(current, next)).toEqual({
    added: ["grunt a/new"],
    removed: ["drill a/keep", "grunt a/drop"],
    changed: ['grunt a/retune: variant "low" -> "high"'],
    unchanged: ["grunt a/keep"],
  });
});

test("diffRoster reports every changed field, not just the first", () => {
  const d = diffRoster(
    { grunts: { "a/b": { variant: "low" } } },
    { grunts: { "a/b": { variant: "high", notes: "now useful", steps: 20 } } },
  );
  expect(d.changed[0]).toContain('variant "low" -> "high"');
  expect(d.changed[0]).toContain('notes null -> "now useful"');
  expect(d.changed[0]).toContain("steps null -> 20");
});

// "add one model" arriving as a roster containing only that model must read as
// a mass deletion, so the guard stops it rather than obeying it.
test("diffRoster surfaces a carelessly rebuilt roster as a mass deletion", () => {
  const d = diffRoster(
    { grunts: { "a/one": {}, "a/two": {} }, drills: { "a/one": {} } },
    { grunts: { "a/three": {} } },
  );
  expect(d.added).toEqual(["grunt a/three"]);
  expect(d.removed).toEqual(["drill a/one", "grunt a/one", "grunt a/two"]);
});

test("validateRoster accepts a well-formed document, including empty entries", () => {
  expect(
    validateRoster({
      grunts: { "a/b": {}, "c/d": { variant: "high", notes: "y", steps: 5 } },
      drills: { "a/b": { disable: true } },
    }),
  ).toEqual([]);
  expect(validateRoster({ grunts: {} })).toEqual([]);
});

test("permissions remain a safety property, not a roster override", () => {
  expect(validateRoster({ drills: { "a/b": { permissions: [], permission: {} } } })).toEqual([
    'drills["a/b"] has unknown key "permissions"',
    'drills["a/b"] has unknown key "permission"',
  ]);
});

test.each(["a/b#high", "a#bad/b", "a/b#"])("rejects model id %s", (modelId) => {
  expect(validateRoster({ drills: { [modelId]: {} } })).toEqual([
    expect.stringContaining("is not a provider/model id"),
  ]);
});

test("validateRoster reports every problem at once", () => {
  const errors = validateRoster({
    models: [],
    grunts: { nope: {}, "a/b": { effort: "high", variant: "", steps: 0, disable: "yes" } },
  });
  expect(errors).toEqual(
    expect.arrayContaining([
      expect.stringContaining('unknown top-level key "models"'),
      expect.stringContaining('"nope" is not a provider/model id'),
      expect.stringContaining('unknown key "effort"'),
      expect.stringContaining("variant must be a non-empty string"),
      expect.stringContaining("steps must be a positive integer"),
      expect.stringContaining("disable must be a boolean"),
    ]),
  );
});

test("validateRoster rejects non-objects, and an entry that is not an object", () => {
  expect(validateRoster([])).toEqual(["roster must be a JSON object"]);
  expect(validateRoster({ grunts: [] })).toContain("grunts must be an object keyed by model id");
  expect(validateRoster({ grunts: { "a/b": "high" } })).toContain(
    'grunts["a/b"] must be an object (use {} for no overrides)',
  );
});

test("validateRoster refuses a description and points at model_data info", () => {
  const errors = validateRoster({ grunts: { "a/b": { description: "strongest coder" } } });
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain('models["a/b"].info');
});

test("validateRoster names a wrapper key it does not know", () => {
  expect(validateRoster({ roster: { grunts: {} } })).toEqual([
    'unknown top-level key "roster" (expected grunts, drills, redteam)',
  ]);
});

test("validateRoster checks the shape of the red-team panel, not its membership", () => {
  expect(validateRoster({ grunts: {}, redteam: ["a/b"] })).toEqual([]);
  expect(validateRoster({ redteam: "a/b" })).toEqual(["redteam must be an array of model ids"]);
  expect(validateRoster({ redteam: ["a/b", "nope", 1] })).toEqual([
    "redteam[1] is not a provider/model id",
    "redteam[2] is not a provider/model id",
  ]);
});

test("panelProblems names members without a grunt and disabled ones", () => {
  const grunts = { "a/on": {}, "a/off": { disable: true } };
  expect(panelProblems({ grunts, redteam: ["a/on", "a/off", "a/gone"] })).toEqual({
    missing: ["a/gone"],
    disabled: ["a/off"],
  });
  expect(panelProblems({ grunts })).toEqual({ missing: [], disabled: [] });
});
