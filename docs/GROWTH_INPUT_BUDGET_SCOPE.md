# Growth model inputs that fit the model: input budget and claim merging — scope

**Status:** Parts A and B implemented, 2026-12-04; Part C implemented, 2026-12-05,
with live-backend merge QA still pending (§9).
Part A uses manual context configuration, a 10% margin, a live input-allowance
display, and advisory backend-overflow hints (§10.1, §10.6, §10.7). Automated
coverage is in `test/growth_input_budget.test.js`,
`test/growth_input_budget_settings.test.js`, `test/growth_response_shape.test.js`,
and `test/auto_consolidation.test.js`. Live-backend estimate/usage QA remains
pending. Part B includes the evidence view and Phase 3 batching/window
fitting; automated batching coverage is in `test/growth_batch_budget.test.js`.
Live-backend Part B QA remains pending. Part D (§12), fitted message windows
for the other Knowledge calls, is implemented 2026-12-05; live-backend QA
remains pending (§12.7).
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

**Measured 2026-12-05 (host QA):**

| NPC | Claims | Raw | Exact duplicates | Near-duplicate pairs |
| --- | --- | --- | --- | --- |
| Derek Sandhorn | 584 | 9 | 14 | 14 |
| Ezra Blackwell | 524 | 52 | 39 | 66 |
| Ranger | 132 | 20 | 0 | 0 |
| Dr. Yusef Okonkwo | 18 | 57 | 0 | 0 |
| Tavis | 18 | 18 | 0 | 0 |

- **The exact duplicates were a bug, not rewording.** Every exact pair on
  Ezra cites identical sources, and the copies sit at fixed id offsets:
  con-073 to con-094 repeat 22 ids later, con-146 to con-162 repeat 17 ids
  later, and 22 + 17 = 39. Two consolidation replies each listed their
  claims twice. Both second copies stop one claim short, which fits a reply
  cut off at Max Tokens. `applyConsolidation` accepted every copy because
  the cited raws stay in `raw[]` until its loop ends. Derek's near pairs
  equal his exact pairs, so his are probably the same; not yet checked.
- **Fixed 2026-12-05.** `applyConsolidation` keeps one copy of each claim per
  reply and folds any extra sources into it. It reports the count
  (`repeatsFolded`, the `consolidation_repeats_folded` diagnostics event,
  and a note on the Consolidate result). For copies already stored,
  `MWT.evidence.repeatedClaims()` lists them,
  `MWT.evidence.removeRepeatedClaims()` previews, and
  `removeRepeatedClaims(true)` removes them; Overview lists them as a
  finding. Only copies with the same text and the same sources are removed,
  so no source list changes and §6.7 does not apply.
- **The cross-pass fold above stays unbuilt.** On Ezra every exact duplicate
  was a loop copy, so it would have caught nothing more. Revisit only if
  Derek's copies turn out to cite different sources.
- **Rewording is real, so Part C is worth building.** Ezra's top 30 near
  pairs (stop words removed, threshold 0.4) come to about nine groups once
  the loop copies are set aside:
  - clear restatements: con-132/146, 072/094, 034/120, 033/086,
    049/088/141, 052/138, 063/090;
  - judgment calls: dominance that masks panic vs masks needs (074/091),
    admitting fear vs showing weakness (084/090), analysis as a shield
    (066/089), honesty vs self-reporting guilt (034/140);
  - must stay separate: gestures against his own body vs dominance over
    someone else (076/091), and escalating dominance when Alex is distressed
    (147 vs 091), which may be a change over time (§6.2).
- **What that means for Part C's design.** The approval step (§10.3) is
  needed: about a third of the groups are judgment calls. Word overlap picks
  candidates but does not decide merges (§10.4). The merge prompt must keep
  the most specific qualifiers from the originals ("even during intense
  moments") rather than the vaguest wording they share; add that rule to
  §6.3 when Part C is built.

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
  been measured. **Reopened by §12 (Part D)** for the calls that read a
  message window, after host QA found Enrich over budget on a 32k model. The
  cleanup reviews stay guard-only.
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

### Phase 4 implementation notes (2026-12-05)

- The §6.8 host measurement establishes the prerequisite. `knowledge/growth_merge.js`
  implements a manual, review-first pass, one category at a time. Deterministic
  word-overlap neighborhoods preserve short words/negation and only organize
  fitted input batches; they never authorize a merge. Split inputs explicitly
  warn that duplicates across batches may remain. A minimum two-claim batch
  that cannot fit refuses before sending.
- The Growth window shows original texts/spans, union distinct-message count,
  proposed wording/confidence, and explicit accept/reject controls (reject by
  default). No proposal writes evidence. Approval checks scope, full-record
  snapshots, category, edited/canon status, and disjoint presented ids again.
  Valid approved groups land in one checked commit; stale groups are skipped.
- `mergedFrom` stores complete originals recursively; Unmerge restores one
  level exactly, while Expand restores the source union and discards history.
  New ids scan nested history; NPC merges rewrite nested ids/sources; raw
  deletion cleans nested back-references. Existing backup merge already deep
  clones whole records and needs no format change. Malformed/cyclic/over-deep
  history is quarantined by the evidence schema; writers refuse a merge that
  would exceed the safe depth rather than lose originals to quarantine.
- Consolidated edits now save through `updateConsolidated` in the Growth UI
  and stamp `editedAt`; edited claims are excluded from subsequent proposals.
  No archive stubbing/keep-in-full implementation is present to rerun here.
- Review fixes (2026-12-05): an unreadable merge reply is retried once with a
  reminder, refitted and never presenting more claims. A batch that still
  fails stops the pass, but groups from earlier batches stay reviewable and
  the panel says where it stopped; with no groups yet, the error is shown.
  Confidence is case-insensitive and a missing value reads as low; groups the
  validator drops are counted in the review. Unmerge asks first when the
  merged claim was hand-edited. An open review survives the window's own
  refreshes, and approval still rechecks every group.
- Automated coverage: `test/growth_merge.test.js` and
  `test/growth_merge_ui.test.js`. Live-model spot checks, nested Unmerge host
  checks, before/after counts, and profile comparisons remain release gates.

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

Host QA for Phase B:

- Generate: Passed; "Profile generated from existing evidence. Fitted to the Knowledge model's context: 273 of 593 evidence items used. 269 items use lean receipts. 107 sample sets reduced."
- Psychoanalyze: Passed; "Psychoanalytic portrait generated. Fitted to the Knowledge model's context: 113 of 593 evidence items used. 109 items use lean receipts. 67 sample sets reduced."
- Draft: Passed; "Dossier lines staged. Close this window to review, then Accept & Write or Dismiss. Nothing written yet. Fitted to the Knowledge model's context: 194 of 593 evidence items used. 85 items use lean receipts. 105 sample sets reduced."

NOTE: Bug found. runNpcEnrich was rejected for being over the context capacity AND did a retry. (Commit: 99b5ba2) The refusal is correct under §8. This reopens that.

---

## 12. Addendum — Part D: fitted message windows for the other Knowledge calls

**Status:** implemented 2026-12-05 using the §12.8 decisions; live-backend
acceptance checks remain pending (§12.7).
**Reopens:** the §8 exclusion "Budgeted inputs for non-Growth Knowledge
calls", for the calls that read a message window. The cleanup reviews stay
guard-only.
**Depends on:** Phase 1 (the guard), Phase 3's window fitter, and the Part B
retry fix: a guard refusal is never retried.

### 12.1 What host QA found

On the 32k model (input allowance 21,491 tokens), Enrich is refused before
sending every time. The refusal is correct; that is Part A doing its job. But
the user has no remedy short of a larger model. Enrich sends the current
entry, world state, chronicle and a fixed 50-message window, and nothing in
it shrinks to fit.

Update, Enrich and Field refresh also retried after the refusal. That is the
bug noted under Host QA for Phase B, and it is fixed there, not here.

§8 excluded these calls because they "have not been measured". This is the
measurement.

### 12.2 The window is shared, not Enrich's

Every Knowledge call that reads chat sends the same 50-message window. Only
the fixed parts differ.

| Call | Where | Window | Fixed parts | Triggers | Guard refusal retried today |
| --- | --- | --- | --- | --- | --- |
| Scan | `knowledge/lorebook.js:1555` | `getRecentMessages()`, 50 | tracked-NPC list; a projection per major NPC (dossier mode, or compact scans that own identity); player names; world state; chronicle | manual; auto every 10 | no (the fetch is outside the `try`) |
| State update | `:1647` | 50 | state entry | manual; auto every 5 | no |
| Update | `:1668` | 50 | entry, world state | manual | yes (the bug) |
| Enrich | `:1770` | 50 | entry, world state, chronicle | manual | yes (the bug) |
| Field refresh | `:1919` | 50 | entry, world state, `<refresh_fields>` | manual | yes (the bug) |
| Relationship extract | `knowledge/relationships.js:875` | core `getRecentMessages`, 50 | known-NPC roster | auto every 10 | no |

- Enrich fails first among the per-NPC calls because it carries the most
  fixed context. A dossier-mode Scan can carry more: each projection is
  bounded (120-character values, 24 body lines, 5 ledger lines,
  `lorebook.js:1404`), but their sum grows with the cast.
- Knowledge's `getRecentMessages` (`lorebook.js:357`) counts chat slots
  before it drops system and empty messages, so "50" can send fewer.
- Not in scope: the cleanup reviews (`cleanup_review.js:381`,
  `field_cleanup_review.js:74`) read no messages. The state auto-update reads
  50 messages at `knowledge/index.js:385` only to test whether an entity is
  named; nothing is sent, and it stays unfitted.

### 12.3 Why fit rather than refuse

- "Use a larger model" means Knowledge's everyday calls don't work at 32k,
  while Growth's heaviest calls now do.
- A window-size setting can't keep up. The fixed parts differ per call and
  grow over time (entry, cast, chronicle), so one number either wastes
  context or starts failing later.
- These windows have no cursor. Each call reads "the latest messages" and
  records nothing about what it read, so trimming the oldest can't make a
  later call skip a message. The §5.5 cursor risk does not apply, with one
  exception: the auto cadence (§12.4).
- The fitter exists. `fitGrowthWindow` (`knowledge/growth_batch_budget.js:7`)
  already binary-searches over complete prompt text, drops optional context
  in order, honours a minimum count, and validates the final text.

### 12.4 The contract

**At `contextLimit` 0 nothing changes.** Every call sends exactly what it
sends today. The fitter already returns the requested count when the limit
is 0.

**Trim the oldest, whole messages only.** Every call keeps the newest
messages. A message is sent whole or not at all.

**Optional context yields first.** When even the minimum window doesn't fit,
drop chronicle, then world state: the capture order (Phase 3 notes). Never
dropped: the entry being changed (Update, Enrich, Field refresh, State
update), `<refresh_fields>`, the Scan's tracked-NPC list, projections and
player-name exclusions, and the relationship roster. Dropping the Scan's
projections would bring back the fill-missing-fields churn they exist to
prevent (`buildScanEntryProjection`, `lorebook.js:1417`).

**Minimum window:**

| Call | Minimum | Why |
| --- | --- | --- |
| Manual: Scan, State update, Update, Enrich, Field refresh | 10 messages | Below this the call has too little to work from. Enrich in particular is asked to fill every field. Open item (§12.8). |
| Auto: Scan, State update, Relationship extract | the larger of 10 and twice the call's cadence (`npcAutoScanEveryN`, `autoTriggerEveryN`, `relationshipAutoExtractEveryN`) | A window shorter than the cadence leaves messages between runs that no run ever sees. This is the one cursor-like risk here. |

The minimum is capped at the requested window and at the messages available,
so a short chat is never refused for being short. It counts the same chat
slots as the window. Scan uses the auto rule only when `trigger` is `'auto'`.

**When the minimum doesn't fit,** refuse with Part A's error and send
nothing. The message adds that even the minimum window did not fit beside
the fixed parts, and that a larger context or a smaller response reserve
(Max Tokens) is the remedy.

**Retries refit.** Attempt 2 appends a reminder (State update appends the
rejection reason), so it is longer than attempt 1. Attempt 2 is fitted again
with that text included, bounded by attempt 1's window: it may send fewer
messages, never more. Reserving fixed headroom instead doesn't work, because
a shape-error reason (`retryReasonFor`) has no fixed length. Without the
refit, a window fitted to the limit passes on attempt 1 and is refused on
attempt 2.

**The reduction is stated** (§7: nothing is cut silently):

- Manual calls: the status line adds "Fitted to the Knowledge model's
  context: 22 of 50 messages used", plus "chronicle left out" or "world
  state left out" when one was dropped. This includes the no-change lines,
  since "no new info" from 22 messages is a different finding from 50
  (`render.js` Scan :446, Update :840/:860, Enrich :904, State update
  :1146/:1180, Field refresh :2583–:2608).
- Auto calls: no toast for a reduction, since it would fire every run. The
  api-call record carries messages requested, messages sent and any dropped
  context.

### 12.5 Auto refusals

With fitting, an auto call is refused only when the fixed parts plus the
cadence minimum don't fit. That is rarer, but it repeats every run until
something changes. Today:

- auto Scan and auto State update failures go to the console only
  (`knowledge/index.js:505`, `:449`), so the user never learns that scans
  stopped;
- a Relationship extract failure toasts every run (`index.js:577`).

Neither has the backoff §4.4 gave auto-consolidation. Proposal: a guard
refusal on an auto path toasts once per call type per chat, is recorded in
diagnostics every time, and stays quiet until a run of that type succeeds.
Open item (§12.8).

### 12.6 Implementation notes

- **Generalise the fitter.** Move `fitGrowthWindow` and the optional-context
  drop into `knowledge/input_budget.js` under neutral names, with neutral
  cancellation text. Keep the Growth names as aliases so Growth callers and
  tests don't change. Clamp `minimumCount` to `count`: today a minimum above
  the count is returned as is.
- **Messages as a list.** Add a lines form of Knowledge's
  `getRecentMessages` (formatted lines, oldest first) and keep the string
  form as its join. Relationship extract needs the same from core
  `getRecentMessages` (`core/context.js:98`). Each call builds its content
  from `lines.slice(-n)`.
- **Build the fixed parts once.** Scan loads entries asynchronously; build
  that section before fitting so each measurement varies only the window.
- **Cost:** under ten full-text measurements per call, as for capture.
- **Return the fit** on each result (`messagesUsed`, `messagesRequested`,
  `contextDropped`) so `render.js` can state it.

### 12.7 Acceptance criteria

Automated:

- At `contextLimit` 0, each call's request text is byte-identical to today.
- Fitted windows drop the oldest whole messages and keep the newest.
- Chronicle goes before world state; the mandatory parts are never dropped;
  a minimum that can't fit refuses with no transport call.
- An auto call never fits below its cadence minimum. A fixture where the
  limit allows fewer messages than the cadence refuses instead.
- The minimum is capped at the available messages.
- Attempt 2 refits with its reminder and never sends more messages than
  attempt 1. A fixture where attempt 1 fits exactly and the reminder
  overflows succeeds on attempt 2 with fewer messages.
- A guard refusal is never retried (pinned by the Part B retry fix).
- Each manual result states the reduction, including no-change results.

Host QA, on the 32k model with `contextLimit` set:

- Enrich, Update, Field refresh, manual Scan and State update succeed on the
  Derek chat and state their reduction.
- Auto Scan at the default cadence runs at least ten times with no refusal,
  and the diagnostics show every window at or above the cadence.
- Enrich on a fitted window: spot-check that unsupported fields stay unknown
  rather than invented.
- With `contextLimit` 0, the same calls behave as before.

### 12.8 Open questions for review

1. **Manual minimum.** 10 messages for every manual call, or higher for
   Enrich, which is asked to fill every field?
   - Lets stick with 10 messages for every manual call
2. **Where the reduction shows.** Status line only, or on the staging card
   too? Enrich and Update results are reviewed later, after the status line
   is gone.
   - Let's try for the staging card as well
3. **Auto refusals.** Toast once per call type per chat (§12.5), or a
   backoff like auto-consolidation's?
   - Lets stick with Toast once per call type per chat
4. **Enrich wording.** The prompt says "even from the full history"
   (`knowledge/prompts.js:256`), and the docblock (`lorebook.js:1752`) and
   button comment (`render.js:875`) say it reads full chat history. None of
   that was true at 50 messages, and it is less true once the window is
   fitted. Change the prompt to "from the entry and messages provided"?
   - Yes. We need to reword the prompt.

### 12.9 Not in scope

- The cleanup reviews: no message window; guard only.
- The Scan's fixed part on a very large cast. Projections are bounded per
  NPC, not in total; if the fixed parts alone don't fit, Scan refuses.
- An existing gap: a cadence above 50 already leaves messages that no auto
  run sees, because the window is 50. Unchanged here.
- A per-call output reserve. Max Tokens (8,000 by default) is a quarter of a
  32k context, and Enrich's reply is one dossier. Worth a later look; not
  needed for this.

### 12.10 Phase

Phase 3b: after the Part B retry fix, before Phase 5 host QA closes.
Independent of Part C.

### Phase 3b implementation notes (2026-12-05)

- The neutral fitter and optional-context drop now live in
  `knowledge/input_budget.js`; Growth's original names remain aliases.
- Scan, State update, Update, Enrich, Field refresh, and Relationship extract
  fit whole recent messages, retaining the newest. Optional chronicle yields
  before world state; mandatory entry/roster/projection/refresh data stays.
- Every response-shape retry refits the full prompt including its actual
  reminder, never above the preceding window. Manual minimum is 10 slots;
  auto minimum is max(10, twice cadence), capped by available/requested slots.
- Results and API diagnostics include requested/used counts and dropped
  context. Manual status lines (including no-change results) and staging
  details state reductions. Auto guard refusals toast once per type/chat;
  success rearms that notice. Every refusal still records local diagnostics.
  State update runs per tracked entity, so its notice rearms only once every
  refused entity has succeeded; a sibling's success no longer rearms it.
- Enrich now describes the entry and messages provided, not full history.
  Cleanup reviews and the name-detection-only auto-update window are unchanged.
- Automated coverage: `test/knowledge_window_budget.test.js`, plus updated
  guard and isolated UI/ownership regression fixtures. Host QA on the 32k
  backend is still required; automated fitting does not validate model quality.