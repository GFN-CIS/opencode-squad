---
name: squad-draft
description: Use when the user wants to draft, set up, refresh or retune the per-model squad — the grunt (executor) and drill (reviewer) agents the sarge orchestrator dispatches by model. Covers adding or removing a model, changing a model's reasoning level, and writing the descriptions sarge routes on. When invoked, DRIVE it — read the current roster, propose a delta, ask, apply. Triggers — "draft squad", "set up grunts/drills", "model squad", "add <model> to the squad", "набери сквад", "сделай агентов по моделям", "добавь модель в сквад", "поставь variant".
license: MIT
---

# squad-draft — the per-model squad (grunts + drills)

OpenCode's `subagent` tool dispatches by agent id (not model), so the only way to
let sarge choose a model — for execution OR review — is a named agent per model:
a `grunt-<provider>-<model>` (executor) and a `drill-<provider>-<model>`
(read-only reviewer with allowlisted git/gh/glab inspection and web access).

Requires OpenCode 2. The roster is saved to `squad.json` in the OpenCode config dir and the
plugin registers the agents itself; no agent file is written. A squad that an older
version wrote as agent files is imported once, at the first start.

The squad is edited through two tools, `squad_dump` and `squad_patch`. The
roster they speak is one map per role, keyed by model id:

```json
{ "revision": "3f9c0a1b2c4d5e6f",
  "grunts": { "zai-coding-plan/glm-5.3": { "variant": "high" },
              "openai/gpt-5.6-luna": {} },
  "drills": { "anthropic/claude-opus-5": { "variant": "max" } },
  "redteam": ["openai/gpt-5.6-luna", "zai-coding-plan/glm-5.3"] }
```

`revision` identifies the roster you were shown; keep it when you send the
document back.

An agent exists if it appears in a role map, and `{}` is a valid entry meaning
"this model, role defaults". Per-agent fields: `variant`, `notes`, `steps`,
`disable` — all optional, all described in the tool schema. There is no
`description` field: the plugin writes each agent's description itself (step 3).

`redteam` is the default red-team panel: model ids that have an entry in
`grunts`. `squad-redteam` runs it without asking. It is optional; a patch without
it keeps the saved panel, `[]` clears it.

**Be proactive.** The moment this skill is invoked, run the whole flow yourself.
Do NOT sit waiting for the user to hand you a model list; proposing it is your
job. (If they hand you an explicit list, honor it.)

## Flow

0. **Read the squad that already exists — before proposing anything.** Call
   `squad_dump`. If the squad is non-empty, the task is almost always a DELTA —
   "add glm-5.3", "make the GLM grunt think harder", "drop the qwen one". Keep
   every agent you were not asked about. Composing a fresh roster from memory is
   how a squad of seven became a squad of one; `squad_patch` will refuse it, but
   the refusal is a backstop, not the plan.

1. **Discover** the models actually available in this install:
   ```bash
   opencode models
   ```
   (Filter if useful, e.g. `opencode models anthropic`.) Skip the noise —
   free/preview/image/tts/embedding/`-lite` models — unless the user wants them.
   Then compare the candidates with `squad_metrics({models: [...]})`: SuperIndex
   score, agentic/coding benchmarks, list price or subscription, context. Add
   `full: true` for a close call between a few.

2. **Propose a roster.** From what's available, pick a curated, *tiered* set that
   gives sarge real choice without bloat — roughly one or two per tier, spread
   across providers:
   - **strong** — analysis, architecture, hard reasoning;
   - **balanced** — default implementation workhorse;
   - **cheap & fast** — mechanical, high-volume work;
   - **code-specialized** — if such a model is available.

   **A drill is not a free extra — decide it per model.** A grunt executes; a
   drill REVIEWS a grunt's work and its verdict is what sarge acts on. A weak
   model in that seat either rubber-stamps whatever it is shown or invents faults
   that aren't there, and both are worse than shipping with no review at all,
   because they launder a bad change as an approved one. So put a model in
   `drills` only if it can genuinely review — the strong and balanced tiers.
   Cheap, fast and small models go in `grunts` alone: they work, they do not
   judge. Say which models you are proposing grunt-only, and why.

3. **Do not write descriptions — they are generated.** The description is what
   sarge reads at the moment of choice, so it carries only what the USER owns:
   the model's `info` from `model_data.json` (a binding routing rule, e.g. "no
   secrets, no production") and the provider's plan. The plugin builds it
   whenever it registers the agents (at start and after every `squad_patch`),
   so an edited `info` or plan reaches the description after a restart without a
   re-draft, and `squad_metrics` on its next call. Benchmarks, prices,
   context and rankings stay out — sarge reads them live from `squad_metrics`;
   a frozen copy goes stale (a GLM grunt kept advertising "(60/75/84)" long
   after its source re-scored it at half that). `squad_patch` refuses a
   `description`. If `model_data.json` cannot be read, the dump and the patch
   report say so; tell the user, because descriptions then keep older rules or
   say the rules are unknown.

   **If the user states a routing rule**, write it into
   `~/.config/opencode/model_data.json` yourself — their words, one line, keep
   every other key — and say so in the delta. A rule about the PROVIDER (trust,
   data handling: "don't send secrets to Z.ai") goes to
   `providers["<provider>"]` as `{"plan": "<plan>", "info": "<rule>"}`; a rule
   about one model ("keep Luna off long terminal runs") goes to
   `models["<provider/model>"].info`. Phrase it as exactly the constraint
   ("No secrets, credentials, .env or production config; otherwise fine") —
   sarge treats it as binding, so an over-broad rule ("prefer for
   non-production") quietly takes the model out of rotation. Do not invent rules from benchmarks: a model without `info` is routed
   on metrics and plan alone, which is correct.

4. **Pick a reasoning `variant` for each agent whose model publishes one.**
   Without a variant, opencode sends NO reasoning parameter — and for an
   openai-compatible provider that means the model's reasoning is bounded by
   nothing but the output cap. Measured on `zai-coding-plan/glm-5.3`: 70% of the
   token budget went to reasoning (against ~20% for Claude), with a tail to ~19k
   reasoning tokens in one turn, and two grunts were truncated mid-thought having
   emitted 2 and 9 tokens of actual answer.

   **A variant is a hint about depth, not a token budget — it does not prevent
   truncation.** Three turns were cut at the cap WITH `variant: high` set (one
   glm-5.3, two claude-sonnet-5, one of them 32000 reasoning tokens and 0
   output). No model is immune, Anthropic included. What the variant changes is
   the frequency: with it, glm-5.3 ran 83 turns in a day without a single
   truncation, against five in the two days before. Set it as mitigation and say
   so; the fix for truncation is the output cap, not the variant.

   The variant is per AGENT, so a drill may legitimately think harder than the
   grunt on the same model: reviewing is the harder call. Prefer `high` for
   grunts, `high` or `max` for drills; `low` only when the user asks for cheap
   and fast — and note that a lower level is the one thing that reduces
   truncation directly, at the cost of the reasoning you wanted.

   **Do not work out which levels are valid — `squad_dump` already told you.**
   Its output ends with the list opencode itself accepts per model, which is
   authoritative. Do NOT derive them from models.dev `reasoning_options`: those
   come in three types that opencode turns into different names, and reading
   only the `effort` values under-reports. `claude-haiku-4-5` publishes just
   `[{type: "budget_tokens", min: 1024}]`, so an effort reading says "no
   variants" while opencode in fact accepts `high` and `max`.

   A model listed with `(none — leave variant unset)` genuinely has no usable
   knob; leave it alone. `squad_patch` rejects a variant opencode would not
   accept, rather than writing one it would silently drop — so if you get that
   error, read the accepted list in it, do not retry with another guess.

4a. **Consider a `notes` line where a model's prompting genuinely differs.** One
   bundled `prompts/grunt.md` serves every grunt, so the shared role prompt is
   written for no model in particular. `notes` are appended to that one agent's
   prompt, which is the only place a per-model quirk can live permanently
   instead of being re-derived in every task brief (sarge does the per-brief
   half — writing each brief in its delegate's register — in `squad-delegate`
   §2a). The test is narrow: a note earns its place only if it is true of THIS
   model and false of the others — a quirk you have actually watched it exhibit,
   not prompting advice in general and not policy that belongs to the role. Most
   agents need none. Propose one only where you can name the reason.

4b. **Know how each provider is paid for.** Read `providers` in
   `~/.config/opencode/model_data.json`. For every provider in the squad that has
   no entry there, ask the user once — in the same message as the delta below —
   which plan it is on, in their own words ("Max 5x", "GLM Coding Pro", "ChatGPT
   Plus") or "api" for metered billing. Write the answers into that file's
   `providers` object yourself (one string per opencode provider id; keep every
   other key). No limits or prices: you and sarge know what the common plans
   include, and `squad_metrics` shows the plan next to each model.

4c. **Propose the red-team panel.** If the roster has no `redteam`, propose one by
   the "Nothing saved" rule of `squad-redteam` (load it), or none when only one grunt
   is enabled. If it has one, leave it alone, unless your delta removes one of its
   grunts (the patch is refused while `redteam` names it) or adds a clearly
   stronger model: then put the change in the delta.

5. **Ask, as a delta.** In one message (use the question tool if available), show
   what will CHANGE against the dumped roster, not just the end state:
   ```
   + grunt zai-coding-plan/glm-5.3   variant high
   ~ info  zai-coding-plan/glm-5.3   "no secrets, no production" (model_data.json)
   ~ drill anthropic/claude-opus-5   variant max (was none)
   ~ redteam anthropic/claude-opus-5, zai-coding-plan/glm-5.3 (was none)
   - nothing
   = 6 agents unchanged
   ```
   Anything you propose to DELETE must be named explicitly and justified — never
   let a deletion ride along inside a rewrite. Wait for the answer and fold in
   their edits. Do not apply before they confirm.

6. **Apply with `squad_patch`**, passing the COMPLETE intended squad — the
   document you got from `squad_dump` with your edits folded in, its
   `revision` included.

   - **A stale revision is refused.** If another session or OpenCode process
     patched the squad since your dump, nothing is written. Call `squad_dump`
     again, fold the same edits into what it prints now, and patch with its
     revision; never copy the old revision onto a new dump.
   - Two model ids that map to one agent id (`p/m-1` and `p/m.1`) are refused:
     keep one of them.

   - **Deletions are refused by default.** Any agent present now and absent from
     your roster is a deletion, including dropping a drill from a model that
     keeps its grunt. The patch writes nothing at all and names what it would
     have deleted. Hitting that means your roster is wrong, not that the tool is
     in your way: re-dump and edit that one. Pass `allow_remove: true` ONLY when
     the user asked for it.
   - Prefer `disable: true` over deleting an agent the user may want back — it
     stops being dispatchable but keeps its settings.
   - There is one squad for every project; `directory` is no longer accepted.
   - Hand-authored agents are never dumped or changed. One that already holds a
     squad id wins: that entry is not registered, and `squad_patch` refuses to
     add or change it.

7. **Report** the applied diff (`+added / -removed / ~changed / =unchanged`),
   echo the variants that were written — opencode ignores an unrecognized one
   without erroring, so this is the only place a typo shows up — and tell the
   user the change applies to the next dispatch, with no restart. Role prompt
   bodies refresh on every request without re-apply.

## Notes

- Naming: `provider/model` → `grunt-<provider>-<model>` /
  `drill-<provider>-<model>`, non-alphanumerics collapsed to `-` (e.g.
  `openai/gpt-5.5` → `grunt-openai-gpt-5-5`). One agent per model per role, so
  changing a level does not rename anything and sarge keeps dispatching by the
  same agent id.
- grunts get `edit`/`shell` and explicitly deny `subagent`; drills deny everything by default, allowing local
  reads/searches, skills, `webfetch`/`websearch` and only allowlisted read-only
  git/gh/glab commands and text filters. MCP, Code Mode, edits and subagents
  stay denied. That contract is NOT roster-settable — a writable reviewer is
  a safety problem, not a preference.
- `notes` are appended to that one agent's prompt, fenced by markers so they
  round-trip through `squad_dump`. Use them for per-model quirks, not for policy
  that belongs in the shared role prompt.
- To change behavior for ALL agents of a role, edit the bundled
  `prompts/grunt.md` / `prompts/drill.md`. **No re-apply is needed**: the plugin
  injects the current prompt on every request (the session `context` hook, see
  `src/prompt-inject.js`), so an edit is live for the next model call — even
  mid-session. `model`, `variant`, `steps`, `disable` and adding or removing a
  model change through `squad_patch`; the `description` follows
  `model_data.json` at the next start.
