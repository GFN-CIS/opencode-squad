---
name: squad-redteam
description: Use when the user wants a cross-model red-team or second-opinion review of an artifact or a question, or wants to see or change the default red-team panel. Triggers — "redteam", "red team this", "cross-review", "second opinion from other models", "show the redteam models", "change the redteam models", "перепроверь другими моделями", "устрой редтим", "кросс-ревью", "поменяй модели редтима".
license: MIT
---

# squad-redteam — cross-model review

One brief goes to several grunts on different models; you compare what they find.
Grunts, not drills: a drill has no MCP access and cannot clone a repo.

## 1. What was asked

The default panel is `redteam` in the `squad_dump` document: a list of model ids.

- **Show it** → `squad_dump`, answer, stop. If none is saved, say so, and that the
  first red-team picks a panel and saves it.
- **Change it** → `squad_dump`, then `squad_patch` with that whole document and only
  `redteam` edited (`[]` clears it). If the user named no models, ask which, offering
  the grunts registered here. Report, then stop unless a review was asked for too.
- **Review something** → the rest of this skill. No `grunt-*` agents at all: send the
  user to `squad-draft`.

<CRITICAL>
Once a review is asked for, and until the grunts are dispatched:
- If the conversation does not make the target unambiguous (a diff, file, claim or
  URL in view), ask what to red-team before resolving the panel. Never substitute
  "the current task".
- Do not look at the artifact: that is the panel's job. Use only `squad_dump`,
  `squad_metrics`, `squad_patch` (for `redteam`) and the question tool. One
  exception: listing its file names for an owner rule (section 2).
</CRITICAL>

## 2. The panel

Take the first that applies:

1. Models the user named for this run.
2. The user asked to choose → a multi-select question over the grunts registered
   here, the saved ones marked in their labels.
3. The saved panel. No question.
4. Nothing saved → pick one and save it, below. No question.

1 and 2 are never saved.

**Who can run.** For every red-team call `squad_dump`, and `squad_metrics` for the
candidates, even with earlier results in your history. Skip a grunt, saying why, if:

- its model is not under `grunts registered here` in the dump;
- an owner rule, in the agent's description (global) or its `squad_metrics` entry (this
  project's too), excludes this task or this artifact. Judge by the request; if that
  does not settle it, list the artifact's file names only, no contents. Still unclear:
  skip. What a model is good or weak at is no reason to skip.

If owner rules could not be read (`model_data.json ignored`, `Owner rules UNKNOWN`),
ask before sending secrets, production config or anything else the owner may restrict.

**Nothing saved.** Rank by SuperIndex (SI), ties by TerminalBench4, APEX-Agents and
FrontierSWE. Take the strongest grunt of each provider, or the two strongest if there
is only one provider. If only one grunt is enabled, save nothing. Apply twice:

- **to save**: over every grunt in the roster that is not disabled, skipped ones
  included. The default is global; a skip may not be.
- **to run**: over the grunts that can run.

If metrics are unavailable, run one grunt that can run per provider, or two if there is
only one provider; say so, and save nothing.
A refused patch does not cancel the review: dispatch, and report the refusal.

**The panel is closed.** Add or substitute nobody, before or during the run: not for a
skipped member, not for a failed one, not when a `[RATE LIMIT GUARD]` or `[QUOTA]`
note says to pick another model. If only one runs or answers, say that this is not a
cross-model check. If none does, say why and ask which models to use.

State the panel in one line, then dispatch without waiting for an answer.

## 3. Dispatch

One `subagent` call per grunt, **all in one message**, by the agent id the dump lists,
without `model` (it would replace the grunt's own), with the identical brief:

- what to fetch and look at (URLs, MR links, rule docs), verbatim; quote the
  target in full if it exists only in this chat;
- verbatim: **investigation only — do NOT edit, write, or modify any file, do NOT open
  a commit/MR/PR, do NOT run destructive or mutating commands.** Grunts can edit;
  only the brief stops them;
- the concrete checks that make sense for this artifact;
- the output format:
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

## 4. Cross-analyze

Wait until every grunt has answered or failed; answers arrive one by one. Then group
findings about one problem, note who raised each, and give a verdict. Agreement is
not proof: check each finding you confirm against the artifact.

- **confirmed** — the evidence holds, and two or more raised it independently or you
  verified a single claim.
- **disputed** — one grunt claims it and you cannot verify it, or grunts contradict
  each other.
- **rejected** — your check or better evidence refutes it, or it is too vague to check.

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
[safe to proceed / needs fixes / needs a human call]

## Panel
[who ran; who was skipped or failed, and why; a newly saved default, changeable on request]
```

This pass fixes nothing; changes go through `squad-delegate`.
