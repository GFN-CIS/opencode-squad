---
name: squad-redteam
description: Use when the user wants a cross-model red-team / second-opinion review — dispatch the SAME artifact or question to several grunts in parallel (different providers/models) and have sarge cross-analyze their independent findings into one consolidated report. Mirrors @alexmkx/opencode-multi-delegate's parallel-dispatch-and-consolidate pattern, but reuses the already-drafted `grunt-*` squad instead of a separate delegate config. Uses grunts, not drills — the panel needs live MCP access to pull artifacts, and drills have no MCP tools. Runs the default panel saved in the squad config without asking the user which models to use; also use it to show or change that default panel. Triggers — "redteam", "red team this", "cross-review", "second opinion from other models", "перепроверь другими моделями", "устрой редтим", "кросс-ревью", "change the redteam models", "поменяй модели редтима".
license: MIT
---

# squad-redteam — parallel cross-model review, consolidated by sarge

One model can rubber-stamp or hallucinate. This skill dispatches the same
artifact/question to **several grunts on different models/providers at once**
and has you (sarge) cross-analyze their independent findings — agreement
across models is much stronger evidence than one model's say-so. Same idea as
`@alexmkx/opencode-multi-delegate`, adapted to reuse the squad's own `grunt-*`
agents (already scaffolded by `squad-draft`) instead of a standalone
delegate-model config — no new agents, no new config file: the default panel is
the `redteam` list in the squad roster.

**Grunts, not drills.** `drill-*` can inspect with allowlisted git/gh/glab
commands and web tools, but has no MCP access and cannot clone a repo. A panel
that needs to pull artifacts through MCP (such as GitLab MR diffs) or prepare
a local checkout still needs grunts. This skill's panel is
`grunt-*`, used purely as parallel **analysts** for this pass — see the
`<CRITICAL>` block below for the guardrail that keeps them from "fixing"
anything they find.

**You stay the analyst-in-chief.** You dispatch and cross-check; you do not
investigate the artifact yourself in this pass (that's what the panel is
for), and you do not silently trust a majority — 3 models agreeing on a
hallucination is still a hallucination if none of them show real evidence.

<CRITICAL>
The moment this skill is loaded, you are in redteam mode until dispatch. Until
step 3's `subagent` calls are sent:
- You MUST NOT use `read`, `grep`, `glob`, `shell`, `webfetch`, `mcpproxy_*`, or
  any other investigation tool to look at the artifact yourself. That is the
  panel's job, not yours — self-investigating here defeats the entire point of
  a cross-model check and is exactly the failure mode this skill exists to
  prevent.
- You MUST NOT invent or assume what's being reviewed. If it isn't already
  unambiguous from the conversation (a diff/file/claim/URL explicitly in
  view), **ask the user what to red-team before doing anything else.** Do not
  fall back to "whatever seems to be the current task" — a wrong guess here
  means every panel member reviews the wrong thing.
- The only tools you may use before dispatch are the ones step 1 names
  (`squad_dump`, `squad_metrics`, `squad_patch` for the panel alone) and the
  question tool.

And every dispatched grunt gets told, verbatim, in its task brief (step 3):
**investigation only — do NOT edit, write, or modify any file, do NOT open a
commit/MR/PR, do NOT run destructive or mutating commands.** A grunt's default
instinct is to fix what it finds; this pass is read-only by contract, not by
permission (grunts *can* edit — you must tell them not to).
</CRITICAL>

## 0. Prerequisite

This needs an existing `grunt-*` squad. Check for one yourself (see step 1's
discovery) rather than trusting a live inventory that may not have reached you
this turn. If there are no `grunt-*` agents, tell the user to run `squad-draft`
first.

## 1. Resolve the panel — do not ask which models to use

Call `squad_dump`. `grunts` is keyed by model id (`provider/model`); the agent id
is `grunt-<provider>-<model>`. `redteam`, when present, is the default panel: the
model ids whose grunts run.

Take the first case that applies:

1. **The user named models for this run** ("red-team with opus and glm") → run
   those. The saved panel stays as it is.
2. **The user asked to choose** → show all enabled grunts as a multi-select
   question (`multiple: true`) with the saved panel pre-checked. The answer is
   for this run only.
3. **A panel is saved** → run it. No question and no `squad_metrics` call.
4. **No panel is saved** → compute one: the strongest enabled grunt of each
   provider, or the two strongest when there is only one provider. Rank with
   `squad_metrics` (use the result already in your history, or call it once): the
   SuperIndex score (SI) first, the agentic benchmarks (TerminalBench4,
   APEX-Agents, FrontierSWE) to break ties. Save it as the default (below), then
   go on to dispatch; do not ask for approval. If metrics are unavailable, take
   any one grunt per provider, say so, and do not save that panel.

Then check the members, whichever case they came from:

- **Missing or disabled grunt** → skip it and name it.
- **Owner rule.** Nobody reviews the panel before it runs, so this check is
  yours. An `Owner rule: …` in a grunt's description that excludes this artifact
  (secrets, production config, …) takes that grunt out of this run. Name it and
  the rule. If you cannot tell whether the rule covers the artifact, leave the
  grunt out.
- **Fewer than two left** → in cases 3 and 4, fill up to two from the ranking in
  case 4, for this run only, under the same checks. A panel the user picked
  (cases 1 and 2) is not padded. With a single grunt, run it and say that this is
  not a cross-model check.

Before dispatching, state the panel in one line, so the user can object.

**Saving or changing the default panel.** Pass the whole document from
`squad_dump` to `squad_patch`, its `revision` included, with only `redteam`
edited. Every id in it needs an entry in `grunts`. Do this when case 4 computed a
panel or when the user asks to change the default; a one-off choice is never
saved. `"redteam": []` clears it, and the next run computes a new one. If the
patch is refused while a red-team is waiting, dispatch anyway and report the
refusal.

If the user only asked to show or change the default panel, stop here: there is
nothing to dispatch.

## 2. Pin down what's being red-teamed

Confirm the exact artifact or question in one line before dispatching — an MR
URL, a design/plan, a specific claim, a set of external rule docs to check
against. **If it's ambiguous, you MUST ask — never guess or substitute your
own idea of "the current task."** Do not paraphrase or trim it before sending;
every panel member gets the identical brief so their findings are actually
comparable.

## 3. Dispatch (parallel, identical brief)

For each selected grunt, invoke it via the `subagent` tool — **all calls in one
message**, never sequential. Every grunt gets the SAME:
- task brief (what to fetch and look at — URLs, MR links, rule docs, verbatim),
- the investigation-only guardrail from the `<CRITICAL>` block above,
- definition of done, reframed for red-teaming, e.g. "surface every
  correctness/security/design/rule violation you can find, with concrete
  evidence" — break it into the concrete checks that make sense for what's
  being reviewed,
- the **required output format** (grunt has no fixed report contract like
  drill's JSON — you must specify it explicitly):
  ```
  Return your results as a structured list of findings:

  ### Findings
  1. **[Short finding title]**
     - Description: [what exactly, where, why it matters]
     - Severity: critical | important | minor | info
     - Evidence: [concrete — file, line, quoted rule, quoted diff]
     - Recommendation: [what to do about it]
  2. ...

  ### Summary
  [1-2 sentences — overall verdict]
  ```

## 4. Cross-analyze (this is the point of the exercise)

Collect every grunt's findings. For each distinct issue across all reports:

1. **Group** — match findings describing the same underlying problem even if
   worded differently or at different severities.
2. **Attribute** — which grunts (and their models) raised it.
3. **Verdict**:
   - **confirmed** — 2+ independent grunts raise it (or one raises it with
     concrete, checkable evidence you've verified yourself) and the evidence
     holds up.
   - **disputed** — only one grunt claims it and you can't verify either way,
     or grunts explicitly contradict each other.
   - **rejected** — evidence doesn't hold under your own check, another grunt
     explicitly refutes it with better evidence, or it reads like a
     hallucination (vague, generic, unfalsifiable, or not actually present in
     the artifact).

Read evidence critically the same way `squad-delegate` §4 says to for a single
drill — a cheap-model grunt can rubber-stamp or invent "evidence" it never
checked; concrete file/line/value/quoted-rule citations count, generic
boilerplate doesn't. Spot-check at least the "confirmed" findings against the
actual artifact yourself before reporting them as such.

## 5. Report

```
## Red-team Report — panel: <grunt-a, grunt-b, grunt-c>

### Finding #1: [Title]
**Severity:** critical | important | minor | info
**Description:** [what, where, why it matters]
**Claimed by:** [which grunts/models]
**Verdict:** confirmed / disputed / rejected
[why]
**Recommendation:** [if any]

---

## Consensus
[what the panel agrees on]

## Disagreements
[where models diverged, and your read on why]

## Overall verdict
[your synthesized call — safe to proceed / needs fixes / needs a human call]
```

State plainly which grunts you ran, which members you skipped and why, and, if you
saved a new default panel, that it is saved and can be changed on request. This replaces
neither your own judgment nor, for actual changes, the normal grunt/drill PDCA
cycle in `squad-delegate` — this skill is a review/second-opinion tool, not an
execution path.
