// Text, variant reporting and validation for the squad_* tools.
// Input JSON Schemas read their wording from here.

import { squadRoleOf } from "./workers.js";

/** Tool descriptions, keyed by tool name. */
export const TOOL_DESCRIPTIONS = {
  squad_compact:
    "Compact a subagent session BEFORE reusing it for a new, unrelated task: replaces its " +
    "history with a summary, so the next dispatch re-reads a small context instead of the " +
    "whole transcript. Use when you are about to send a LONG task down a session whose " +
    "context is already large and mostly irrelevant to it — squad_session gives the size. " +
    "Not free: one full pass of the summarising model over the " +
    "history, and the session's provider cache goes cold afterwards, so it pays off only " +
    "when several turns follow. If the old history is worthless to the new task, a FRESH " +
    "session is cheaper than compacting. opencode's own auto-compaction fires only at the " +
    "context limit, which is far later than the moment this is for. The summarising " +
    "model is chosen by OpenCode 2's compaction settings — this tool cannot pick one.",
  squad_session:
    "Status of a subagent session you might reuse, computed now: whether its provider " +
    "cache is still warm and for how many seconds (or how long ago it went cold), how " +
    "big its context is, whether it still seems to be running, and why its last result " +
    "is empty or cut off if it is. Call it BEFORE passing a sessionID back to `subagent` " +
    "or to squad_compact, with every candidate session in one call; the sessionID is " +
    "in the `subagent` reply and in its <subagent> message. Without sessionIDs: the " +
    "current date and time and your own context size.",
  squad_dump:
    "Read the current squad roster: every squad agent, grouped as `grunts` and " +
    "`drills` and keyed by model id, with its per-agent settings, plus `redteam`, the default " +
    "red-team panel, when one is saved, and the grunts registered here with their agent ids. " +
    "ALWAYS call this " +
    "before squad_patch — the roster is a document you edit, not one you retype. " +
    "Returns JSON with a `revision`; pass the edited document back WITH it.",
  squad_metrics:
    "The owner's rules, billing, context windows, list prices and benchmark scores for the models you " +
    "name — pass the `model:` of every grunt/drill in your inventory. Call it ONCE " +
    "per chat, before your first routing decision; the result stays in your " +
    "history. Call it again only after your context was compacted or the squad " +
    "changed, and for every red-team (squad-redteam). Rules are read on every call, prices and " +
    "scores fetched live (cached up to 48h), so trust it over any number " +
    "you remember. `full: true` returns EVERY metric for up to 6 models, for a " +
    "close call the one-line summary does not settle.",
  squad_patch:
    "Write the squad roster: one agent per entry under `grunts` / `drills`, keyed by " +
    "model id. This is the COMPLETE intended squad, not a delta — an agent absent from " +
    "it is DELETED, so start from squad_dump and edit that, keeping its `revision`. Deleting an agent the user " +
    "did not ask you to delete is refused, not performed. Agent descriptions are not " +
    "yours to write: the plugin builds them from model_data.json (the owner's `info` " +
    "per model and the provider's plan) whenever it registers the agents. The change " +
    "applies to the next dispatch; no restart.",
};

/** Argument descriptions, keyed by argument (agent-entry fields under `agent.*`). */
export const ARG_DESCRIPTIONS = {
  "agent.variant":
    "Reasoning level. Must be one of THIS model's own `reasoning_options` values in " +
    "models.dev (glm-5.3: low|high|max; claude-opus-5: low|medium|high|xhigh|max) — " +
    "opencode silently ignores an unrecognized one, so a typo buys silence rather than " +
    "an error. Omit for models that publish no reasoning options. Setting it does not " +
    "suppress reasoning: it bounds a reasoner otherwise limited only by the output " +
    "cap. Per AGENT, so a drill may think harder than the grunt on the same model.",
  "agent.notes":
    "Extra instructions appended to this agent's prompt only — per-model quirks and " +
    "workarounds. Round-trips through squad_dump.",
  "agent.steps": "Max agentic iterations before opencode forces a text-only response.",
  "agent.disable":
    "Park this agent without deleting it: it stops being dispatchable but its settings " +
    "survive. Prefer this over deleting an agent you may want back.",
  "compact.sessionID": "The subagent session to compact (its sessionID).",
  "session.sessionIDs":
    "The subagent sessions to check — every session you are weighing for reuse, in " +
    "one call. Omit for the current time and your own context.",
  "metrics.models":
    "opencode model ids (provider/model) — normally the models of your grunt/drill " +
    "agents, deduplicated.",
  "metrics.full":
    "Return every metric the sources hold (up to 6 models, ~2K tokens each) " +
    "instead of one summary line per model.",
  "patch.grunts": "Executors, keyed by model id. `{}` is a valid entry: role defaults.",
  "patch.drills":
    "Reviewers, keyed by model id. A drill's verdict is what the orchestrator acts " +
    "on, so give one only to a model that can actually review — a weak reviewer " +
    "rubber-stamps the work or invents faults, and both are worse than no review " +
    "because they launder a bad change as an approved one. Cheap and small " +
    "models belong in `grunts` alone.",
  "patch.redteam":
    "The default red-team panel: model ids that have an entry in `grunts`. squad-redteam " +
    "runs it without asking the user. Omitted: the saved panel is kept. `[]` clears it.",
  "patch.revision":
    "The `revision` squad_dump printed with the roster you edited. Required: if the " +
    "roster changed since (another session or process patched it), the patch is " +
    "refused and nothing is written, instead of silently undoing that change.",
  "patch.allow_remove":
    "Permit deleting agents present in the current squad but absent from this " +
    "roster. Pass true ONLY when the user asked for that deletion — never to " +
    "get past the refusal.",
};

/**
 * A grunt or drill calling a roster-changing or history-rewriting tool. Those
 * are the orchestrator's calls: a drill is read-only by contract, and a grunt
 * rewriting the squad mid-task outlives the session that did it.
 *
 * @param {unknown} agent the calling agent's id
 */
export function isSubagentCaller(agent) {
  return squadRoleOf(agent) !== null;
}

/**
 * The "variants opencode accepts" tail of squad_dump's output.
 *
 * @param {Record<string, string[]> | null} variantMap null when it could not be read
 * @param {{grunts?: Record<string, unknown>, drills?: Record<string, unknown>}} roster
 * @returns {string}
 */
export function formatVariantLines(variantMap, roster) {
  const ids = new Set([...Object.keys(roster.grunts ?? {}), ...Object.keys(roster.drills ?? {})]);
  if (variantMap === null) {
    return (
      "\n\nAccepted variants: could not be read from opencode — treat as UNKNOWN and " +
      "leave variants alone rather than guessing."
    );
  }
  if (ids.size === 0) return "";
  const lines = [...ids].sort().map((id) => {
    const v = variantMap[id];
    if (v === undefined) return `  ${id}: unknown (model not in this install)`;
    return `  ${id}: ${v.length ? v.join(" | ") : "(none — leave variant unset)"}`;
  });
  return (
    "\n\nVariants opencode accepts (authoritative — do not guess, and do not derive\n" +
    `these from models.dev):\n${lines.join("\n")}`
  );
}

/**
 * Variant errors for squad_patch. A variant opencode does not recognize is
 * DROPPED by it without any error, so a typo would otherwise land as a silently
 * ineffective config. Only checked when the lookup worked: our inability to
 * check must not block a legitimate edit.
 *
 * @param {{grunts?: Record<string, {variant?: string}>, drills?: Record<string, {variant?: string}>}} roster
 * @param {Record<string, string[]> | null | undefined} variantMap
 * @returns {string[]}
 */
export function validateVariants(roster, variantMap) {
  if (!variantMap) return [];
  const errors = [];
  for (const [key, map] of Object.entries({ grunts: roster.grunts, drills: roster.drills })) {
    for (const [id, entry] of Object.entries(map ?? {})) {
      const want = entry?.variant;
      if (!want) continue;
      const accepted = variantMap[id];
      if (accepted === undefined) continue; // model not in this install
      if (!accepted.includes(want)) {
        errors.push(
          `${key}["${id}"].variant "${want}" is not accepted by opencode for this ` +
            `model — it would be ignored silently. Accepted: ` +
            `${accepted.length ? accepted.join(" | ") : "(none: leave it unset)"}`,
        );
      }
    }
  }
  return errors;
}
