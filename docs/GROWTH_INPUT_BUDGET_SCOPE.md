# Growth model inputs that fit the model: input budget and claim merging — scope

**Status:** Parts A and B implemented, 2026-12-04; Part C remains scoped only.
Part A uses manual context configuration, a 10% margin, a live input-allowance
display, and advisory backend-overflow hints (§10.1, §10.6, §10.7). Automated
coverage is in `test/growth_input_budget.test.js`,
`test/growth_input_budget_settings.test.js`, `test/growth_response_shape.test.js`,
and `test/auto_consolidation.test.js`. Live-backend estimate/usage QA remains
pending. Part B includes the evidence view and Phase 3 batching/window
fitting; automated batching coverage is in `test/growth_batch_budget.test.js`.
Live-backend Part B QA remains pending.
**Date:** 2026-12-04
**Source:** host testing with a local model that has a 32k context window:
Generate Profile sent about 80k tokens. Reviewing that led to a second gap:
the consolidated tier is never merged, so the same claim can pile up once per
consolidation pass.
**Related:**
[GROWTH_AUTO_CONSOLIDATION_SCOPE.md](./GROWTH_AUTO_CONSOLIDATION_SCOPE.md)
(§7 excludes bounding the consolidated tier),
[GROWTH_PROFILE_TIME_ORDER_SCOPE.md](./GROWTH_PROFILE_TIME_ORDER_SCOPE.md)
(§6 defers consolidation look-back and any write-back; §10 measured the
prompt sizes this doc quotes),
[GROWTH_EVIDENCE_ARCHIVE_SCOPE.md](./GROWTH_EVIDENCE_ARCHIVE_SCOPE.md)
(assumes a claim's source list never changes; Part C changes that).
**Area:** the Knowledge API seam (`knowledge/lorebook.js` `ktFetchFromApi`),
Knowledge settings, the evidence view (`knowledge/growth_timeline.js`), the
Growth call sites (`knowledge/growth.js`, `knowledge/growth_dossier.js`), the
evidence store (`knowledge/evidence.js`), and the Growth window
(`knowledge/render.js`).
**Purpose:** agree on the behavior contract before anyone writes code. Two of
the three parts reopen decisions earlier scopes deferred (§2), so they need
sign-off first.

## Summary

Two problems, three parts:

- **Part A — input guard.** No Knowledge model call checks its input size.
  Before any call, compare the estimated prompt plus the output reserve with
  the model's context size, and refuse with a clear message if it doesn't
  fit. This is cheap, protects every Knowledge call, and is worth shipping
  alone.
- **Part B — inputs built to fit.** Generate, Psychoanalyze and the
  Personality/Voice draft send the whole evidence store, and manual
  Consolidate sends the whole raw pool. Give the shared evidence view a
  budget that degrades in a fixed order and says what it left out. Split
  Consolidate and capture windows into batches that fit.
- **Part C — merge duplicate claims.** Add a manual pass that groups
  consolidated claims stating the same behavior and merges each group into
  one claim whose sources are the union. Each merge can be undone, and
  chronology survives because the timeline view is rebuilt from sources.

Recommended order: A, then B, then C. Part B makes Part C more valuable: once
there is a budget, duplicate claims push distinct evidence out of it. Part B
also makes duplicates more likely, because batched consolidation cannot group
observations that land in different batches.

---

## 1. Problem

### 1.1 No Knowledge call checks its input size

`ktFetchFromApi` (`knowledge/lorebook.js:376`) resolves the connection and
sends the prompt. It never measures the prompt, and nothing upstream does
either. `core/budget.js` resolves a context limit (`resolveContextLimit`,
`core/budget.js:285`), but only for the main-chat injection budget. It also
reads the main chat's preset, while Knowledge calls can go through a
different connection (`resolveApiCall`, `core/api.js:682`).

What bounds each Growth call's input today:

| Call | Where | Input | Bound today |
| --- | --- | --- | --- |
| Capture, first time for an NPC | `knowledge/growth.js:273` | up to 80 messages, dossier context, world state, chronicle | message count only |
| Capture, continuous and manual delta | `knowledge/growth.js:1101` | up to 40 messages, same context | message count only |
| Backfill and Catch Up | `knowledge/growth.js:1391` | up to 80 de-summarized messages | message count; halves only on *output* length errors (`:1580`) |
| Consolidate, manual | `knowledge/growth.js:770` | every non-canon raw observation | none |
| Consolidate, automatic | same | up to 150 unseen raws (`auto_consolidation.js:78`) | item count |
| Generate Profile | `knowledge/growth.js:372` | every claim and every raw, with quotes and samples, plus canon | none |
| Psychoanalyze | `knowledge/growth.js:423` | the same evidence, plus the full dossier entry, world state and chronicle | none |
| Personality/Voice draft | `knowledge/growth_dossier.js:180` | the profile, the dossier, and every claim and raw as JSON | none |

The one budget in the evidence view, the sample budget, is a share of the
evidence text (`knowledge/growth_timeline.js:144`). It grows as the store
grows, by design (time-order scope §10).

What happens when the prompt doesn't fit depends on the backend. Some reject
it with an error that names the context length. Others cut it to fit, often
from the front, which drops the system prompt. The second case returns text
that looks like a profile but wasn't written under the profile rules.

`_isLengthError` (`core/api.js:422`, `:606`) flags an *output* that hit
`maxTokens`. An oversized *input* is not flagged, so Catch Up's adaptive
halving never reacts to it.

### 1.2 Measured sizes

From the time-order scope's sample-plan revision (§10, the current 25%
share), on one real chat:

| NPC | Store | Generate input | Personality/Voice draft input |
| --- | --- | --- | --- |
| Derek | 409 claims, 528 raw | 379k chars | 334k chars |
| Ezra | 431 claims, 26 raw | 271k chars | 236k chars |
| Ranger | 64 claims, 46 raw | 51k chars | — |

At 4 to 4.5 characters per token, Derek's Generate input is about 85–95k
tokens and Ezra's about 60–68k. That matches the 80k seen on the host. A 32k
model with the default `maxTokens` of 8,000 (`knowledge/settings.js:23`)
leaves about 23k tokens for evidence once the system prompt is counted.

Per-item cost, measured on synthetic evidence with realistic claim and quote
lengths, through `buildProfileEvidenceView` and `formatProfileEvidence`:

| Item | Characters | ≈ tokens |
| --- | --- | --- |
| Raw observation (claim, position, quote) | ~300 | ~70–80 |
| Consolidated claim, 6 sources (span line, quotes, samples) | ~475 | ~110–125 |

A consolidated claim costs about 1.6 times a raw observation. Consolidation
shrinks the prompt only to the extent that claims cite several raws. Uncited
raws ("stayers") stay raw permanently, are never shown to an automatic pass
again, and Generate sends every one of them each time. 300 stayers alone come
to roughly 22–24k tokens.

### 1.3 The consolidated tier is never merged

`consolidateEvidence` presents only raw observations
(`getRawForConsolidation`, `knowledge/evidence.js:919`). `applyConsolidation`
appends its claims to the tier with no comparison against existing claims
(`knowledge/evidence.js:1044`). A behavior seen across several capture
periods becomes one claim per consolidation pass that saw it, worded slightly
differently each time and citing different sources.

Effects:

- **Tokens.** Each duplicate costs a full claim's worth (§1.2).
- **Weighting.** Generate sees a behavior repeated across six claims as more
  established than one claim backed by thirty source messages. Weight then
  tracks how often consolidation happened to run (cadence, threshold, how
  often the user clicked), not how much evidence there is.
- **Big NPCs get worse over time.** Derek and Ezra each carry over 400
  claims (§1.2). The archive scope measured median source counts of 7 and 10
  per claim for them, against 53 for Ranger. Many small claims suggest a lot
  of re-statement, but this has not been measured. §6.8 gives a read-only
  snippet to measure it before building Part C.

### 1.4 How the two problems interact

- Merging (Part C) lowers the pressure on the budget but doesn't remove it:
  a fully deduplicated store for a long-running main character can still
  exceed 23k tokens.
- A budget (Part B) makes duplicates more costly: every duplicate kept is a
  distinct item dropped.
- Batched consolidation (Part B, §5.4) cannot group observations that land
  in different batches, so it produces more duplicates. Automatic
  consolidation already batches at 150 and already has this property.

---

## 2. Earlier decisions this scope reopens

| Earlier decision | Where | What this scope proposes |
| --- | --- | --- |
| "No bound on the consolidated/archived tiers." | auto-consolidation scope §7 | Part C reduces the consolidated tier by merging. The archived tier stays unbounded here; the archive scope owns it. |
| Consolidation look-back deferred, because every pass would resend part of the consolidated tier and "the model also has to be kept from re-emitting old claims as new ones" | time-order scope §6, review §3 ask 1 | **Still deferred.** Part C is a separate pass whose output is groups of existing ids, not new claims. Validation ties every merge to claims that exist, so nothing can be re-emitted. The normal consolidation prompt stays raw-only, so its input doesn't grow with the tier. |
| No "write-back to existing evidence, including a 'rebuild consolidation' action" | time-order scope §6 | Part C is a write-back: it replaces claims with merged claims. It is manual, and each merge can be undone (§6.4). **Needs sign-off.** |
| A claim's source list is fixed when the claim is created | archive scope §4 | A merged claim's sources are the union of its originals' sources. The archive scope's keep-in-full rule must then run per merge too (§6.7). |
| The context budget covers MWT injections only | `core/budget.js` header | Unchanged. Part A adds a separate check for Knowledge's own calls. It reuses `estimateTokens` and, optionally, the limit-probe pattern. |

---

## 3. Scope at a glance

| Part | What | User-visible change |
| --- | --- | --- |
| A | Input guard on every Knowledge call | New setting, Knowledge model context size. A call that won't fit is refused before it is sent, with the estimate and the limit in the message. |
| B | Budgeted evidence view; batched Consolidate; capture windows that fit | Generate, Psychoanalyze and the draft fit the model and state what they omitted. Manual Consolidate on a large pool runs as several calls. |
| C | Merge duplicate claims | New Growth-window action, Merge similar claims, and Unmerge on merged claims. |

With the new setting at 0 (unknown), Parts A and B change nothing. That keeps
the upgrade behavior identical for anyone who doesn't set it.

---

## 4. Part A — input guard

### 4.1 Where

At `ktFetchFromApi` (`knowledge/lorebook.js:376`), the one seam all 15
Knowledge model calls go through: the 6 Growth calls in `growth.js`, the
draft, the scans, Enrich, field refresh, relationships, and the two cleanup
reviews. Only Growth calls get budgeted inputs (Part B). Every call gets the
guard.

Putting the guard in `core/api.js` would cover the other modules too. That is
a reasonable later step, but it needs a context-size setting per module or a
shared one, so this scope leaves it out (§8).

### 4.2 The limit

New Knowledge setting `contextLimit`, in tokens, default `0` (unknown). It is
shown next to Max Tokens in Knowledge connection settings, with help text
along the lines of "the context window of the model Knowledge calls use; 0 =
don't check".

Possible automatic source, as an open item (§10.1): in connection-profile mode,
read the profile's preset context size. MWT doesn't do this today, and fork
support varies, so it would be best-effort. The main chat's limit
(`resolveContextLimit`) is **not** used as a default. Knowledge often runs on
a different, smaller model, and guessing high is exactly the failure this
guard exists for.

### 4.3 The check

Before resolving the transport:

```
needed = estimateTokens(systemPrompt) + estimateTokens(userContent)
       + maxTokens + margin
```

- `estimateTokens` (`core/context.js:323`) uses SillyTavern's tokenizer when
  one is available, otherwise characters ÷ 4.5. The tokenizer is the main
  chat model's, not necessarily the Knowledge model's.
- `margin`: a share of the limit for preset and instruct wrappers (connection
  profiles send with `includePreset` and `includeInstruct`,
  `core/api.js:573`) and tokenizer mismatch. Starting value 10%, an open item.
- `needed > contextLimit` → throw before any network call. The error carries
  `_isInputBudgetError = true`, the estimate and the limit. The message
  reads, for example: "This request is about 81,000 tokens; the Knowledge
  model's context is 32,768. Nothing was sent." Where Part B applies, it
  adds what to do (consolidate, or merge similar claims).
- `contextLimit === 0` → no check. The estimate is still recorded (§4.5).

The estimate on a 300k-character prompt is one tokenizer call per send. Part
B's fitting loop must not call the tokenizer once per item (§5.2).

### 4.4 Callers that must react

- **Catch Up** (`knowledge/growth.js:1580`, `:1647`): treat
  `_isInputBudgetError` like `_isLengthError` and halve the batch. Part B
  makes this rare, since windows are fitted up front, but the halving is the
  safety net.
- **Auto-capture and auto-consolidation:** a guard refusal is a failure. It
  goes through the existing failure toast and the auto-consolidation backoff,
  so it can't retry on every capture.
- **Growth window actions:** show the message as-is. It is already in the
  user's terms.

### 4.5 Diagnostics

Add the input estimate, and whether the guard ran, to the api-call record.
When the backend returns usage (`result.usage`, already captured), host QA
can compare the estimate against the real `prompt_tokens` and tune the
margin.

Optional: when a backend error looks like a context overflow (status 400 and
the message mentions context or length) and `contextLimit` is 0, add a hint
to set the Knowledge model's context size. Open item (§10.6).

---

## 5. Part B — inputs built to fit

### 5.1 The budget each call gets

```
available = contextLimit − maxTokens − margin
          − estimate(system prompt) − estimate(fixed parts)
```

The fixed parts per call:

| Call | Fixed parts | What gets fitted |
| --- | --- | --- |
| Generate | canon | evidence view |
| Psychoanalyze | dossier entry, world state, chronicle | evidence view; if the fixed parts alone don't fit, drop chronicle, then world state (both optional context) |
| Personality/Voice draft | profile, dossier, current sentences, limits | evidence projection |
| Consolidate | none | raw pool, as batches |
| Capture paths | dossier context, world state, chronicle | message window; same optional-context order as Psychoanalyze |

When `available` can't hold even the items that are never dropped (canon,
§5.2), the call is refused with Part A's error. Nothing is silently cut.

When `contextLimit` is 0, `available` is unbounded and every builder behaves
exactly as today.

### 5.2 The evidence view gets a budget

`buildProfileEvidenceView` (`knowledge/growth_timeline.js:109`) feeds
Generate, Psychoanalyze, and the draft projection (`growthDossierPromptEvidence`,
`knowledge/growth_dossier.js:51`). One budget there covers all three.

New view options: `maxTokens` and `measure` (text → tokens). `measure`
defaults to characters ÷ 4.5, so the module stays pure and headless-testable;
callers pass `estimateTokens`. Per-item cost is measured once per item form
and summed. The finished text is measured once at the end, and if the sum
under-counted, the loop drops one more step.

**Never dropped:** canon raw observations.

**Degradation order**, each step applied only while over budget:

1. **Samples.** Lower the sample budget to whatever is left over. Samples
   are already allocated by priority (`allocateSamples`), so this removes
   the least important ones first.
2. **Receipts.** Convert items to a lean form, lowest priority first: the
   heading and the `Seen:` line, without earliest, latest or source quotes.
3. **Items.** Drop lean items, lowest priority first.

**Priority**, highest first:

1. Consolidated claims that reach the late phase. The profile describes the
   character now (time-order scope §4.6), the same reasoning the sample
   allocator uses.
2. Other consolidated claims, by distinct source messages, then span.
3. Raw observations, by story position, newest first.
4. Position-unknown items, by id.

**Phase floor.** Dropping by priority alone would eventually remove all early
evidence, and the profile could no longer see what changed. Reserve a minimum
share of the evidence budget for early and middle items. Starting values are
15% each, an open item (§10.2). Unused reserve flows back to the general
ranking.

**Omissions are stated.** When anything was dropped or made lean, the view's
first line says so, for example: "Showing 212 of 958 items. Omitted as lower
priority: 301 early, 280 middle, 165 late. A behavior missing from this list
is not evidence that it stopped." The profile, Psychoanalyze and draft
prompts each get one rule: if items were omitted, don't read a missing
behavior as change. This follows `core/budget.js`'s rule that truncation is
never silent.

**Determinism.** Same store, same budget, same measure → same view. Tests pin
this.

**Draft validation is unaffected.** `validateGrowthDossierProposal` resolves
cited ids against `growthDossierEvidence(file)`: every claim and raw
observation, not the budgeted view. An omitted item can't make validation
fail; the model just can't cite it.

### 5.3 What the user sees

The Growth window's status after Generate, Psychoanalyze or the draft says
when the input was reduced: "Fitted to the Knowledge model's context: 212 of
958 evidence items used." A reduction is not an error, but the user needs to
know, so it is shown every time.

### 5.4 Consolidate in batches

- **Manual** (`runConsolidation` from the Growth window, `render.js:1938`):
  when the pool doesn't fit one call, present it as consecutive batches in
  lowest-id order, using the automatic path's selection. Run them one after
  another under the existing per-NPC in-flight guard, apply each as it
  returns, and stop at the first error. Report "3 of 4 batches applied";
  applied batches stay applied, as today when a pass partly succeeds. The
  button shows progress while the batches run.
- **Automatic:** the batch limit becomes `min(150, what fits)`.
- **Known cost:** observations in different batches can't be grouped into
  one claim, so batching adds duplicates (§1.4). Part C cleans them up.

### 5.5 Capture windows that fit

Fit the message count before the call (largest count that fits, by binary
search on the built text), and trim from the end each path already trims
from:

- **First capture** keeps the most recent messages
  (`getIndexedMessageWindow`, `knowledge/growth.js:166`), so it drops the
  oldest.
- **Delta and backfill** windows process the oldest pending messages and move
  the watermark forward (`buildDeltaWindow`, `knowledge/growth.js:954`), so
  they drop the newest. Those messages are captured next time.

**The cursor must come from the trimmed window, not the requested one.** A
cursor computed over messages that were never sent would skip them for good.
This is the correctness risk in Part B, and tests pin it for each path.

---

## 6. Part C — merge duplicate claims

### 6.1 What a merge is

A merge is a group of two or more existing consolidated claims of the same
category that state the same behavior. It becomes one claim:

| Field | Value |
| --- | --- |
| `id` | new, from the consolidated id sequence |
| `category` | the group's category |
| `claim` | the model's wording for the group |
| `sources` | union of the originals' sources, de-duplicated |
| `firstSeen` / `lastSeen` | min / max of the originals' |
| `confidence` | the model's; must reflect distinct source messages, the same rule as the consolidation prompt |
| `mergedFrom` | the original claim records, whole, for Unmerge (§6.4) |
| `mergedAt` | timestamp |

### 6.2 Why chronology survives

The timeline view doesn't trust stored `firstSeen` / `lastSeen`. It rebuilds
positions, spread, earliest and latest quotes and samples from the cited
sources (`timelineDomain`, `knowledge/growth_timeline.js:35`). A merged claim
citing the union shows the behavior's full span, for example "early 4.2 →
late 91.0 · 17 source messages: early ×5, middle ×4, late ×8". That is a
stronger signal than three separate claims with one span each.

The time-order rule still holds: **claims that show a behavior changing are
never merged.** "Guarded with strangers" (early) and "warm with strangers"
(late) are the arc; they stay separate. The merge prompt states this rule
first, and each candidate is shown with its span line so the model can see
when each claim applies.

### 6.3 The pass

- **Trigger:** a manual Growth-window action, Merge similar claims, next to
  Consolidate. It is disabled when no category has two or more claims.
  Nothing runs automatically in this scope (§8).
- **Input:** one call per category. Each claim line is its id, its claim
  text, and its span line from the view, with no quotes and no samples:
  about 40–50 tokens per claim. Ezra's 431 claims come to about 20k tokens in
  this form across all three categories, so on a 32k model each category
  fits in one call. When a category doesn't fit, it is
  split into batches by first position, and the pass reports that
  duplicates across batches may remain (§10.4).
- **Snapshot:** the presented ids are captured before the call, the same
  pattern as `consolidateEvidence`'s `sourceIds`. A claim deleted, edited or
  expanded during the call is skipped at apply time.
- **Output:**

  ```json
  { "merges": [ { "ids": ["con-012", "con-088", "con-301"],
                  "claim": "…", "confidence": "high" } ] }
  ```

- **Validation**, per group, dropping only the invalid group, the same way
  `applyConsolidation` drops an inadmissible claim:
  - two or more ids;
  - every id was presented in this batch and still exists;
  - all of the same category;
  - no id in two groups;
  - non-empty claim text;
  - no user-edited claim (§6.5).

  A reply without a `merges` array is a thrown error, not "nothing to
  merge", the same rule as `consolidated` (`knowledge/growth.js:809`).
- **Apply:** replace each valid group's originals with the merged claim, in
  one checked commit through `touch(file)`. Report "Merged 37 claims into
  14."
- **Preview before applying** is an open item (§10.3). A merge can be undone,
  which is the argument for no preview, the same argument the
  auto-consolidation scope made (§5.1 there).

### 6.4 Undo

- **Unmerge**, a new action on a merged claim, restores its `mergedFrom`
  claims exactly (ids, text, sources) and removes the merged claim. Merges
  nest: merging a claim that is already merged stores it whole, with its own
  `mergedFrom`, so Unmerge goes back one level at a time.
- **Expand** keeps its meaning: it restores the claim's sources to raw and
  removes the claim. On a merged claim that means the union of sources, and
  the `mergedFrom` history goes with it.
- **Delete** keeps its meaning: it removes the claim and its `mergedFrom`;
  the sources stay archived.

### 6.5 User-edited claims

`updateConsolidated` (`knowledge/evidence.js:1164`) changes a claim's text
without recording that the user did it, so today a merge could silently
reword a hand edit. Stamp `editedAt` on edit and leave edited claims out of
the merge input. Including them as fixed anchors that can absorb other
claims while keeping their text is an open item (§10.5).

### 6.6 Everything that walks `sources` must learn `mergedFrom`

`checkConsolidated` (`knowledge/schema.js:343`) keeps unknown fields, so
`mergedFrom` survives validation as-is. These places read or rewrite source
ids and must also cover the nested records:

| Place | Why |
| --- | --- |
| `knowledge/evidence.js:440` (NPC merge id rewrite) | merged-in ids become `tag::obs-NNN`; nested sources and claim ids must be rewritten the same way |
| `knowledge/evidence.js:871` (raw delete removes back-references) | a deleted raw must leave nested source lists too, or Unmerge restores a dangling reference |
| `knowledge/evidence.js:628` (`obsIdSequence`) | scan `mergedFrom` ids too, so a new claim can never reuse an id Unmerge would restore |
| `backup/restore.js:99` (merge by id) | a restored claim keeps its `mergedFrom` whole |
| `knowledge/schema.js:343` | a light shape check for `mergedFrom` (array of objects with id, claim and sources), so a damaged history is quarantined, not trusted |
| `diagnostics_panel/integrity.js:358` | counts stay top-level; optionally report merged claims |

**Downgrade:** an older MWT version keeps the merged claim and ignores
`mergedFrom`. Profiles and Expand work; Unmerge isn't available there. No
store version bump is needed, unless the archive scope's stub tier lands
first and needs one anyway.

### 6.7 The archive scope

The archive scope picks which archived sources to keep in full once per
claim, assuming source lists never change (archive scope §4). With merges:

- The keep-in-full rule must run again for the merged claim's union.
- Sources already stubbed can't be restored, so the rule must accept that
  some of a merged claim's ends are stubs.
- Its §9 lists "re-consolidate the claims themselves" as an alternative to
  stubbing. Part C is that alternative in reversible form, and its
  measurements (§6.8) should inform the archive decision.

Recommendation: land Part C before stubbing, or design the keep rule to
tolerate merges from the start.

### 6.8 Measure first

A read-only console snippet in the archive scope's style. It prints NPC
names, claim and raw counts, exact duplicates (same category, same text
after normalizing), and near-duplicate pairs (same category, word overlap of
50% or more, words over three letters). Near-duplicates are a rough signal,
not a merge list. If both counts are low on the large NPCs, Part C is not
worth building yet.

```js
(() => {
  const files = SillyTavern.getContext().chatMetadata.knowledge_growth_evidence || {};
  const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const words = s => new Set(norm(s).split(' ').filter(w => w.length > 3));
  const jaccard = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / ((a.size + b.size - n) || 1); };
  const rows = {};
  for (const [npc, f] of Object.entries(files)) {
    const cons = f.consolidated || [];
    if (cons.length < 2) continue;
    const exact = new Map();
    for (const c of cons) { const k = `${c.category}|${norm(c.claim)}`; exact.set(k, (exact.get(k) || 0) + 1); }
    const sets = cons.map(c => ({ cat: c.category, w: words(c.claim) }));
    let near = 0;
    for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++)
      if (sets[i].cat === sets[j].cat && jaccard(sets[i].w, sets[j].w) >= 0.5) near++;
    rows[npc] = { claims: cons.length, raw: (f.raw || []).length,
      exactDuplicates: [...exact.values()].reduce((s, n) => s + n - 1, 0), nearDuplicatePairs: near };
  }
  console.table(rows);
})();
```

**Optional zero-cost step:** if exact duplicates turn out to be common, fold
them at apply time. When a new claim from `applyConsolidation` has the same
category and the same normalized text as an existing claim, add its sources
to the existing claim instead of appending. This is also a write-back, with
the same §6.7 consequence. It catches only word-for-word repeats, and model
rewording usually defeats it, which is the same limit the raw-capture dedup
notes. Build it only if the snippet shows it would matter.

---

## 7. Invariants

- **The leaf rule holds.** Every input stays evidence-derived. The merge
  pass reads claims, which are distilled from evidence, and never the
  profile.
- **Canon is never consolidated, merged, made lean or dropped.**
- **Nothing is cut silently.** Every reduction is stated in the prompt (§5.2)
  and in the Growth window (§5.3); a call that can't fit is refused with
  numbers (§4.3).
- **With `contextLimit` at 0, behavior is unchanged.** Parts A and B are
  opt-in by setting. Part C is a manual action.
- **Accumulate, don't overwrite, with one sanctioned exception:** a merge
  replaces claims and records the originals, and Unmerge restores them
  exactly.
- **Cursors cover only what was sent** (§5.5).
- **Change is never merged** (§6.2).

## 8. Explicit exclusions

- Bounding `archivedRaw`. The archive scope owns it.
- Automatic merging. Revisit after host QA, possibly riding the
  auto-consolidation scan with its own gate.
- Consolidation look-back. Still deferred (§2).
- The guard for other modules' calls (`core/api.js`). It needs a per-module
  or shared context-size setting first.
- Budgeted inputs for non-Growth Knowledge calls (scans, Enrich, field
  refresh, relationships, cleanup reviews). They get the guard only. Their
  inputs are bounded by message windows and entry sizes, and they have not
  been measured.
- Capture rate and the observation counts themselves.
- The main-chat injection budget (`core/budget.js`).

## 9. Acceptance criteria

Automated:

- **Guard:** refuses before any transport call when the estimate plus the
  reserve exceeds the limit, and sets `_isInputBudgetError` with the
  estimate and limit. No check and no refusal at `contextLimit` 0. Catch Up
  halves on the flag. An automatic refusal counts toward the
  auto-consolidation backoff.
- **View budget:**
  - unbounded is byte-identical to today's view;
  - the degradation order is samples, then receipts, then items;
  - canon is never dropped, and canon over budget refuses;
  - late-reaching claims outrank others;
  - the phase floor keeps early and middle items when late items alone would
    fill the budget;
  - the omission line counts by phase;
  - output is deterministic;
  - the draft projection respects the same budget, and draft validation
    still resolves ids against the full set.
- **Batches:** manual Consolidate over a pool larger than one budget runs
  several calls in lowest-id order, applies each, and stops on error with
  earlier batches kept. The automatic batch limit is the smaller of 150 and
  what fits.
- **Capture windows:** for each path, the fitted window trims from the
  correct end, and the cursor covers exactly the sent messages. A fixture
  where the cursor from the requested window would skip messages fails on
  the old code.
- **Merge:** applies only valid groups; rejects cross-category, unknown,
  repeated, unpresented and edited ids; skips claims changed during the
  call; and a reply without `merges` throws.
  - The merged claim's sources are the union; the view's span and spread
    match the union.
  - Unmerge restores the originals exactly, including nested merges. Expand
    on a merged claim restores the union to raw.
  - NPC merge, raw delete, backup restore and id minting each handle
    `mergedFrom`.
  - A damaged `mergedFrom` is quarantined.

Host QA (release gate):

- A local model with a 32k context and `contextLimit` set, on a large store
  (Derek-sized):
  - Generate, Psychoanalyze and the draft each succeed;
  - each states its reduction;
  - the profile still describes late behavior and mentions changes the full
    store shows.
- With the setting at 0, the same model fails as today. The overflow hint
  appears, if §10.6 is accepted.
- Compare the api-call record's estimate with the backend's `prompt_tokens`
  on two backends, and tune the margin.
- Merge on Derek and Ezra:
  - record claims before and after;
  - spot-check 20 merges for wrongly merged changes;
  - Unmerge three, including one nested merge;
  - regenerate the profile and compare it with the pre-merge profile.

## 10. Open questions for review

1. **Automatic context size.** Read the connection profile's preset context
   size where available, or keep it manual only? If automatic, is the
   preset's value trustworthy for local backends whose real context is set
   in the backend itself?
    - **Keep context manual, and make the settings meaning explicit** Something like: "Total input plus output capacity configured for this backend. Includes the response reserve. 0 disables input budgeting". Show the calculated input allowance beside it (context minus output reserve minus margin)
2. **Phase floor values.** 15% each for early and middle, or a different
   shape, such as proportional to each phase's share of the store? 
    - 15% should mean a reservation, not a quota to fill at any cost: Reserve canon first. Apply early/middle floors to the remaining discretionary evidence budget. Return unused reservation to the general pool. Select whole items; do not split claims to hit exactly 15%. State what happens when to item fits a reservation
     - When chronology is unknown, do not invent phase membership. Use the deterministic fallback ordeering.
3. **Merge preview.** Apply directly (undo exists), or show the groups for
   approval first, as a Staging-style list?
    - Show merge groups for approval. A review group should show: Original claim texts. Proposed replacement text. Each originals chronology/span. Distinct source-message count for the union. A clear accept/reject control.
4. **Large categories.** Is batching by first position good enough, or
   should a cheap word-overlap pre-clustering pick the batches so likely
   duplicates share a call?
    - Word-overlap pre-clustering. Do not reuse the measurement snippets "words over three letters filter" unchanged. It drops words such as "not", which can distinguish opposite claims.
5. **Edited claims.** Exclude them from merging, or let them absorb others
   while keeping their text?
    - Exclude edited clains. These are user-edited and should not be touched.
6. **Overflow hint.** Pattern-match backend errors to suggest the setting
   when it is 0, or leave the error alone?
    - Pattern-match overflow errors, as an advisory hint. Not as a diagnosis or automatic configuration change.
7. **Margin.** 10% to start, or a fixed token count?
    - 10% to start, not a fixed token count

## 11. Phase plan

| Phase | Deliverable | Depends on |
| --- | --- | --- |
| 1 | Part A: `contextLimit` setting, the guard at `ktFetchFromApi`, `_isInputBudgetError`, Catch Up and auto-path handling, estimate in diagnostics | none |
| 2 | Part B, the view: budget options in `buildProfileEvidenceView`, degradation and priority, phase floor, omission line, prompt rules, Growth-window notice; wired into Generate, Psychoanalyze and the draft | 1 |
| 3 | Part B, batching: manual Consolidate batches, automatic batch fitting, fitted capture windows with cursor tests | 1 |
| 4 | Part C: the §6.8 measurement, then the merge pass, `mergedFrom`, Unmerge, `editedAt`, every §6.6 walker, Growth-window actions | measurement result; ideally 2 for budgeted merge input |
| 5 | Host QA (§9) | 1–4 |

Phases 2 and 3 are independent of each other. Phase 1 is useful alone and
is the smallest safe change.

### Phase 3 implementation notes (2026-12-04)

- Manual consolidation snapshots the pool, orders it by numeric observation ID,
  plans fitted consecutive batches, and holds the per-NPC guard throughout.
  Each successful reply is applied immediately; a later failure reports applied
  and total batches without rolling back earlier commits. Uncited stayers are
  presented only once per run. The Growth button reports batch progress.
- Automatic consolidation retains the 150-item ceiling and per-scan call cap;
  fitting can lower the number presented by each call.
- Capture uses binary search over complete prompt text: bootstrap retains the
  newest window, while delta/backfill retain the oldest pending window. Cursors
  are derived from fitted windows. Chronicle, then world state, can yield when
  even the minimum window cannot fit; mandatory context is never truncated.
- Backfill has only a timestamp cursor. With budgeting enabled, a same-timestamp
  group is indivisible (and can exceed the message-count cap); if that minimum
  group cannot fit, the request refuses without moving the cursor. This avoids
  skipping unsent originals with equal timestamps. At context limit 0 the
  existing selection remains unchanged.
- Batching cannot combine claims across calls; Part C remains separate work.

Orientation by file (line numbers as of 2026-12-04, v2.20.1):

- `knowledge/lorebook.js` — `ktFetchFromApi` (:376), the guard seam.
- `knowledge/settings.js` — defaults (:23 `maxTokens`); the new
  `contextLimit` and its control.
- `core/context.js` — `estimateTokens` (:323), fallback 4.5 chars per token
  (:314).
- `core/api.js` — `resolveApiCall` (:682); `_isLengthError` (:422, :606);
  connection-profile send with preset and instruct (:573).
- `core/budget.js` — `resolveContextLimit` (:285), the probe pattern for
  §10.1.
- `knowledge/growth_timeline.js` — defaults (:8), `buildProfileEvidenceView`
  (:109), sample budget (:144), `formatProfileEvidence` (:158),
  `formatConsolidationEvidence` (:195).
- `knowledge/growth.js` — first-capture window (:112, :166), `captureEvidence`
  (:273), `generateProfile` (:372), Psychoanalyze (:423),
  `consolidateEvidence` (:770), `runConsolidation` (:837), delta limits
  (:932, :937), `buildDeltaWindow` (:954), continuous capture call (:1101),
  backfill call (:1391), Catch Up halving (:1580, :1647).
- `knowledge/growth_dossier.js` — prompt projection (:51), `draftGrowthDossier`
  (:180).
- `knowledge/auto_consolidation.js` — batch limit (:78).
- `knowledge/evidence.js` — NPC merge rewrite (:440), `obsIdSequence` (:628),
  raw delete back-references (:871), `getRawForConsolidation` (:919),
  `applyConsolidation` (:966, append at :1044), `updateConsolidated`
  (:1164), `expandConsolidated` (:1201).
- `knowledge/schema.js` — `checkConsolidated` (:343).
- `knowledge/prompts.js` — `GROWTH_DOSSIER_PROMPT` (:430),
  `GROWTH_PROFILE_PROMPT` (:444), `GROWTH_PSYCHOANALYZE_PROMPT` (:486),
  `GROWTH_CONSOLIDATION_PROMPT` (:541); a new merge prompt goes beside it.
- `knowledge/render.js` — Consolidate button (:1557) and handler (:1938);
  the new Merge and Unmerge actions.
- `backup/restore.js` — tier merge by id (:99).
- Tests: `test/growth_timeline.test.js`, `test/evidence.test.js`,
  `test/auto_consolidation.test.js`, `test/growth_dossier.test.js`, plus a
  new `test/growth_input_budget.test.js` and `test/growth_merge.test.js`.


Host QA for Phase A:

Derek: refused before sending, as designed; fitting is Part B ({"module":"knowledge","mode":"local","ok":false,"errorClass":"_isInputBudgetError","requestDiagnostics":{"contextLimit":32768,"outputReserve":8000,"margin":3277,"inputAllowance":21491,"inputEstimate":81784,"needed":93061,"guardRan":true},"retries":0,"status":null,"durationMs":0,"usage":null})

Ranger: refused before sending. ({"module":"knowledge","mode":"local","ok":false,"errorClass":"_isInputBudgetError","requestDiagnostics":{"contextLimit":32768,"outputReserve":8000,"margin":3277,"inputAllowance":21491,"inputEstimate":22298,"needed":33575,"guardRan":true},"retries":0,"status":null,"durationMs":0,"usage":null})

Tavis: Sent. (contextLimit 32,768 · outputReserve 8,000 · margin 3,277 · inputAllowance 21,491 · inputEstimate 5,801 · needed 17,078 · guardRan true)

