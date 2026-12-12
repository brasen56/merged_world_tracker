# Changelog

All notable changes to **Merged World Tracker** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **About the older entries.** MWT did not keep a dedicated changelog before
> v1.4.23. The summaries for **v1.3.0**, **v1.4.0**, and **v1.4.7** below were
> *reconstructed* from the git history (the commits between each pair of tags)
> after the fact, so they describe themes rather than every change. Entries from
> **v1.4.23** onward are written as releases happen. For commit-level detail,
> browse `git log` or the GitHub compare links at the bottom of this file.

## [2.22.1]

### Fixed

- **🧹 Condense refuses ambiguous relationship delimiters before sending.**
  Exact managed relationship start/end markers inside ledger items now make
  the entry ineligible, preventing a partial rewrite from changing which span
  a later relationship sync removes. Other unchanged legacy text remains allowed.
- **🧹 Condense distinguishes malformed JSON from the wrong response shape.**
  Valid JSON arrays, nulls, and scalars now receive a format-specific retry and
  refusal instead of being described as incomplete JSON.
- **🧹 Condense fallback notices expose every affected source line.** Long,
  scattered lists retain their compact summary and offer an expandable full list.
- **🧹 Condense no longer throws away a whole proposal over one bad merge**
  (reported on GitHub: one merge 15 characters over the limit discarded a
  17-record proposal and cost a second request).
  - **The limit now matches the ledger's own.** A scan may store a fact of 800
    characters plus a source and a date of 80 each, a line of up to 968.
    Condense held the whole line to 800, so it refused lines a scan could have
    written. It now accepts 968, for merges and for your own edits in the
    review. The model is still asked for 800, so a near miss passes.
  - **A change that can't be stored falls back on its own.** If one proposed
    text is still too long, has a line break, or contains a section heading,
    only that record goes back to its exact original lines, in their original
    places. The review lists which lines and why, and the rest of the proposal
    is kept without a second request. Missing, repeated or unknown source
    lines and broken JSON still reject the whole response.
  - **The retry says what was actually wrong.** Every second request claimed
    the first answer "was not complete strict JSON", even after a network
    error or a missing line. It now names the problem (for example *it left
    out 3 source numbers: 12, 40–41*), and a failed request is simply sent
    again.
  - **You can see why a second request was sent.** The status line gives the
    reason while the retry runs and again when the proposal is ready.
- **🧹 Condense works on ledgers that contain a section marker.** A ledger line
  containing `[Dossier]` or `Knowledge Ledger:` made every proposal fail, even
  one that changed nothing, after two requests. A line kept exactly as written
  is no longer checked for its own text.

## [2.22.0]

### Added

- **🗺️ Story Planner: Recent Story Window.** A new Story Planner setting
  decides how much recent chat the planner reads. It was fixed at 30,000
  characters (about 7.5k tokens), which at 3,300-character replies and
  500-character user messages is only about 14 messages: roughly one scene.
  Arcs built on one scene tend to extend that scene instead of picking up
  threads set up earlier.
  - **Standard** — 30,000 characters, about 7.5k tokens, up to 40 messages.
    The default, and unchanged, so 32k-context local models are unaffected.
  - **Extended** — 60,000 characters, about 15k tokens, up to 80 messages.
  - **Large** — 90,000 characters, about 22k tokens, up to 120 messages.
  - Characters are counted after trackers and other `<details>` blocks are
    stripped, as before. The message cap grows with the window so Large is
    not held at Standard's 40 messages.
  - Applies to full-plan, scoped and single-arc generation. Check progress
    keeps its own window.
- **🗺️ Story Planner: Chronicle Entries.** The planner now reads the **2**
  most recent Chronicle entries by default instead of only the newest, and a
  new setting chooses 1, 2 or 3. Entries don't overlap — each summarizes the
  messages since the one before — so every extra entry reaches an earlier
  stretch of the story, with its open loops. Measured in test chats, a
  regular entry runs 400–800 words (about 2,500–5,100 characters, or
  600–1,300 tokens) and a consolidated one reached 1,821 words (11,552
  characters, about 2,900 tokens). The same 40 messages as raw chat would
  cost about 19k tokens.
  - **Cost of the new default:** one more entry than before, so about
    1,000 tokens more per request, or about 3,000 when that entry is a
    consolidation. A request that used to total about 32,300 tokens lands
    around 33,500–35,000; on a backend with exactly 32,768 tokens of context,
    choose **Most recent only** for the old size.
  - Entries go in oldest first, labelled, with a lead telling the model that
    a later entry supersedes an earlier one. With one entry the block reads
    exactly as before.
  - The newest entry is always sent whole. An older entry goes in whole if
    it is within 16,000 characters, which clears Chronicle's own 2,000-word
    entry limit, so regular and consolidated entries both fit. One over it
    (an unusually large merge, or a pasted manual entry) is left out with
    everything older, and the prompt states how many were.
  - Custom full-plan templates get the chosen entries through
    `{{lastChronicle}}`.
- **What each planner request carried** is now logged to the browser console
  (`[MWT:StoryPlanner] Context — recent story: … messages, … chars (…
  window); chronicle: … entries`) and recorded in **Diagnostics → Last
  request** (`recentStoryWindow`, `recentStoryMessages`, `recentStoryChars`,
  `chronicleEntries`), so Standard and Extended can be compared on the same
  chat.

### Changed

- **The planner picks its "most recent" Chronicle entry by the story it
  covers, not by when it was created.** A consolidated entry keeps its
  earliest source's creation time but covers through its newest source, so
  after merging entries that weren't next to each other the planner could
  read an older entry as the latest. It now uses the same ordering World
  State already used; that ordering moved to `core/chronicle_context.js` and
  Chronicle reads it from there.
- **Single-arc actions' Chronicle block is now `<recent_chronicle>`** (was
  `<latest_chronicle>`), matching full-plan generation now that it can hold
  more than one entry.

## [2.21.0]

### Added

- **🧠 Knowledge inputs that fit the model — input budgeting and reviewed
  claim merging.** One new setting, **Knowledge model context size
  (tokens)** (Knowledge settings, beside Max Tokens), tells MWT what the
  backend Knowledge calls use can actually read. Host testing with a
  32k-context model measured Generate Profile trying to send about 80,000
  tokens of evidence — which either fails, or on backends that truncate
  from the front quietly drops the system prompt, so the "profile" that
  comes back was never written under the profile rules. With a size set,
  every Knowledge call is measured before it is sent, Growth's heaviest
  calls build their input to fit and say what they left out, duplicate
  claims can be merged after review, and the windowed Knowledge calls fit
  their message windows too. At **0** (the default) every call sends
  exactly what it sends today — the whole feature is opt-in, and at no
  setting is anything ever cut silently.
  - **The guard covers every Knowledge model call.** Input is estimated
    first (SillyTavern's tokenizer when one is available, otherwise
    characters ÷ 4.5), the response reserve (Max Tokens) and a 10% safety
    margin are added, and the total is compared with the setting. Over
    budget, the call is refused before anything is sent: *"This request is
    about 93,061 tokens including the response reserve and safety margin;
    the Knowledge model's context is 32,768. Nothing was sent."* The
    settings row shows the live input allowance (context minus response
    reserve minus margin), each call's input estimate and guard result
    land in its Diagnostics → Log record so the estimate can be compared
    with the backend's real `prompt_tokens`, a guard refusal is never
    retried, and while the setting is 0 a backend error that looks like a
    context overflow gains an advisory hint pointing at the setting.
  - **Generate Profile, Psychoanalyze and the Personality/Voice draft
    build their evidence to fit.** The shared evidence view gets a token
    budget and degrades in a fixed order: sample sets shrink first, then
    lower-priority items collapse to lean one-line receipts, then
    lower-priority items drop. Canon is never dropped — canon alone not
    fitting refuses the call; a 15% + 15% reservation keeps early- and
    middle-phase evidence in the budget so the profile can still see what
    changed; and when items were omitted the prompt itself says so and
    tells the model not to read a missing behavior as change. The Growth
    window states the reduction every time, e.g. *"Fitted to the Knowledge
    model's context: 273 of 593 evidence items used. 269 items use lean
    receipts. 107 sample sets reduced."* Draft validation still resolves
    cited ids against the full store, so an omitted item can't fail a
    proposal. Same store, same budget, same view — deterministic.
  - **Consolidate and capture fit too.** A manual Consolidate whose pool
    doesn't fit one call runs as consecutive fitted batches (lowest
    observation id first), applies each reply as it lands, and reports
    *"3 of 4 batches applied"* — with the known cost that observations in
    different batches cannot be grouped into one claim. The automatic pass
    presents at most the smaller of 150 items and what fits. First
    capture, continuous delta, Backfill and Catch Up fit their message
    windows up front, trimming from the end each path already trims from,
    and each cursor is computed from the window actually sent, so a
    trimmed capture can never skip messages for good. Catch Up's adaptive
    halving now reacts to a budget refusal the same way it reacts to an
    output-length error.
  - **Merge similar claims, reviewed.** A new **Merge similar claims**
    action beside Consolidate (disabled when no category has two claims)
    proposes groups of consolidated claims that state the same behavior,
    one category at a time. Each group shows the original claim texts with
    their chronology spans, the union's distinct source-message count, and
    the proposed wording and confidence; groups open rejected, nothing is
    written until you accept one, and approval re-checks every group
    against the store before a single checked commit. Claims that show a
    behavior changing are never merged; claims you edited are excluded
    (Growth-window claim edits now record an edit time); a claim changed
    during the call is skipped. Merged claims keep their originals whole,
    so **Unmerge** restores them exactly, one nesting level at a time —
    asking first if you edited the merged claim's text — and **Expand**
    on a merged claim returns the union of all its sources to raw. Merge
    history survives NPC identity merges, raw deletions, backup restore
    and id minting; damaged history is quarantined by the evidence schema
    rather than trusted.
  - **A consolidation reply that repeats itself no longer stores the
    repeats.** Two replies on a long-running chat each listed their claims
    twice and every copy was stored — the source of hundreds of measured
    "exact duplicates". A claim repeated within one reply now keeps a
    single copy with the extra sources folded into it; the count is
    reported on the Consolidate result and logged as
    `consolidation_repeats_folded`. Copies already in a store can be
    listed with `MWT.evidence.repeatedClaims()` and previewed or removed
    with `removeRepeatedClaims()`, and the Overview reports them as a
    finding.
  - **The windowed Knowledge calls fit as well.** Scan, 🔄 Update,
    📋 Enrich, 🎯 Fields refresh, State update and relationship extraction
    fit their recent-message window the same way: whole messages go
    oldest-first, optional chronicle yields before world state, and the
    parts each call exists to change (the entry, roster, scan projections,
    refresh fields) are never dropped. Manual calls keep at least 10
    messages; an automatic call never fits below twice its cadence, so
    messages between runs cannot be silently skipped; and when even the
    minimum doesn't fit, the call is refused with nothing sent. The status
    line — and the staging card for reviewed results — states the
    reduction, including "no new info" results, since 22 messages and 50
    are different findings: *"Fitted to the Knowledge model's context: 22
    of 50 messages used; chronicle left out."* A wrong-shape retry refits
    its prompt (reminder included) and never sends more messages than the
    first attempt; an automatic refusal toasts once per call type per chat
    until a run of that type succeeds; and Enrich's prompt now describes
    the entry and messages provided instead of claiming the full chat
    history.
  - Full contract: [docs/GROWTH_INPUT_BUDGET_SCOPE.md](docs/GROWTH_INPUT_BUDGET_SCOPE.md).
    Automated coverage in `test/growth_input_budget.test.js`,
    `test/growth_input_budget_settings.test.js`,
    `test/growth_batch_budget.test.js`, `test/growth_response_shape.test.js`,
    `test/growth_merge.test.js`, `test/growth_merge_ui.test.js`,
    `test/consolidation_repeats.test.js`, `test/knowledge_window_budget.test.js`,
    and `test/auto_consolidation.test.js`.

## [2.20.1]

### Added

- **🌿 Auto-consolidate raw evidence (Knowledge, opt-in).** After any capture completes — the auto-capture cadence or the manual Capture / Backfill / Catch Up buttons — each NPC that has piled up a user-chosen number of raw observations *no consolidation pass has looked at yet* (default 100, range 10–1000) gets the same consolidation pass as the manual button, automatically, over exactly that unseen evidence: lowest ids first, ≤150 per call, and at most 3 calls per capture shared across all NPCs (round-robin).
  - **No naive count trigger.** Uncited observations ("stayers") stay raw, and a major NPC routinely carries hundreds of them — counting them would fire a call on every capture and re-send the same stayers forever. The threshold counts only evidence above a watermark over the monotonically rising raw ids; every pass that gets an answer advances it over what it presented, so stayers can never re-arm the trigger (a manual Consolidate still shows them to the model). Repeated failures back off by requiring progressively more evidence captured since the last attempt (20 / 40 / 80, capped).
  - **Expand sticks:** observations restored by Expand are never presented to an automatic pass again, so the next capture can't rebuild a claim you just undid.
  - **Overlap-safe and scope-safe:** a per-NPC in-flight guard prevents manual and automatic passes from racing, automatic calls run as background work that yields to user generations, and a chat switch discards the scan quietly. An open Growth window is refreshed only when nothing in it would be lost (no action running, no Psychoanalyze portrait showing); otherwise its counts update and it says the list is out of date.
  - **Backlog management only:** the consolidated and archived tiers keep growing unbounded, profiles and dossier lines are never touched automatically, uncited observations stay raw, and nothing is ever deleted (Expand still undoes any claim). Manual Consolidate is unchanged (whole pool, one call), except that a reply missing its `consolidated` list is now reported as a failure instead of a silent "+0 claims". Full contract: [docs/GROWTH_AUTO_CONSOLIDATION_SCOPE.md](docs/GROWTH_AUTO_CONSOLIDATION_SCOPE.md).

### Fixed

- **Knowledge no longer reads a wrongly shaped reply as "nothing new".** Some local models, late in a long chat, answer with valid JSON under keys of their own (`personal_habits`, `behavioral_traits`, …) instead of the ones asked for (reported on GitHub with a Gemma roleplay fine-tune). The NPC scan, 🔄 Update, 📋 Enrich, 🎯 Fields refresh and relationship extraction treated that as "No new info" — no retry, no warning. Now:
  - every Knowledge request ends by restating the reply's top-level keys, so the format is right next to the end of the prompt instead of 50 messages above it;
  - a reply with none of the expected keys (or a bare `null` or list) is retried once, and the retry tells the model what was wrong — e.g. *used the top-level keys "personal_habits" … instead of "fields" and "new_knowledge"*. The scan retry used to resend the identical prompt;
  - each rejected reply is logged in Diagnostics → Log as `response_shape_rejected` (which call, which attempt, up to 5 of the invented key names), so a drifting model shows up even when its retry succeeds;
  - a 🎯 Fields reply that drops the `"fields"` wrapper (`{"agenda": "…"}`) is used as is (logged as `response_shape_repaired`) instead of being discarded;
  - an empty `{}` still counts as "nothing new" for scans, updates and relationships. After two wrong replies the error says the model "did not return the expected JSON" rather than "valid JSON".
- **🌱 Growth capture no longer skips messages on a wrongly shaped reply.** Continuous capture, ILS backfill and a first capture moved their cursor forward even when the reply had no `observations` list, so those messages were never read again — and 🌱 Catch Up, which keeps going while the cursor moves, could walk a whole history that way and record nothing. Each request now ends with the same kind of format reminder, and a reply without an `observations` list (including `{}`) stops before anything is saved: the cursor stays put, the failure is reported (the capture toast, Catch Up's error list, and `response_shape_rejected` in Diagnostics), and the next capture reads the same messages again. A real empty list still advances as before.

## [2.20.0]

### Added

- **Ledger changes — reviewed suggestions, debts and inventory history.** Opt-in **Suggest ledger changes from World State refresh** gathers evidence-backed money and item suggestions alongside refreshes, without another API call. Review the evidence and accept or reject individually or by refresh; nothing changes balances or inventory until you accept. Suggestions remain off by default, and local models may struggle with the additional report format.
  - **Review safeguards:** source-changed suggestions require confirmation, new-item suggestions can be applied to an existing item, and overdrafts ask how to handle the shortfall rather than silently recording it.
  - **Debts:** mark transactions as loans or repayments with a counterparty to track who owes whom, separately from ordinary purchases. Open debts reach narrator context, and carried-forward transactions preserve outstanding loans.
  - **Inventory:** pin important carried items for narrator context, record where stored possessions are kept, and review per-item history or recent changes with source details for accepted suggestions. Stored items remain excluded from narrator injection.
- **Ledger context for Story Planner.** Story Planner now receives a bounded, read-only Ledger block with exact balances, open debts, carried items and stored possessions with locations and short notes. Stored items are explicitly not on hand. Full/custom, scoped and targeted prompts share the projection; a default-on **Include ledger** setting controls it independently of private author context and narrator injection.
- **`/wt-ledger-add <amount> [currency] [note]` and `/wt-item <name> [qty]`.** Explicit user commands use the existing validated save, transaction-fold and item-audit path. Quoted multi-word names are supported; ambiguous names and invalid/unsafe numbers refuse without edits. Item additions preserve an existing item's storage status. Disabled, paused, invalid and future Ledgers remain protected.

## [2.19.0]

### Added

- **First-run setup — a one-click Lite / Standard / Full dialog.** Fresh
  installs see the three SETUP_GUIDE starting points as one choice in a
  single accessible modal: **Lite** (World State + Chronicle, minimal
  detail, nothing automatic), **Standard** (all five modules, no
  background work), or **Full** (all five plus auto-refresh,
  auto-snapshots, auto-scans and auto-thoughts).
  - Applying writes only module enables, automatic cadences and the World
    State Detail Level, through each store's own settings manager.
    Unrelated settings and per-chat overrides are preserved, nothing is
    generated, and one Diagnostics event records the level applied;
    re-running a preset or switching levels later is safe.
  - The dialog appears at most once per install and only while all six
    settings stores are empty — upgraders, and anyone who saved settings
    first, never see it. **Decide later** closes it without nagging, and
    a host popup at page load defers it to the next MWT open.
  - **Settings → Modules & Configuration → Run setup…** reopens the same
    dialog at any time, bypassing fresh-install detection.
- **Knowledge — reviewed cleanup of stored dossier fields.** The NPC
  Fields picker gains **Review field cleanup…**: select specific stored
  fields (Role, Appearance, Voice, Background, and the other single-line
  dossier values) and the configured Knowledge model proposes concise
  rewrites of what is already stored — an entry-only pass, not a refresh
  from recent messages. The ledger and unselected text are never touched.
  - Nothing is selected or applied by default. Before the one paid
    request, the dialog discloses the resolved connection and exactly
    what is sent — the NPC name and the selected stored values only; no
    chat text, ledger, unrelated fields or recovery originals — plus the
    estimated input size and output allowance.
  - Each proposal shows the original, the rewrite, why, which details it
    would displace, and any ambiguity. Every field needs an explicit
    Keep / Accept / Edit decision; ambiguous proposals cannot be accepted,
    edits are revalidated, and malformed or truncated model output is
    refused rather than repaired.
  - Apply first saves a verified recovery original, and Cleanup recovery
    can restore the touched fields after a close or reload while newer
    ledger and unselected-field edits survive. Canon Lock, Secrets, Image
    Tags, header identity and Growth-owned fields are excluded, and
    unapplied reviews are session-only but exportable.
- **Settings — module configuration shortcuts.** **Modules & Configuration**
  now has **Configure** actions for World State, Chronicle, Knowledge, Story
  Planner, Interiority, and Ledger. Each opens and focuses the module's own
  settings or control strip, rather than just switching tabs. Shortcuts work
  while trackers are disabled without enabling them, and opening an already-open
  target leaves it open. Ambient and Calendar links lead to their existing
  per-chat controls; detailed configuration still uses each owner's save actions.

### Changed

- **Settings — a sectioned workspace instead of a long stack of disclosures.**
  The existing **⚙️ Settings** tab now groups controls into **API & Connection**,
  **Automation**, **Injection**, **Modules & Configuration**, **Floating Buttons**,
  **Ambient Conditions — This chat**, and **Backup & Restore — This chat**.
  - Desktop uses keyboard-navigable vertical tabs; narrow screens use a
    synchronized section picker. Switching sections keeps unsaved field values
    intact and does not save anything. The selected section is remembered for
    the session; reopening the modal or switching chats reloads saved values,
    not unsaved drafts.
  - **Save Global Settings** explicitly saves all global sections, including
    hidden fields, but not Ambient drafts, module forms, Calendar, Budget, or
    backups. Ambient keeps its own Save and immediate actions; Backup keeps its
    existing export, restore, undo, and recovery workflow.
  - **Sync** remains in API & Connection and copies the current API inputs,
    including unsaved changes, to the five LLM modules without saving the global
    form. Overview's Coordinator and Ambient links now reveal the owning section
    before scrolling to their controls.
  - Settings ownership, storage, API precedence, and generation behavior are
    unchanged; no settings migration or new configuration keys are required.

### Fixed

- **Knowledge — From Lorebooks repairs now survive an immediate reload.** NPC
  reconciliation and State Tracker adoption wait for their registry stores to
  reach disk before reporting success, instead of relying on a pending 1.2-second
  save timer. Reconciliation loads the saved registry before repairing it,
  preserving identity IDs, aliases, and profile links; unreadable stores and
  failed saves are reported as errors rather than successful repairs.
- **Settings — empty numeric fields use their defaults.** Clearing **Messages
  to defer** or **Max parallel API calls** and saving now stores the default of
  **2** for either field, instead of 0 and 1 respectively. Explicit values still
  use the existing limits (0–10 and 1–8).

## [2.18.1]

### Changed

- **Knowledge — Restore history takes far less browser storage.** Restore
  only ever uses the newest saved version that differs from the entry, yet
  each NPC kept up to 50 full copies in browser storage, which is shared
  with SillyTavern and every other extension. One long campaign measured
  4.8 million of the browser's roughly 5.2 million characters in Restore
  history alone.
  - Each NPC now keeps its **10 most recent versions**. Histories saved by
    earlier versions are cut down once per page load, about 10 seconds
    after startup, rather than waiting for each NPC's next save. Repeats of
    a version a newer copy already holds go first, so the 10 kept are
    distinct.
  - Restore history now stays under a **3,000,000-character budget**,
    leaving the rest of the browser's storage free for SillyTavern and
    other extensions. Past it, the oldest versions of the largest
    histories go first and every NPC keeps at least two. This happens
    quietly because Restore keeps working; Diagnostics logs it. The
    existing "browser storage is full" trim and its warning still apply if
    other data fills the browser anyway.
  - NPC import now stores carried history the same way: invalid records
    are dropped, older exports are cut to 10 versions, and a full browser
    makes room instead of silently losing the history.
  - **Diagnostics → 🗂️ Scope & storage** shows Restore history against
    its budget and the 10-version limit.
  - Lorebook entries are never touched by any of this.

## [2.18.0]

### Added

- **💰 Ledger — a persistent purse and inventory for the player character.**
  The new Ledger tab has **Finances** and **Inventory** sub-tabs: you enter
  what changes, code does the arithmetic, and the narrator only reads the
  result. No model calls, automatic deductions or purchases inferred from
  prose, and no changes to World State's scene-focused item tracking.
  - **Finances:** define multiple currencies with their own decimal places,
    record money received or spent with a note and optional story date, and
    edit or delete transactions with confirmation before deletion. Balances
    are computed from the history using exact smallest-unit arithmetic;
    currencies stay separate, with no exchange-rate conversion. Beyond 200
    transactions, the oldest entries fold into editable **Carried forward**
    entries without changing the balances.
  - **Inventory:** track names, quantities and notes, marking each item
    **Carried** or **Stored**. Quantity steppers and direct edits share the
    same validation; deleting an item, including setting its quantity to
    zero, asks for confirmation.
  - **Narrator context:** injects exact currency balances, including zero
    and debt, and up to 15 carried item rows, with an omitted-item count
    when more are carried. Stored items, notes and transaction history stay
    out of the prompt. The money is authoritative; unlisted possessions
    are not treated as missing. Context refreshes on edits and chat changes,
    and respects the module, injection and panic-switch gates.
  - **At a glance:** a floating 💰 button in both button styles shows the
    chosen currency's compact balance; its tooltip lists all balances and
    the carried-item count. The Overview links to the Ledger, and Settings
    controls its visibility, enablement and injection independently.
  - **Per-chat storage and recovery:** participates in schema validation,
    Diagnostics, token budgeting, backup, restore and Undo Last Restore.
    Restores replace the whole Ledger rather than merging transactions;
    older backups that did not cover it leave the current Ledger alone.
    Invalid or newer-version data is kept unchanged, and stale panels
    refuse saves rather than writing into another chat or overwriting
    externally changed records.

## [2.17.4]

### Changed

- **Interiority — much smaller chat files on long chats.** Every message
  with thoughts used to save a full copy of the intention lifecycle history
  so a swipe, edit or delete could undo that turn. Once the history reached
  its 150-record limit each copy was about 68,000 characters, so a chat with
  40 such messages carried roughly 2.7 million characters of copies. Each
  message now saves a short marker of where the history ended instead, and
  rollback removes what was written after it. Copies saved by earlier
  versions shrink the next time Interiority generates in that chat.
  - Rolling back no longer brings back old records that the 150-record limit
    pushed out during the undone turn, and no longer restores a history you
    cleared after that turn.
  - An older MWT version opening a chat saved by this one skips the lifecycle
    part of a rollback (the undone turn's records stay in the history).

## [2.17.3]

### Fixed

- **Backup — the custom calendar and Ambient Conditions are now backed up
  and restored.** Both live in the chat's metadata (`mwt_calendar`,
  `mwt_ambient`) but were never registered with the unified backup, so a
  backup and restore silently lost a hand-authored calendar and reset the
  Ambient seed, which changes the chat's weather history. They now ride
  every backup as their own sections and restore as whole records: the
  backup's record replaces the current one by default, and the restore
  preview gains **📅 Calendar** and **🌦️ Ambient** options to keep the
  current one instead. When the chat's identity can't be verified, an
  existing record is kept, as World State is. Undo Last Restore puts both
  back too.
  - **Older backups still restore, and leave your current calendar and
    Ambient settings alone.** A backup made before this fix has no such
    sections, and that now means "not covered", not "remove": even an exact
    (replace) restore keeps them and says so in the preview. Backups now
    record which stores they cover, so an exact restore of a new backup
    still removes a calendar the source chat didn't have.
  - **Both stores join the schema checks** (registry, load gate,
    🩺 Diagnostics integrity and Scope & storage). The first open after
    updating stamps them at version 1 without changing them. The calendar is
    checked by the same rules the Calendar tab saves with
    (`validateCalendarRecord`); a calendar that fails them is kept as-is
    and reported, never quarantined, matching how the Overview already shows
    "invalid calendar". Ambient is checked only for an unreadable record and
    a non-number seed (reported, not removed), since the module already
    reads every field tolerantly.
  (`calendar/schema.js`, `ambient/schema.js`, `schema/registry.js`,
  `backup/data.js`, `backup/restore.js`, `backup/index.js`,
  `backup/render.js`; tests in `test/backup_calendar_ambient.test.js` and
  `test/schema_runtime_gate.test.js`.)
- **Diagnostics — the storage meter no longer lists Calendar and Ambient
  Conditions twice.** The meter was written while both keys lived outside
  the schema registry and hardcoded them as unregistered rows; the backup
  fix above registered them, and once both changes were merged each got two
  rows in the Scope & storage chat-metadata table — one that always read
  absent/0 and one holding the real size. A key the registry covers is now
  measured through its registry row only (the hardcoded entries remain as a
  fallback should a key ever leave the registry). Totals were never
  double-counted — only the duplicated rows were wrong.
  (`diagnostics_panel/scope_storage.js`; the row-list test in
  `test/scope_storage_tab.test.js`.)

### Added

- **Diagnostics — a storage meter on the 🗂️ Scope & storage tab.** The tab
  now shows how full the browser's storage (localStorage) is for this site,
  against an approximate limit of about 5,000,000 characters (browsers do
  not report the real one), and how much of it is MWT's, grouped by key
  family: Knowledge Restore history, settings fallback copies, floating
  button positions, and settings left by the pre-merge extensions.
  Everything else is one "other" row. Below it, each MWT store in the
  current chat's metadata shows its saved size, with a note that chat
  metadata lives in the chat file on the server and does not count toward
  the browser limit. The bar turns amber at 90%. Nothing here changed
  how storage is used: Knowledge already trims old Restore versions when
  storage fills, and the meter only makes the level visible, which used to
  take a console snippet. The tab stays read-only, and Copy Report carries
  the sizes and family names only, never stored values or key names.

## [2.17.2]

### Changed

- **Knowledge — Growth profiles describe the character as they are now,
  instead of blending early and current behavior into one conflicted
  personality.** A profile used to update an NPC's dossier could carry
  pre-growth traits into the next scene, because both model calls behind
  it were time-blind: evidence reached the prompts in capture order with
  no timestamps, and once Catch Up or Backfill recovers old scenes after
  continuous capture, capture order puts the oldest behavior at the end
  of the list — where a model reads it as the most recent. The profile
  prompt even leaned into it, asking for contradiction and tension. A new
  pure read-time view now ranks each NPC's evidence by message time into
  positions 0–100 with *early*/*middle*/*late* labels — ranks on distinct
  message timestamps, never real dates or elapsed time, so a two-month
  hiatus doesn't squash history into "early" — and all four Growth model
  calls format from it: Consolidate, Generate Profile, Psychoanalyze and
  the v2.17.0 Personality/Voice draft, sharing one position domain so the
  numbers agree between them at the same store state. The fix is
  read-time only: nothing is written back to the evidence store, there is
  no migration, and already-consolidated evidence produces better
  profiles with no extra steps — the 📝 Generate Profile flow and its
  no-recapture regenerate are unchanged.
  (`knowledge/growth_timeline.js`, consumed by `knowledge/growth.js` and
  `knowledge/growth_dossier.js`, with the rewritten prompts in
  `knowledge/prompts.js`; designed in
  `docs/GROWTH_PROFILE_TIME_ORDER_SCOPE.md`.)
  - **Change inside a single claim is visible again.** Every consolidated
    claim with two or more distinct source messages carries a bounded,
    ordered sample of its source claims — the two earliest and the two
    latest — so "waits for permission" then "takes initiative" hiding
    inside one blended claim is spelled out; crossing a phase boundary is
    not required, and equal positions never imply an order between
    messages. The sample budget is a share of the sample-free evidence
    text (25% by default, floor 8,000 characters), spent first on claims
    that reach the late phase, and selection is deterministic — the same
    evidence produces the same prompt every time.
  - **The prompts were rewritten for chronology.** The profile prompt asks
    for the character as they are in the latest part of the story: a
    behavior seen earlier and replaced later is change, not contradiction
    (inside a single phase too); earlier behavior appears only when it
    explains the present and late evidence shows it recurring in that
    situation; a real tension needs both sides present in late evidence;
    one recent source message is a reaction, not a new default; and if
    nothing changed, the profile says so and invents no arc. The
    consolidation prompt must not merge observations that show a behavior
    changing — the earlier and later behavior become separate claims —
    and its 40–60% reduction target explicitly yields to that rule.
    Psychoanalyze's "recent behavioral observations" wording, which had
    not been true since backfill existed, is fixed.
  - **Support means distinct source messages.** Several observations
    captured from one message are one moment of evidence, never repeated
    support. Each claim shows its first and last position, its phase
    spread, its count of distinct source messages, and its earliest and
    latest quotes.
  - **The Personality/Voice draft sees the same ordered view** through a
    split projection: the model gets positions, phases and id-less
    samples, but no timestamps, quotes or receipts; samples carry no
    citable ids (a draft citing the parent claim still passes
    validation), and the echo check behaves exactly as before.
  - **Order unknown is stated, not guessed.** When the timestamps cannot
    separate the evidence — fewer than three distinct timestamps, or one
    holding more than a quarter of the dated observations, as with
    imported chats or coarse host dates — positions and phases are
    omitted, the evidence is labeled "order unknown", and the prompts say
    not to infer change from list order. Unverified captures and missing
    or fallback timestamps never enter positions, spans or support
    counts; they are listed last, marked as such. New captures now
    record where their timestamp came from and the verified message's
    identity so this detection sharpens over time; restored ILS
    originals are never written.
  - **Cost and unchanged surfaces.** No new model calls, settings or UI:
    the same four calls run with reordered, annotated input, which
    measured +51% Generate input on the largest real store and +73% on a
    fully consolidated one (the Personality/Voice draft grows a little
    more). The evidence list UI, the "Generated from N observations"
    count and the underlying `getEvidenceForProfile` read are unchanged.

## [2.17.1]

### Added

- **Documentation — SETUP_GUIDE.md, USER_GUIDE.md, docs/ARCHITECTURE.md,
  and docs/ONBOARDING_PRESET_PLAN.md.** SETUP_GUIDE.md is the new
  first-run onboarding page: a **Lite / Standard / Full** choice that sets
  module enables, the World State Detail Level, and cadence toggles in one
  step (as checklists today), plus "what's safe to disable" for every
  module, what the shipped defaults give you if you do nothing, and how to
  move between levels later. USER_GUIDE.md is the full reference — the
  former README Features, Usage Guide, Configuration, API Compatibility,
  and Data Storage sections, merged per module so each chapter holds the
  what/how/settings in one place, plus a 📅 Calendar chapter and the
  v2.16.0 manual NPC entry editing, which until now were described only in
  the README's What's New. docs/ARCHITECTURE.md carries the code
  file trees and module-communication map for contributors.
  docs/ONBOARDING_PRESET_PLAN.md specs the future one-click first-run
  dialog for the same presets (settings-key contract, fresh-install
  gating, apply mechanics) so the code can be built without re-deriving
  the design.
- **Story Planner — Pitches only (Add ideas).** A new checkbox in the
  Generate dialog asks for arc names and descriptions without setup beats.
  Request about twice as many as you want; the review opens with nothing
  ticked, so you keep only the pitches worth developing, then use
  **Generate setup beats** on each kept arc so its beats are written on
  their own instead of sharing one response with every other arc. The
  request tells the model the list will be cut down and asks for pitches
  that differ in what drives them, who they pressure, and their scale.
  Beats a model writes anyway are dropped and reported in the review.
  Newcomer entrance markers are not used on pitches; they are checked when
  setup is generated. A kept pitch with no beats is sent to the narrator as
  a plain line until its setup exists. Whole-plan and automatic generation
  are unchanged.

### Changed

- **README.md restructured into a short highlights document** (875 → ~130
  lines): pitch, trimmed What's New, module table, installation, a Quick
  Start that begins with picking a setup level, a Lite / Standard / Full
  summary table, an "every module works independently" reassurance, and a
  documentation index linking the new guides. No content was deleted from
  the project — every moved section lives on in USER_GUIDE.md or
  docs/ARCHITECTURE.md, and all cross-references were repointed.
- **Knowledge — Current Agenda now holds what the NPC wants.** Dossier
  scans, Enrich and 🎯 Fields ask for the one situation the NPC most wants
  to achieve or protect, as the story and their choices show it, and what
  stands in its way. Tasks, exams and schedules stay out unless the want
  hinges on one, and a goal that has been reached or dropped goes to the
  Knowledge Ledger instead of staying in the field. The old wording asked
  for their agenda "right now", which filled the field with task lists.
  Interiority's intentions read this field, so they should follow the want
  too. Existing values are not rewritten by ordinary scans: run 🎯 Fields →
  Current Agenda once on each major NPC to bring an old entry up to date.
- **Story Planner — the plan prompt no longer asks for "possible outcomes".**
  The rule that framed arcs as hypotheses asked the model to describe
  "attempts, pressures, complications, and possible outcomes", which
  invited hedged lists in a prompt whose other rules ask for one specific
  event. It now reads: arcs are plans, not established facts; leave the
  turning point's outcome unresolved, and never present planned events as
  already having happened. The Harbor Lease example's last beat now
  happens in person, with the dockmaster announcing the earlier hearing at
  the warehouse in front of the crew, since most beats in recent trials
  arrived on paper. A saved custom system prompt receives neither change.

## [2.17.0]

### Added

- **Knowledge Tracker — Growth-written dossier Personality and Voice.**
  Once an NPC had Growth evidence, scans stopped updating its
  `Personality:` line, and the approved profile itself never reached the
  RP prompt — so growth entered play only if you pasted it in by hand. A
  new per-NPC **Use Growth in dossier** switch (in the Growth window and
  on the NPC card) fixes that: one explicit, disclosed model call turns
  the generated profile into proposed one-line `Personality:`/`Voice:`
  text — the profile's prose is never injected, because its scene quotes
  would turn into catchphrases, it is too long for the slot, and it would
  feed on itself through capture. The proposal lands in Staging with a
  per-sentence change list, evidence links and advisory warnings, and
  **Accept & Write** makes the approved text the field text, so it
  reaches the RP prompt by construction. Nothing is drafted without the
  explicit action, no draft writes anything, and Growth items are
  excluded from Accept All and every auto-approval path.
  (`knowledge/growth_dossier.js`, `knowledge/growth_dossier_review.js`,
  `knowledge/growth_dossier_state.js`, `knowledge/growth_history.js`,
  `knowledge/growth_lineage.js`, with the ownership rule in
  `knowledge/field_ownership.js` and seams in `knowledge/staging.js`,
  `knowledge/lorebook.js`, `knowledge/render.js`, `knowledge/prompts.js`
  and `knowledge/growth.js`; designed in
  `docs/GROWTH_PROFILE_INJECTION_SCOPE.md`, Phases 1–4.)
  - **The switch decides who owns the two lines.** On: Growth owns
    Personality and Voice — scans, single-NPC updates, Enrich and 🎯
    field refresh leave both lines alone while still updating every
    other field and the Knowledge Ledger. Off: the approved text stays
    (nothing reverts) and scans own both lines again from the next scan
    on; a pending Growth item can't be accepted while the switch is off.
    Never set — every NPC until you touch it: today's rule, where
    evidence keeps locking Personality and scans own Voice, so upgrading
    changes nothing for anyone.
  - **Reviewed sentence by sentence.** The Staging diff gains the
    change list: add / edit / keep / remove actions, links into the
    existing evidence view (including "no longer on file" for deleted
    evidence), "no evidence" labels for pre-Growth original and
    hand-edited text, and advisory warnings for quotes, typology
    vocabulary and limit overruns. Reviewer edits outside the two owned
    lines warn and are never written. An intervening scan, hand edit or
    field refresh never silently wins: a Growth acceptance rebuilds only
    the two owned lines onto a fresh dossier, and a scan acceptance
    re-applies Growth-owned lines unless the reviewer explicitly rewrote
    them.
  - **Per-NPC length limits.** Personality and Voice get separate limits
    per NPC — defaults 450/350, raisable to 1,500/1,000, with an
    estimated token cost shown beside them. Going over the NPC's limit
    warns; only the 1,500/1,000 Growth ceiling rejects. Scans stay bound
    to 900/600 for every NPC, and a 🎯 refresh keeps an over-limit line
    with a message saying so.
  - **A look-back history.** Each acceptance appends one record — the
    date, the approved text and the change list, with the pre-Growth
    original on the first record only — capped at the last 10 per NPC.
    It lives in a dedicated disabled `[MWT:growth-history]` lorebook
    entry that is never injected and never touches localStorage,
    survives reloads, backups, renames and identity merges, and is
    viewable per NPC in the Growth window, newest first.
  - **An advisory echo warning.** A kept sentence whose supporting
    evidence all comes from RP messages written after it was first
    approved is flagged — by message time, not capture time, so
    backfilling older scenes never trips it; canon support suppresses
    the flag and undated evidence is neutral. Advisory only: it never
    blocks acceptance.
  - **Scope follows Lorebook Scope, and the cost is one call.** The
    switch, the limits, the approved text and the history all live in
    the Knowledge lorebook, so they follow the Knowledge → Lorebook
    Scope setting; raw evidence stays in the chat where it was captured,
    and a new chapter never treats missing evidence as a change. Each
    drafted proposal costs one model call, reusing the Growth model
    settings — no new setting.

### Changed

- **Evidence capture no longer sees the dossier's identity lines.** All
  three capture paths (manual, continuous, backfill) strip
  `Personality:`, `Voice:`, `Tone:` and `Perceived as:` from the
  existing context handed to the model — for every NPC, whether or not
  the new option is on — so dossier text can no longer loop back into
  capture and confirm itself. Role, background and canon context are
  retained.

### Fixed

- **The Growth window explainer now states the Personality freeze
  correctly:** it begins at the first evidence capture, not once a
  growth profile is saved.

## [2.16.1]

### Changed

- **Ambient Conditions — temperature words now carry their range,
  and the line names the season.** "mild" became
  "mild (16–22°C / 61–72°F)", and the injection opens
  `Ambient conditions (authoritative; summer):`. English
  temperature words are season-relative ("a mild July evening"
  reads cool), but the labels are fixed bands, so models were
  left to guess — and could call July rain cold. The range is
  the label's fixed band, never the generator's raw value, so
  pinned weather reads the same way. The season is the one the
  generator used, which matters most in clockless chats (the
  manual season) and the southern hemisphere. The Story Planner
  context, `/wt-ambient`, the Overview card and the pin editor's
  temperature list show the same ranges. Cost: +20–24 tokens per
  injection. This revises design decision D7 ("never numeric")
  in `docs/AMBIENT_CONDITIONS_DESIGN.md`. The cut-offs now live
  in one table, `AMBIENT_TEMPERATURE_BANDS` in
  `core/ambient_generator.js`, which both classification and the
  stated ranges read; generated labels are unchanged.

## [2.16.0]

### Added

- **Knowledge Tracker — manual entry editing in the View modal.**
  Fixing a tracked NPC no longer means leaving MWT to find the
  right book and entry in SillyTavern's World Info editor. On the
  Minor and Major sub-tabs, **View** gains an explicit **Edit**
  mode: a monospace textarea for the entry body, a comma-separated
  trigger-keywords field, and the managed relationship block shown
  read-only beneath it (the relationship graph stays its only
  source; the block is re-attached on save, so a background
  relationship sync never refuses a body save). A successful save
  returns the modal to read-only showing the persisted content,
  not the draft echoed back. State Tracker views and NPC profiles
  stay read-only, and orphaned cards keep no edit path.
  (`knowledge/manual_edit.js`, `knowledge/manual_edit_ui.js`,
  `knowledge/manual_edit_guidance.js`, with seams in
  `knowledge/lorebook.js` and `knowledge/render.js`; designed in
  `docs/KNOWLEDGE_MANUAL_EDIT_SCOPE.md`, Phases 1–4.)
  - **A convenience write path, not a new authority.** Manual saves
    route through the same checked write branch the ledger cleanup
    uses: the book is read from disk, the save is refused while
    SillyTavern's cache differs from disk (a pending World Info
    editor edit, an earlier failed save, another tab's write),
    scope, identity and freshness are verified before anything
    mutates, and the host cache is updated only after a
    status-checked save succeeds. A stale uid or a store collision
    is refused rather than adopted, so a hand edit can never land
    on another entry or on `[MWT:store]` bookkeeping.
  - **Nothing is silently overwritten.** If the entry changed since
    Edit loaded it — a background scan's update, another tab, or an
    edit in ST's editor — the save is refused, the draft kept, and
    a reload offered. Accepting a staged proposal now runs the same
    freshness check against the persisted book rather than the host
    cache: a proposal built from older text re-merges (or rebuilds,
    for promote/demote), hand-edited proposals warn and re-baseline
    so the diff shows only real changes, and Accept All counts
    stale items separately instead of reporting them accepted. A
    keywords-only fix propagates to that NPC's pending proposals.
  - **Recoverable by construction.** The previous body is
    snapshotted to per-entry history before every real change, and
    a **Restore previous version** action opens the newest
    differing body as a timestamp-labeled unsaved draft — hidden
    when nothing differs, writing nothing on open, saving through
    the same guarded path. When browser storage fills, history is
    trimmed (redundant snapshots first) with a visible warning
    instead of silently dropping the new snapshot — a failure mode
    caught during host QA.
  - **Advisory lint, one blocking rule.** Live warnings near Save
    flag a malformed header line, an empty or interrupted
    `Knowledge Ledger:` section, missing or misplaced dossier
    marker or fields, and a paste roughly 50k characters larger
    than the baseline. Warnings never block a nonempty draft;
    empty content is the only content rule that does, and the
    concurrency and identity refusals apply independently.
  - **Keywords that stick.** The keywords field writes the entry's
    real `key` array and syncs the registry. A keyword fix made in
    ST's editor is overwritten by MWT's next write, so the
    in-module path is the one that lasts; an emptied field falls
    back to the NPC name so an entry never silently stops firing.
  - **Failures stay honest.** After a save error the outcome is
    reconciled against disk — landed, not landed (retry is safe),
    or honestly uncertain — and the draft is always kept to retry
    or copy out. A chat change closes the editor without a prompt
    and cannot strand an old-chat modal; a pending save blocks
    close the way cleanup's Apply does. No model calls, no
    prompts, no new settings — nothing here costs API spend.

## [2.15.1]

### Changed

- **Story Planner beats now have to cost something.** A plan could pass
  every rule with a letter, a question and a number left by the phone.
  A beat now counts by what someone has to want, risk, owe, gain or
  lose, and learning something counts only if it forces a move. Waiting,
  hesitating and the same move by someone else no longer count. The
  Balanced default asks for one beat in each arc that works against its
  destination, kept small in quiet arcs and scaled for Restrained and
  Escalating, and that pressure must come from something the story has
  already set up. Open-lens plans also look for the routine that has set
  in, and Rework and Develop ask for a route that pushes back. World
  complications keep their previous escalation behavior.
  (`story_planner/prompts.js`, `story_planner/generation.js`.)

## [2.15.0]

### Added

- **Calendar module — custom world calendars become an authoritative
  fact.** Author your own months, weekdays and anchor date in a
  chat-local Calendar tab (or run the shipped Gregorian calendar through
  the same seams), and the story clock, the Ambient sky and a new
  bounded date line all follow it deterministically — the same story
  moment always produces the same date, across swipes, regenerations and
  rewinds, and for the same resolved time Ambient output is
  byte-identical to the same chat without a calendar.
  (`core/calendar_math.js`, `core/calendar_state.js`,
  `core/calendar_edit.js`, `core/calendar_events.js`, `calendar/`;
  designed in `docs/CALENDAR_DESIGN.md`, Phases 10–14.)
  - **Custom chats parse custom tags only.** Once a calendar exists,
    In-story time tags and World State scene dates parse through the
    custom grammar alone. A Gregorian tag is passed over with an
    Overview note, so one slip ("June 3, 1247") cannot move the story
    centuries and then be repeated as authoritative. Curly apostrophes
    are normalized, an era suffix after the year is tolerated, and a
    newest tag that fails to parse turns the date line off — with the
    reason on the Overview — instead of stating a stale date as the
    truth.
  - **A bounded date line with nothing to drift on.** The opt-in
    `<mwt_calendar>` block states today and tomorrow with their
    weekdays, adds the month arithmetic (days remaining, the next
    month's name, the year number at year end) only when 7 or fewer
    days remain in the month, and never states the era. `/wt-calendar`
    prints the same body. A tokenizer audit measured the generated
    block at a median of ~64 tokens on everyday dates and ~80 near
    month end. The panel's generated preset snippet carries the full
    month and weekday tables — fixed text with no per-turn cost — so
    the model can recover from its own bad tags instead of inventing
    Rotmonth 38.
  - **Events with bounded lookahead.** Chat-local events validate with
    unique IDs, safe names, optional durations, and four repeat shapes:
    none, yearly, every N years, and lunar new/full tracked against the
    anchored moon (re-anchoring moves them; February 29 recurrences skip
    non-leap years). The date line, Overview cell, navigable month grid
    and Story Planner context share one projection: the next event
    within 14 days, a second only when both are within a week, ongoing
    events stating remaining days, at most two mentions — and no fired
    state is ever written, so "we cross before the Lantern Festival"
    stays true across swipes, branches and rewinds. Deleting an event
    warns that history is rewritten.
  - **Dated phenomena — the deferred half of the phenomena engine.**
    Date-shaped schedules join the frequency rules: a calendar start
    date, durations in days or calendar months of the record's own
    lengths, yearly repeats, and visibility gates that can hide a clause
    at night. Light overrides only darken — the darker of natural and
    authored — so a month-long "twilight" eclipse dims noon but cannot
    brighten 2 AM or delete the moonlight. **End now** stores a
    calendar instant, so the played past survives and rewinding before
    it restores the phenomenon; deleting warns that history is
    rewritten. Both shapes share one composition engine — the darkest
    active override wins, priority only names the winner on a tie, at
    most three visible clauses with the omitted count reported — and
    moon phase and tides are untouched.
  - **Adoption and anchoring that refuse to guess.** The anchor year
    defaults to the story's current year, and the panel previews the
    derived season for today, so a 354-day calendar cannot quietly
    slide midsummer into winter years later. The solstice reference
    derives from the Ambient hemisphere at read — nothing is stored
    twice, and a hemisphere flip repositions the calendar coherently.
    Adopting a calendar is a clock-domain switch: the panel says so and
    offers to re-stamp hours-stored weather pins and
    frequency-phenomena bounds; re-anchoring, structure edits and
    hemisphere changes rewrite the calendar's past and future
    consistently (stated at edit time), with the same opt-in offer.
    Structure switching is refused while dated references exist, in
    either direction.
  - **Every surface, one projection.** The Calendar tab (structure
    editor with identity-preserving month edits and explicit day
    clamping, anchor editor, month grid with events and active
    phenomena, JSON export/import, preset snippet), the Overview's
    today/tomorrow cell and rejection notes, a weekday-drift badge
    generalized to custom names, diagnostics under
    `module: 'calendar'`, Budget registration with Ambient's defaults,
    and panic/chat-change cleanup through the shared seams. Ambient's
    moon-anchor and pin-until inputs accept custom dates, and the
    Overview clock line formats them.

### Changed

- **Frequency-phenomena light overrides only darken now — a deliberate
  behavior change from previously shipped releases.** The previous
  semantics let the highest-priority active light override set the
  scene's regime absolutely, so a high-priority rule could lift the
  night — deleting the moonlight, aurora and meteor visibility that a
  night-time rule is usually about. The effective regime is now the
  darker of the natural one and the override, the darkest active
  override wins outright and priority only names the winner on a tie,
  and `'daylight'` remains an accepted but inert value so stored rules
  keep validating (the panel says so). Frequency and dated rules now
  share this one composition. One existing test
  (`test/ambient_phenomena.test.js`) was updated deliberately to pin
  the new behavior; the reasoning is recorded in
  `docs/CALENDAR_RESPONSE.md` §8.8.

## [2.14.0]

### Added

- **Ambient Conditions v2 — the sky joins the weather as an authoritative
  fact.** Sun, daylight, tides and the weather's aftermath complete the sky
  model the 2.13.2 moon phase began. Everything is computed from the chat's
  seed, the resolved story clock and your settings — the same story moment
  always produces the same sky, across swipes, regenerations and rewinds,
  with no new stored state — and injection, `/wt-ambient`, the Overview
  Ambient card and the Story Planner context share one projection, so the
  narrator renders "long light past nine" instead of calling an August
  evening at 60°N dark at 5 PM.
  - **Daylight follows latitude and the exact story time.** A latitude
    setting (magnitude 0–90; the existing hemisphere supplies the sign, and
    each climate shows a default that is never saved) drives
    refraction-corrected sunrise, sunset and civil twilight, and the exact
    resolved time is classified as daylight, civil twilight or darkness —
    weather bands no longer decide how dark it is, so a bright 21:00
    midsummer evening is never called near-dark and a 16:20 December dusk is
    never called "low sun". Event facts are stated rounded to the half hour
    ("sunset around 20:30", "civil dusk ends around 21:30"); polar day,
    polar night and white nights are first-class; high-latitude dark nights
    can carry a deterministic, per-night "aurora possible"; and an optional
    per-chat "clocks run ahead of the sun by" offset (0–2 h in 30-minute
    steps) keeps stated clock times honest for stories set in real places.
    Chats without a usable calendar degrade to a seasonal proxy from the
    manual season. (This landed in the 2.13.2 patch beside the moon; it is
    recorded here now that v2 is complete.)
  - **Tides for coastal chats.** An opt-in coastal setting adds a
    deterministic 12.4-hour semidiurnal schedule with a per-chat port
    offset derived from the seed. Spring and neap windows track the
    computed lunar phase, so the 2.13.2 full-moon anchor — or a reseed —
    shifts the tide schedule with the moon. The exact-time state reads high
    or low water at slack, or rising/falling between; spring and neap tides
    and a non-default small or large range (wording only) are named when
    they hold, and forecasts name the next high water rounded to the half
    hour. Inland and calendarless chats omit the line entirely.
    It is a fictional-port schedule, not real-port or navigation data.
  - **Recent weather, consistent with the injected past.** A trailing-day
    summary ("rain since yesterday evening; previously clear", or "clear
    throughout the past day") is
    recomputed from the same generator as the current conditions — nothing
    is logged, weather pins apply to past bands, and rewinding restores
    what the rewound skies produced — so ground conditions never contradict
    the weather the story already narrated. Calendar-clock chats also see
    seasonal firsts (first frost, first snow, first thaw) inside their
    day-window. Like the weather itself, changing settings or reseeding
    rewrites the recomputed past.
- **Frequency-shaped ambient phenomena (§3.5.1/D37).** Chat-local meteor,
  miasma and custom rules use deterministic per-night starts, bounded duration
  look-back, historical start gates and exact-time visibility. Shared output
  includes additive clauses and only-darkening light overrides: the effective
  regime is the darker of the natural one and the override (a rule can never
  lift the night, so moonlight, aurora and meteors survive), the darkest
  active override wins, and priority only names the winner on ties. Settings
  provide authoring, advanced JSON, history-preserving End now and explicit
  history-erasing deletion. Works with calendar and message-count clocks;
  dated schedules remain deferred.
- **Gregorian weekday drift detection.** Overview flags a mismatch between
  the latest usable In-story time tag's weekday and its Gregorian date, with
  a deduplicated diagnostics warning. Works with Ambient Conditions and
  injection disabled; never changes story data or the clock.

### Changed

- **The optional clock-ahead offset now converts the whole sun-time basis.**
  In 2.13.2 it shifted only stated event times; now the daylight regime,
  the golden-hour window, the next-event pick, the aurora night identity and
  moon-up all read the converted sun time, and stated clock facts re-add the
  offset — so a stated sunset can never fall after a regime that already
  calls the scene dark, and a clock running ahead of the sun sees the moon
  rise that much earlier.
- **Shorter daylight and moon lines in the ambient injection.** Part of the
  v2 token-budget audit (D33 revision 4). Ordinary day lengths are no
  longer stated (long summer light and short winter days still are), and
  darkness no longer repeats the day's sunset: before dawn it names civil
  dawn, and in the evening it states only that it is dark. Chats without a
  calendar clock no longer inject, or print in `/wt-ambient`, the "Moon
  unavailable — no calendar clock" notice; the Overview card still shows
  it. With all of v2 in place, inland chats add at most ~46 tokens to the
  v1 weather line; coastal chats add up to ~73 at high latitudes, and each
  authored phenomenon clause adds about 12 more.

## [2.13.2]

### Added

- **Ambient Conditions Phase 6: moon.** Calendar-clock chats now share a
  deterministic lunar phase, approximate moon-up state, and darkness-only
  night brightness across injection, Overview, `/wt-ambient`, and planner
  context. Centered phase bins and floored modulo support pre-1970 stories.
  Brightness respects current weather pins and never calls a white night
  black. A chat-local full-moon date/time anchor shifts the entire lunar
  cycle coherently; clearing it restores the standard epoch. Calendarless
  chats show an unavailable notice instead of fabricating a moon phase.
  Moon-up ignores latitude/terrain; tides remain a later phase.

### Fixed

- **Chronicle saved story continuation as a valid entry.** The output check
  only warned: a response that wasn't an entry at all (typically a small
  local model continuing the roleplay) was saved anyway. It moved the anchor
  past messages it never summarized and was injected as chronicle history,
  while the status said "Chronicle entry generated." Generate and Regenerate
  now enforce the structural contract (begins with `## Summary`, at least
  two sections). A failing response gets one retry with a reminder that
  names the problem. A second failure saves nothing: the anchor stays put,
  auto-snapshot waits out its usual back-off, and the error says so.
  Heuristic findings (roleplay markers, quoted lines, "dialogue"-style
  wording, length) still only flag the entry, since they can misfire on a
  real one. The flag now stays in the final status ("Chronicle entry
  generated — review needed: …") instead of being overwritten.
- **Chronicle labelled undated entries with today's real-world date.** A new
  entry (generated or manual) fell back to today's date when World State had
  none. That label reached the narrator in the injection header
  (`### Chronicle Entry 3 — 10/24/2026`) and the consolidation prompt's
  timeline. Entries now carry only an in-world date. A generated entry takes
  it from its own Time Anchor first and World State's scene second; with
  neither, it has none. Prompts then omit the date (injection) or say
  "In-world date unknown" (consolidation), and never fall back to the
  recording timestamp. The panel and Markdown export show
  "In-world date unknown · recorded …" so undated entries stay tellable
  apart. Existing entries keep their stored label until regenerated.
- **Chronicle's "Unknown" could produce a misleading World State scene.**
  Syncing an `Unknown` Time Anchor replaced the scene's Date and kept its
  old Time (`Date: Unknown / Time: 14:30`). An Unknown component is now a
  no-op: `Unknown` keeps Date and Time, `Unknown, Evening` updates only the
  Time, and Location `Unknown` keeps the Location. `Unspecified` and
  labelled forms ("Unknown date", "Date and time unknown") count as Unknown
  instead of raising an ambiguity warning. A new date with no known time
  ("Day 3", "Day 3, Unknown") now marks a previously known Time `Unknown`
  instead of pairing the new day with the old clock.
- **Chronicle invented dates for stories with no time cues.** The Time
  Anchor placeholders now use World State's wording: "established date and
  exact or qualitative time, or Unknown" and "established location, or
  Unknown". No new prompt rules were added.

## [2.13.1]

### Added

- **Chronicle: "Max chat per entry" setting.** The message window an entry
  is generated from was a fixed 100,000 characters (~25k tokens), larger
  than many local models' whole context. Chronicle Settings now has a
  **Max chat per entry** field (characters, 5,000–100,000, default 100,000)
  so local-model users can lower it. A longer backlog becomes several
  entries instead of one. Regenerate refuses an entry whose range no longer
  fits the lowered budget, and the refusal names the setting.

### Fixed

- **Chronicle: local models continued the roleplay instead of writing an
  entry.** The instructions went first as the system prompt, then the whole
  message window, with nothing after it, so the last thing the model read
  was a chat turn. On a long window a small model lost the instructions and
  kept writing the scene. The empty-response reminder never caught it,
  because that output wasn't empty. Generate, Regenerate and Consolidate
  now end their prompt with a closing instruction ("Write the chronicle
  entry… Begin immediately with `## Summary`… Do NOT continue the
  roleplay"), the same pattern World State, Knowledge, Story Planner and
  Interiority already use.

## [2.13.0]

### Added

- **Knowledge Tracker: 🧹 Condense — a consent-first, reviewed cleanup for
  oversized Knowledge Ledgers.** In a long chat a ledger can become a second
  transcript: duplicate observations, overlapping rewordings, retellings of
  what the fields already say. Every NPC card now has a **🧹 Condense**
  button for exactly that — one model proposal (at most two billable
  attempts), then a source-mapped review. Nothing about it is automatic: it
  never runs on upgrade, on a schedule, or because an entry crossed a size
  threshold, and it is separate from Enrich and the Fields refresh.
  - **Disclosure before cost.** The modal explains what it will do, then
    discloses the resolved model/profile, exactly what is transmitted — the
    ledger lines and the NPC's name, never other dossier fields, the chat
    itself, or recovery originals — and size estimates for the whole request
    and expected response against known context limits, with an honest
    warning where a provider's capacity is unknown. A known-excess envelope
    is refused up front, never clipped. Generation waits for an explicit
    consent checkbox, is cancellable in flight, and its result is parsed
    strictly — truncated or repaired cleanup JSON is rejected rather than
    previewed as if it were valid.
  - **Review, not a diff to trust.** Each proposed condensed record appears
    beside its expandable exact originals and can be edited in place while
    keeping its source mapping. Every original stays represented until you
    explicitly remove it: removals require a typed reason, the model's
    pruning suggestions stay advisory (their "Remove…" action only prefills
    the reason), and keeping one member of a merge restores the whole group
    in source order. Detail-loss warnings — numbers, codes, dates,
    identifiers and candidate names, compared with digit-group
    normalization so `7314` and `7,314` match — recompute after every edit,
    alongside advisory notes on provenance, attribution, uncertainty,
    chronology and corrections. Size deltas are labelled estimates; there is
    no promised compression percentage.
  - **Apply is separate and recoverable.** A two-step Apply revalidates the
    exact captured source, identity, scope and full source coverage before
    anything is written, then replaces only the ledger span — every
    non-ledger byte, including managed relationship blocks, stays unchanged
    — and cleanup proposals can never enter auto-approval or a generic
    accept-all path. The exact pre-cleanup original is persisted and
    verified in a dedicated non-injecting recovery container *before* the
    entry is touched, so a storage failure blocks Apply instead of losing
    data. Afterwards a span-aware undo restores the originals while
    preserving newer unrelated edits, and a conflict on a span you have
    since edited is refused with an export offer rather than overwritten. A
    recovery manager — list, usage, restore, export, import, delete, each
    with its consequences stated — is reachable from every review state,
    not only the console, and recovery records travel inside the unified
    versioned backup.
  - If the source went stale or a save failed, the review keeps your edited
    draft — exportable, and regenerable against a changed source with a
    fresh disclosure and consent — rather than discarding your work, and
    switching chats detaches the review so it can never target the new
    chat.

### Changed

- **Knowledge generation now shares one field contract, so new captures stop
  drifting.** Descriptor, Tone, Perceived as, and every dossier field a
  model can write are bounded and validated by a single shared contract
  that renders the prompt guidance and enforces the result from the same
  definitions, wired through the scan's staging and enrichment merge, the
  create→update promotion, single-NPC update, Enrich, the Fields refresh,
  and the final write backstops. A value that breaks the contract is
  dropped whole with a field-specific reason — never silently sliced —
  existing entries keep their old value, and new entries fall back to their
  unknown/empty convention; user-edited review text is deliberately exempt,
  because the editor is your authority. The v2.12.1 append-only enrichment
  behaviour is pinned and unchanged.
  - **Role means the enduring thing.** The scene-duty wording is gone: Role
    asks for an established occupation, enduring responsibility, or primary
    story function — today's chores belong in the ledger, not Role — and a
    missing answer stays a grounded unknown instead of an invented
    profession. Ledger lines render through one shared formatter, and field
    updates ask for a meaningful change rather than appended event clauses.
  - **Read on PC is a stance, not a log.** The model was filling Read on PC
    with interaction logs — every kiss, confession and reaction — instead of
    the NPC's attitude toward the player. The contract now describes it as a
    stance, excludes what the player did and felt, and the scan and update
    prompts redirect interaction events to new knowledge.

### Fixed

- **Enrich and Fields could preserve — or re-verify — already-drifted field
  text.** Enrich's "preserve the existing value" rule regurgitated drifted
  text verbatim, and once drift grew past the contract's size bound it was
  stuck there (blanking the field first was the only workaround); the
  per-field refresh's "echo the existing value" instruction could launder
  the same drift and stamp it freshly re-verified. The contract now
  explicitly outranks both: drifted text is rewritten to the contract value
  with the events it accumulated staying established through the ledger, an
  overshoot is invalid however factual, and the rejection summary names the
  escape hatch (hand-edit the staged proposal, or blank the field and
  re-run). Reviewed cleanup of individual stored fields remains future
  work — this release condenses ledgers.

## [2.12.1]

### Fixed

- **Knowledge Tracker: Enrich (Dossier) re-added the whole Knowledge Ledger.**
  The Enrich prompt asked the model for the ledger "from existing ledger +
  new", as if its answer would replace the ledger, but Enrich adds its facts
  to the end of the existing ledger. Each Enrich could therefore append a
  reworded copy of every fact already there, which is one way NPC entries
  grew so large in long chats. Its instruction to drop the NPC's own plans
  "when consolidating the existing ledger" also did nothing, because Enrich
  never consolidates. The prompt now asks only for facts the ledger does not
  already hold, using the same "do not restate" rule as the scan. Existing
  entries are not rewritten, so ledgers that already contain duplicates keep
  them until you edit them. New tests pin the prompt and the merge to the
  same append behaviour.

## [2.12.0]

### Added

- **Ambient Conditions: opt-in, deterministic weather for chats and the Story
  Planner.** Qualitative conditions — sky, temperature, air, precipitation and
  wind, plus a one-band forecast — are a pure function of the chat's seed,
  story time and climate, so the same story moment always produces the same
  weather. Five climate presets (temperate, desert, tropical, arctic,
  mediterranean) bound what can exist: impossible weather is unreachable by
  construction — the desert never snows.
  - The story clock comes from the chat itself — the latest usable
    `[In-story time:]` tag or the World State Current Scene date, else one
    synthetic hour per message, a fallback never dressed up as a calendar
    date. Conditions hold steady within each time band (dawn, morning,
    afternoon, evening, night), warmth follows the day (afternoon peak, night
    trough), and clock jumps over six story hours are logged.
  - Configured chats are injected on normal, swipe, regenerate and continue
    generations. Hidden messages and prompt-only regex scripts don't shift
    the clock; swipes and regenerates keep the clock from before the
    replaced reply; quiet/impersonate generations clear the slot. A random
    per-chat seed survives renames and branch copies, Ambient Conditions
    appears in the Budget tab and diagnostics console, and chat switches or
    panic activation clear stale context.
  - Settings gains an "Ambient Conditions (this chat)" section — climate,
    hemisphere, manual season and a variability slider with a live readout
    (slower, balanced, faster) — that saves independently of the global
    Save Settings button. First enable asks for climate and hemisphere
    inline rather than silently defaulting, with a "Temperate, don't ask
    again" dismiss; an unanswered setup creates no weather. The slider
    changes how often weather changes as story time advances — never its
    severity or what the climate allows.
  - **Pin conditions** overrides all five channels — intentionally bypassing
    climate gates — with an expiry in story time: until unpinned, next band,
    next dawn, or an explicit story date/time (dated expiry needs a usable
    calendar clock). Expired pins remain stored, so rewinding inside their
    interval restores the override; Unpin removes them.
  - `/wt-ambient` (alias `/wt-weather`) reports the same conditions body the
    injection uses, and `/wt-ambient reseed` changes only the seed,
    preserving settings and pins. Disabled, incomplete or panic-blocked
    chats report their state rather than presenting weather as active.
  - The Overview dashboard gains a read-only Ambient card: current
    conditions, one-band forecast, panic/off state and pin expiry — plus the
    resolved story clock behind them and where it came from (the latest
    usable `[In-story time:]` tag with its message number, the World State
    scene date, or the spelled-out message-count fallback), so a stale tag
    stands out at a glance.
  - The Story Planner takes its weather from here: full-plan, scoped
    Add/Refresh and targeted requests receive the authoritative current
    conditions and forecast, active pins included, and are told to build
    consequences rather than invent conflicting weather or fix weather
    beyond the forecast; the World-complications lens defers the same way,
    and the context survives custom full-plan templates. Weather is omitted
    when the module is off, incomplete, unseeded or panic-blocked, and
    invalid climate/hemisphere/season/variability settings are rejected
    before conditions are calculated.

### Fixed

- **`/wt-inject on|off`, `/wt-beat` and `/wt-ambient` ignored what you typed.**
  SillyTavern calls a command as `(namedArgs, value)`, and all three handlers
  read the named-arguments object as the text. `/wt-inject` failed on every
  use, so the panic command never turned injection off, `/wt-beat` never saw
  a beat number or `resolve R1`, and `/wt-ambient` always answered with its
  usage line, so the conditions report and `reseed` never ran. All three now
  read the typed value. The tests called the handlers with the text first,
  which is why they passed; they now call them the way SillyTavern does.

## [2.11.6]

### Added

- **Story Planner: world-pressure planning lens for scoped generation.** The
  Generate dialog gains an Add-only "Planning lens" choice — Open brainstorm (default,
  unchanged) or World complications. The lens asks the setting itself to act
  on the story — weather and seasons, scarcity and supply, infrastructure and
  utilities, money and markets, law and institutions, illness, public mood —
  instead of another character's scheme, to break the routine the recent story
  has settled into (`story_planner/prompts.js`, `story_planner/schema.js`,
  `story_planner/render.js`):
  - Only the NPC-centric prompt framings swap under the lens: the destination
    rule names the routine pressed on and the disruption built toward and
    rejects abstract either/or choices, the beat-actor sentence becomes
    world-driven, and the cast-development rule is replaced by the
    world-pressure rule. The two worked examples take deliberately different
    shapes — a community allocation meeting under scarcity, and a
    household-scale opportunity (a new ferry route opening a market, with a
    freight cost attached) — in different settings, so no single beat pattern
    or setting gets copied. Agency, grounding, beat progression,
    headings, and validation are identical to the open lens; a request without
    a lens produces exactly the previous prompt.
  - The boundary is general versus targeted: external conditions and
    decisions that apply to everyone they reach (a toll, a ration, a festival,
    a new law) qualify even when institutions make them; a plan aimed at
    particular people is a scheme and is excluded, even when the cast is not
    its target. Developments may be adverse, beneficial, or mixed, and an
    opportunity need not conceal a threat or become a hardship arc. The
    destination rule, beat guidance, request envelope, and palette definition
    all make room for changes that open concrete options.
  - Character Journeys take their pressure from the complication, and
    newcomers may arrive because of it rather than cause it through a scheme.
  - Complication arcs land in the existing sections by how soon they can be
    used — a storm next scene is an Immediate Hook, a slow shortage is a
    Horizon Arc whose beats change concrete options or impose costs — so review, merge, NOW: steps, and
    enforcement are unchanged. Refresh disables and ignores the Add-only lens
    so existing premises are not silently rewritten, while the saved lens and
    Add count survive a Refresh submit.
  - The lens rides the application-owned `<application_request>` envelope
    (never a custom-template token), persists in the manual request
    preferences exactly like cast policy, and is announced in the dialog and
    review summaries ("Focus: world complications.").
  - "world pressure" joins the Story Palette emphases for the legacy and
    automatic whole-plan path — defined in the prompt only when selected, with
    escalation guidance applied only when a preference is given — and the
    settings emphasis chips now derive from `STORY_PALETTE_EMPHASES` instead
    of a hand-copied list.
  - `test/story_planner_world_pressure.test.js` pins the vocabulary,
    sanitizers, both prompt variants, request routing, and the dialog control,
    plus real mocked-API Add/retry/review/Apply and Refresh dispatch flows.

## [2.11.5]

### Changed

- **Story Planner arcs are asked for events, not portraits.** Testers still got
  bland Character Journeys after the Phase 5 arc-quality rules: the subject
  alone with a prop or a reminder, and a "turning point" that was a state of
  mind ("composure cracks") rather than something that happens. Two Direction
  Hint trials both improved this, and their wording is now built in
  (`story_planner/prompts.js`):
  - **NPCs may act toward the player.** The prompt used to forbid writing for
    `{{user}}` several different ways and never said what NPCs *may* do, so
    models kept the player out of the beats entirely. One shared rule now lets
    NPCs ask, offer, demand, disclose, set boundaries, or try to persuade
    `{{user}}`, leaves the response open, and forbids a later beat from
    assuming `{{user}}` agreed or complied. Used by full-plan, scoped, and
    targeted requests.
  - **Descriptions name the encounter but don't stage it.** An arc must be a
    new playable situation, say what makes it pressing now, and name the
    encounter it builds toward, in one or two sentences. Setting, props, and
    outcome are left to the scene; a trial that asked for a "stageable scene"
    over-scripted the payoff and acted it out in a beat.
  - **Beats are judged by what they change.** Each beat must leave someone
    knowing, wanting, risking, owing, or having something new; foreshadowing and
    repeated emotion don't count. Deliveries and documents are fine when they
    change something.
  - **New worked examples.** The single example (a servant's remark, a
    shipment with paperwork, an agent turning up) was being copied nearly beat
    for beat. It is replaced by two invented, unrelated examples, one of which
    has an NPC approach `{{user}}`.
  - **Grounding rule.** Plans must not invent past events or a character's
    skills, history, or relationships, or link two threads just because they
    appear near each other in the context.
  - The Character Journeys section hint no longer says journeys belong "to a
    person rather than a plot"; the journey subject clause now names who or what
    applies the pressure.

  - **The planner is told who `{{user}}` is.** SillyTavern substitutes macros
    only in instruct sequences, not in the message content an extension sends,
    so every planner rule reached the model as a literal `{{user}}` while the
    recent story showed the persona's name. A GLM 5.3 trial wrote beats like
    "Alex discovers the discrepancy herself" for the player. Full-plan, scoped,
    and targeted requests now open with a `<player_character>` block naming
    the persona, as Interiority already does. Custom full-plan templates get it
    too.
  - **Someone other than the player performs every beat.** The agency rule
    now gives a per-beat check: a beat that needs `{{user}}` to do, notice,
    admit, or decide something is rewritten as what an NPC does or what the
    world puts in front of them.
  - **Beats commit to one event.** The same trial hedged with beats offering
    "a letter, a call, or a question", beats that were a choice someone
    "faces", and descriptions ending in "whether X or Y is the question". Beats
    must now be one specific event, and descriptions must say what concretely
    could be gained or lost, in under 50 words.

  A saved custom full-plan system prompt still replaces the built-in one and
  gets none of the rule changes.

### Fixed

- **Unchecking Character Journeys no longer blocks generation.** With Journey
  subjects set to **Selected characters**, unchecking Character Journeys hid
  the subject picker, but the hidden selection was still sent. Generation then
  failed with "selected Journey subject is outside the 30-character request
  limit", because a request without that section builds no subject list. A
  request without Character Journeys now ignores the subject filter. The saved
  selection is kept, so re-checking the section brings it back. Pinned in
  `test/story_planner_phase2.test.js`. Testers using one of the trial Direction Hints should clear
  it. Wiring is pinned in `test/story_planner_arc_quality.test.js`; whether
  models actually produce better arcs can only be checked on live generations.

## [2.11.4]

### Changed

- **New intentions must quote their evidence.** Small local models (seen with a
  4B) returned the maximum number of intentions for every NPC, mostly restating
  dossier "Current Agenda" lines. The intentions contract now has an `evidence`
  field — a short verbatim quote from the recent messages — and a quote that
  cannot be found in the message window is rejected (reason
  `evidence-not-in-window`, visible in intentions diagnostics). Proposals with no
  quote are still accepted by default so models that omit the field are
  unaffected; a new **Require a quoted line** setting also rejects those.
- The prompt no longer states a numeric cap ("at most two"), which small models
  treated as a target; it asks for restraint instead. **Max New/NPC** remains the
  enforced limit. `wake_hint` is now documented as scheduled-only.
- **Departures no longer cut the player off.** NPCs would answer a thank-you
  and walk out in the same response when a met intention sent them away,
  leaving the player no chance to reply. When an intention would take a
  present NPC out of a conversation the player hasn't ended, the narrator
  header (`interiority/prompts.js` `INJECTION_HEADER`) now has the NPC start
  it on-screen and finish it the next turn, unless the player's reply gives
  them a reason to stay. Every other met intention still completes the turn
  its trigger is met, and beginning a departure counts as acting, so "never
  defer" still holds. The evaluation prompt already treats a begun action as
  open, so the entry stays live until the exit actually happens. Pinned in
  `test/interiority.test.js`.

## [2.11.3]

### Fixed

- **Ongoing motives can lead to private intentions.** The separate intentions
  call was framed as a tracker, and new plans required a newly motivating
  event. It now explicitly generates private future decisions from ongoing
  motives, current needs, and opportunities supported by the recent scene,
  including ordinary caring or practical plans. A brand-new event is no
  longer required. Current evidence, completion, duplicate, and shared-calendar
  checks still apply; stale dossier plans alone remain insufficient and no
  proposal quota is added.
- **Intentions captures retain the recent story window.** Large dossiers
  could fill the report's 20,000-character prompt allowance before any recent
  messages were included. Oversized user prompts now omit the middle and
  preserve the recent-message suffix, keeping the newest events when the
  window itself exceeds the allowance.
- **Malformed Interiority responses no longer count as successful calls.**
  In split mode, valid JSON without the required `npcs` array could silently
  discard intentions while the separate thoughts call continued working.
  Incorrect response envelopes now retry once and record the failure in the
  intentions capture. The dormant poll checks its own `intentions` array;
  valid empty arrays still succeed without a retry.

## [2.11.2]

### Fixed

- **Shrinking a document no longer deletes live threads.** In 2.11.1,
  limits were met by first removing "stale" entries, and a section could
  only go over its limit if every bullet was a live *obligation*. A thread
  is not an obligation, so a Standard conversion cut a tester's four Active
  Threads to two, and the lost threads did not come back. Limits are now met
  by merging only. An entry is removed only when the story resolved it,
  cancelled it, or made it irrelevant, never to meet a limit or a length
  target. If every remaining bullet is still a separate live entry, the
  section keeps them all.
- **Shortened entries keep their outcome.** The same conversion rewrote
  "…realized scope limit: English only by December, German later" into a
  list of the rules Alex had implemented, losing the decision and its
  deadline. When an entry is shortened, the outcome, decisions, deadlines,
  and consequences now stay, and methods, step lists, and technical detail
  are cut. The format-change note no longer says entries "must be
  rewritten, not copied". It now says converting changes layout and length,
  never the facts.
- **Pending groups by due time on every level.** Detailed still listed
  several separate "Today" bullets because it was under its limit. Pending
  now always holds one bullet per due time.
- **Reverted, imported, or hand-edited documents get a format check.**
  ⏪ Revert restores only the text, so the saved format record still
  described the last refresh. If you reverted a Detailed snapshot while on
  Standard and refreshed twice, the second refresh skipped the format note
  and copied the old character fields forward. A document that no longer
  matches its last refresh is now treated as unknown format, and the next
  refresh or Section Regenerate is told to bring every entry into the
  selected level's format.

## [2.11.1]

### Fixed

- **Switching detail level now converts every entry, not just the changed
  ones.** After switching to Standard, a character with no new events kept
  all six Detailed fields until the entry was deleted by hand. The prompt
  said "update only what has actually changed", so the model copied the
  unchanged block forward. The first refresh after a switch now tells the
  model the document was written for another level and must be rewritten,
  not copied. It also says how to convert the character fields (Notable
  status and Key constraint → Condition, and so on). Section Regenerate
  sends the same note.
- **Section limits now apply.** Testers still saw ten Pending bullets (four
  of them due "Tonight") and seven Active Threads on every level. Each limit
  ended with "unless more are necessary to preserve live obligations", and
  the overflow rule forbade dropping any obligation, so no limit could ever
  apply. Limits now count bullets. Entries that share a due time, thread, or
  character are merged into one bullet; a section may go over its limit
  only when every remaining bullet is a separate live obligation. Pending
  is described as "not a to-do list".
- **Item lists are shorter.** The 2.11.0 item rule listed qualifying
  categories (phones, documents, removed clothing), and models treated that
  list as permission: "Nokia (glovebox)", "paperwork sack", "shirt removed
  (over chair)". An item is now listed only while the story is using it,
  named in one to three words, with no owner or location unless that
  matters. Items that are put away stay off the list, and each level caps
  items per character (Minimal 2, Standard 3, Detailed 5).
- **Documents saved before detail levels now count as Detailed.** Choosing
  Minimal or Standard rebuilds them once, where 2.11.0 let a delta patch
  them indefinitely in the old format. They still need no rebuild on
  Detailed, the default.

### Changed

- The generation prompt is about 180 tokens longer per call (~1,920 tokens
  on Detailed with hooks on). This is the cost of the fixes above; the
  narrator injection, which they shrink, does not grow.

## [2.11.0]

### Added

- **World State Detail Level: Minimal, Standard, or Detailed.** A new
  setting in ⚙️ World State Settings picks how much the built-in prompt
  writes per entry, so users can shrink the injection sent on every turn.
  All three levels use the same section names, so the parser, delta patches,
  injection, expiry, and grounding work unchanged.
  - **Minimal** writes one line per character (condition, limits, and
    continuity-critical items), drops Recent Changes, and targets 250–400
    words.
  - **Standard** writes four short character fields (Mood, Goal, Condition,
    Items) with tighter section limits, and targets 400–550 words.
    **Condition** combines the old Notable status and Key constraint, so
    injuries and restraints always have a place.
  - **Detailed** is the previous template and stays the default, so existing
    users keep the same document layout. It does pick up the shared rules
    listed under Changed below.

  Every level keeps injuries, possessions, debts, and open obligations. The
  setting is greyed out while a Custom Prompt is set, because the Custom
  Prompt still replaces the built-in template entirely.

### Changed

- **All levels, Detailed included, now give each fact one home.** A routing
  rule sends each fact to exactly one section (Pending → Unresolved
  Threads → Active Threads → World Pressures → Key Character States), so the
  same obligation is no longer listed under three headings.
- **New item rule for all levels.** An item is listed only if forgetting it
  would cause a continuity error. Ordinary clothing and incidental props
  ("pencil behind ear, one shoe unlaced") are no longer listed.
- **Over-limit sections are trimmed in a fixed order.** Resolved or stale
  entries go first, then related entries are merged. A live obligation or
  injury is never dropped just to fit.
- These shared rules add about 240 tokens to the generation prompt on each
  call. They do not add to the narrator injection, which is what they shrink.

### Fixed

- **Switching detail level no longer leaves the old format behind.** A delta
  rewrites only the sections it mentions, so after switching from Detailed to
  Minimal the long character blocks would have stayed indefinitely. Each full
  refresh now records the prompt format it used. A scheduled delta after a
  format change runs a full refresh instead, and a manual ⚡ Delta asks for a
  full 🔄 Refresh first. Documents saved before this change never force an
  extra refresh.
- Standard's **Condition:** and **Items:** labels are recognised as character
  fields, so a field line that lost its dash is no longer flagged as stray
  narrative prose.

## [2.10.5]

### Fixed

- Accidental clicks outside the story planner review would discard the generated draft. Not you must use Appy, Discard, the close button or 'Escape' to dismiss the draft. Switching chats still clears the review for safety.

## [2.10.4]

### Added

- **The private NPC author-context budget is now selectable in the Generate
  dialog, with coverage previewed before generation.** The opt-in private
  author-context section offers three presets — **Standard (12,000
  characters, the previous fixed ceiling)**, **Expanded (24,000)**, and
  **Large (48,000)** — remembered per chat and applied only to the
  additional private planning context, not the model's whole context window;
  the helper text states plainly that larger presets send more dossier
  material to the planning model and still have to fit alongside the rest of
  the request and the response allowance, and that these are starting
  presets rather than model-specific safe limits. A live **Coverage before
  generation** preview inside the section runs the exact builder the
  reviewed request will run, on-device, and reports per NPC how many
  Knowledge Ledger entries would be included ("80 of 120 … older entries
  omitted — increase the budget or select fewer NPCs/field groups"), plus
  the characters/tokens planned against the chosen ceiling. Every existing
  protection is unchanged: records are sent whole or not at all (never
  clipped mid-text), fair sharing across NPC ledgers is preserved, Canon
  Lock still refuses when it cannot fit, consent and mandatory draft review
  are untouched, and there is deliberately no unlimited option.
  (`knowledge/planner_context.js` `AUTHOR_CONTEXT_BUDGET_PRESETS`/
  `resolveAuthorContextBudgetChars`, `story_planner/schema.js`
  `AUTHOR_CONTEXT_BUDGETS`, `story_planner/render.js` budget select +
  preview.)

### Fixed

- **Chronicle no longer stalls on "No new messages to chronicle" after a
  chat is condensed.** 2.10.2 made an anchor miss resume at the last
  entry's recorded message index instead of restarting from zero. Once ILS
  (or a bulk delete) folded the anchor message into a summary, the chat
  became shorter than that index, so every Generate and every auto-snapshot
  refused, and the "Msgs until auto" counter stayed at 0 whatever the
  threshold. Anchors now record the boundary message's send time, and a miss
  finds the boundary by time, which survives condensing even when the old
  index still falls inside the chat but points at the wrong message. For an
  anchor written before this change, a recorded index past the end of the
  chat falls back to the entry's creation time. Either way the first entry
  after condensing can re-read a summary that overlaps the previous entry,
  so review it. (`chronicle/data.js` `makeAnchor`/`resumeIndexByTime`,
  `chronicle/snapshots.js` `resumeAfterLostAnchor`.)

- **Stray auto-snapshot counts no longer re-fire the auto-snapshot on
  every reply.** The counter only drains through the receipt events behind
  it. Counts with no event behind them (carried over from before receipt
  tracking, or with the event lost) were never consumed. Once they alone
  reached the threshold, each reply triggered another two-message entry. A
  successful snapshot now drops the stray counts that were present when its
  window was cut. Counts that arrive during generation still carry over.
  (`test/chronicle_window_coverage.test.js` pins all three cases.)

- **Chronicle entries written after a condense update World State's scene
  again.** World State accepted a Chronicle Time Anchor only from the entry
  with the highest message range. Condensing renumbers the chat, so every
  new entry recorded lower indices than the older entries still listed. Each
  one was skipped with `stale-source (not-newest-accepted-range)` and the
  scene's date, time, and location stopped following the story. "Newest" now
  follows Chronicle's timeline: when each entry's coverage ends, by creation
  time. A consolidated entry ranks by the newest source it merged. The same
  order picks the previous newest entry that a consolidation must include.
  A candidate that arrives while a World State refresh runs now always
  replaces the one waiting, because it has just passed the same check.
  Regenerating an older entry still cannot roll the scene back.
  (`world_state/scene.js` `newestAcceptedSource`/`queueCandidate`,
  `chronicle/snapshots.js` `timelineOrder`.)

## [2.10.3]

### Fixed

- **A module's Model and API URL fields work again after "Sync to Modules".**
  Syncing with a Connection Profile selected writes that profile into every
  module, and a module's own profile outranks its custom API — but no module
  panel showed the profile. Editing a module's Model and saving stored the
  new name while every generation kept going through the profile's model.
  Every module panel (World State, Chronicle, Knowledge, Story Planner,
  Interiority) now starts its API fields with a **Connection Profile**
  select: choose *None* to use the custom API below it, or a profile, which
  hides the fields it overrides (only Max Tokens still applies). A saved
  profile that was since deleted in SillyTavern now shows as "Missing
  profile" rather than *None*, so saving an unrelated setting can no longer
  silently switch a module's API — in the main Settings tab too. World
  State's "fill in both URL and Model" check now skips when a profile is
  selected. (`core/ui.js`; `test/module_connection_profile.test.js`.)

- **Accepting a Story Planner beat no longer marks the next beat's messages
  as reviewed.** Carrying the progress watermark forward on acceptance is
  intentional, but it was set to the end of the *request window* — and each
  request only includes an arc's current beat, so the next beat could skip
  up to 80 messages it was never checked against. The next beat's watermark
  now starts at the accepted evidence message instead, so every message
  after it is rechecked when that beat is next evaluated. The pinned
  expectation in `test/story_planner_phase5.test.js` was updated to the
  desired behavior. (SP4-06, `docs/TODO.md` §0.)

- **A refused Story Planner history write no longer changes the live store,
  and a paused chat's plan can no longer be edited from the UI.** History
  snapshots were pushed into the live plan object before the write was
  accepted, so the next save from any module persisted a refused write; and
  Revert, Restore, Clear, and arc edits had no pause guard, so a paused
  chat could still mutate the plan. History writes are now detached (the
  history list is cloned before the candidate is pushed), and the restore,
  mutation, dropdown, and Clear paths are refused while Story Planner is
  paused for the current scope. Revert and Restore from history say whether
  they were refused because Story Planner is paused or because the store
  refused the write, instead of silently doing nothing; the arc buttons
  explain the pause; and expanding or collapsing sections still works.
  (SP4-02, `docs/TODO.md` §0.)

- **Evidence marked as canon during a consolidation can no longer be
  archived by that same consolidation.** The source check tested only
  existence, not canon status, so a source the user marked as canon while
  the consolidation call was in flight could be consumed and archived
  anyway. The check now requires `!o.canon`. (NK-12, `docs/TODO.md` §0.)

- **A Chronicle export can no longer strand an orphan cadence counter in
  the destination chat.** The standalone export carried `msgSinceSnapshot`
  without its receipt provenance, and both the standalone import and a
  backup merge restore imported the counter alone — a counter its
  provenance cannot account for is never consumed by a snapshot
  (consumption is provenance-driven) nor decremented by a deletion, so an
  imported counter at or above the auto-snapshot threshold would
  re-trigger a snapshot on every subsequent message, forever, and any
  destination provenance left behind would distort future deletion
  adjustments. The export now carries `countedReceiptEvents`, and the import
  restores the pair as ONE atomic checked commit. A legacy export without
  the provenance field cannot account for its counter, so the standalone
  import keeps the destination's counter and receipt map (with a status
  note), the same policy the backup merge applies. (M2-09, `docs/TODO.md` §0.)

- **Knowledge's Enrich can no longer overwrite a growth-owned Personality
  line.** `runNpcEnrich` merged the model's `fields` unfiltered, unlike
  `runNpcUpdate` and the scan path, so an enrich call could replace a
  Personality established by the evidence/growth system. The field-ownership
  rule moved to a shared `knowledge/field_ownership.js` and Enrich now runs
  its fields through the same `applyFieldOwnership` the other paths use.
  (NK-13, `docs/TODO.md` §0.)

- **Undoing a Chronicle consolidation can no longer delete the only complete
  record.** The trash caps at 50 entries, so consolidating more than 50
  originals evicted some of them immediately — and Undo then restored
  whatever survived and dropped the merged entry without trashing it,
  destroying the only complete record. Undo now requires every original to
  be present in the trash and refuses (keeping the consolidated entry) when
  any is missing, and a new `retainChronicleTrash()` in
  `chronicle/trash.js` — used by delete, bulk delete, consolidation, and
  backup restore — keeps every source a live consolidation still needs to
  be undoable (including nested consolidation sources), even when the
  batch alone exceeds the ordinary trash limit, while ordinary trash stays
  capped. (M2-13, `docs/TODO.md` §0.)

- **"Clear all chronicle data" now actually clears everything.** The reset
  only patched the fields it listed, so `lastAnchor` survived and the next
  Generate resumed after the old anchor. Clear All now also resets the
  anchor, the `anchorStale` marker, the injection selection and range
  dates, and the merge checkboxes. (M2-11, `docs/TODO.md` §0.)

- **Regenerating a single-message Chronicle snapshot no longer widens its
  range to up to 200 messages.** The range guard required `toIndex` to be
  *strictly* greater than `fromIndex`, so a legitimate one-message range
  fell through to the `from + 200` fallback. It now accepts `>=`.
  (M2-08, `docs/TODO.md` §0.)

- **The empty Chronicle tab now offers Generate, Import, and Trash.** A new
  user with no entries had to create a blank entry first, and deleting the
  last entry hid the Trash button even with recoverable entries in the
  bin. The empty view now shows all three, with the Trash button carrying
  its count. (M2-12, `docs/TODO.md` §0.)

- **Chronicle's stylesheet no longer restyles every datetime input in
  SillyTavern.** Unscoped `input[type="datetime-local"]` selectors removed
  focus outlines and recolored calendar pickers page-wide — exactly what
  the file's own comment forbids. All datetime rules are now scoped to the
  Chronicle tab. (M2-19, `docs/TODO.md` §0.)

- **World State now reads its document with a single grammar.** The
  extract/replace/remove section helpers and delta insertion ended a
  section at any `#` heading and read `## Pending Threads` as `Pending`,
  while the strict `parseWorldStateSections` used for injection did
  neither — so an edit could land in a different section than the one
  injection read. The helpers and `applyDeltaPatch` now route through the
  core parser, sharing its level-two names and boundaries exactly.
  (F5, `docs/TODO.md` §0.)

- **Expiry in quarantine/remove mode no longer orphans a stale entry's
  indented sub-lines.** Only the bold name line was dropped, leaving
  `- Mood: cautious` stranded under the next entry. Expiry now groups an
  entry's indented subfields with their parent — removing them together in
  remove mode and quarantining them together in quarantine mode, reusing
  `stripNameLines`' grouping for the archive merge. (F4, `docs/TODO.md` §0.)

- **An auto-snapshot no longer replaces an open Chronicle editor.** A
  snapshot that finished in the background re-rendered the Chronicle tab,
  so a reply arriving while you edited an entry threw the edit away. It now
  re-renders only the entry list; an open editor, preview, or form is left
  alone, and an auto-snapshot never switches the view (a manual Generate
  from the list still opens the new entry). The search box no longer
  re-renders after you've moved on. (M2-18, `docs/TODO.md` §0.)

- **Regenerate refuses an entry it can't read in full.** An entry whose
  range is larger than one message window (a consolidated entry, or one
  made before 2.10.2) kept its recorded range while only the oldest part was
  summarized, silently losing its newest end. Regeneration now refuses
  before any model call and says why; one message too large for a window on
  its own is still allowed. (The regenerate half of M2-03, `docs/TODO.md` §0.)

- **Chronicle consolidation keeps the right entries selected and its
  warnings visible.** In Selected injection mode the merged entry now takes
  over its sources' selection instead of dropping out; the prompt names the
  actual earliest and latest entries rather than assuming the designated
  base is the earliest; and a validation warning ("review needed") is no
  longer overwritten by the success message. (M2-14, M2-15, M2-16,
  `docs/TODO.md` §0.)

- **Chronicle's injection preview, token estimate, and live injection now
  build the same payload.** Each built its text its own way, so the preview
  could disagree with what was injected. One builder feeds all three, and
  the preview takes its depth and role from the live injection's resolver;
  it is labelled as the text before the host's prompt adapter. (M2-17,
  `docs/TODO.md` §0.)

- **Chronicle export keeps an injection depth of 0.** `injectDepth || 2`
  turned depth 0 into 2 on export; it now uses `??`. (`docs/TODO.md` §0.)

- **Knowledge Catch Up stops when you switch chats.** A cancelled request
  fell into the generic error branch, and the second phase then ran
  continuous capture against whichever chat was open. Both phases now stop
  on a cancellation or a scope change. (`docs/TODO.md` §0.)

- **Knowledge capture no longer skips messages that share a timestamp with
  the last capture.** The capture cursor was timestamp-only, so on hosts
  with minute-resolution `send_date` (the Aikobots fork) a message in the
  same minute as the last capture was skipped for good. The cursor now
  carries the message's index and identity as a tie-breaker and finds its
  boundary again after summarization or deletion shifts the chat. Only that
  boundary message is stamped with an identity (at most one chat save per
  capture window), not every message scanned. The first-capture cursor also
  comes from the window actually sent, so a message that arrives during the
  call is no longer marked captured. (NK-03, NK-04, `docs/TODO.md` §0.)

- **Knowledge capture no longer stalls on a long run of non-narrative
  messages.** A batch of 40 messages that all strip to nothing (tracker
  blocks, for example) blocked every later capture; it now advances the
  cursor without an API call. (NK-05, `docs/TODO.md` §0.)

- **Knowledge capture, consolidation, and ILS backfill discard results
  that land after a chat switch.** They now check the chat after each
  await instead of writing into whichever chat is open. (NK-02,
  `docs/TODO.md` §0.)

- **NPC import can no longer change which books it writes to, and a retry
  reuses what a failed attempt already wrote.** A file's settings could set
  the scope or book bindings and silently redirect the import. Imports now
  apply only an approved list of settings, after the registry import
  succeeds; the destination book is pinned and rechecked, the registry is
  staged in a copy, and a failed lorebook write stops the import. A retry
  compares name and content against the book's entries and reuses exact
  matches without writing them again. The import is still not atomic across
  the lorebook, quarantine, history, and registry, so review the entries a
  failed import wrote before retrying. (NK-11, `docs/TODO.md` §0.)

- **Two characters whose Knowledge book names still collide no longer
  share a book or break Knowledge.** Scoped book names are capped at 64
  characters, and for long names the cap cut off the suffix that tells two
  same-named cards apart; its space is now reserved. If a name still
  collides (another binding already holds the disambiguated name),
  Knowledge refuses rather than throwing from the resolver every Knowledge
  operation calls: it saves no binding, reads and writes no book, leaves
  World Info activation untouched, reports the error once in the Knowledge
  status line, and shows it in Diagnostics → Scope & storage and in
  `MWT.scope.diagnose()`. (NK-06, `docs/TODO.md` §0.)

- **Refused writes no longer report success.** Several actions reported
  success, logged diagnostics, or advanced counters after the store refused
  the write (a paused store, or failed validation). They now check the
  commit: Chronicle's entry, settings, and counter operations; Interiority's
  ledger, lifecycle, and manual inner-state edits (a refused wake no longer
  logs a lifecycle event); Story Planner's arc, beat, and settings changes,
  with an accepted progress suggestion committing the arc, its evidence
  cursor, and the undo snapshot in one write; and Knowledge's evidence
  edits, capture, consolidation, ILS backfill, and settings, none of which
  advance the capture cursor on a refusal. (M5-1, M5-2, M5-4, SP4-03, M2-02,
  `docs/TODO.md` §0.)

- **Story Planner migrations keep corrupt arc data for recovery.** A v1 or
  v2 store whose `arcs` container wasn't a list, or whose arc records
  weren't objects (including arcs saved in history), lost them or turned
  them into blank arcs. The migrations now quarantine them with their
  original path and value, so they can be exported as recovery data.
  (SP4-01, `docs/TODO.md` §0.)

- **At most 20 active intentions reach the narrator, chosen by priority,
  then recency.** Nothing capped the narrator block by default, so a long
  chat injected every open intention. It now carries the 20 with the
  highest priority, then the most recent, printed in ledger order. When
  some are left out, a note appears under Active Intentions and an
  `intentions_injection_capped` event is logged in Diagnostics; nothing
  about the omission goes into the prompt. (M5-6, `docs/TODO.md` §0.)

- **World State expiry reads the same filtered text as the scan.**
  Provenance skipped the non-narrative strip and your regex filters, so a
  tracker block that lists the cast kept every NPC "fresh" and expiry never
  fired for them. It now shares the scan's filtering. Names ending in
  punctuation ("Jonah Jr.") now match too. (`docs/TODO.md` §0.)

- **World State counts receipts against the event's own message, and
  section regeneration uses the document it was built from.** The router
  now passes the message index to World State as well as Interiority (F6).
  A section prompt now shares the captured document and refuses an edit
  made during preflight, instead of spending a call on a stale prompt (F9).
  (`docs/TODO.md` §0.)

- **World State's Test Connection uses the real transport.** It ignored
  custom headers and any configured connection profile, so it could report
  a false failure or a meaningless success. It now goes through the same
  resolver as a refresh. (`docs/TODO.md` §0.)

### Changed

- World State builds its injection projection only when injection is
  enabled (F8), and compiles your regex filters once per settings change
  instead of for every message on every scan.
- Interiority skips repeat validation of known-canonical committed clones;
  every save used to validate the whole live store twice. (M5-5.)
- Removed the unused `typeColors` map from the relationship graph, and
  corrected `world_state/STALE_ENTRY_EXPIRY_DESIGN.md`, which still cited
  `splitWorldState()` and a soft-strip fallback for strict grounding.

### Added

- Regression coverage for the Tier 2 review fixes:
  `test/tier2_review_fixes.test.js` pins the empty-view actions, the
  all-or-nothing consolidation undo (including a 51-entry batch), trash
  retention around live consolidations, the Clear All reset, the
  one-message regenerate range, the scoped datetime CSS, the shared World
  State document grammar, and grouped expiry subfields;
  `test/story_planner_restore_pause.test.js` pins the paused-store refusals
  on Restore and the UI mutation paths; and the Story Planner phase 5,
  Knowledge module 3, Story Planner module 4, and backup test suites were
  updated to the new contracts.

- `test/chronicle_module2_review.test.js` pins the §0 chat-switch
  discards: generation, regeneration (at the diff-preview accept callback),
  and consolidation (at the preview-confirm callback) discard results that
  settle after the chat changed, the auto-snapshot wrapper touches neither
  the incoming chat's retry gate nor the success toast, and a stale job
  cannot release a newer job's busy flag. The import/backup suites pin the
  new atomic counter/provenance pair policy, including the legacy-file
  case. (M2-01/M2-04/M2-05/M2-09, `docs/TODO.md` §0.)

- Regression coverage for the Tier 3 fixes and review follow-ups:
  `test/chronicle_background_render.test.js` (background snapshots and an
  open editor), `test/chronicle_regenerate_coverage.test.js`,
  `test/interiority_injection_cap.test.js`,
  `test/tier3_module_review_followup.test.js`, and
  `test/refused_immediate_edits.test.js`; the scope, activation, capture,
  evidence, import/export, and Story Planner pause suites pin the collision
  refusal, single-message identity stamping, the shared cursor rule, the
  legacy counter policy, and the refusal messages. The Knowledge, Story
  Planner, and Interiority module-review probes now assert the fixed
  behavior.

## [2.10.2]

### Fixed

- **Chronicle no longer restarts from message zero when its anchor message is
  edited or deleted.** The anchor fingerprint misses after an edit, and
  generation used to fall back to index 0, re-chronicling the whole chat. It
  now resumes from the newest snapshot with a real recorded range (entries
  with `toIndex: -1`, such as manual entries, record no coverage), resumes
  AT the recorded boundary rather than past it — deleting the boundary
  message shifts the next message into that slot, and resuming past it would
  skip that message forever — and refuses with a visible error when no
  recorded range exists. The stale state is surfaced: `anchorStale` shows an
  "Anchor changed" warning in the entry list, and the next successful
  generation clears it only when the anchor actually resolved.
  (M2-10, `docs/TODO.md` §0.)

- **Chronicle's message window now covers the oldest messages first and
  records the range it actually covered.** The window used to fill its
  100,000-character budget newest-first yet return the original start
  index, so messages dropped at the front were never chronicled — easiest
  to hit on the first Generate of a long existing chat. It now fills
  oldest-first from the anchor, the new snapshot anchors at the last
  message actually included, and `fromIndex` / `toIndex` record the true
  range. A single message larger than the whole budget is cut mid-text with
  the cut recorded (`toCharOffset`) instead of silently losing its tail:
  the next Generate resumes inside that message, Regenerate re-derives the
  marker from its own window, and consolidation keeps a partial newest
  entry's marker through the merge. (M2-03, `docs/TODO.md` §0.)

- **A malformed receipt event no longer takes down chat-change hydration
  for every module after it.** `countedReceiptEvents: [null]` passed all
  four module schemas and then crashed each restore path when it
  destructured the tuple — and because the root `CHAT_CHANGED` loop had no
  per-module error handling, one bad store left every later module (World
  State → Chronicle → Knowledge → Story Planner → Interiority) running on
  the previous chat's in-memory counters. A shared `restoreReceiptMap()` in
  `core/schema.js` is now the single restore path in all four modules, each
  schema quarantines invalid tuples (`receipt-invalid`) instead of passing
  them through, and each module's chat-change handler runs in its own
  try/catch so a failure is logged without blocking the rest.
  (F7 / M2-07 / NK-10 / SP4-05, `docs/TODO.md` §0.)

- **A Chronicle snapshot whose `characters` isn't an array no longer breaks
  the tab and the chat-change loop.** Such a record — arriving via a
  Chronicle import, a shared chat, or a backup — used to throw in the stats
  view and in injection, and therefore in Chronicle's `onChatChanged`. The
  schema now repairs a non-array list to `[]` in both the entry list and
  the trash, recording a repair issue. (M2-07, second half,
  `docs/TODO.md` §0.)

- **Knowledge's NPC import can no longer adopt another NPC's lorebook
  entry.** UID verification loaded the imported UID with no name check and
  skipped the content comparison when the export carried no content —
  exactly the case the exporter writes when the source UID is stale — and
  the import then stripped that UID from its current owner. Verification
  now requires the NPC's name, loads the entry by UID and name, requires
  the exported content to be a string that matches, and drops any UID that
  cannot be verified, so the content is written as a fresh entry instead.
  (NK-07, `docs/TODO.md` §0.)

- **Knowledge no longer discards lorebook edits when a save fails across a
  chat switch.** The cache reset flushed pending books but cleared the
  cache regardless of the outcome, so a failed write was dropped and the
  next save duplicated the entry; the promised retry had no callers.
  Failed dirty books now survive the reset with their retry timer armed, a
  later hydration never overwrites the only copy of those edits, and the
  reset reports whether anything failed to flush. `saveProfile()` checks
  the flush result instead of assuming success, so a profile whose registry
  pointer could not be persisted reports a repairable partial success
  rather than "saved." (NK-01 + NK-09, `docs/TODO.md` §0.)

### Added

- Regression coverage for the Tier 1 review fixes:
  `test/tier1_review_fixes.test.js` pins the oldest-first window budget,
  the anchor-miss resume point, the snapshot `characters` repair,
  receipt-tuple rejection across all four schemas and the shared restore,
  imported-UID verification, and failed-flush retention with retry; and
  `test/chronicle_window_coverage.test.js` pins oversized-message
  continuation, deleted-anchor boundary resumption, a manual entry no
  longer restarting coverage at message zero, and the refusal when no
  recorded range exists.

## [2.10.1]

### Security

- **Chronicle no longer renders its stored injection settings as HTML.** The
  ⚙ Injection settings view and the 📊 Stats view put this chat's
  `injectCount`, `injectFromDate` / `injectToDate`, and `injectMode` into the
  page unescaped, and the Chronicle schema passes those keys through without
  validating them. A crafted value arriving in a Chronicle import, a shared
  `.jsonl` chat (SillyTavern keeps its `chat_metadata` verbatim), or a backup
  restore could inject HTML, including script event handlers, into the page
  as soon as either view was opened. All of these values, and the injection
  preview's depth and role, are now escaped where they render. Found in the
  2026-09-25 module reviews (M2-07, `docs/TODO.md` §0).

### Fixed

- **Malformed Chronicle injection settings now fall back to their defaults.**
  A new `getInjectionSettings()` in `chronicle/injection.js` is the single read
  path for the mode, count, range dates, and Selected list. An unknown mode now
  reads as Recent (it used to inject nothing); a non-numeric count reads as 2
  (it used to inject *every* entry, because `slice(-NaN)` is `slice(0)`); a
  range date that isn't ISO 8601 reads as "no bound"; and a Selected list that
  isn't an array reads as empty (it used to throw). A malformed per-chat depth
  falls back to the built-in 2, and the injection preview now reads depth and
  role through the same `resolveInjectionPlacement()` the real injection uses,
  so the two can no longer disagree. Well-formed settings behave exactly as
  before. Pinned by `test/chronicle_injection_settings_xss.test.js`.

## [2.10.0]

### Added

- **Story Planner V3 Phase 4 — opt-in private NPC author context**
  (`archive/completed_plans/STORY_PLANNER_ROADMAP_V3.md`). Scoped generation can now plan with
  what only the author knows. The Generate dialog gains a collapsed
  **Opt-in private NPC author context (this chat)** picker: every major NPC
  dossier offers six field groups — public profile, agenda, secrets,
  knowledge (the Knowledge Ledger), read on PC, and Canon Lock — chosen per
  NPC and per chat (up to 24 NPCs), never globally. The picker says plainly
  that selected private fields are **sent to the configured planning model**,
  not processed only on-device; left unchecked, the request carries public
  context only, exactly as before. The consent persists in the existing plan
  store with no schema bump and is canonicalized at the store boundary like
  any other field (`author-context-canonicalized` repair).
  - **Private context only rides reviewed scoped requests.** Legacy
    whole-plan regeneration and unattended automatic generation never read
    the selection — anything else is refused outright ("Private context
    requires a reviewed scoped request."). The block travels in an
    application-owned `<author_context>` envelope above the prompt's closing
    format instruction on both attempts: Canon Lock is immutable, hidden
    facts must not be copied into public title, premise, beats, or payoff,
    and only details safe to reveal may enter the draft. Review answers with
    a banner — private facts cannot be automatically withheld — and a per-arc
    author editor where every narrator-facing Public title, Public premise
    and payoff, and Public setup beat can be edited (historical beats
    read-only) before anything is stored. Sentinel-fixture tests prove a
    private value cannot reach a public serializer.
  - **The dossier reader fails closed.** A new block-boundary parser reads
    dossiers exactly as Knowledge writes them: a value continued onto a new
    line, an unclosed relationship block, a missing Knowledge Ledger, or any
    unclassifiable line refuses that NPC — "No private context was sent." —
    rather than guessing or clipping, because a clipped secret could invert
    its meaning. Requesting Canon Lock for an NPC that has none, ticking an
    NPC with no field group, disabled Knowledge, or an unavailable provider
    are refused the same way; unlike public context, a failure stops
    generation instead of quietly dropping a constraint.
  - **Whole-record budgeting with visible coverage.** Selections are bounded
    to 12,000 characters of complete records in selection order. Only the
    Knowledge Ledger — the one group that grows for as long as a chat runs —
    is ever trimmed, dropping whole older entries behind a "…(N older ledger
    entries not sent)" marker so missing history is never read as
    never-learned, and one long ledger cannot starve the NPCs selected after
    it. Canon Lock is never dropped for budget; an NPC whose record cannot
    fit is omitted rather than truncated; the review banner reports every NPC
    as complete, ledger-trimmed, or omitted-for-budget.
  - Tests: `test/story_planner_author_context.test.js` — the
    `buildAuthorContext` provider seam, consent persistence across saves,
    envelope placement and content, the sentinel leak sweep, dossier parsing
    and every refusal path, budget and coverage behavior, and the author
    review editor.
- **Story Planner V3 is complete through its planned scope.** With author
  context above and the arc-quality pass below, every planned phase of
  `archive/completed_plans/STORY_PLANNER_ROADMAP_V3.md` has shipped: the Phase 0 attribution
  and projection inventory (2.9.0), scoped Add/Refresh, selected journey
  subjects, cast policy, and newcomer continuity (Phases 1–3, 2.9.1), plus
  Phases 4–5 here. The baseline `archive/completed_plans/STORY_PLANNER_ROADMAP.md` closed with
  its Phase 7 in 2.9.0. The roadmap's deferred §7 items — an independent arc
  type and horizon, execution prerequisites, staged disclosure with release
  flags, a proposed-cast collection, and two-pass turning-point generation —
  stay behind their decision gates unless community demand or the planner's
  own metrics ask for them; host/model verification and the human spoiler QA
  for the newest phases remain recorded as pending in the roadmap.

### Changed

- **Story Planner: arcs are asked for a story, not a to-do list** (V3 Phase
  5, `archive/completed_plans/STORY_PLANNER_ROADMAP_V3.md`). Reported by testers: plans came
  back bland. Setup beats showed one character doing the
  same thing four times, or were only logistics (a fax arrives, a sheet gets
  pinned, a rental meter starts). Each arc's description now names what is
  wanted or unsettled, what puts it under pressure, and the concrete turning
  point it builds toward. Each setup beat must change the situation with new
  information, a cost, a complication, or a changed option. Repeated
  demonstrations and logistics without consequence are called out by name. The
  turning point stays out of the beats, so **Ready Now** still has a payoff to
  deliver. Quiet arcs may turn on an admission, a boundary, or a changed
  relationship instead of escalating. **Develop this arc** uses the same
  standard, so it now knows what "stronger" means. Immediate Hooks are
  unchanged. A saved custom system prompt still replaces the built-in one for
  whole-plan regeneration and does not get these rules. If you pasted the
  trial paragraph into Direction Hint, you can clear it now.
  Tests: `test/story_planner_arc_quality.test.js` (wiring and scope — both
  shared rules in the full-plan and targeted prompts, the Hooks-only
  exemption, and the stronger Develop instruction).

## [2.9.1]

### Added

- Story Planner V3: scoped generation, character journeys, and cast policy (Phase 3)

### Fixed

- **Knowledge Tracker: the NPC auto-scan now updates the Knowledge Ledger.**
  Reported from live use: with auto-scan on, tracked majors had Tone,
  Perceived as, Read on PC and Current Agenda rewritten every cadence while
  their ledger never grew — yet pressing **Update** on the Major tab for the
  same NPC added ledger lines normally. Two independent causes:
  - New facts were appended to the end of the *entry* rather than the end of
    the *ledger section*. Any entry carrying a managed relationships block
    (relationship auto-extract, or any manual edit that syncs one) had its new
    facts written below `<!-- mwt:relationships:end -->`, outside the section,
    where the Knowledge Ledger reads as untouched. The per-NPC actions never
    showed it because they strip the relationships block before merging —
    which is exactly why the manual button appeared to work. Both mergers now
    insert into the section and preserve the block; the stale
    `- (no entries yet)` placeholder is replaced by the first real fact
    instead of sitting above it.
  - The scan showed the model only the first 800 characters of each tracked
    major's entry. A real dossier passes 800 around *Appearance*, so the model
    never saw `Knowledge Ledger:` at all — and every field past the cut read
    as missing, which the prompt's "FILL MISSING FIELDS" rule then had it
    rewrite on each run. That single line produced both halves of the report.
    `<existing_entry>` is now a bounded projection that keeps every field
    label, clips long values with `…`, and always carries the ledger's recent
    tail; the scan prompts state that a clipped value is present rather than
    missing, and ask positively for `new_knowledge` instead of only
    restricting it.
- Knowledge Tracker: a scan `update_major` record that used the
  `initial_knowledge` key (the name the `new_major` schema uses for the same
  thing) had its facts silently dropped. Either key is now accepted, matching
  the reclassification and create→update paths.
- Knowledge Tracker: the NPC auto-scan can no longer overwrite a
  growth-owned `Personality` line. `runNpcUpdate` has always enforced the
  evidence/growth partition; the scan path did not, so a cadence scan could
  re-derive personality for a profiled NPC — the telephone loop the partition
  exists to prevent.

## [2.9.0]

### Added

- Story Planner Phase 7 — documentation, observation, and default decisions
  (`archive/completed_plans/STORY_PLANNER_ROADMAP.md`). The planner now measures its own real
  usage so the roadmap's remaining automation decisions can be made from
  evidence rather than intuition, without retaining any prompt or story
  content. Closes Phase 7, the final phase of the Story Planner feature
  update; the host-runtime manual QA matrix remains pending and tracked in
  `archive/completed_plans/STORY_PLANNER_PHASE7_DECISIONS.md`.
  - A per-chat, content-free `phase7Metrics` store records full and targeted
    generation counts, targeted proposals applied, progress checks with
    verified-suggestion and no-evidence results, accepted and ignored
    proposal decisions, exact-title closed recurrences suppressed, and every
    outbound planner request — count, cumulative/max/last characters, and
    the last request's kind, size, and time — plus the last progress-check
    time, counts, and up-to-date/stale outcome. Counters are floored,
    clamped to zero, and capped, unknown fields (like `prompt` or `story`
    text) are dropped, and the whole shape is canonicalized at the store
    boundary through `sanitizePhase7Metrics` with a new
    `phase7-metrics-canonicalized` repair code, so a hand-edited or imported
    store can smuggle neither content nor unbounded growth past the schema
    gate.
  - Every planner API call is measured at its call sites — full-plan
    generation (including the second attempt after a validation rejection),
    targeted proposals, and progress checks — from the exact prompt strings
    that are sent, without retaining them; an up-to-date progress check that
    makes no API call records no request.
  - Injection diagnostics now carry the planner's exact selection: mode,
    active/selected/focused/pinned/Ready counts, arcs omitted by mode, by
    Park, or by closure, and — attached by the shared injection seam — the
    final post-Budget payload token count and outer-Budget action. The 💉
    Injection tab renders this as a "Story Planner selection measurement"
    block; a store paused by the schema gate reports `paused: true`
    instead.
  - The 🩺 Health tab and dashboard Overview report planner activity through
    a guarded `getPlannerObservation()` seam: planner checks and last check
    time, last-run proposal count, accepted/ignored decisions, targeted vs
    full generation use, closed recurrences suppressed, and request size
    (average/max). The Overview cell says "progress check never run" until
    one has.
  - The planner panel's help is now a collapsible "How Story Planner states
    and controls work" section explaining Pin vs Focus vs Park, Planted vs
    Skipped, Ready vs Resolved, and Archive vs Delete, the manual
    evidence-backed progress review, and the `/wt-beat` commands.
  - `archive/completed_plans/STORY_PLANNER_PHASE7_DECISIONS.md` records the four default
    decisions with their rationale — progress checking stays manual,
    `activateWhen` stays a human note, the Story Palette does not silently
    alter auto-generation defaults, and closed-memory ranking stays pin plus
    recency — each deferring any change until the new measurements justify
    it, plus the manual SillyTavern QA matrix (short chat, long campaign,
    group chat, custom prompt, narrow/mobile, migrated v1 history) that the
    Node/jsdom suite cannot honestly cover.
  - Tests: `test/story_planner_phase7.test.js` (new — sanitizer bounds and
    content-field rejection, store-boundary canonicalization with the repair
    issue, request accumulation and derived averages, per-chat reset);
    `test/plan.test.js` (full-generation request sizing across both
    validation attempts); `test/story_planner_phase1.test.js` (exact-title
    suppression and near-match pass-through);
    `test/story_planner_phase4.test.js` / `test/story_planner_phase5.test.js`
    (targeted and progress counters, applied/accepted/ignored increments,
    up-to-date no-call result); `test/injection_tab.test.js` (selection,
    omission, and post-Budget registration plus its rendering);
    `test/health_tab.test.js` and `test/dashboard_pane.test.js` (guarded
    observation collection, rendering, and the never-run empty state);
    `test/story_planner_phase3.test.js` (beat-status snapshot shape).

### Changed

- Full-plan regeneration now suppresses exact-title closed recurrence. An
  incoming arc whose normalized title exactly matches a Resolved or Dropped
  record is dropped at the merge boundary and counted (in the merge log and
  the new metrics) instead of being added as a second active arc beside the
  durable closed record. Near-miss or renamed titles still arrive as
  distinct proposals for review; broader fuzzy suppression stays
  deliberately manual because a false match could hide a legitimately
  different arc.
- The README's Story Planner feature and usage sections were rewritten
  around the finished workflow: setup-beat progress and the Planted/Skip
  distinction, the Active/Parked/Resolved/Dropped lifecycle with Archive as
  closed memory, the independent Pin/Focus/Park controls, targeted arc
  development, the manual evidence-backed progress check,
  All-active/Pinned-only/Focused-only injection, the Story Palette and safe
  character context, and `/wt-beat`.

### Fixed

- `applyPlanInjection()` no longer reads a store paused by the schema gate
  when building its header. The paused path now uses the static
  `STORY_PLAN_INJECTION_HEADER` constant instead of deriving the header
  from the arc list, so a paused plan store is never read on that path.

## [2.8.21]

### Added

- Story Planner Phase 6 — creative palette and safe character grounding
  (`archive/completed_plans/STORY_PLANNER_ROADMAP.md`). Two opt-in, per-chat controls now steer
  full-plan **and** targeted-arc generation:
  - **Story Palette** — emphasis chips (conflict, mystery, discovery,
    consequences, relationships, character growth, quiet moments,
    repair/reconciliation), an escalation preference (restrained / balanced /
    escalating), and an **Allow new major characters** toggle. With nothing
    selected the prompt is byte-for-byte what it was before: chips are stated
    to the model as preferences, never quotas, and the balanced default adds
    no block at all.
  - **Safe Character Context** — an opt-in Knowledge projection (Off by
    default; *Active cast from Current Scene* or individually selected
    characters) that grounds generation in public dossier facts only:
    identity, public role, personality, background, and public location. It
    is built from an explicit allowlist, so Secrets, the Knowledge Ledger,
    Read-on-PC, current agenda, canon lock, and any Interiority material are
    never read into it, and raw evidence quotes stay out entirely. Selections
    are tracked by Knowledge `entityId`, so chosen characters survive
    approved renames and merges (`mergedFrom` ids resolve to the surviving
    record); the whole projection is capped at 6 whole records of 700
    characters each and reported per request — records, characters, and
    estimated tokens — on the Diagnostics panel's Last Request card, through a
    new bounded `requestDiagnostics` channel attached to every planner API
    call. Private sections are cut off the entry before the allowlist runs, so
    a private field whose value contains a newline plus a public-looking
    `Role:` line cannot be read back out as a public role.
- The planner consumes character context through a new fail-closed
  `core/character_context.js` seam: Knowledge registers a provider at
  startup, the planner never imports Knowledge directly, and a missing,
  disabled, or throwing provider yields an empty projection so generation
  continues on its factual World State/Chronicle path — when Knowledge is
  disabled the lorebook is not read at all. Both blocks are ordinary prompt
  tokens: the built-in template carries `{{storyPalette}}` and
  `{{safeCharacterContext}}` beside `{{directionHint}}`, above its closing
  instruction, and a custom template that omits them simply gets no block —
  the same contract `{{worldState}}` has always had. Chat-switch scope is
  re-asserted after every new await the feature adds, in both the full-plan
  and targeted paths.
- Palette and character-context selections persist per chat through the
  validated Story Planner write seam and are canonicalized at the store
  boundary (`sanitizeStoryPalette` / `sanitizeCharacterContextSelection`):
  emphases are filtered to the fixed vocabulary, entity ids are trimmed,
  deduplicated, length-capped (120 chars), and capped at 24, and repairs are
  reported as schema issues like any other field.
  A stored selection also survives saving the panel while the character list
  is empty — Knowledge disabled, or its store not yet hydrated — which would
  otherwise have written an empty list over it on the next Save; the panel
  says why the list is empty instead of showing a silently useless picker.
  Tests: `test/story_planner_phase6.test.js` (new — sanitizer bounds,
  store-boundary canonicalization, balanced-default prompt baseline, block
  placement above the closing instruction, custom-template token opt-in,
  provider error isolation, alias and `mergedFrom` resolution,
  disabled-Knowledge empty path, secret exclusion from captured prompts,
  private-section boundary, selection survival across an empty-list save,
  control accessible names, and per-chat settings persistence);
  `test/last_request_tab.test.js` (extended — `requestDiagnostics`
  normalisation, degradation, and rendering).

### Changed

- The built-in full-plan system prompt no longer instructs the model to
  "Focus on major plot shifts, new character introductions, and escalating
  conflicts." Arcs are now framed as hypotheses — attempts, pressures,
  complications, and possible outcomes, never deciding what `{{user}}`
  chooses or claiming an uncertain outcome succeeds — and the model is asked
  to develop established threads and cast before adding new rivals, villains,
  or institutions unless a palette requests expansion. The absolute
  prohibition on writing actions, dialogue, thoughts, or decisions for
  `{{user}}` is unchanged.

## [2.8.20]

### Fixed

- Story Planner's manual **Check progress** now considers at most the latest 80
  settled messages and 30,000 characters per request. It no longer rescans an
  entire mature chat when an item has no watermark, and accepting a beat carries
  that reviewed watermark forward to the next current beat (or Ready arc) so
  advancing progress does not immediately restart the scan from the beginning.
  A check with no newly eligible evidence now returns **Already up to date**
  without making an API call.
- Evidence-backed progress suggestions no longer accept InlineSummary (ILS)
  paraphrases as quotes. `isIlsSummary()` is now a shared core quote-matching
  guard, preserving Knowledge's compatibility helper while ensuring Story
  Planner only verifies excerpts against verbatim chat messages.
- Editing, swiping, or deleting chat messages now rewinds affected Story
  Planner progress watermarks to the preceding message. New or replacement
  content at and after the changed position is therefore eligible for the next
  check instead of being permanently skipped.
- Switching chats while a Phase 4 targeted-arc review is open now closes and
  destroys the outgoing review, clears its review-only state, and releases the
  busy state in both normal and paused chat-change paths.
- Progress-review cards now allow stale suggestions to be ignored, prefill an
  arc-resolution reason from the model's rationale, and scroll **Open source**
  to the cited rendered chat message. Targeted review diffs also suppress
  misleading moved-beat rows for a simple beat deletion.

## [2.8.19]

### Fixed

- **Save Settings** sits in a footer below every settings disclosure
  (`world_state/render.js`) instead of inside the collapsed "⚙️ World State
  Settings" block. The ⚡ Delta Refresh and 🧹 Stale-Entry Expiry & Grounding
  disclosures had no Save control of their own, so a change made there looked
  successful but was silently discarded when the modal closed — the only Save
  button was hidden inside a different collapsed block you had to open first.
  The footer button saves every section above it, and the hint beside it says
  so. Tests: `test/world_state_delta_settings_ui.test.js` (new — pins the save
  boundary itself: Save outside every disclosure, and each disclosure's
  checkbox persisting through the one button).
- Delta refresh no longer lets Plot Seeds ratchet into degradation until the
  model is filing quoted dialogue as plot seeds. Delta prompts carry the
  previous stored document as "Previous World State," so one malformed seed
  line that reached storage — an `[event]` recap quoting Recent Chat, a bullet
  that had lost its category tag, a `[contact/social]` slash pair — became the
  exemplar the next delta imitated, degrading the section refresh over
  refresh. All three generation paths now hold *generated* Plot Seeds bytes
  to the built-in prompt's `- [category] <seed>` line contract, gated by one
  shared `usesBuiltInPlotSeedContract()` seam (`world_state/settings.js`) so
  only output the built-in prompt produced owes it: a custom prompt or
  hook-mode-off document keeps its own Plot Seeds style, and saved sections a
  delta patch does not touch are never rewritten:
  - `normalizeGeneratedDocument(text, { plotSeedContract: true })`
    (`core/world_state_document.js`) repairs near misses — bold tags,
    slash-pair tags, numbered bullets, a colon after the tag, stray capitals —
    to one lowercase category from the new `WORLD_STATE_PLOT_SEED_CATEGORIES`
    vocabulary (contact, entrance, social, institutional, opportunity,
    pressure, threat), and drops a line with no recognizable category instead
    of letting it pass as prose. A section whose every seed was dropped is
    removed outright: Plot Seeds is the one section the prompt says to omit
    when nothing is grounded.
  - `repairDeltaOperations` (`world_state/refresh.js`) applies that repair to
    the section bodies a delta patch *generated*, before the patched document
    is committed — the committed document is the next delta's baseline, so
    this is the boundary that breaks the ratchet. Full-refresh validation
    applies the same contract.
  - Plot Seeds section regeneration (`world_state/sections.js`) applies the
    same repair, and a regen in which every seed was unsalvageable now fails
    with a visible reason and keeps the previous section instead of
    committing an empty one.
  - The built-in prompt (`world_state/prompts.js`) asks for
    `- [category] <seed>` explicitly and states the vocabulary in the rules —
    "category is exactly one of: contact, entrance, social, institutional,
    opportunity, pressure, threat"; "\"[event]\" is not a category"; a seed is
    a WHAT IF that has not happened yet, never a recap, quote, or paraphrase
    of Recent Chat — with the vocabulary stated as rules rather than modelled
    as copyable example seed text. The `[contact/social/institutional]` slash
    placeholder Potential Entrances used to carry (the shape the model copied
    into seed tags) is now "pick one: contact, social, institutional".
  Tests: `test/world_state_document.test.js` (repair/drop contract suite),
  `test/world_state_phase3_prompt.test.js` (full-refresh drop of the reported
  `[event]` dialogue recap, delta repair before the baseline, section-regen
  repair and keep-previous, custom-prompt exemption, prompt vocabulary), and
  `test/world_state_phase0_baselines.test.js` (built-in prompt token baseline
  1270 → 1505 for the stated vocabulary, paid on every call, delta included).

## [2.8.18]

### Added

- Story Planner Phase 5 — evidence-backed progress suggestions
  (`archive/completed_plans/STORY_PLANNER_ROADMAP.md`). A manual **Check progress** action
  reviews every active arc's current beat and every Ready arc's payoff
  against settled messages newer than that item's last check watermark, and
  returns only reviewable proposals: **Beat appears planted**, **Arc may be
  resolved**, or **No clear evidence**. The model never mutates beat or arc
  status — every positive verdict must cite a short excerpt copied verbatim
  from one of that item's eligible messages, which is re-verified against the
  live chat and pinned to a stable message identity before a suggestion is
  even shown. Automatic checks remain behind the roadmap's later decision
  gate; the manual action adds no background API cost.
- A shared quote-verification seam. `findQuoteMatch`, `quoteMatchesMessage`,
  and `normalizeForMatch` moved from `knowledge/growth.js` into the tested
  `core/quote_match.js` module (the roadmap's Phase 5 prerequisite), so Story
  Planner consumes a core seam instead of Knowledge's private helpers.
  Knowledge keeps its established interposition-tolerant matching; the new
  `allowInterposition` option lets strict consumers disable the bigram
  fallback. Covered by `test/quote_match.test.js`.
- One review panel for all suggestions from a check
  (`story_planner/render.js`) with Accept, Ignore, and Open source per row.
  Accepting a beat performs the normal user-authored planted mutation with a
  history snapshot; accepting a resolution goes through the normal Resolve
  flow and lets the user enter or edit the reason; Open source re-verifies
  the excerpt and shows the cited message. Accept and Ignore re-check chat
  scope, arc revision, item state, and evidence at the click boundary and
  fail closed with a visible reason when anything changed.
- Durable, bounded progress metadata in the chat's plan data. Per-item scan
  watermarks and ignored-evidence fingerprints are canonicalized by
  `story_planner/schema.js` (orphaned, malformed, duplicate, or over-cap
  entries are pruned as repairs; 500-entry caps), ride through
  backup/restore, and let the next check resume from each item's watermark —
  including when the watermark's message has since been deleted or swiped —
  instead of rescanning the whole chat. Ignoring records that exact
  item/evidence combination, so an ignored suggestion is not re-proposed
  while genuinely new evidence still can be.
- Story Planner now receives MESSAGE_SWIPED and MESSAGE_EDITED through the
  core event router. Swipes and edits invalidate exactly the suggestions
  that cited the affected slot, deletions invalidate shifted later sources,
  chat switches close and destroy the review modal, and an open panel
  updates in place with the reason and a disabled Accept. A message change
  during an in-flight check discards the whole result without settling any
  watermark.
- Phase 5 regression coverage in `test/story_planner_phase5.test.js`
  (verified-only proposals, fail-closed acceptance across chat switch,
  concurrent arc edit, and evidence edit; watermark durability and resume;
  ignore suppression; malformed persisted metadata; in-flight invalidation;
  review-modal staleness), plus router coverage for the new swipe/edit hooks
  in `test/event_router.test.js` and metadata canonicalization in
  `test/story_planner_phase1.test.js` and
  `test/backup_schema_roundtrip.test.js`.

### Changed

- `knowledge/growth.js` now imports the shared `findQuoteMatch` from
  `core/quote_match.js`; its verification behavior is unchanged.

### Fixed

- A progress check invalidated while its API call was in flight no longer
  reports "**No clear evidence**" (`story_planner/render.js`). A chat switch
  or message edit/swipe/delete during the call now explains that the check
  was invalidated and should be run again — matching the targeted-proposal
  dialog's stale handling — instead of implying the evidence was reviewed and
  found absent (which could also pop a misleading panel on a newly opened
  chat). Tests: `test/story_planner_phase5.test.js`.

## [2.8.17]

### Added

- Story Planner Phase 4 — targeted arc development
  (`archive/completed_plans/STORY_PLANNER_ROADMAP.md`). Each arc card now offers Rework remaining
  setup, Develop this arc, and Suggest an alternate route, so one weak
  route can be improved without regenerating or churning the whole plan.
  Rework preserves the title, endpoint, section, and historical beats; Develop
  may revise the endpoint and section while retaining historical progress; an
  alternate route is inserted as a new sibling and leaves its source unchanged.
- A dedicated JSON-only targeted-generation contract, independent of custom
  full-plan prompts and the five-section parser. Requests are grounded with the
  selected arc's planted/skipped and pending beats, recent stable messages,
  factual World State, latest Chronicle entry, direction hint, story palette,
  and bounded closed-story memory, then submit through the foreground manual
  Story Planner API path.
- A field-level and pending-beat-level review dialog with explicit Apply and
  Discard controls. Nothing persists until Apply. The dialog reports stale
  proposals and disables Apply when the chat changes, the source arc is edited
  or deleted, or the Store is unavailable.
- Generate setup beats now uses the targeted review flow for active,
  beatless non-immediate arcs, producing a reviewable route rather than editing
  the arc immediately.
- Phase 4 regression coverage in `test/story_planner_phase4.test.js` for prompt
  isolation and grounding, immutable planted/skipped history, permitted
  operation changes, alternate identity minting, diff output, scope/revision
  races, cancellation/failure/refusal behavior, atomic history writes, and
  final apply-boundary hardening.

### Changed

- Applying a targeted proposal atomically stores the resulting plan and its
  pre-apply history snapshot. The final candidate is reconstructed from the
  revision-checked live source, so a transient proposal cannot alter lifecycle,
  pin/focus state, timestamps, historical beats, or persistent identifiers.

### Fixed

- The targeted action group now announces itself to assistive tech
  (`story_planner/render.js`). The Rework / Develop / Alternate button row
  carried `aria-label="Develop …"` on a plain `<div>` with no `role`, which
  screen readers ignore entirely, and the label described only one of the three
  actions it contains. The wrapper now uses the same `role="group"` +
  `aria-label` pattern as the beat-row actions, labeled "Targeted development
  for …" to cover all three buttons.
- Reordered beats in a targeted proposal no longer render as
  strike-through numbers** (`story_planner/render.js`). A "moved" diff row
  printed `<del>2</del><ins>1</ins>`, whose red/green strike-through styling
  reads as content removal when only the position changed. Moved rows now
  render a plain "Position 2 → 1" line (`.sp-proposal-move` in
  `story_planner/style.css`); added/removed/changed rows keep the
  `<del>`/`<ins>` treatment. Tests: `test/story_planner_phase4.test.js`.

## [2.8.16]

### Added

- Story Planner Phase 3 — parked arcs, focus, and injection-mode cleanup
  (`archive/completed_plans/STORY_PLANNER_ROADMAP.md`). Arcs can now be Parked and later Resumed
  without losing their pin, focus, setup beats, or optional “activate when”
  note. Parked arcs are retained through regeneration but never age, trigger
  reminders, or enter narrator injection; resuming resets their reminder age
  and nudge marks.
- A Focus toggle independent of Pin. The active plan and injection preview now
  make it possible to give one or more arcs priority without changing their
  lifecycle. Ready and active cards are presented first, while Parked and
  Archive groups are collapsed below.
- Focused-only injection mode, replacing the ambiguous legacy Active mode; All
  is now labeled All active. Legacy `injectMode: "active"` values normalize to
  `all` for global settings, per-chat overrides, and legacy chat settings while
  preserving settings provenance.
- Optional `activateWhen` notes on parked cards, plus shared Story Planner
  status counts for active, injected, focused, Ready, parked, awaiting, and
  overdue arcs across the Overview and floating badge surfaces.
- Regeneration prompts now include a bounded title-only shelved-ideas block for
  parked arcs. Plan history diffs use readable plan text (including lifecycle,
  notes, and beat states) instead of raw internal JSON, and the beat editor's
  Add action opens a transient draft row that is saved only once it is nonblank.
- Phase 3 regression coverage in `test/story_planner_phase3.test.js` for
  Park/Resume lifecycle preservation and reset behavior, focus and pin
  neutrality for parked/closed arcs, injection-mode migration, status counts,
  history retention, lifecycle presentation, focused-only empty states, and
  parked-note autosave.

### Changed

- All-active full-plan context and narrator injection place focused arcs before
  other selected active arcs. Assertive push language now explicitly prefers a
  focused injected arc when one is available.

### Fixed

- Focus-first ordering is now applied without splitting section headings in
  narrator injection and regeneration context; sections containing focused arcs
  move first while each section remains a single contiguous block. Ready arcs
  remain in their dedicated Ready Now group.
- Committing a new beat draft updates only that row, so the next click or Tab is
  no longer swallowed by a full list rebuild. Re-renders restore unsaved text
  only to the exact same arc/beat control, preventing it from spilling into a
  neighboring beat after concurrent regeneration.
- Lifecycle redraws no longer remember the closed state of an empty section.
  Park and Resume open their destination group and move focus to the moved
  card's inverse action, so cards do not land focused inside a closed section.
- Regeneration now rejects a new arc whose normalized title duplicates a parked
  arc even if the model ignores the shelved-ideas instruction, and the shelved
  prompt projection is capped at 20 records / 3000 characters.
- Overview and floating Story Planner status surfaces report zero injected arcs
  while injection is off, rather than counting arcs selected by the mode.

## [2.8.15]

### Added

- Full Setup beats editor on every arc card. A collapsible `<details>`
  editor lists every beat as its own row with an explicit state label
  (Planted, Skipped, Current, or Upcoming — never color-only), a textarea
  for the beat text, and a full action set: add, edit, delete, reorder
  (move up/down), mark Planted, mark Skipped with an optional reason,
  Undo (restore a Planted beat to pending), and Restore to pending (for a
  Skipped beat). Closes `archive/completed_plans/STORY_PLANNER_ROADMAP.md` Phase 2.
  - Skip and Delete are deliberately separate. Skip keeps the beat as a
    historical record and stores an optional reason (prompted); Delete
    permanently removes the beat after a specific confirmation that says
    so. A blank beat text is rejected with a warning and redirected to
    Delete rather than silently dropping the row.
  - A pending beat cannot be moved in front of a historical (Planted or
    Skipped) one. The data-layer boundary check and the per-row
    `disabled` state on the move buttons agree, and
    `reconcilePatchedBeats` keeps historical beats ahead of pending ones,
    so the only way to cross the boundary is to change that historical
    beat back to pending first.
  - Generate setup beats appears on a manual long-range arc that has
    no beats and is not in the `immediate` section. It is disabled with
    help text that defers the action to the Phase 4 targeted-proposal
    flow; each beatless arc gets its own unique
    `sp-generate-beats-help-<id>` element so the help is described-by its
    own button and never shared as a duplicate id.
  - Accessibility matches the existing contract: every control has an
    `aria-label` or associated `<label>`, state is text (not glyph-only),
    move buttons are disabled rather than hidden when out of bounds, the
    editor `<summary>` and the row action group carry focus-visible
    outlines, and the narrow-layout media query stacks the row grid and
    enlarges the touch targets.
- Tests in `test/story_planner_phase2.test.js`: the add/edit/skip/
  restore/plant/reorder/delete mutation contract; the pending-cannot-
  cross-history boundary; current-vs-future edit age and nudge-mark
  reset; one-snapshot-per-operation history with exact id/order/state/
  reason restore; no-op unchanged edits; the editor markup contract
  (explicit states, named controls, skip reason, deferred generation,
  per-arc help ids); open-editor and focused-row preservation across a
  re-render; and focus landing on the surviving neighbor row then the
  Setup-beats summary across destructive deletes and the final
  Planted-from-strip action.

### Changed

- Beat edits snapshot history once per completed operation, not per
  keystroke. A new `commitBeatEdit()` seam takes the whole proposed
  sequence, reconciles it through the existing record-preserving
  `reconcilePatchedBeats`, and pushes exactly one pre-edit snapshot
  before the store write. Text and skip-reason edits save on blur (like
  the title/body fields), and an unchanged edit is a no-op that writes
  no history step.
- Injection is re-applied only when the narrator-facing projection
  actually changes. Every arc mutation now goes through
  `mutateWithProjectionCheck()`, which compares `buildInjectionBody()`
  before and after and skips `applyPlanInjection()` when the projected
  plan body is unchanged — so reordering pending beats or editing a
  future beat no longer re-registers an identical prompt.
- Changing the current beat resets its age and reminder high-water mark;
  changing a future beat does not. `commitBeatEdit()` fingerprints the
  current beat (`id` + text) and only zeroes `turnsSinceAdvance` and
  clears the arc's nudge marks when that fingerprint changes, so editing
  a later beat leaves the current beat's staleness and reminder state
  intact.
- Focus and expanded-editor state survive a card-list re-render.
  `renderArcs()` captures which beat editors are open and which control
  held focus before swapping the container's innerHTML, then restores
  both: the same control when it still exists and is enabled, otherwise
  the beat's text field, the surviving neighbor row that now occupies
  the deleted beat's slot, and finally the arc's Setup-beats summary as
  the last landmark that survives every beat mutation.
- `advanceBeat()` and `retreatBeat()` now delegate to `setArcBeatState()`
  instead of re-implementing the planted/pending flip, so the strip
  actions and the editor actions share one canonical state transition.
- Plan-history deduplication key captures durable planning decisions
  rather than a text projection. `historyEntrySignature()` now serializes
  a minimal `{ id, title, body, section, status, pinned, focused,
  closeReason, closedAt, createdAt, beats: [{ id, text, state,
  stateReason }] }` shape per arc, so Revert distinguishes beat order,
  text, ids, states, and reasons exactly while ignoring bookkeeping-only
  timestamps that would otherwise mint a meaningless snapshot on every
  automatic aging tick.

## [2.8.14]

### Changed

- Story Planner store upgraded to v2. Beats are now durable records
  `{ id, text, state, stateReason, updatedAt }` rather than a positional
  string array plus a `beatIndex` counter. Progress is carried by the beat
  object itself (`state: 'pending' | 'planted' | 'skipped'`), so no model
  output can transfer planted or skipped state solely by list position. The
  v1 → v2 migration converts every legacy beat string to a canonical object
  with a stable id, marks beats before the old `beatIndex` planted and the
  remainder pending (clamped exactly as the v1 reader did), and drops
  `beatIndex` from the stored shape. Existing v1 plans, history snapshots,
  imports, and backups migrate without losing an arc or its planted progress.
  Closes `archive/completed_plans/STORY_PLANNER_ROADMAP.md` Phase 1.
  - `isArcReady` is now "at least one beat and none pending" rather than
    `beatIndex >= beats.length`; `getCurrentBeat` derives from the first
    pending beat record; `advanceBeat`/`retreatBeat` flip the target beat's
    `state` in place; and `getBeatProgress` returns a derived `{ done, total }`
    for display only.
  - The regeneration merge preserves stored planted/skipped beat objects
    exactly and replaces only pending beats. A pending beat whose text matches
    a stored pending beat keeps its id; a rewritten pending beat receives a
    new id. A Ready arc keeps its entire stored route regardless of model
    output. Closed (resolved/dropped) arcs are excluded from both id and title
    merge identity so a recurring suggestion can never rewrite durable closed
    memory; an incoming arc that reuses a closed id is minted a distinct id
    and carried alongside the original.
  - `takeDueNudges` keys its high-water mark by beat id instead of positional
    index, so advancing to a new beat still resets the nudge multiplier.
  - `removeArc` is now a deliberate forget action: it snapshots the complete
    pre-delete arc list to history before removing, so the pre-delete state
    remains recoverable through Revert.
  - History snapshots use a deep clone (`structuredCloneSafe`) so nested beat
    objects are not shared by reference with the live store; `historyEntryToArcs`
    re-sanitizes restored arcs so a legacy or hand-edited snapshot cannot
    bypass canonicalization.

### Added

- Parked arc status, focus flag, and close metadata. Arcs now carry
  `status: 'active' | 'parked' | 'resolved' | 'dropped'`, a `focused` boolean,
  a `closeReason` string, and a `closedAt` timestamp. Parked arcs neither age
  nor inject; resolving or dropping stamps `closedAt` and stores the reason;
  reactivating clears both. The data model and carry rules are in place for
  the Phase 3 Park/Resume and Focus UI.
- Bounded closed-memory generation projection. Resolved and dropped arcs
  survive any number of full-plan generations (carried when omitted) and are
  presented to the model only in a capped `<closed_story_ideas>` block built
  from close reasons — never their full beat routes — so closed memory reaches
  generation only and never narrator injection, beat reminders, cards, macros,
  or previews.
- Injection-mode cleanup. The legacy `active` inject mode resolves to `all`
  (and is normalized during migration); the radio group is now All active /
  Pinned only / Focused only. Focused arcs sort before non-focused arcs in
  All-active injection and in the full-plan generation prompt.
- Cross-arc beat-id deduplication in backup merge. A hand-edited backup that
  reuses one beat id across distinct arcs now has the later claim reminted so
  every retained beat stays independently addressable. Central validation
  repairs missing and duplicate nested beat ids (`beat-id-minted`,
  `beat-id-duplicate`) according to the existing schema policy and remains
  recoverable.
- Phase 1 regression coverage (`test/story_planner_phase1.test.js`) pinning
  the v2 invariants: migration preserves progress without `beatIndex`;
  duplicate nested ids are repaired centrally; historical beat objects are
  preserved exactly and never transfer state by position; exact pending text
  keeps its id while rewritten text gets a new one; resolved and dropped arcs
  cannot be rewritten by a recurring suggestion; skipped beat markers survive
  serialize/parse/merge without duplicating; Parked arcs neither age nor
  inject while closed memory uses close reasons only; deletion snapshots the
  pre-delete record; and prompt markers never enter portable markdown or
  narrator injection.

## [2.8.13]

### Fixed

- Resolved and dropped arcs are no longer silently lost when the model omits
  them from a regenerated plan. Both are durable user decisions: they are
  intentionally absent from the editable `<previous_plan>` block and represented
  only in bounded closed memory, so an omission can never mean "delete this
  record." The merge now always carries resolved and dropped arcs forward;
  previously a dropped arc was discarded on every omission and a resolved arc
  was retained only when it had progress or protection. Explicit `removeArc()`
  remains the deliberate forget path.

### Added

- Phase 0 regression coverage pinning the current Story Planner behavior before
  the store redesign (`archive/completed_plans/STORY_PLANNER_ROADMAP.md` Phase 0). The fixtures and
  tests establish the invariants the later phases must preserve.
  - Literal v1 compatibility records (`test/fixtures/story_planner_phase0.js`)
    keep beats as strings; `beatIndex` is the only durable evidence that the
    user confirmed a beat as planted, and model output is merely a proposal.
  - `test/plan.test.js`: a regenerated beat list that inserts a new event
    before the retained `beatIndex` cannot inherit planted status; a response
    with only the remaining or only the planted beats cannot make the arc
    Ready; a Ready arc stays Ready and keeps its confirmed route when new setup
    is proposed; a lightly reworded planted beat may duplicate but never gains
    planted status; resolved and dropped records survive omission; a pinned
    arc survives omission and preserves user state while generated fields
    change; and All and Active injection select the same v1 records, motivating
    the later mode cleanup.
  - `test/beats.test.js`: an overdue Ready arc is remindable and `/wt-beat
    resolve` resolves its Ready reference; the card status dropdown reopens an
    arc after a long wait through the shared transition.
  - `test/generation_commit_races.test.js`: a description edit during the call
    is authoritative over the stale model copy.
  - `test/import_export_roundtrip.test.js`: portable Markdown preserves string
    beat text but intentionally carries no ids or progress; status annotations
    alone do not author progress.
  - `test/schema_migrations.test.js`: current v1 string beats and structured
    history are a validation fixed point; both structured and legacy text
    snapshots remain restorable.
  - `test/backup_schema_roundtrip.test.js`: backup merge keeps a current id
    conflict and appends a distinct v1 string-beat record; an empty destination
    receives the complete v1 planner section unchanged; exact restore replaces
    a non-empty destination with the complete fixture.

## [2.8.12]

### Added

- Request-local arc handles on the full-plan prompt. Regeneration now
  prefixes each arc in `<previous_plan>` with a short random marker such
  as `[ARC:k7q]`, minted per request from the non-closed arcs captured at
  generation start. Handles are never persisted and never appear in the
  injected plan, the `{{storyplan}}` macro, or History; stored arc ids
  stay out of the prompt. An arc the model renames but keeps the marker
  on now keeps its id and planted progress. Handles are random rather
  than sequential so the model has no numbering to renumber or extend
  onto new arcs. Closes `archive/completed_plans/STORY_PLANNER_ROADMAP.md` §"Pre-phase
  patch 3".
  - The marker is stripped wherever the model puts it — bolded with the
    name, moved after it, in the body, or on a beat — and matched
    case-insensitively, so it can never become part of a stored title.
  - A handle binds only when it is valid for the request, appears on
    exactly one line, and does not contradict the line's title. A title
    that exactly names a different captured arc wins, so swapped markers
    cannot move planted progress between arcs.
  - A missing, unknown, duplicated, or contradicted handle falls back to
    the title: the line binds to a captured arc only when exactly one
    has that (normalised) title and no handle has already claimed it.
  - Handles are resolved across the whole response before the title
    fallback, and the merge reserves every id-resolved arc before
    matching by title, so the line that kept its marker carries the arc
    even when a marker-less copy appears earlier. Two incoming arcs can
    no longer leave the merge sharing one id.
  - The merge still matches remaining arcs by title, so generation keeps
    working when the model or a custom prompt drops the markers.
  - An arc deleted while generation runs stays deleted even when the
    model renames it: the in-flight tombstone also checks the
    handle-resolved id, not only titles.
  - Both the built-in system prompt and the `<previous_plan>` legend
    (which custom system prompts also receive) explain the marker.
  - Tests in `test/plan.test.js`: handle placement, fallback, swap,
    duplicate and precedence cases in the parser; id reservation in the
    merge; and end-to-end `generatePlan` rename, leak, swap, mid-flight
    add, and mid-flight delete-and-rename.

### Fixed

- An arc added by the user while a plan was generating is no longer
  lost when the response commits. It had no captured identity, no
  progress, and was not pinned, so the rebase merge discarded it; it is
  now protected like an arc edited mid-flight.
- Closed-arc memory is escaped before it is placed in
  `<closed_story_ideas>`, so a title containing a closing tag cannot
  break out of the block.

## [2.8.11]

### Added

- Ready-arc reminders and `/wt-beat resolve`. An arc whose setup
  is complete (all beats planted) now reminds the user after the same
  nudge threshold as waiting beats, so a Ready payoff that sits
  waiting no longer stalls silently. Ready arcs use a separate
  `#ready` nudge-mark namespace so their reminders never disturb
  waiting-beat numbering or marks. `/wt-beat` lists Ready arcs under
  their own heading with stable `R1`, `R2`, … references, and
  `/wt-beat resolve R1` resolves one through the shared `setArcStatus`
  transition — no narrator injection or hidden state mutation. The
  reminder is not an automatic model call; `turnsSinceAdvance`
  continues to age through auto-generation and resets only when the
  current beat changes or the arc is reopened. Closes the Ready-arc
  lifecycle item in `archive/completed_plans/STORY_PLANNER_ROADMAP.md` §"Pre-phase patch
  2"; tests in `test/beats.test.js` (`takeDueNudges` → Ready-arc
  reminder).

### Changed

- Closed arcs no longer inflate regeneration prompts. Resolved
  and dropped arcs are now withheld from the full `<previous_plan>`
  block and sent instead as a bounded `<closed_story_ideas>` memory
  projection — at most 20 arcs / 6000 characters, pinned first then
  most recently updated, with title and close reason only and no beat
  lists. The model still sees what has already paid off and what was
  rejected, but prompt and history growth no longer accumulate with
  every closed arc. The arcs themselves stay in storage and remain
  visible; only the generation projection changes. Closes the
  bounded-memory item in `archive/completed_plans/STORY_PLANNER_ROADMAP.md` §"Pre-phase
  patch 2"; tests in `test/beats.test.js` (`closed regeneration
  memory`).

### Fixed

- The card status dropdown now resets age and reminder marks.
  Reopening an arc through the card's status dropdown previously
  called `updateArc(id, { status })` directly, bypassing
  `setArcStatus` — so a resolved-then-reopened arc kept its old
  `turnsSinceAdvance` and stale nudge high-water mark, suppressing or
  mis-timing the next reminder. Every UI status transition now goes
  through the one `setArcStatus` path that resets age on reactivation
  and clears marks on any status change. Closes the lifecycle item in
  `archive/completed_plans/STORY_PLANNER_ROADMAP.md` §"Pre-phase patch 2".
- **The All-mode injection description no longer claims resolved arcs
  are injected.** The injection-mode radio for "All" now reads "Inject
  every active arc; resolved and dropped arcs are excluded," matching
  what `getArcsForInjection()` already did. The old label ("Inject
  every arc that is not dropped") contradicted the UI's promise that
  resolving stops an arc from being suggested again.

## [2.8.10]

### Fixed

- Regeneration no longer silently resets planted-beat progress. The
  planted prefix is now preserved exactly from the stored arc, and one
  normalized copy of each planted beat is stripped from the model's output
  before the pending route is replaced — so a model that echoes the setup
  beats it was shown cannot duplicate or displace them. The exact stored
  strings stay in the prefix; only the normalized form is used for matching.
  Reproduces and closes the positional-progress cases in
  `archive/completed_plans/STORY_PLANNER_ROADMAP.md` §"Pre-phase patch 1"; tests in
  `test/plan.test.js` (`regeneration progress safety`).
- A model response that omits pending beats can no longer mark an arc
  Ready. When the model returns only the planted prefix (or nothing usable
  beyond it), the stored pending suffix is retained, so regeneration cannot
  complete setup or flip an arc to Ready merely by leaving beats out.
- **Ready arcs ignore model beat output.** An arc whose beats are all planted
  keeps its entire stored route and `beatIndex` regardless of what beats the
  model returns, so a stale response cannot un-Ready or rewrite a completed
  setup.
- Beat-aging is preserved unless the current beat actually changes.
  `turnsSinceAdvance` now resets only when the next beat the model proposes
  differs (normalized) from the stored one; a model that rewords the same
  step no longer silently zeroes the arc's age.
- In-flight deletions and edits are no longer clobbered by a stale
  response. Generation now captures the arc revision at start and rebases
  against the current state when the user changed the plan during the call.
  Arcs deleted while the request was in flight are not recreated from the
  response (an in-flight tombstone, not a permanent ban on the idea), and
  arcs that were materially edited keep the user's version rather than being
  silently overwritten. A title the user re-added as a new arc during the
  call is treated as live, not tombstoned. Covered by `test/plan.test.js`
  (`regeneration progress safety`); see `archive/completed_plans/STORY_PLANNER_ROADMAP.md`
  §"Pre-phase patch 1".

## [2.8.9]

### Added

- Deleted Intentions disclosure in the Interiority tab. The tombstone
  store — permanent user deletions kept so the engine will not re-propose the
  same intention — now has its own collapsible section in-tab. Previously only
  its count was visible on the Overview card and the Tools action.
- Deep links from the Overview cards. The cards' "Open …" buttons now
  land on the relevant section, not just the tab (`data-overview-target`).
  Every Overview link, cards and footer alike, starts the new tab at the top
  of the modal; Knowledge opens the Staging sub-tab; Story Planner scrolls to
  the arc list; Interiority and Deleted-intentions open and scroll to their
  disclosures; Coordinator opens and scrolls to the Generation Coordinator
  disclosure in Settings; Health and Quarantine open the Diagnostics → Health
  and Integrity sub-tabs. Covered by new cases in
  `test/dashboard_pane.test.js`.

### Changed

- Settings sections are collapsible. The six global-settings blocks (API
  Connection, Stable History, Generation Coordinator, Injection Settings,
  Floating Buttons, Per-Tracker Enable) are now `<details>` disclosures
  (`.mwt-settings-disclosure`) with theme-aware summaries and a
  `:focus-visible` ring, replacing the `<h3>` + `<hr>` stack. API Connection
  stays open by default; the rest start collapsed. Save Settings and Sync to
  Modules sit in their own row below all six sections: Save writes every
  section, so it has to stay reachable whichever sections are collapsed.
- Interiority sections are collapsible. Active Intentions, Scheduled
  Intentions, Inner States, Lifecycle History, Per-NPC Controls and
  Recent Thoughts are now `<details>` disclosures (`.mwt-int-disclosure`);
  Active Intentions is open by default, and each section keeps what the user 
  opened or closed when a panel action (wake, done, edit, reopen, …) re-renders 
  the tab. Inter-section `<hr>` rules were dropped in favor of the disclosures'
  own top borders. Covered by `test/collapsible_sections.test.js`.

### Fixed

- Overview card links now land on the relevant section. The "Open …"
  buttons only switched tabs before, so a card for "Deleted intentions" or
  "Coordinator" dropped you at the top of a tab with no sign of what you came
  for. On narrow screens, where the Overview itself scrolls, the tab switch
  also kept the Overview's scroll offset and landed partway down the new tab.
  The new handling (see Added) starts every link at the top, then opens the
  right disclosure/sub-tab and scrolls it into view.

## [2.8.8]

### Added

- Implemented the measurement-only scope of Phase 6 in
  `archive/completed_plans/WORLD_STATE_IMPROVEMENT_ROADMAP.md`. World State injection snapshots now
  report stored and injected estimated tokens per semantic section, separate
  factual/hook totals, final registered payload tokens, outer Budget action,
  and explicit section omission/partial-truncation reasons.
- Extended the existing Diagnostics → Injection tab with the World State
  section-measurement table. Measurements are attached to the frozen snapshot
  of the exact payload registered with SillyTavern rather than rebuilt when the
  panel opens.
- Added Phase 6 regression coverage for factual/hook measurements, hook-mode
  omissions, legacy cap visibility, snapshot transport/copy isolation, and
  diagnostics rendering.

### Changed

- Centralized World State narrator payload construction in
  `buildInjectionProjection()`. Live injection, preview, and the existing
  `buildInjectionPayload()` compatibility API now share that builder without
  changing payload bytes.
- Section measurement now runs only when a live injection records its
  snapshot. `buildInjectionPayload()`, and with it the floating token badge
  (`getTotalTokens()`, every 5 seconds) and the Preview, assemble the payload
  without token counting, so the badge makes one tokenizer call per refresh
  instead of one per section.
- Added `projectWorldStateSections()` to the core World State document module:
  the parts a projection view selects, their separator, and the archived
  sections it excludes. `projectWorldState()` is now a join over it, and
  injection diagnostics attribute tokens from the same parts with exact
  offsets instead of re-deriving the selection rules and searching the text.
  Report output is unchanged; the truncation marker length now comes from the
  shared `TRUNCATION_MARKER`.
- Deferred Phase 6 bounded-selection items 1–7 (priority ranking, semantic
  entry selection, and whole-entry dropping) pending real-use measurements and
  the Phase 7 Gate A decision. Existing factual/hook projections, legacy
  character caps, and the outer cross-module Budget remain unchanged.

## [2.8.7]

### Added
- Enhanced logging for rejected model outputs (World State)

### Fixed

- World State full refreshes were rejected whenever the model wrote an entry
  without a bullet (for example a plain sentence under `## Story Momentum`),
  because the Phase 4 validator treats any unbulleted sentence as roleplay
  prose. Generated output now has these formatting slips repaired before
  validation: outside Current Scene, a one-sentence unbulleted line becomes a
  `- ` bullet at its own indentation, and a bare placeholder line (`None.`,
  `N/A`) is dropped along with a section it leaves empty. Delta refresh
  applies the same repair to the section bodies it generated, never to saved
  sections. Editor and import writes are unchanged.
- Real roleplay leakage still rejects: dialogue, asterisk actions,
  second-person narration, narrative openers, fenced prose, and
  multi-sentence unbulleted paragraphs.
- Roleplay-marker rejections now name the section and the offending line
  (up to three per marker), for example
  `unstructured narrative prose in ## Story Momentum: "…"`. The message
  reaches the console log and the validation retry reminder, so the retry can
  fix the actual line instead of repeating the mistake.

## [2.8.6]

### Fixed

- The World State grounding gate now checks each `Present:` entry name by
  name, the same way Interiority's roster reads it. Previously a bare
  `Present: Mara and Derek` was judged as one label, and the word-level
  grounding rule accepted it off the word "and" — so an invented Derek passed
  strict grounding and still reached the roster. Pinned and alias-approved
  entries are still judged whole, so a real name such as
  `Lord of Blood and Bone` is never split. In soft mode only the entry that
  lost a name is rewritten; every other entry keeps its saved form.
- Strict grounding can now reject output it previously accepted (an invented
  name joined to a real one by "and"), so full refresh and section
  regeneration may use their existing grounding retry slightly more often.
  Delta refresh still discards a strict grounding failure without a retry.
  Grounding remains off by default.

## [2.8.5]

### Changed

- Implemented Phase 5 of the World State reliability roadmap
  (`archive/completed_plans/WORLD_STATE_IMPROVEMENT_ROADMAP.md`): downstream modules now read
  World State through shared core accessors instead of each maintaining its
  own scene parser, and every prompt consumer receives a factual projection
  that excludes hook sections.
- Added consumer-facing World State accessors in `core/metadata.js`:
  `getWorldStateRaw`, `getWorldStateFactual`, `getWorldStateHooks`, and
  `getCurrentWorldStateScene`. Projections are computed at read time so
  legacy and manually edited documents are never rewritten just by being
  read, and `Archive (Stale)` is excluded from every prompt projection.
- Made tolerant Current Scene reads line-safe and indentation-aware, with
  canonical parsed fields taking precedence over stale case variants.
- Kept legacy bare-`and` roster splitting on read while write normalization
  preserves names such as `Salt and Pepper`; comma/semicolon lists and Oxford
  comma conjunctions are still normalized before generated output is saved.
- Unified case-insensitive hook-section matching between projections and
  refresh stripping, and made projection section filters consistent in every
  view.
- Routed Interiority's roster construction and world-time lookup through
  `getCurrentWorldStateScene()`, replacing its private `Present:` and
  `Time:` regular expressions with the shared parser that owns field
  boundaries and Present annotation normalization. The Knowledge-registry
  fallback and alias handling are preserved.
- Routed Chronicle's World State date/time reads (snapshot generation,
  regeneration, and manual entry creation) through `getCurrentWorldStateScene()`
  and switched its `Current World State` context to the factual projection.
- Gave Knowledge's eight World State call sites (evidence capture, psycho
  analysis, continuous capture, ILS backfill, scan, NPC update, NPC enrich,
  and dossier field refresh) the factual projection so Story Momentum, Plot
  Seeds, and Potential Entrances no longer reach factual consumers as
  established context.
- Gave Story Planner the factual projection; its own planning machinery
  already supplies future-facing material.
- Rewrote narrator injection (`buildInjectionPayload`) to place the factual
  view under the continuity header and all hook sections under the
  hook-mode header, using the shared projections for both live injection and
  the Preview modal. The previous private `splitWorldState` helper (which
  only split out Plot Seeds and stripped Archive) is removed in favor of the
  shared contract.
- Made `getTotalTokens()` estimate the same payload `buildInjectionPayload`
  actually injects (factual projection, hook projection, mode-specific hook
  headers, optional structural tags, and the 30,000-character body cap), so
  the floating token badge and budget diagnostics agree with the registered
  and previewed injection.

### Added

- Added Phase 5 regression coverage (`test/world_state_phase5_bugs.test.js`)
  for the non-scene section promotion guard, heading-free legacy scene
  documents, downstream factual-context filtering, narrator hook placement,
  and token-diagnostic parity with the projected payload across all hook modes
  and structural-boundary settings.
- Mirrored the new accessors in `test/stubs/core.js` so the barrel→stub
  alias stays faithful to the real core API.

## [2.8.4]

### Changed

- Implemented Phase 4 of the World State reliability roadmap
  (`archive/completed_plans/WORLD_STATE_IMPROVEMENT_ROADMAP.md`): full refreshes now use the shared
  World State document validator before grounding and commit, while delta
  refreshes, Current Scene regeneration, and Chronicle scene-anchor patches
  validate their complete resulting documents before writing.
- Extended generated-output normalization and grounding to `Current Scene`
  `Present` values. Parenthetical/bracketed annotations and exact duplicates are
  normalized without rejecting legitimate titles or epithets; soft grounding
  removes only unsupported names while preserving order, and an empty roster is
  serialized consistently as `Present: None`. Strict grounding remains
  fail-closed according to each path's existing retry policy.
- Exported the shared validator and scene helpers through `core/index.js`, and
  bumped the synchronized extension version to `2.8.4` in the package, manifest,
  and core version constant.

### Added

- Added Phase 4 regression coverage for full, delta, section, and Chronicle
  validation boundaries; Present normalization and empty-roster handling;
  alias-aware grounding; and strict versus soft grounding behavior.

## [2.8.3]

### Changed

- Implemented Phase 3 of the World State reliability roadmap
  (`archive/completed_plans/WORLD_STATE_IMPROVEMENT_ROADMAP.md`): the fixed default generation
  prompt is now built by a hook-mode-aware `buildDefaultSystemPrompt(hookMode)`
  in `world_state/prompts.js`.
- Rewrote the built-in prompt around the `Current Scene` contract: good/bad
  examples and a byte-for-byte "copy unchanged scalars exactly" rule, a
  ~600–800-word whole-document target (the 2,000-token API allowance is
  retained), preferred item counts as targets rather than truncation limits,
  sparse Key Character States with omission semantics, and durable retention
  rules that keep unresolved promises, debts, obligations, injuries, and
  active consequences until they resolve, expire, or are superseded.
- Hook Mode Off now affects generation as well as injection. The built-in
  prompt omits Story Momentum, Plot Seeds, and Potential Entrances, and
  `stripHookSections` removes any returned or legacy hook sections before the
  checked write on the full-refresh, delta-refresh, and section-regeneration
  paths, and before injection.
- Restricted the Variety control to hook sections. Factual section
  regeneration no longer receives "bolder" instructions or a temperature
  boost (effective variety is clamped to 2), and grounding retries on factual
  sections stay free of creative instructions.
- Updated the Custom Prompt help text to state it fully replaces the built-in
  prompt, that structural checks still apply but compactness guidance is not
  added, and that Hook Mode Off still strips hook sections before saving and
  injection; updated the Hook Mode description to match its new behavior.
- Relabeled strict grounding to "retry once, then discard" so the option
  matches its actual fail-closed behavior.
- Refreshed the Phase 0 token baselines for the smaller default prompt and
  hook-mode-aware generation.

### Added

- `test/world_state_phase3_prompt.test.js` covering the compact prompt
  contract, hook-mode generation/injection/write boundaries, the delta and
  section-regeneration strip boundaries, and the Variety temperature and
  instruction boundary for factual vs. hook sections.

## [2.8.2]

### Changed

- Implemented Phase 2 of the World State reliability roadmap: Chronicle scene
  anchors now pass through a World State-owned, range- and revision-checked
  synchronization boundary instead of writing World State metadata directly.
- Added safe Chronicle date/time normalization for minute-less clocks,
  qualitative times, 24-hour clocks, and `Unknown`, plus compact-location
  preservation and deferred synchronization while World State is busy.
- Added chronology, watermark, pause, consolidation, atomic-history, location,
  qualitative-time, and World State/Chronicle concurrency coverage tests.

## [2.8.1]

### Added

- Phase 0 of world_state_improvement_roadmap.md
  - reusable World State fixtures and corresponding tests
- Phase 1 of `archive/completed_plans/WORLD_STATE_IMPROVEMENT_ROADMAP.md`:
  - a dependency-free shared World State Markdown parser and `Current Scene`
    contract in `core/world_state_document.js`;
  - byte-preserving scene patching, `Present` normalization, structural/default/
    custom validation modes, and factual/hook projections;
  - production-barrel and test-stub exports plus focused contract coverage.


## [2.8.0]

### Added

- **🏠 Overview tab — the unified MWT dashboard** (TODO §3, planned in
  [`archive/completed_plans/overview_dashboard_plan.md`](archive/completed_plans/overview_dashboard_plan.md)):
  one page of everything waiting on you in this chat, and the new
  first tab of the MWT modal.
  - **Status cards** for every module signal — World State staleness
    (messages since refresh, delta counts), Knowledge (pending staging
    items, unread growth evidence), Story Planner (awaiting / overdue
    beats), Interiority (active / dormant intentions, deleted-intention
    records), Budget (injected tokens vs context limit, observe / enforce —
    summary only), Coordinator (running / queued jobs, a "background HELD"
    flag while background work is paused), one compact ❤️ health line per
    module, and quarantined record counts. Every card is a one-click deep
    link into the tab that owns the signal.
  - **Open-and-read refresh model** (the Diagnostics D2 rule) with a 🔄
    Refresh button, and **independently guarded cells**: one broken status
    accessor renders its own "Unavailable" card instead of blanking the
    pane, and the Findings and Tools sections below fail the same way, each
    with its own error line.
  - **🧰 Maintenance**, split per the plan's §4.3.4 decision: a **🔎
    Findings** list (duplicate NPC profiles, profile relink candidates, NPC
    identity-audit guidance) that stays hidden while the audits run clean
    and names its console twin for the full tables, and a collapsed **🧰
    Tools** disclosure holding the two always-relevant clear actions.
  - **Guarded write tools** — the "user-facing UI for the `window.MWT.*`
    console tools" TODO §3 item: profile **prune**, profile **relink**,
    **clear all evidence**, and **clear deleted intentions** each open a
    preview → consequence-stated confirm → apply modal. The prune preview
    mirrors the console dry run (NPC, delete / keep uid, size, entry
    preview) with its caveat that deleted profiles are regeneratable only
    while their evidence remains; unnamed and tied-size duplicate groups
    render as "review by hand" and are never actionable. The relink preview
    shows each link's **other candidates** — relink picks the largest entry
    (newest on ties), so anything above 0 means the duplicates deserve a
    look first. An evidence clear names every affected NPC, warns which
    generated profiles would be left unbacked, and warns that rebuilding
    costs API calls; a deletions clear warns the intentions may be proposed
    again.
  - **Confirm re-checks before writing.** Prune and relink **re-plan from
    scratch** and an evidence clear re-reads its NPC list; if the chat, the
    profile book, or that list changed since the preview, confirm refuses
    with "review a fresh preview" (the backup-restore precedent). On hosts
    that don't expose a chat id, prune and relink still work — the re-plan
    is their guard — while the two clears refuse with an explanation naming
    the console command that still works there. Every write is
    busy-guarded, reports through the modal status bar, and re-renders the
    pane after applying.
- `knowledge/profiles_audit.js` — the profile duplicate/relink audits and
  prune planning (`auditProfiles()`, `planProfilePrune()`,
  `planProfileRelink()`, `auditNpcIdentities()`) extracted from the
  `index.js` console-bridge closures, with planning split from applying so
  the UI can preview a plan without ever executing it. Tests in
  `test/profiles_audit.test.js`.

### Changed

- The MWT modal now opens on 🏠 **Overview** instead of 🌍 World State (plan
  §4.3.1 — a dashboard you must hunt for isn't a dashboard). World State
  keeps its place immediately after it.
- The `MWT.profiles.{list,duplicates,pruneDuplicates,relink}` /
  `MWT.npcs.auditDuplicates()` console bridge is now a thin `console.table`
  wrapper over the shared `knowledge/profiles_audit.js` module, and the
  `MWT.evidence.clear*` orphaned-profile warning shares its check and
  wording with the Overview's evidence clear through `knowledge/evidence.js`
  — one collector, two surfaces. Console output is unchanged; the shared
  functions are pinned by tests.

### Fixed

- `MWT.profiles.pruneDuplicates()` could queue a comment-less profile entry
  for deletion: its "never prune unnamed entries" guard compared `''` with
  `'(unnamed)'` and never fired. The extraction's shared `nameKey()` closed
  it (pinned in `test/profiles_audit.test.js`).

## [2.7.0]

### Added
- Accessibility Slice 5 — cards and relationship views
  (`archive/completed_plans/accessibility_plan.md` §5 Slice 5 / §4.6): labeled zoom-in / zoom-out
  / reset controls on the relationship graph with an announced zoom level
  (also updated by wheel zoom); keyboard node selection (Tab to a node,
  Enter/Space to select, Enter again to open the dossier) with the selected
  node's relationships announced into a live-region summary box; and a
  screen-reader-only graph summary (edge count, node count, types present).
- Relationship NPC/type filters (Slice 5 item 5, same plan): label-associated
  selects narrow the ONE edge set consumed by both the Graph and List views,
  a polite live region (`#kt-rel-filter-summary`) announces the active
  filters plus the visible/total counts, and a filter that selects nothing
  gets its own announced empty state ("No relationships match the current
  filters").

### Changed
- The relationship Graph/List toggle exposes pressed state (`aria-pressed`)
  inside a labeled group.
- NPC and State Tracker card names — and the staging detail's proposal name —
  are real `<h4>` headings (cards keep real action buttons; the card container
  stays non-interactive, so keyboard operation and focus order are native).
- The graph hint now covers the keyboard and List-view paths instead of
  pointer gestures only, while keeping the pinned pointer contracts
  ("Scroll to zoom", drag to rearrange); it also points at the
  keyboard-reachable zoom/reset buttons above it and marks drag-to-rearrange
  as cosmetic-only.
- Relationship, NPC-list, state-tracker, and staging empty states are polite
  live regions (`role="status"`). They render already populated — a node
  inserted with its content is not required to be announced at all — so this
  is best-effort: the role is harmless, and any later text change in the
  region is announced rather than silently redrawn.
- Pointer clicks on graph nodes also mark the node selected, so the summary
  box matches the dossier when the view modal closes.
- Staging proposals are real <button>s with aria-pressed inside a labeled group, not clickable <div>s. Selecting a proposal to review, edit, or Accept/Dismiss singly was the last essential MWT operation with no keyboard path — only the batch Accept All / Dismiss All were reachable — and its selected state was carried by colour alone.

### Fixed
- The relationship graph's zoom level no longer queues one live-region
  announcement per wheel event: the visible percentage is now plain text
  (updated on every zoom change) and announcements moved to a dedicated
  screen-reader-only polite region — the zoom-in/out/reset buttons announce
  their discrete level immediately, while the wheel path debounces to a
  single announcement once the gesture settles (a button press mid-gesture
  supersedes the pending one, and re-rendering the graph cancels it too).
- Changing or clearing the relationship NPC/type filters no longer strands
  keyboard focus on `<body>`: the panel re-render still replaces the whole
  tab, but focus is handed back to the replacement control (the same select,
  re-rendered with its value selected, or the Clear button). The
  `#kt-rel-filter-summary` live region now renders empty and is populated a
  task after the render, so the new counts and active filters are actually
  announced instead of silently redrawn — a node inserted already populated
  is not required to be announced at all.
- Relationship NPC/type filters are cleared on chat change (both the full
  `onChatChanged` sweep and `onChatChangedWhilePaused`) and on a Knowledge
  scope change: a stale filter from another chat or lorebook could otherwise
  hide every relationship in the new one, making valid data look absent
  until the user noticed and cleared it.
- The relationship graph's selected-node summary is announced again: its empty state hid the box with display: none, which removes it from the accessibility tree, so selecting a node flipped the live region from absent to present-with-content in one step — the case assistive tech is not required to announce. It now stays rendered with transparent chrome, and carries aria-atomic like the zoom region.

## [2.6.5]

### Changed

- **Every icon-only control now has an accessible name, decorative emoji are
  hidden from assistive technology, tooltip-only explanations became visible
  help text, form labels are associated with their controls, and the last
  color/emoji-only state indicators gained text equivalents** (Slice 4 of the
  accessibility pass, `archive/completed_plans/accessibility_plan.md` §4.4 and §5; tests in
  `test/accessible_names.test.js` and `test/accessible_names_css.test.js`):
  - Every emoji/symbol-only button across the six module renderers, the
    diagnostics panel, the paused-store banners, and the extensions drawer
    now carries an `aria-label` — the interiority ledger actions
    (✔ done / 🚫 dismiss / 💤 sleep / ✎ edit / ✕ remove / ⏰ wake / 🔁
    reopen / per-NPC control and inner-state rows), the Knowledge growth
    observation/consolidated/override delete buttons, the identity alias
    chip ✕, the settings cog, the Story Planner pin/delete/back-a-beat
    buttons, and the chronicle injection-settings gear. State-dependent
    buttons (the relationship/stance 🔒/🔓 locks, the 📌/📍 pin, the
    notification bell) get state-aware names. Both locks are toggles, so
    their name is the action the press performs — a locked one reads
    "Unlock … (hand back to auto-updating)", not "Lock … (currently
    locked)" — with the state itself still carried by the tooltip.
  - Decorative leading emoji on buttons, headings, badges, and section
    labels are wrapped in `aria-hidden="true"` spans so the accessible name
    is the text, not "sparkle Scan" — the same treatment Slice 2 gave the
    tab labels, now applied across the module toolbars, the global Settings
    tab's section headings and grid labels, and the diagnostics/backup
    banners. A tail of emoji-led controls is still bare and is tracked as
    follow-up work rather than claimed here — including the Knowledge
    State sub-tab's Export/Import/View and its 📊 Evidence / 📋 Copy
    Portrait labels, four World State `<summary>` elements and the
    auto-refresh banner, the two Chronicle ⚙ Settings buttons plus
    📊 Statistics / ★ BASE / ✓ Selecting, three diagnostics copy/run
    buttons, the backup panel's 💾 heading and its two section labels,
    and the interiority add-form Save/Cancel.
    Buttons whose label is restored or rewritten from JS (`textContent =
    '📦 Backfill'` and friends, the Story Planner / World State injection and
    auto toggles' `refreshButtonLabels` rewrites, the auto-generate banner,
    the document-status chip, and the ⚡ Delta / 🔄 Refresh / 🎲 Regenerate
    Section / 🎲 Generate Plan busy-and-restore cycles) go through
    `innerHTML` with the hidden span so the treatment survives every
    interaction, not just the first render. `test/accessible_names.test.js`
    scans both renderers for any remaining `textContent` write that embeds a
    raw emoji, so a regression fails instead of quietly un-hiding the glyph.
  - The Budget tab's module rows carry this too: `BUDGET_MODULE_SPECS`
    labels are emoji-led ("🌍 World State"), so the row headers and all
    three per-input aria-labels were announcing the decorative glyph, and
    the drop-order note joined the raw labels. The pane now splits the
    leading icon from the plain module name, hides the icon with
    aria-hidden, and builds the row header, the priority/soft/hard input
    names, and the drop-order summary from the plain name only. The
    `test/accessible_names.test.js` fixture uses production-shaped
    emoji-led labels, so it can no longer mask the mismatch.
  - The floating button bar — built from `div`s, so nothing was implicit —
    now exposes `role="button"`, `tabindex="0"`, and an `aria-label` on
    every button (and on the collapsed 🌐 hub button), activates on Enter
    and Space like a real button, keeps its `aria-label` in step with the
    dynamic Knowledge pending-proposal title, and hides the countdown
    digits from assistive technology (§4.4: countdowns are never announced).
    The extensions-drawer quick-open buttons carry names too.
  - Title triage per §4.4: settings-field explanations that existed only as
    tooltips became visible help text — the Interiority edit form's
    Priority / in-world expiry / turn-expiry fields gained inline help
    (`.mwt-int-edit-help`), and the Closure Dedup / Max Turns Open dials
    gained the help paragraphs their neighbors already had (the duplicate
    tooltips on Thoughts-every / Grace Period / Max New/NPC / Dormant Poll
    were dropped). Supplementary tooltips on already-named controls stay.
    The Story Planner's All/Pinned/Active inject modes also moved out of a
    `title` on the label: one visible help line under the group — built from
    `INJECT_MODES`, so it cannot drift from `data.js` — carries all three
    descriptions, and every radio references it via `aria-describedby`.
  - `for`/`id` associations: `renderApiSettingsFields` (the shared settings
    renderer behind the global panel and every module panel — nine fields)
    now emits `label[for]` for each control, and the sweep associated the
    Interiority settings dials and inline edit form, the Knowledge settings
    form and relationship/stance add-rows (`aria-label`s on the From/To/
    type/notes inputs, a real `label` for the stance NPC), the staging
    detail's Proposed/Keywords fields, the World State settings fields, and
    the Story Planner settings fields. The global Settings tab followed:
    every injection Depth/Role control, the connection-profile select, the
    button-style select and the coordinator/boundary checkboxes are now
    associated, the four injection group headers became `<div
    class="mwt-label">` (a `<label>` around no control is not a label), and
    the floating-button and per-tracker rows point *both* cells at the row's
    checkbox so its name reads "World State Visible" rather than one of six
    identical "Visible"s. Story Planner and the Knowledge settings form were
    finished the same way. `test/accessible_names.test.js` now scans every
    `<label>` in those three sources rather than spot-checking ids — the
    per-file scan is what caught the gap. The Knowledge renderer got the
    same completion: the State Tracker register row's UID/display-name
    fields and the identity modal's alias/rename/merge inputs gained
    `sr-only` `label[for]`s (their meaning lived only in disappearing
    placeholders), the two Generated Profile textareas are named by their
    visible section headings through `aria-labelledby`, and the per-tracker
    Auto/Always toggles and the dossier field-picker rows switched from
    implicit nesting to unique name/key-suffixed `for`/`id` pairs — after
    which `knowledge/render.js` joined the per-file scan.
  - The inner-state edit form no longer emits a fixed
    `id="mwt-int-state-edit-line"`. Opening a second editor does not close
    the first, so two of them put duplicate ids in the DOM and pointed the
    second NPC's `label[for]` at the first NPC's input; the id now takes a
    per-open counter.
  - No essential state is color- or emoji-only anymore: the diagnostics
    current-scope `●` dot reads as "current —", the ⚠ error badges read as
    "has error(s)", the interiority ✋ manual badge reads as
    "user-authored", the Knowledge orphan ⚠ reads as
    "(orphaned — lorebook entry missing)", and the relationship
    recent-changes ✍️/🤖 origins read as "changed by you"/"changed by
    auto-extraction" — each through a new `.mwt-sr-only` utility (clip
    pattern, still in the accessibility tree) while the visible glyph is
    `aria-hidden`. The relationship collapsible section headers also expose
    `aria-expanded`, and the Knowledge Graph/List toggle and lock buttons
    keep their tooltips alongside the new names (pressed state is Slice 5).
  - `budget/panel.js` — missed by the plan's source inventory — joined the
    sweep: every column header carries `scope="col"` and the module cell is
    a `scope="row"` row header; the per-module priority/soft/hard-cap
    inputs are named ("Chronicle soft cap") and described by their
    column's help; the Priority / Estimated tokens / Budget action /
    Soft cap / Hard cap explanations moved from `<th>` tooltips to a
    visible help block under the table whose ids the headers and every
    input reference via `aria-describedby`; the modeled action's reason and
    displacement note render visibly in the plan cell; the context-limit
    note rides under the usage bar instead of a tooltip; the 🛡/👀/⚠ banner
    glyphs are `aria-hidden`; the truncate result reads "truncates to ~N"
    instead of an arrow-plus-number whose meaning lived in the glyph and
    badge color; and the idle "—" carries sr-only text.
    `budget/panel.js` also joined the per-file label and icon-button scans
    in `test/accessible_names.test.js`.
  - The interiority per-NPC controls no longer render one identical help
    paragraph per NPC with all four dials' `aria-describedby` pointing at
    the whole thing (eight NPCs meant eight copies of the paragraph, and
    every dial announced all four explanations). The four explanations now
    render once under the list, each dial references only its own snippet,
    and each NPC's controls group in a `<fieldset>` named by the NPC
    through `aria-labelledby` — row context without repeating the name in
    every label. The name is referenced rather than held in a `<legend>`:
    a rendered legend sits outside the fieldset's anonymous content box, so
    it takes no part in the flex layout and stacked above the dials instead
    of sitting opposite them (34px → 50px per row, with `flex: 1 1 240px`
    on it inert). Referencing the ordinary name line keeps the committed
    layout exactly — measured identical to the `div` row — and keeps the
    control and boundary-only rows the same shape.
  - Not claimed as automated: real screen-reader pronunciation and
    `:focus-visible` rendering stay in the §7 manual QA checklist, per
    plan §6.5.

## [2.6.4]

### Changed

- **Keyboard focus is now visible without restyling SillyTavern, status
  messages are announced, busy state is owned per control, and motion
  respects `prefers-reduced-motion`** (Slice 3 of the accessibility pass,
  `archive/completed_plans/accessibility_plan.md` §4.3–§4.5 and §5; tests in
  `test/focus_status_motion.test.js` and
  `test/focus_status_motion_css.test.js`):
  - The old bare-element `:focus-visible` rule (`button:focus-visible`,
    `input:focus-visible`, …) is gone — it restyled keyboard focus across
    the whole host page. The shared rule is now scoped to MWT's own
    surfaces: everything under `.mwt-modal`, the `.mwt-btn` / `.mwt-input` /
    `.mwt-textarea` control classes, the floating buttons, and the `kt-`
    panels and modals.
  - Every one of the 19 `outline: none` declarations (knowledge ×10,
    chronicle ×4, story_planner ×4, core ×1) is now paired with a local
    `:focus-visible` outline of clear contrast and a 2px offset — mouse
    focus keeps each surface's custom border treatment, keyboard focus
    always gets a real outline. Two chronicle pairs deliberately repeat
    only the scoped selectors from their baseline rule; no unscoped
    element selectors were added.
  - `setStatus()` now owns a polite live region: the modal status bar ships
    `role="status"` / `aria-live="polite"` / `aria-atomic="true"` from
    `createModal`'s template, `setStatus()` stamps the same semantics on
    legacy shells that predate it, and the Knowledge tab's `#kt-status`
    element carries (and is stamped with) the same contract — results are
    announced exactly once, and nothing fast-changing was made live.
  - New `setControlBusy(control, busy)` helper in `core/ui.js` sets and
    clears `disabled` **and** `aria-busy` in one call, and every async
    action handler across World State, Knowledge (update/enrich/capture/
    psychoanalyze/consolidate/generate/backfill/catch-up/sync), Story
    Planner, Chronicle, Backup/Restore, the Diagnostics report and
    integrity runs, and the paused-store Retry buttons now routes its
    set/clear through it — including error and coordinator-cancellation
    paths, where a forgotten re-enable was previously possible.
  - A `@media (prefers-reduced-motion: reduce)` block (the first in the
    repo) suppresses animation, transitions, and smooth scrolling — scoped
    past `.mwt-modal` to the `mwt-` / `kt-` class prefixes so the floating
    button bar, the auto-refresh countdown badge, and the Knowledge
    staging/growth pulses are covered too. Functional timers are untouched:
    the countdown keeps counting, it just stops animating. The one piece of
    JavaScript-driven motion — the psychoanalyze smooth scroll — is gated
    through a new `prefersReducedMotion()` helper (`core/ui.js`) that fails
    open when `matchMedia` is unavailable; the force-directed graph needed
    no JS gate because its layout is computed synchronously and rendered
    statically.


## [2.6.3]

### Changed

- **Tabs are now real WAI-ARIA tab lists** (Slice 2 of the accessibility
  pass, `archive/completed_plans/accessibility_plan.md` §4.2 and §5; tests in
  `test/tab_navigation.test.js`):
  - New shared `wireTablist()` helper in `core/ui.js` owns the whole tab
    contract — `role="tablist"` / `tab` / `tabpanel`, an explicit
    `aria-orientation`, `aria-controls` / `aria-labelledby` pairs through
    stable ids, a roving `tabindex`, `aria-selected`, and `hidden` on
    inactive panels — with arrow keys that follow the declared orientation
    (Left/Right, or Up/Down for the future vertical Settings navigation),
    Home/End, wrap-around, and automatic activation. Activation only toggles
    attributes on the existing DOM, so panel contents and field values are
    never rebuilt or lost, and listeners bind once per tab bar so repeated
    modal re-renders can neither drop them nor stack duplicates.
  - Both the main eight-tab bar and the seven-item Diagnostics sub-tab strip
    now use the helper instead of their own click handlers; the main bar's
    modal-level click delegation is gone with them.
  - The decorative emoji in all fifteen tab labels are wrapped in
    `aria-hidden="true"` spans, so screen readers announce "World State"
    instead of the emoji character followed by the name. The separator space
    after the emoji survives in the visible label — each label stays
    byte-identical, never a cramped `🌍World State`.
  - The main tab bar's markup and wiring live behind a small render/wire seam
    (`renderMainTabShell()` / `wireMainTabBar()` in `core/main_tabs.js`) that
    `renderModal()` itself calls; `test/main_tabbar_adoption.test.js` drives
    it under jsdom — DOM contract, activation, field-state preservation, and
    repeated renders — covering the main consumer at runtime where index.js
    itself cannot be imported.

## [2.6.2]

### Changed

- **Modals are now real dialogs, with one authoritative close path** (Slice 1
  of the accessibility pass, `archive/completed_plans/accessibility_plan.md` §4.1 and §5; tests
  in `test/modal_accessibility.test.js`):
  - `.mwt-modal-panel` — the dialog surface, not the backdrop container — now
    carries `role="dialog"` and `aria-labelledby` pointing at a stable heading
    id, and the × button has a real accessible name ("Close <title>") instead
    of relying on its glyph.
  - `showModal()` remembers which element opened each modal and moves focus
    into the dialog on open. Every close path — ×, backdrop, Escape, any of
    `hideModal()`'s call sites, and the Knowledge chat-change sweep — now goes
    through one shared close operation that honors the `onClose` veto on every
    path and restores focus to the opener, falling back to the next remaining
    modal or the page body when the opener is gone, detached, or disabled.
  - Tab focus is contained inside the topmost visible modal (wrapping first ↔
    last, skipping disabled controls and controls hidden inside inactive
    panels), and only that modal responds to Tab and Escape — background
    modals no longer intercept either.
  - The modal stack is ordered by most-recently-shown rather than DOM order,
    so with stacked dialogs `aria-modal` and Escape target the dialog you
    actually see. Only the topmost visible panel carries `aria-modal="true"`,
    and that declaration is backed by real inertness: everything else on the
    page is made `inert` while a dialog is open and restored when it closes.
  - `createModal()` gains `closeOnBackdrop` / `destroyOnClose` options, and a
    new `decorateModalShell()` applies the same lifecycle to modal shells
    built by hand. The four hand-rolled Knowledge modals (Growth, Identity,
    Dossier field refresh, and the NPC/State view) now share the one contract
    while keeping their own policies — the Growth modal still ignores
    backdrop clicks deliberately, and the `kt-` modals still destroy their
    node on close instead of hiding and reusing it.
  - `#kt-view-modal` was previously built at two separate sites with no
    Escape handler at either and an unnamed ✕; it now has a single builder,
    an Escape handler, and a named close button.
  - Switching chats with the main modal open used to rebuild the body and
    strand focus on `document.body` — which, with the page now inert behind
    the dialog, would leave the user stuck there. The focused element (or the
    active tab) is now remembered across the re-render and focus is restored
    into the rebuilt dialog. The main tab-bar click handler also moved onto
    the persistent modal node behind a one-time guard, so repeated re-renders
    can neither drop it nor stack duplicates.
  - Both Knowledge chat-change sweeps now close through the shared path, so
    page inertness is restored before the old chat's modals are discarded —
    a bare `remove()` used to leave the rest of the application inert.
  - The inertness behind that claim is now fail-safe rather than
    fire-and-forget; tests in
    `test/modal_inert_guards.test.js`): every inert value MWT changes is
    recorded in a managed map with an exported `releaseManagedInert()`
    rollback; a `MutationObserver` on `document.body` inerts overlays added
    while a dialog is open and releases everything if a modal is removed
    outside the shared close path; a stack-sync failure fails open (inertness
    released, `aria-modal` claims dropped, error logged — the host stays
    usable) instead of freezing the page; and opening is refused while focus
    sits inside a foreign (non-MWT) dialog rather than inerting that dialog
    out from under the user. Elements that were already inert before MWT
    opened keep their own value when the modal closes.

### Added

- **`jsdom` as a dev-only test dependency** (accessibility plan §6.1) and the
  first tests to use it: `test/modal_accessibility.test.js` covers the focus
  trap's exclusion of hidden-panel controls, `aria-modal` on a decorated
  Knowledge shell, Escape-handler reinstall when a reusable modal reopens,
  opener focus restore with a disabled-opener fallback, show-order (not
  DOM-order) stack resolution, and background-modals-can't-trap-Tab.
  `test/modal_inert_guards.test.js` pins the inert fail-safes: recovery
  after a modal is removed outside the close path, inerting of late-added
  body children, preservation of pre-existing inert values, fail-open on a
  stack-sync throw, and refusal to open over a foreign dialog. Full suite at
  the time of writing: 86 files / 2,236 tests, lint clean.


## [2.6.1]

### Changed

- **Knowledge relationship blocks are now a bounded projection of the graph
  rather than a copy of it.** The managed block in each NPC lorebook entry
  rendered every outbound edge with its free-text notes inlined, and automatic
  extraction only ever adds edges — so an NPC's prompt footprint grew with
  their lifetime number of connections and never shrank. One minor NPC measured
  over 900 tokens.
  - Edge **notes are no longer sent to the model**. They stay in the store, the
    relationship editor, and the graph view, where they are evidence for you
    rather than prompt text.
  - Same-type targets **collapse into one clause** — `employee of Derek
    Sandhorn, Ezra Blackwell; subordinate of Gerald Hronec`. No direction is
    lost: every edge already read subject-role-toward-target.
  - The list is **capped at 12 edges / 400 characters**, with a deterministic
    ranking deciding what survives — manual edges before automatic ones, then
    structural salience (family/lover/enemy, then employment and mentorship,
    then ally/rival/friend, then acquaintance/neutral), then name. The
    character cap drops whole edges and re-renders; it never truncates a name.
  - Measured **71% smaller** on the reported minor NPC and **96% smaller** on a
    40-edge major NPC.
  - Rendering is now **deterministic**, which matters beyond tidiness:
    automatic extraction rewrites note phrasing on its cadence, and that used
    to mutate a lorebook entry sitting high in the prompt every cycle. A
    notes-only rewrite now renders byte-identical text, so the sync's
    unchanged-check skips the write and the prompt cache survives.
  - Interiority's per-NPC relationship lines drop notes for the same reason —
    roster filtering bounded that list by cast size, never by note length.
  - `Stance toward {{user}}:` is unchanged, byte for byte. Presets that gate on
    that exact prefix keep working.
  - **Existing entries keep their old blocks until you run "💾 Sync to
    Lorebooks"** in the Relationships tab. Nothing in the stored graph changes —
    the full relationship data, notes included, is untouched.


## [2.6.0]

### Added

- **Interiority lifecycle v2 — the deferred lifecycle substrate** (the
  "Deferred lifecycle work" tier of
  `archive/completed_plans/INTERIORITY_LIFECYCLE_IMPLEMENTATION_PLAN.md` §4 /
  TODO.md §3-F; record shape, retention caps, rollback semantics, and backup
  behavior specified first in
  `archive/completed_plans/INTERIORITY_LIFECYCLE_V2_SPEC.md`). The interiority store
  migrates v1 → v2 with three new containers, all validated and
  quarantine-preserving like the rest of the store:
  - **`lifecycleHistory`** — bounded (150 records), occurrence-specific audit
    trail of completions, drops, expiries, merges, sleeps, wakes, and reopens,
    with engine/user source and a readable reason each (model drop reasons are
    kept verbatim). Deliberately separate from user deletion tombstones: an
    engine-closed plan may legitimately be re-declared later, so closures
    suppress re-proposals only inside a turn window, never permanently.
  - **Conservative cross-turn duplicate comparison** — new engine proposals are
    checked against recent closures for the same canonical NPC (roster-resolved
    identity, Dice token similarity ≥ 0.85 on the action and ≥ 0.7 on the
    trigger, or an exact action with a similar trigger), within the
    `lifecycleDedupTurns` window (default 8, 0 disables). A reopened closure no
    longer suppresses; genuinely different phrasings stay legal (the Tier 1
    prompt contract and capture remain the owners of true paraphrase
    recognition).
  - **`evidenceBoundaries`** — per-NPC watermark of the last successful
    intentions evaluation commit, stamped only after the validating pass's
    scope assertion for roster NPCs that were actually evaluated (strict
    partial failures stamp only the succeeded NPCs; thoughts-only and
    disabled-intentions turns stamp nothing; an explicitly empty threaded list
    stamps nothing). Surfaced in the panel ("last evaluated turn N") and as a
    short `<evaluation_note>` in the prompt when a NPC's evidence is ≥ 2 turns
    stale. The rolling message window itself is deliberately unchanged.
  - **Expiration, split by kind** — in-world `expiresOn` labels ("no longer
    plausible once …") ride the open-intentions prompt, injection line, and
    panel; generation-turn aging (`intentionMaxTurnsOpen`, default 0 = never)
    closes ENGINE entries only — user-authored plans are never auto-evicted,
    and a per-entry `expiresTurn` set from the panel is explicit user intent
    and applies regardless of authorship.
  - **User lifecycle actions + audit UI** — new panel section "Lifecycle
    History" (newest-first, reasons, supersession links, 🔁 reopen, clear) and
    per-entry ✔ mark-done / 🚫 dismiss (no-longer-plausible) controls; ⚠
    duplicate/occasion conflict badges with a one-click merge (supersession
    link recorded); sleep/wake are now audited transitions; ✎ edit gains
    priority (low/normal/high/urgent), `expiresOn`, and `expiresTurn` fields.
    Priority sorts the panel and annotates the narrator injection; the model
    is never asked for any of these fields.
  - **Per-NPC controls** (`npcControls`) — a privacy exclusion that withholds a
    NPC's dossier-derived context (knowledge entry, character core,
    relationships) from EVERY interiority call while leaving intentions
    tracking and the actor/witness rules intact, plus creation-only cost
    dials: `pauseNewProposals`, `cooldownTurns` (armed per accepted proposal),
    and `activeCap` (counts engine-authored active entries only). Existing
    plans are always evaluated while proposals are gated, and nothing is ever
    auto-evicted to meet a cap.
  - **Rollback + backup** — perMessage records gain
    `lifecycleHistorySnapshot`/`evidenceBoundariesSnapshot`; swipe/edit/delete
    restore them with the ledger (engine records from the discarded generation
    truncate; user records survive — the same ownership rule as manual ledger
    entries). Backup merge handles the new containers through the existing
    interiority section (history by id like tombstones; maps current-wins with
    new names added); exact replace is unchanged; exports stamp version 2 via
    the schema registry. Lifecycle events also leave a metadata-only breadcrumb
    in the diagnostics ring (`intention_lifecycle`).
  Completion receipts / structured outcome response fields remain deliberately
  deferred (plan §4: only if failures surviving Tiers 1–3 justify their
  response-schema cost — none have).

- **Completion separated from abandonment grace for interiority intentions**
  (lifecycle plan Tier 3). An `executed` mark may now close an entry that is
  still inside the intention grace period — but only when the entry is
  engine-created and was declared before the story message being evaluated
  (`declaredMsgIdx < msgIdx`), so genuine story time elapsed with the plan
  live. A completed plan no longer lingers in the injection demanding an
  action the story already performed. `dropped` marks keep the full grace
  window; entries declared in the current validation pass (including
  same-message regeneration passes) stay protected even at grace 0, so
  regenerating cannot manufacture eligibility by pumping the age counter;
  manual entries are not engine-executable through the exception (they
  remain closable once genuinely out of grace). Woken scheduled entries may
  complete on their evaluated wake turn — their original declaration index
  predates it — now a pinned policy rather than an age-counter accident.
  Exception-accepted decisions surface in the diagnostics capture as
  `accepted:grace-declared-before`. No persisted state, schema, or backup
  changes.

- **Same-response replay guard for interiority intentions** (lifecycle plan
  Tier 2). `validateAndApply` now deduplicates new intention proposals against
  the pre-mutation `ledgerSnapshot` in addition to the live ledger, so a model
  can no longer execute or drop an entry and re-propose it verbatim within the
  same response (the reported "completed, yet still proposed" failure).
  Rejections surface in the diagnostics capture as
  `rejected:replayed-this-response`. No persisted state, schema, or backup
  changes: cross-turn re-declaration of a completed plan stays allowed, and the
  matching remains exact-string.

### Fixed

- **Same-message `executed` marks can no longer age past the grace gate**
  (interiority). The Tier 3 declaration gate only ran while
  `age < intentionGracePeriod`, but every successful validation increments
  `turnsOpen` — including repeated manual generation of the same message —
  so regenerating one message enough times walked age to the threshold and
  the declaring message's own response could then close the entry it
  declared, with no story message elapsed. The same-message guard is now
  independent of age: an engine entry whose `declaredMsgIdx` equals the
  evaluated message index is never closable in that evaluation, at any age
  and at any grace setting (grace 0 included — matching what the Tier 3
  entry above already claimed). Manual/legacy entries (`declaredMsgIdx`
  null) and out-of-grace completions of older entries behave exactly as
  before. Rejections surface in the diagnostics capture as
  `rejected:same-message`. No persisted state, schema, or backup changes.

- **Replay matching now resolves NPC identity through the roster**
  (interiority). The same-response replay guard compared the pre-mutation
  `ledgerSnapshot`'s npc field as an exact string, while the executed/
  dropped owner check resolves through `resolveRosterName` (alias and
  canonical-name aware). An entry stored or user-edited under an alias
  ("The Vixen" for roster "Mara Vance") could therefore be validly executed
  by its canonical owner's block and then re-created verbatim in the same
  response. `hasDuplicateIntentionIn` accepts an optional roster-resolution
  callback (data.js stays a leaf — the caller supplies the resolver, the
  same pattern as `purgeUserLedgerEntries`), and `validateAndApply` passes
  the turn's roster + alias index, so snapshot ownership matches under the
  same rules that allowed the removal. Names the resolver cannot place keep
  the exact-string rule.

## [2.5.1]

### Added

- Owner-checked executed/dropped IDs for interiority
- Per-NPC accepted-proposal cap (Default 2)
- Opt-in generation-scoped diagnostics capture

### Changed

- New-intentions prompt rule replaced


## [2.5.0]

### Added

- **Context / token budget — the 📊 Budget tab + enforcement engine** (TODO §2
  / PI §P1, the last open P1). Every module had its own token estimate; there
  was no global view of what MWT puts in the prompt and no way to cap it. Now:
  - **`core/budget.js` — the engine, adopted at the ONE seam every
    setExtensionPrompt injection already funnels through**
    (`applyExtensionPromptInjection`). Zero per-module restructuring: World
    State, Chronicle, Story Planner, and Interiority payloads pass through the
    per-chat budget before registration. The hook's contract is
    pass-through on ANY internal failure — a budget bug can never break
    injection itself.
  - **Observe by default; enforcement is an explicit per-chat opt-in.** A new
    chat starts in observe mode where nothing is modified and the Log tab
    records what enforcement *would* have done (`budget_would_truncate` /
    `budget_would_drop` events). Flipping **Enforce budget for this chat**
    enables: module **soft caps** → structure-preserving truncation with a
    visible `[…truncated ~N tokens]` marker (wrapper tags stay closed — the
    cut is inner-only); module **hard caps** → the injection is dropped
    (cleared); the **global hard cap** drops lowest-priority content first —
    an incoming payload displaces strictly-worse-priority registered modules
    (their slots cleared through the same seam) and never displaces an
    equal-or-better priority; if it still cannot fit, it drops and nothing is
    wasted. Default priority follows the TODO's suggestion: World State +
    Interiority first (P1), Chronicle (P2), Story Planner (P3), older/reference
    material last — all editable per chat.
  - **The 📊 Budget tab** (budget/panel.js): estimated tokens per module —
    registered payload tokens for the seam modules (the Phase 2 snapshots,
    never a rebuild) plus Knowledge's stored lorebook total as an advisory
    figure — total vs the selected model's context limit (auto-detected from
    `ctx.maxContext` / the active preset, with a manual override), the
    drop-order model, a pre-send summary line ("1 dropped · 1 truncated ·
    ~800 of 1,200 tokens kept" at current sizes), per-module priority/soft/
    hard caps, the global hard cap, and the enforce toggle. The panel and the
    enforcement seam share ONE planner, so what the panel shows can never
    drift from what enforcement does. Settings live in THIS CHAT's metadata —
    per-project, not global.
  - **`MWT.budget.{status,settings,set,setModule}`** — the console twin of
    the tab.
  - Stated scope (on the panel): SillyTavern's own prompt and Knowledge's
    lorebook entries (World Info keyword activation) are reported, never
    managed — the Health tab's token-kind split, kept honest here.
  - Pinned by `test/budget.test.js` (54 tests: normalization, context-limit
    probes, truncation, drop-order, all three cap families at the planner and
    through the REAL seam, the never-break contract, and the panel's
    collector/renderer/wiring). Suite: 80 files / 2,092 tests green.

## [2.4.1]

### Added

- **The alias list now reaches World State's grounding gate and Interiority's
  matchers** (TODO §1 identity-service follow-up, the `[NEXT]` seam).
  `knowledge/identity.js` (v2.3.0) ships user-approved `aliases[]` that
  `resolveRegistryKey()` honors — but these consumers were still alias-blind:
  - **World State grounding** (`world_state/provenance.js`):
    `groundingGate()` accepts `aliasGroups` and grounds bolded names two ways
    — an approved alias spelling passes outright (user-vouched, exactly like
    a pinned entity, which is also what keeps a rename's old spelling
    grounded), and a canonical name passes when one of its aliases is
    phrase-grounded in the evidence (the alias itself appears — the scan
    window said "The Vixen", the model wrote "Mara Vance" — one person per
    the user's own alias decision).
    Canonical names with aliases but no evidence of any form stay phantoms,
    so the anti-invention gate keeps its teeth. New
    `collectRegistryAliasGroups()` reads the live lorebook-store registry
    (the alias list lives only there — the legacy chat-metadata mirror
    predates the identity service) through a dynamic import, fail-soft, and
    is wired into the full refresh, delta patches, and per-section
    regeneration, collected once per gate pass.
  - **Interiority roster matcher** (`buildSceneRoster`): the registry union
    that rescues in-scene NPCs missing from an incomplete `Present:` line now
    matches each record's aliases as well as its canonical key, and reads the
    live store registry in addition to the legacy chat-metadata mirror — an
    NPC whose scene presence is only ever spelled "The Vixen" reaches the
    roster under "Mara Vance" instead of never getting thoughts/intentions.
  - **Interiority model-output matcher** (`resolveRosterName`): an optional
    alias index adds an explicit-alias step (exact match against the aliases
    the user approved for each roster member; two claimants fail closed,
    mirroring `resolveRegistryKey`) — the step titles and nicknames need,
    since "The Vixen" shares no token with "Mara Vance" and the given-name
    heuristic could never prove it. The orchestrator builds the index once
    per turn (`collectRosterAliases()`) and threads it through
    `mergeSplitResults`, `validateAndApply`, `runStrictCalls`, and
    `getEvaluatedNpcNames` (which now resolves through `resolveRosterName`
    altogether, so fuller heuristic spellings count as evaluated there too).
  - Pinned by `test/alias_matchers.test.js` (35 tests).

### Changed

- Version bump to 2.4.1 (`manifest.json`, `package.json`, `core/version.js`).

### Fixed

- **The alias bridge demands the whole alias phrase, not a word of it**
  (`world_state/provenance.js`). The bridge from a canonical name to its
  alias evidence delegated to the canonical-name word rule ("Aboud"
  grounding "Dr. Aboud") — but nicknames are built out of ordinary words, so
  an alias like "Red Fox" grounded its owner's canonical name off any
  mention of "red" in the evidence, permanently exempting exactly the NPCs
  the user cared enough about to nickname from the anti-invention gate. The
  bridge now matches the alias as a whole phrase (whitespace-flexible,
  case-insensitive), the same phrase-level treatment the outright path
  always had. Pinned by the multi-word-alias fixture in
  `test/alias_matchers.test.js`.
- **Per-section regeneration collects aliases above the guards**
  (`world_state/sections.js`). The gate's alias consultation sat between the
  WORLD-STATE-02 target-section revision check and the write, so an edit to
  the target section landing in that (cold first-load) window was silently
  overwritten. It is now collected with the other pre-flight captures, next
  to the frozen scan window — no await remains between the section guard
  and the write on the first-try path.
- **Both alias collectors fail audibly**
  (`collectRegistryAliasGroups`, `collectRosterAliases`). A bare `catch` and
  the unhydrated store's empty registry read made "the user has no aliases",
  "the knowledge module failed to load", and "the store hasn't hydrated yet
  on this chat switch" indistinguishable — the first refresh after a chat
  switch could silently run alias-blind with nothing in the console to
  explain it. Both failure paths and the empty-registry read now warn.
- **Interiority leftovers**: `_formatRelationshipsForRoster` resolves edge
  targets through `resolveRosterName` instead of an exact lowercase lookup,
  so a legacy or un-repaired edge spelling the old name no longer drops that
  relationship line from the thoughts prompt (lines are emitted under the
  roster's spelling); and `runStrictCalls` threads the turn's alias index
  from `generateForCurrentMessage` instead of rebuilding it — a duplicate
  dynamic import + registry scan per strict turn removed.
- **The full refresh and the delta patch collect aliases above the guards**
  (`world_state/refresh.js`). Per-section regeneration had already moved its
  alias consultation pre-flight, but the full refresh and the delta path
  still collected the alias groups inside the grounding block — AFTER the
  post-generation scope assert. A chat switch while that (cold first-load)
  dynamic import resolved sailed past the assert, and the later revision
  check is not a cross-chat guard when the two chats' documents happen to
  match: the old chat's generated document or patch was committed into the
  new chat. Both paths now collect with the other pre-flight captures
  (gated on the grounding setting), so the await is covered by the existing
  post-generation assert and the registry read is the same chat's as the
  scan window. Pinned by the alias-load chat-switch races in
  `test/generation_commit_races.test.js`.
- **Strict-mode evaluation counting resolves against the full roster**
  (`interiority/generation.js`). The per-NPC evaluation check in
  `runStrictCalls` resolved each answer against its singleton `[name]`
  slice, which defeated the duplicate-alias ambiguity rule: with two roster
  members importing the same alias, each singleton counted the ambiguous
  answer as its own successful evaluation, so both dormant entries could be
  confirmed and awakened even though full-roster validation rejects the
  ambiguous blocks. The answer now resolves against the whole roster and
  counts only when it lands on that loop's member. Pinned in
  `test/alias_matchers.test.js`.
- **Punctuation-edged aliases match again** (`core/context.js`,
  `world_state/provenance.js`, `interiority/generation.js`). Wrapping the
  escaped alias in unconditional `\b`s never matches when the alias begins
  or ends with punctuation — no word boundary exists beside the outer
  non-word character — so approved aliases like "A.J." or "(Vixen)" failed
  both the grounding bridge and scene detection, and the canonical name
  behind them was stripped as a phantom. A new shared `wholePhraseRegex()`
  derives the boundaries from the phrase's actual edge characters (a
  punctuation edge keeps its literal match and accepts a longer neighbour,
  so "A.J." matches inside "A.J.'s"); both the grounding bridge and the
  roster union matcher use it. Pinned by the punctuation-alias fixtures in
  `test/alias_matchers.test.js`.

## [2.4.0]

### Added

- **Central generation coordinator + cancellation model** (`core/coordinator.js`,
  TODO §1 / PI §P1). The five modules each kept their own busy flag — correct
  *within* a module, but nothing stopped World State, Chronicle, Knowledge,
  Story Planner, and Interiority from issuing simultaneous outbound calls
  *across* modules: API rate-limit bursts, several expensive calls after one
  message, overlapping notifications, token pressure. One coordinator now owns
  what is in flight:
  - **Concurrency limits.** Per-module 1 (matching every module's own
    busy-flag contract) + a global cap (`apiMaxConcurrent`, default 2, 1–8,
    read live from the global settings). No head-of-line blocking: a job that
    cannot start never stops an unrelated module's job.
  - **Adopted at the transport seam.** Both `fetchFromApi()` and
    `fetchViaConnectionProfile()` (core/api.js) submit through the coordinator,
    so every module call — including Knowledge's dossier/growth fetches and
    every retry/backoff sequence — is coordinated with zero per-module
    restructuring. A whole fetch-with-retries is one job, so retry storms are
    throttled too.
  - **Priorities + trigger classification.** Manual button/slash-command work
    outranks automatic work when slots free up. The main generation call sites
    now thread `trigger: 'auto' | 'manual'` (World State full/delta refresh,
    Story Planner, Chronicle auto-snapshots via `generateSnapshot(isAuto)`,
    Knowledge state updates via `ktFetchFromApi({ trigger })`; Interiority
    already threaded its triggers).
  - **Dedupe of pending jobs.** A submit carrying a `key` joins an equal-key
    QUEUED job (one run, all awaiters settle together); running work is never
    joined — the module busy flags own that refusal.
  - **Cancellation via AbortController, where the backend supports it.**
    Cancelled queued jobs never start; cancelled running calls abort mid-wire
    in custom-API mode (`fetch(..., { signal })`) and at every
    dispatch/backoff boundary in Connection-Manager mode (`sendRequest` has no
    signal parameter). `retryAsync` never retries an abort. A chat switch
    (`bumpEpoch()` → `onChatScopeChanged()`) retires every stale-epoch job —
    queued copies never spend, running ones stop early — using a three-pass
    sweep so a settle-triggered pump can never start a stale job mid-sweep.
    Cancellations surface to flows as `_mwtCancelled` and are quietly
    discarded (logged, no failure toast/status); the Last-request tab records
    them as `errorClass: 'cancelled'`, not failed.
  - **Unified busy/queued/cancelled/failed status.** `getCoordinatorSnapshot()`
    (JSON-safe job records with wait/duration timings), `coordinator` events
    in the 📋 Log tab ring, `mwt:busy-changed` dispatch on transitions, and a
    console bridge: `MWT.coordinator.status()` (tables running+queued, returns
    the snapshot), `.jobs()` (settled history), `.cancel(module?)` (emergency
    stop).
  - **Optional "hold automatic tracker work while you generate" policy.**
    Global setting `pauseBackgroundJobsDuringGeneration` (default off),
    driven by ST `GENERATION_STARTED` plus ONE canonical terminal event
    (`GENERATION_ENDED` when the build exposes it, else
    `GENERATION_STOPPED`) and depth-counted, so a build that fires both stop
    events for one generation (BUG REPORTS/01_core.md #4) cannot
    double-decrement. Manual work is never held.
  - **Settings UI** (Settings tab → 🚦 Generation Coordinator): the parallel
    cap + the hold-during-generation toggle; saving re-runs the scheduler so a
    raised cap releases queued jobs immediately.
  - **Test seam parity.** The coordinator is a pure module with injectable
    resolvers (`_setCoordinatorResolvers`), re-exported through the
    core/index.js barrel and mirrored in `test/stubs/core.js`
    (`resetCoreStubs()` now clears the singleton). Pinned end-to-end by the
    new `test/coordinator.test.js` (limits, priorities, dedupe, every
    cancellation path, the epoch-based chat-switch retirement, and the
    transport adoption contract). Suite: 76 files / 1947 tests → **77 / 1983**.

### Fixed

- **Coordinator cancellation leaked into stale retries and user-facing
  failures** — three gaps in the adoption of the coordinator above, all
  violating its "cancellation is a quiet discard, never a failure" contract:
  - **Knowledge JSON-recovery retry loops** (`runNpcUpdate`, `runNpcEnrich`,
    `runDossierFieldRefresh` in `knowledge/lorebook.js`) caught the
    coordinator's cancellation errors like parse failures and retried —
    spending a FRESH job at the new epoch (which the chat-scope retirement
    can no longer cancel) on the OLD chat's prompt. Cancellation is now
    rethrown immediately via the shared `isCancellation()` (recognizes both
    the marked `JobCancelledError` and the native mid-wire `AbortError`).
    Pinned by new tests in `test/dossier_field_refresh.test.js`.
  - **World State section regeneration** (`world_state/sections.js`) had no
    cancellation catch, so a chat switch mid-regen rejected through to the UI
    as "Section regen failed". It now quietly returns `null` like
    `refreshWorldState()` / `refreshWorldStateDelta()`, and the 🎲 handler
    reports a neutral "Section regen aborted." info status for every null
    discard. Pinned by a new test in `test/world_state_delta.test.js`.
  - **Knowledge workflow boundaries** (the manual Scan / NPC-Update / Enrich /
    State-Update / Field-Refresh handlers in `knowledge/render.js`, and the
    auto state-update / auto-scan / relationship-extract catches in
    `knowledge/index.js`) reported cancellation as error toasts, statuses, or
    warnings. Each boundary now discards cancellation quietly and stops the
    surrounding auto run (its remaining steps would submit fresh stale-context
    jobs); real errors still surface unchanged.

## [2.3.1]

### Added
- Defense-in-depth tests

### Fixed

- **[P1] Standalone NPC import persisted conflicting identity claims**
  (`knowledge/staging.js` `importNpcs`). The import validated each incoming
  record's *shape* (`checkRegistryRecord`) but never the *combined* registry,
  so an imported record claiming a tracked NPC's `entityId`, or an alias equal
  to another record's canonical name/alias, was committed as-is — both
  conflicting records stayed persisted until the next store hydration
  repaired them. The entity-identity cross-checks (duplicate entity ids,
  alias collisions, malformed merge trails) moved out of
  `validateKnowledgeStoreData` into an exported
  `canonicalizeRegistryIdentityClaims()`
  (`knowledge/schema.js`, same repair semantics: first claim wins, later
  claims are dropped and re-stamped fresh by `saveRegistry`), and the import
  now runs it on the combined registry BEFORE committing, warns per repair,
  and reports the count in the status message. Pinned by new tests in
  `test/import_export_roundtrip.test.js`.
- **[P1] The Growth Profile modal could open into the wrong chat**
  (`knowledge/render.js` `openGrowthProfileModal`). A chat could change while
  the opening awaits (module imports + the profile lorebook read) were
  pending: the chat-change sweeps remove `#kt-growth-modal`, but the modal is
  not in the DOM yet, so the OLD chat's modal was appended into the NEW chat
  and its evidence-editing / Save-to-Lorebook handlers then acted on the new
  chat's stores. The opener now captures the chat scope before the first
  await (`core/scope.js captureScope`) and rechecks it after each await
  (`scopeStillCurrent`), discarding the open on drift. An in-flight singleton
  guard plus a DOM check also stop rapid clicks from stacking duplicate
  `#kt-growth-modal` nodes during the same await window. Pinned by new tests
  in `test/growth_modal_scope.test.js`.


## [2.3.0]

### Added

- **Entity identity + alias management service** (`knowledge/identity.js`, TODO §1 /
  PI §4). Registry names are display state; this adds the stable identity layer
  underneath so renames and merges stop losing history:
  - **Canonical entity ids.** Every registry record now carries an `entityId`
    (`mwt_<time36>_<rand>`), stamped by a lorebook-store schema **v1 → v2
    migration** on load and by `saveRegistry()` on every runtime write, so all
    creation paths converge without code changes. Relationship edges carry the
    same stability: `addRelationship`/`updateRelationship` stamp
    `subjectEntityId`/`targetEntityId`, and a new
    `repairRelationshipEntityNames()` heals drifted edge/map-key names from
    those ids (`MWT.npcs.repairLinks()`).
  - **Aliases & nicknames.** Records carry a user-approved `aliases[]` that
    `resolveRegistryKey()` honors as a new exact-match step — "The Vixen"
    resolves to "Mara Vance" without touching the given-name heuristic.
    Ambiguous aliases fail closed (no entry rather than the wrong dossier);
    the write-time guards and the store validator (repair-severity
    `registry-alias-collision`) keep aliases collision-free.
  - **User-approved renames** (`renameEntity`): rekeys the registry, the
    relationship map + edge targets (ids unchanged — that's the point),
    stances/sources, the evidence map, and per-field dossier watermarks; swaps
    the old spelling out of keywords; and relabels the lorebook + profile
    entries through a new label-verified `relabelLorebookEntry()` seam
    (`writeToLorebook` would have detached a genuine rename as a "stale uid").
    The old name stays as an alias, so existing references keep resolving.
  - **User-approved merges** (`mergeEntities`): folds a duplicate identity into
    another with KEEP semantics (survivor's uid/type/stance win, pointers
    adopted only where absent), a `mergedFrom` audit trail on the record,
    evidence merged under namespaced ids so consolidated → raw quote-receipt
    links survive verbatim, relationship edges re-pointed with the existing
    provenance discipline, and the absorbed name kept as an alias. The
    absorbed lorebook entry is reported for manual deletion, never
    auto-deleted.
  - **UI + console surface.** A ✏️ **Identity** button on every NPC card opens
    a panel showing the entity id, alias chips (add/remove), rename, and
    merge-into with confirmation. Console: `MWT.npcs.rename(npc, newName)`,
    `.merge(keep, merge)`, `.addAlias`, `.removeAlias`, `.entityId`,
    `.repairLinks()`.
  - **Schema v2 validation.** `entityId`/`aliases`/`mergedFrom` and edge entity
    ids are optional-but-validated; duplicate entity ids and alias collisions
    repair with the raw values preserved; the v1 → v2 migration also carries
    the `[MWT:store]` ghost scrub forward (v1-era books reach the chain without
    running v0 → v1). Tests in `test/entity_identity.test.js` (28 tests); the
    affected hydration/migration/backup assertions were updated to the stamped
    v2 shapes.

### Changed

- Version bump to 2.3.0 (`manifest.json`, `package.json`, `core/version.js`).

## [2.2.0]

### Added

- **Relationship "Recent Changes" tracking + detailed toast, and a collapsible
  stances list** (Knowledge → Relationships tab). Automatic relationship
  extraction used to announce counts only ("+2 relationship(s), ~1 updated") —
  the toast never said WHO changed or TO WHAT, and there was no way to review
  what the cadence had done after the toast faded. `applyExtractedRelationships`
  (`knowledge/relationships.js`) now returns a `changes` array with one record
  per applied mutation (edge added/updated with from→to, type, and previous
  type; stance set with the NPC, stance, and previous stance), and the
  completion toast names the first three changes with a "+N more" tail. The
  records also land in a new **🕘 Recent Changes** collapsible section on the
  Relationships tab (newest first, 🤖 auto / ✍️ you origin badges, ages, Clear
  log) — manual edits there (add/update edge, set/clear stance, remove edge) are
  logged too, so the panel is a full session audit. The log is session-scoped
  runtime state (`relRecentChanges` in `knowledge/state.js`, capped at 40,
  cleared on chat change) and deliberately NOT persisted: every lorebook-store
  field is schema-validated and carried by the backup/restore merge planner,
  which a review list doesn't justify. Formatting lives in one shared
  `describeRelationshipChange()` so the toast and the panel can't disagree.
  The per-NPC **stance rows are now behind a "Stances toward {{user}} (N)"
  collapsible header** (collapsed by default, count badge, remembered per
  session) — with a large NPC cast they previously pushed the graph and edge
  list far down the tab. Tests in `test/relationship_extract.test.js`.

- **Per-field / partial dossier refresh for Knowledge NPCs** (TODO §3 "F —
  Per-field / partial dossier refresh"; source: user ticket, cross-ref PI §3
  World State delta mode). Dossier fields go stale individually — an NPC's
  agenda moves on, their appearance changes — but until now the Update path
  always re-examined the whole entry. Major NPCs in Dossier Mode now have a
  **🎯 Fields** button that opens a per-field picker: each dossier section
  (Role, Where to Find, Appearance, Voice, Background, Personality, Read on PC,
  Current Agenda, Secrets, Canon Lock, Image Tags) is listed with its current
  value and a staleness chip driven by a new per-field watermark
  (last-updated timestamp + message count, stored in the
  `knowledge_tracker_counters` chat-metadata store value the same way World
  State's `deltaStatus` rides its store — no schema change). "Select stale"
  pre-checks every stale field (the bulk "refresh stale fields" action) and
  "Refresh selected" asks the model to re-derive ONLY the chosen fields
  (new `DOSSIER_FIELD_REFRESH_PROMPT` + `runDossierFieldRefresh`), staging the
  merged result in the normal review pipeline — everything not selected is
  preserved byte-for-byte. Both ownership boundaries are enforced in the
  sanitizer AND on the response: `canon_lock` is user-authored canon and is
  never model-refreshed, and `personality` is excluded for NPCs with a growth
  evidence file (`hasEvidenceFile`) so the evidence/growth "split-brain"
  partition (NPC_GROWTH_BLUEPRINT.md) is preserved. Accepting any dossier-mode
  proposal (update, enrich, scan merge, field refresh) now stamps field
  watermarks, so staleness stays honest; removing an NPC cleans them up; the
  picker modal is dropped on chat switch like the view/growth modals. New
  module `knowledge/dossier_status.js`; tests in
  `test/dossier_field_refresh.test.js`.

### Fixed

- **Identity service hardening — four fixes pinned by new tests in
  `test/entity_identity.test.js` and `test/canonical_identity.test.js`:**
  - **Lorebook identity checks now recognize explicit registry aliases.** The
    label checks in `writeToLorebook` (KNOWLEDGE-01), `writeProfileToLorebook`,
    `relabelLorebookEntry`, `loadEntryContent`, and the adopt-before-create
    backstop (`findEntryUidByNpcIdentity`) compared labels through the
    given-name heuristic only — so after an arbitrary rename ("Mara" →
    "The Vixen"), a staged update still spelled "Mara" treated the correctly
    relabelled uid as a stranger's and minted a duplicate entry, and a failed
    relabel left the old-labelled entry unreachable despite the alias. A new
    registry-backed tier (`registry.js resolvesToSameRegistryRecord` /
    `isSameNpcByName`) accepts user-approved explicit links (key or alias)
    ahead of the heuristic; given-name matches keep being judged against the
    caller's population (book labels), so same-given-name strangers still fail
    closed. `reconcileRegistry`'s verification uses the same rule, so
    "verified here" still means "loadable there".
  - **Rename/merge can no longer cross chat scopes.** The registry,
    relationships, evidence, and dossier watermarks are rekeyed synchronously,
    but the lorebook relabels and the relationship-block sync crossed awaits
    and re-resolved the book names afterward — a chat switch mid-flight let
    the remaining work target the newly active chat's books. Both operations
    now capture the scope and BOTH book names before any mutation, relabel
    the captured names only, and re-verify the scope
    (`core/scope.js scopeStillCurrent`) after every await, dropping the
    remaining lorebook work with an explanatory warning on drift.
  - **Refused evidence writes are no longer reported as successes.**
    `saveEvidenceMap()` now returns a checked result for every refusal
    (`store-paused` / `invalid-store` / `store-replaced` / `validation-fatal`
    / `quarantine-refused`), and `renameEvidenceFile()` / `mergeEvidenceFiles()`
    propagate it (`save-refused:<why>`) so a rename/merge warns that the
    evidence stayed under its old name instead of silently stranding it. A new
    `canRekeyEvidence()` preflight also refuses the rename/merge BEFORE the
    registry is rekeyed when the evidence store cannot accept writes —
    evidence-less NPCs are never blocked.
  - **Merges no longer create self-relationships.** Edges between the two
    merged identities (`Sophie → Sophie Simpson` and the reverse) and a
    pre-existing self-edge on the absorbed record used to become
    `survivor → survivor` edges in every managed block;
    `mergeRelationshipIdentities()` drops them (counted as `edgesDropped`).
    A pre-existing self-edge on the SURVIVOR predates the merge and is kept.

- **Per-field dossier refresh + paused-chat follow-ups** (each pinned by new
  tests in `test/dossier_field_refresh.test.js`): the 🎯 Fields picker's
  "nothing new" detection borrowed the Update path's null-check idiom, but
  `DOSSIER_FIELD_REFRESH_PROMPT` *echoes* unchanged values instead of
  returning null — so an ordinary no-change refresh staged a byte-identical
  diff and the nicer "marked re-verified" branch (the one that stamps the
  watermarks fresh) almost never fired; change detection now compares the
  merged entry against the current one. The run flow's two shortcut exits
  called `modal.remove()` directly, leaking one document-level Escape listener
  per refresh run — they now go through the opener's `cleanup()`, the modal
  carries `_cleanupKeyHandler` (the core/modal.js convention), and both
  chat-change sweeps detach it too. `deleteDossierFieldStatus` skipped the
  Part 6 pause guard its stamp sibling has, so removing an NPC while the
  counters store was paused would validate and commit an unprepared store
  value — deletes are write seams too (same contract as `saveEvidenceMap`),
  and that refusal branch now has test coverage. Double-clicking 🎯 Fields
  before its awaited lorebook read resolved stacked two picker modals with
  the same id (button disabling for the open, plus a singleton guard).
  `onChatChangedWhilePaused` also reset everything except the session
  relationship-change log — the one thing `onChatChanged` flags as
  "actively misleading" when stale — it is cleared with the same stroke now.

- **Relationship change-log polish** (tests in
  `test/relationship_extract.test.js`): a notes-only edge update (same
  relationship type, new notes) rendered as "Mara → Jonah: friend (was
  friend)" — the "(was X)" tail now only appears when the type actually
  changed, letting the notes fall through instead. Removing an NPC from the
  registry silently wiped its relationship edges and stance with no entry in
  the 🕘 Recent Changes panel, against its "full session audit" claim — the
  wipe (and the stance clear beside it) is now logged like every other manual
  mutation, and the per-field watermark cleanup beside it is wrapped so a
  bookkeeping throw can never fail the removal itself.

## [2.1.1]

### Fixed

- **Off-Screen Events cross-module fallout** (the three v2.1.1
  items; each pinned by new tests in `test/strip.test.js`,
  `test/interiority.test.js`, and `test/recent_scan_exclude.test.js`):
  - **[P1] Invisible execution has no receipt and will repeat**
    (`interiority/prompts.js` `INJECTION_HEADER`). When no Off-Screen Events
    module existed, the narrator was told to "let it happen invisibly
    off-screen" — nothing entered chat history, Interiority had no evidence
    to mark the intention executed, and the injection demanded it again every
    turn. The header now requires the narrator to CREATE the details block
    ("Off-Screen Events") when absent and log the completed action in it:
    the log line is the machine-readable execution receipt the evaluation
    prompt already recognizes, so the execute → evidence → close loop always
    closes. Invisible execution is now explicitly forbidden.
  - **[P1] Rich Thoughts can read sealed off-screen events**
    (`interiority/prompts.js` `buildThoughtsSystemPrompt`). Preserving
    Off-Screen Events blocks changed what the split-thoughts call sees, but
    its prompt still treated all of `<recent_messages>` as shared witnessed
    history — every roster NPC could react to sealed events. The INPUT
    PARTITION rule now states the block is sealed: a logged line happened
    only for the acting NPC and any NPCs the line explicitly names as
    witnesses. The unified prompt's witness rule was aligned to permit the
    acting NPC as well (the old "named as witnesses" wording sealed the
    actor's own action from the actor).
  - **[P1] Shared preservation can contaminate Knowledge ledgers**
    (`core/strip.js`). The shared sanitizer's off-screen exception exposed
    the sealed block to Knowledge, whose scan/update/enrichment prompts have
    no actor/witness semantics — an unwitnessed event mentioning another NPC
    could be recorded as knowledge that NPC learned. Preservation is now an
    explicit per-consumer option (`preserveOffScreen`, default `true`), and
    every Knowledge call site (lorebook scan/update/enrich windows, growth
    evidence capture + quote verification) passes `false` so the sealed block
    strips like any other details block. World State, Chronicle, Story
    Planner, and Interiority keep ingesting the block by default.
- **Manual 🔄 Refresh no longer fans out into N sequential LLM calls for users
  who never enabled delta mode** (`world_state/refresh.js`). The chunked
  catch-up upgrade (v2.1.1) fired for EVERYONE whose refresh watermark had an
  uncovered gap — with shipped defaults (deltaMode off, autoRefresh off), one
  🔄 click after a long roleplay session could chain 8–12 uncapped full
  generations with no opt-out and no per-pass progress. The upgrade is now
  gated on `isDeltaModeEnabled()`: delta users keep the honest gap replay,
  while the default profile keeps the plain one-click/one-generation refresh
  over the `maxScanMessages` window it configured. Catch-up runs are
  additionally capped at 8 generation passes per run (delta users included) —
  the stop is honest (each pass stamps the watermark where its chunk ended)
  and a status message says to click Refresh again to continue the replay.
  Pinned by new tests in `test/world_state_delta.test.js`.
- **The intentions-only split-call prompt now carries the off-screen
  partition rule** (`interiority/prompts.js`). The actor/witness rule lived
  only in the thoughts branch, but `runSplitCall` runs intentions as its own
  call whose message window still preserves the sealed Off-Screen Events
  block — so "NEW INTENTIONS REQUIRE CURRENT EVIDENCE" could read an
  unwitnessed off-screen log line as a valid motivating event for any roster
  NPC (the same leak class the thoughts side sealed). The partition rule is
  now shared by both branches. Pinned by a new test in
  `test/interiority.test.js`.
- **Automatic relationship extraction now strips its evidence window**
  (`knowledge/relationships.js`). It read the last 50 settled messages raw —
  every `<details>` block included, sealed off-screen log included — making
  it the one Knowledge call site that did not pass
  `{ preserveOffScreen: false }` (an unwitnessed off-screen meeting could
  seed a false relationship edge). It now strips like every other Knowledge
  call site, `core/strip.js`'s consumer list reflects it, and the test stub
  mirrors `getRecentMessages`'s `strip`/`preserveOffScreen` options. Pinned
  by a new test in `test/relationship_extract.test.js`.
- **Delta patch protocol round-out** (`world_state/delta.js`):
  - `buildRefreshStatusDelta`'s JSDoc no longer claims `msgIndex` is "current
    chat length" — it is the stable-history end (the whole point of the
    watermark fix).
  - `parseDeltaPatch` matches every marker regex against the trimmed line: an
    indented `### UPDATE:` used to die as a preamble error while an indented
    `### NO CHANGES` parsed fine. Indented unknown ALL-CAPS markers are still
    rejected.
  - `applyDeltaPatch` re-inserts a previously-omitted section at its canonical
    `SECTIONS` position instead of appending it at the document's end, so
    patched documents no longer drift from template order until the next full
    reconciliation.
- **Guard + UI polish**: `refreshWorldStateDelta` also refuses while a
  catch-up loop is active, mirroring `refreshWorldState`'s guard (defensive:
  the loop currently never yields between passes, but one added `await` would
  open the gap). The ⚡ Delta button's `finally` re-derives its disabled state
  via `updateArchiveButtonState()` instead of unconditionally enabling — the
  editor-pre-sync refusal early return no longer leaves it clickable on an
  empty document.

### Changed

- All references to a temporary bug-list working file were removed from code
  comments, test titles, and this changelog — the file was never part of the
  repository, so every citation was a dead pointer. Each comment now carries
  its rationale inline (e.g. "the frozen-evidence rule", "the
  watermark-preservation rule").

## [2.1.0]

### Fixed

- **Delta mode hardening** (bugs found in the §3-F review pass):
  - **The delta scan is now built from the refresh watermark, not the latest
    `maxScanMessages`** (`getMessagesSinceForScan()` in
    `world_state/refresh.js`). Previously an on-demand ⚡ Delta after a longer
    gap silently omitted the oldest unseen events and then stamped the
    document as freshly updated — hiding the gap forever. When the whole
    unseen interval cannot fit inside one scan budget (message count OR the
    20k-character cap), the delta declines BEFORE spending a call: scheduled
    runs fall back to a full refresh in the same cycle, manual runs get a
    `DeltaPatchError` pointing at 🔄 Refresh.
  - **Refresh watermarks record where the scan actually ends.**
    `deltaStatus.lastRefreshAtMsg` now stamps the stable-history end
    (`getStableHistoryEnd()`) for full refreshes, deltas, and section regens —
    not chat length, which includes the configurable in-flight tail that is
    never scanned. `deriveDocumentStatus()`/`getDocumentStatus()` compare
    like-for-like, so the in-flight tail no longer counts toward staleness.
  - **Manual edits keep their status.** `refreshWorldStateDelta()` previously
    only checked that a baseline digest existed; since the ⚡ Delta button
    pre-persists live editor changes, an edited document could pass, get
    patched, and receive a fresh digest covering the whole document —
    appearing merely delta-updated although its manual content was never
    reconciled. The precondition now compares digests: manual runs are
    rejected with a pointer to the full Refresh, auto runs escalate to one
    (same policy as `planAutoRefresh`'s `manual-edits-since-refresh`).
  - **Partial updates no longer clear the manual signal.** New
    `buildPartialRefreshStatus()` (`world_state/delta.js`), used by both the
    delta writes and section regeneration, stamps a fresh digest ONLY when the
    incoming document still matched its previous refresh digest. When other
    sections carry manual edits (or the document is a legacy import with no
    baseline), the old digest is kept — the document keeps reporting ✏️
    manually edited until a full refresh reconciles it — while the refresh
    kind, watermark, and reconciliation cadence still advance.
  - **Patch markers can no longer leak into section content.**
    `parseDeltaPatch()` recognizes protocol-looking ALL-CAPS markers BEFORE
    body accumulation (inside operations too, not just in preamble position),
    rejects `### NO CHANGES` mixed with any operation (before, between, or
    inside one), rejects content attached to `### REMOVE`, and rejects
    duplicate operations for the same section. The delta OVERRIDE prompt now
    states those rules explicitly so first-attempt compliance improves.
- **Delta mode + refresh follow-up fixes** (each pinned
  by new tests in `test/world_state_delta.test.js`):
  - **[P1] Section regeneration no longer advances the global watermark**
    (`world_state/sections.js`). It reconciled exactly ONE section but stamped
    `lastRefreshAtMsg` at the stable-history end, so the next delta started
    after that point and permanently skipped messages that had changed OTHER
    sections. A partial update now re-stamps the PREVIOUS watermark; the next
    delta re-scans the intervening messages cheaply (at worst answering
    "### NO CHANGES" for the already-regenerated section), and a full refresh
    or catch-up advances the watermark as usual.
  - **[P1] The oversized-gap fallback now actually covers the skipped
    interval** (`world_state/refresh.js`). It used to call a plain full
    refresh, which reads only the latest `maxScanMessages` and then stamps the
    document reconciled through the current scan end — permanently hiding the
    oldest unseen messages. A full refresh now detects when the last watermark
    sits before the sliding window's start and upgrades itself to a chunked
    CATCH-UP (`runCatchUpWorldStateRefresh`): the unseen interval is replayed
    through the model oldest→newest in budget-sized passes (each ≤20k
    characters, each pass building on the previous document), and every pass's
    checked write stamps the watermark where ITS chunk ended — partial
    progress is honest, and a failed later pass never stamps over the
    remaining gap. A message too large for any window is handled by the
    truncation-with-marker rule of the round 3 group below.
  - **[P2] Grounding now checks the exact window the model saw**
    (`world_state/refresh.js`). The delta patch was generated from the
    watermark-derived scan window, but the grounding gate re-read the sliding
    latest-N window after the API await — messages arriving mid-await could
    push the oldest evidence out of the re-read, stripping or rejecting
    legitimate patch content. Validation now uses the generation window
    verbatim (the full refresh and section regeneration freeze their scan
    text before the first await for the same reason — retries, grounding,
    and catch-up passes all reuse it).
  - **[P2] A valid zero watermark goes stale again** (`world_state/delta.js`).
    A full refresh in a short chat legitimately records stable-history end 0;
    treating 0 as "no watermark" left `msgsSinceRefresh` null forever, so the
    document never reported stale as settled messages accumulated. The
    missing-digest branch already distinguishes never-refreshed documents, so
    the difference is now computed from zero normally.
- **Catch-up honesty fixes** (each pinned by new tests
  in `test/world_state_delta.test.js`):
  - **[P1] A message too large for any window is scanned truncated, never
    skipped-and-stamped** (`world_state/refresh.js` `nextCatchUpChunk()`).
    When one message's scan line alone exceeded the 20k-character budget, the
    catch-up advanced `to` past it without including any of its content — the
    following pass/status write then stamped a watermark beyond that message,
    and the document could report fully reconciled despite never processing
    it (a console warning is not coverage). The chunk now carries the
    message's leading portion with an explicit partial-coverage marker
    (`[…partial message — … leading portion only]`), so the model reconciles
    what fits and can see the coverage was partial; progress no longer
    depends on stamping over unscanned content.
  - **[P1] Catch-up replays a frozen target, not a moving one**
    (`world_state/refresh.js` `runCatchUpWorldStateRefresh()`). The loop
    recomputed the stable-history end after every API pass, so messages that
    kept settling while a long catch-up ran extended the target and queued
    additional full-generation passes with no fixed upper bound. The target
    end is now captured once when the catch-up begins (the live end can only
    ever LOWER it, if the chat shrank mid-replay); messages settling
    afterwards stay beyond the final watermark and are covered by the next
    (cheap) delta cycle.

### Added

- **Low-cost delta mode for World State** (TODO §3-F; source:
  `archive/audits/Potential_Improvements.md` §3). Full refreshes are expensive —
  auto-refresh now has an incremental mode that asks the model ONLY for the
  sections that changed and applies a strictly validated patch.
  - **New module `world_state/delta.js`** (leaf, mirrors provenance.js):
    the patch protocol (`### UPDATE: <Section>` / `### REMOVE: <Section>` /
    `### NO CHANGES` — parsed and validated against the canonical section
    list; unknown sections/markers, empty bodies, and any tampering with
    `## Current Scene` are rejected), the delta prompts (strict OVERRIDE block
    on the normal system prompt, `### Previous World State` + recent messages
    user message), and the document-status bookkeeping.
  - **Document status surfaced in the UI** (PI §3's ask): a chip next to the
    toolbar word count shows 🟢 fully reconciled / 🟡 delta-updated (×N since
    full) / ✏️ manually edited / 🔴 stale relative to chat / ⚪ empty. Manual
    edits are detected by digest comparison (`captureRevision`) against the
    last refresh's committed digest — every out-of-band write path (manual
    Save, import, revert, editor debounce persist) is covered without hook
    calls. `getDocumentStatus()` is exported from `world_state/index.js` for
    the diagnostics console / future dashboard.
  - **Periodic full reconciliation**: after `deltaReconcileEvery` (default 5)
    consecutive partial updates — deltas AND section regens, which now stamp
    the status too — the next scheduled refresh is a full one. Scheduled runs
    also route to full when there is no document yet, no refresh baseline
    (imported/legacy), or manual edits are pending. A patch that fails
    validation twice escalates to a full refresh in the same cycle instead of
    leaving the document unfreshened.
  - **Same guard discipline as the full refresh** (`refreshWorldStateDelta` /
    `runScheduledWorldStateRefresh` in `world_state/refresh.js`): busy flag,
    settings check, paused-store decline, scope assert after every await,
    same-chat revision guard, grounding gate on the patched document (strict
    discards / soft strips; no extra retry — cost is the point), and ONE
    checked write carrying text + history snapshot + status atomically.
    Status rides the store as `deltaStatus` (unknown-key passthrough — no
    schema change; backup/restore carries it automatically). New `removeSection()`
    in `world_state/data.js` (twin of `replaceSection`) backs `### REMOVE`.
  - **Settings + UI**: `deltaMode` (off by default), `deltaReconcileEvery`,
    `deltaStaleAfterMsgs` in a new "⚡ Delta Refresh (Low-cost Mode)" settings
    block, plus a ⚡ Delta toolbar button for on-demand incremental updates.
    Tests: `test/world_state_delta.test.js` (52 tests).


## [2.0.0]

### Fixed

- **Five Part 7 follow-up bugs** (found in post-Part 7 review; each pinned by
  new tests in `test/settings_schema.test.js` and
  `test/secondary_persistence.test.js`):
  - **[P1] Duplicate `mwt_uuid` stamps no longer alias messages**
    (`interiority/data.js`). A non-empty stamp was trusted without checking
    whether another message already owned it, so `getOrCreateMsgKeyForIndex()`
    handed two messages the same `mu-*` key and `buildKeyToIndexMap()`
    silently kept the last one — exactly the collision UUIDs exist to prevent
    (`validateMessageUuids()` detected it with no production caller). The
    seams now enforce first-owner-wins: the first occurrence keeps the stamp,
    a later duplicate is restamped with a fresh UUID at the write seam and
    reported once per session (`schema_repaired`, code
    `message-uuid-duplicate`); reads (`getMsgKeyForIndex`) fall back to
    `send_date` for a non-owner duplicate, and `buildKeyToIndexMap()` maps a
    duplicate `mu-*` key to its first occurrence only.
  - **[P2] Invalid JSON in a settings record now produces its diagnostic
    event** (`core/settings.js`). `JSON.parse` ran before validation and the
    outer catch only logged a console warning, so a truncated localStorage
    record fell back to defaults with no `schema_settings_invalid` event.
    Parse failures are now converted into a content-safe structured finding
    (new `settings-record-unparseable` code in `core/settings_schema.js`),
    deduplicated once per session per code like every validator finding —
    on both the main-key and the legacy-key paths.
  - **[P2] Legacy reads no longer silently downgrade future-version
    settings** (`core/settings.js`). The one-time legacy migration stamped the
    current version and wrote the record merely because `getSettings()` ran —
    a v99 record could become v1 on a read. The migration is now skipped
    entirely for `future-version` results, matching the main-key path's
    §12 no-silent-downgrade guarantee (a deliberate save remains the ordinary
    downgrade path).
  - **[P2] Global settings reads are validated** (`core/settings.js`).
    `getGlobalSettings()` returned the raw persisted object — unvalidated, and
    leaking the persistence-internal `schemaVersion` marker to injection
    placement, panic gating, API fallback, and diagnostics. It now routes
    through a dedicated settings manager (the shared canonical accessor):
    root/version validated, fail-open findings, marker stripped. Its defaults
    catalog is deliberately empty — consumers distinguish "user set a global
    value" from "not set" (the global-wins depth precedence), so the accessor
    must not materialize type-defaults; the field-level catalog stays with the
    manager index.js uses to save.
  - **[P2] Knowledge edit-history findings are reported**
    (`knowledge/lorebook.js`). `validateHistoryRecords()` findings were discarded
    (`getHistory()`/`pushHistory()` kept only `.data`), so no
    `schema_quarantined` event ever fired despite the Part 7 diagnostics
    claims. Findings now surface once per session per store+code, and an
    unparseable key reports the root finding instead of vanishing into a bare
    catch. The dedup is keyed on the STORE as well as the code because history
    keys are namespaced per book AND per uid (`kt_history_<lorebook>_<uid>`) —
    deduping on the code alone (the single-key float-position pattern) would
    let the first malformed record silence every other corrupted key for the
    session, reinstating most of the gap this fix closes.
- **The all-message thought render no longer re-scans the chat per key**
  (`interiority/render.js`). The duplicate-stamp guard added to
  `getMsgKeyForIndex()` made it O(chat) per call, and
  `renderAllThoughtBlocks()` invoked it once per perMessage key after
  having already resolved key → index through `buildKeyToIndexMap()` —
  O(keys × chat) per CHAT_CHANGED render (~14ms at 5000 messages / 1500
  keys). The loop now hands the key it already resolved to
  `renderThoughtBlockForMessage(idx, key)` (new optional second parameter;
  omitted → resolved from the index exactly as before). One deliberate
  display-only semantic: a legacy `sd-*` entry whose message also owns a
  stamped uuid now renders under the key that resolved it instead of being
  hidden by the re-resolve preferring the (possibly empty) `mu-*` key. The
  one-time migration loop (`migrateIndexKeys`) keeps resolving per legacy
  key — it runs once per chat and only pays the scan for messages that
  already carry stamps.
- **`getGlobalSettings()` JSDoc no longer overstates the copy**
  (`core/settings.js`). It claimed "a fresh copy — never the live persisted
  reference", true at the top level only: `validateStoredSettings` assigns
  non-scalar values by reference and the manager's spreads are shallow, so
  nested objects (`bookBindings`, `activation`) are shared references into
  the persisted record. The doc now says so and tells callers to copy a
  nested object before writing to it — nothing relied on the old wording.
- **Three second-round review bugs** (re-review of the fixes above; pinned by
  new tests in `test/settings_schema.test.js` and
  `test/secondary_persistence.test.js`):
  - **[P1] Global settings field types are now validated**
    (`core/settings.js`). The canonical accessor's deliberately-empty
    defaults catalog left `validateStoredSettings` with no scalar type
    catalog, so malformed present fields passed through unchanged — a
    hand-edited `injectionMasterOff: "false"` (a truthy string) silently
    stopped every module via `injectionAllowed()`, with no finding.
    Validation defaults are now separated from public default-merging: the
    real field-level catalog (new exported `GLOBAL_SETTINGS_DEFAULTS`, now
    also the single source of the Settings tab's defaults in `index.js`)
    validates present fields through two new `createSettingsManager` options
    (`validationDefaults` + `resetToAbsent` in `core/settings_schema.js`:
    numeric strings coerce, an unusable value is treated as *not set* — so
    nothing materializes and the absent-field precedence contract holds).
    Schema-event dedup also moved from per-manager to per-STORE, so the two
    managers reading `merged_world_tracker` no longer double-report the
    same store+code.
  - **[P2] Invalid float-position JSON now reports its finding**
    (`core/ui.js`). `JSON.parse` failures bypassed `validateFloatPositions()`
    and returned `{}` from a bare catch — `mwt_float_positions` was the one
    secondary store still silently swallowing an unparseable record. A parse
    failure now reads as the fatal root result
    (`float-positions-root-not-object`, surfaced once per session through
    the severity-mapped event) before the empty live view is returned —
    the same promise settings and Knowledge edit-history already make.
  - **DATA_SAFETY_GUIDE recovery steps corrected.** The backup `sections`
    entries are wrappers, so a recovered record's `path` applies beneath
    `sections[store].data` (`knowledgeStore` uses `storeVersion`) — the old
    wording could lead users to place the record next to `data`, where
    restore silently ignores it. The recovery-clear commands are also now
    documented as chat-local only: Knowledge records embedded in lorebooks
    need `includeKnowledgeStore: true`, which empties every currently
    hydrated book's embedded container (un-hydrated books keep theirs).

### Added

- **Schema validation + migrations — Part 7 (final): secondary persistence,
  documentation, and the 2.0 release** (design §2.2/§11 of the schema
  validation plan — the coverage pass over everything MWT owns that is NOT
  a chat-metadata/lorebook store, plus the release decision).
  - **Settings schema/version support — `core/settings_schema.js`** (pure,
    same structured-issue vocabulary as the store validators). Every
    settings record read through `createSettingsManager()` — global and all
    five module managers, automatically — is now validated and versioned:
    the persisted copy carries an internal `schemaVersion` marker stamped
    on save (never leaked into `getSettings()`, whose
    `{ ...defaults, ...saved }` contract is unchanged); reads are
    non-destructive (the stored record is the recovery copy) and repairs
    converge on the next save. Policy is deliberately FAIL-OPEN where a
    store would fail CLOSED: settings are config, not chat data — an
    unreadable record falls back to defaults with a finding, a
    future-version record is read as-is and never rewritten by a read
    (§12's no-silent-downgrade rule; a deliberate save on the older build
    is the ordinary, field-preserving downgrade path), type mismatches
    repair (numeric strings coerce, unusable values reset to default,
    booleans are never coerced from strings), and unknown keys are
    retained. No raw record is embedded in issues — settings can carry API
    keys, and the storage itself is the recovery copy. A manager can
    override via the new `schema: { version, validate }` option.
  - **Secondary local-storage + message-UUID validation —
    `schema/secondary.js`** (pure; the one owner of §2.2's remaining
    bullets: `mwt_float_positions`, `kt_history_*`, and `msg.extra.mwt_uuid`
    stamps). Policy is read-side repair in the same issue vocabulary:
    validators return the canonical live view, the stored raw value is
    left untouched, and no prose is embedded in findings (edit-history
    content is user prose). Wired at the seams: `core/ui.js
    loadFloatPositions()` drops invalid entries and retains
    unknown-button ones (the next drag rewrite converges the key);
    Knowledge edit history (`knowledge/lorebook.js getHistory()/
    pushHistory()`) filters malformed records on read and stops copying
    them forward on the next push; and Interiority's UUID seams
    (`getMsgKeyForIndex` / `getOrCreateMsgKeyForIndex` /
    `buildKeyToIndexMap`) now validate stamps before trusting them — a
    malformed `mwt_uuid` is treated as absent (send_date fallback) or
    restamped, so garbage keys like `mu-123` can no longer address a
    message. `validateMessageUuids(chat)` is the read-only diagnostic for
    malformed/duplicate stamps.
  - **Diagnostics visibility** — the §9.3 event set gained
    `schema_settings_invalid` (a stored settings record was unreadable and
    its module fell back to defaults; settings fail open, nothing pauses)
    and the Part 7 seams reuse `schema_repaired`,
    `schema_blocked_future_version`, and `schema_quarantined`. Which event a
    secondary-persistence finding reports as follows its SEVERITY, via the
    shared `schemaEventForSeverity()` in `core/schema_status.js`: a
    QUARANTINE or a FATAL root drops the record from the live view with the
    raw left in storage (`schema_quarantined`), but a REFERENCE finding — a
    dangling entry that is RETAINED, like a saved position for a button id
    this build no longer has — reports as `schema_repaired`, because logging
    it as a quarantine would tell the user data was set aside for recovery
    when nothing was removed. Every finding is reported ONCE per session per
    store+code — `getSettings()` is a hot path and history reads are frequent,
    so the ring is never flooded — and all of them surface in the 📋 Log tab /
    Copy Report like every other schema event.
  - **Documentation** — README's "Data safety in MWT 2.0" section and
    DATA_SAFETY_GUIDE.md updated from "planned" to shipping (including the
    new settings/local-storage coverage); the Diagnostics guides note the
    new log events; BACKUP_RESTORE_DESIGN.md notes that the
    not-backed-up browser-local records now carry validation coverage; the
    main TODO ticks the schema subsystem off.
  - Coverage: `test/settings_schema.test.js` (32 tests — the pure
    validator, version stamping/refusal, the no-leak contract, event
    dedupe, legacy migration) + `test/secondary_persistence.test.js`
    (22 tests — the three validators, float/history convergence, and the
    UUID seams), plus `core/settings_schema.js` and `schema/secondary.js`
    added to the static purity guard in `test/schema_engine.test.js`.
- **The 2.0 version decision** — per the plan's versioning note ("Only
  Part 6 changes runtime behavior… decide the version at Part 7"), the
  Part 6 runtime cutover earns the major bump: `package.json`,
  `manifest.json`, and `core/version.js` move to **2.0.0** together. What
  the 2.0 data layer means for users, in plain language, is
  DATA_SAFETY_GUIDE.md.

## [1.8.6]

### Added

- **Schema validation + migrations — Part 6: the runtime chat-metadata cutover**
  (design §7 of the schema validation plan — the step that makes the schema
  manifest authoritative at runtime; the risky part everything before it made
  survivable).
  - **`schema/runtime.js applySchemaLoadGate()`** — the §7.4 synchronous flow,
    run on EVERY startup (before the five `init(null)` calls) and chat change
    (inside the `CHAT_CHANGED` handler, after `bumpEpoch()`, adding **no
    await**): the pure fast gate classifies every present chat-metadata store,
    `prepareStore()` runs the migrations for prepare stores, and the migrated
    data, the manifest version stamp, and any quarantine additions land in the
    SAME `chat_metadata` object behind ONE persist call (§7.3 — a dropped
    debounced save re-runs idempotently and can never leave "manifest says v1,
    data is v0"; a throwing persist is recorded via `schema_persist_failed`,
    never fatal). A READY chat writes nothing — the §7.2 fast path adds no
    save. Blocked stores (future version, unreadable root, quarantine
    container refusal, manifest from a NEWER MWT) pause ONLY their module and
    keep the untouched original as the recoverable state; a healthy later load
    clears a stale pause.
  - **A paused module declines its own work (§7.4)** — `core/event_router.js`
    takes an injected decline predicate (events are never globally queued or
    discarded; the declined module logs why); the World State / Chronicle /
    Story Planner / Interiority injection seams clear the slot instead of
    reading unprepared data; and the six write seams (World State, Chronicle,
    Story Planner, Interiority, Knowledge counters, Knowledge evidence) refuse
    while paused, so no module write validates an unprepared value at the
    current version and silently replaces it (the §12 downgrade).
  - **`core/schema_status.js`** gained the Part 6 decline checks —
    `isStorePausedForCurrentScope()`, `isModulePausedForCurrentScope()` (the
    router's predicate, handling every module-key spelling), and
    `isStoreWriteBlocked()` — plus the §7.5 privileged-preparation window that
    lets exactly the runtime gate's conversion write pass the pause it exists
    to clear.
  - **`runSchemaPreparations()`** — the §7.5 privileged path for deferred
    stores: Interiority's chat-dependent legacy per-message key conversion
    moved off its own `queueWork` (`init()`/`onChatChanged()`/
    `onMoreMessagesLoaded()` — a queued recovery job would be declined by the
    very pause it exists to clear) into orchestration that opens the
    privileged window, runs the conversion, and re-runs the gate — a clean
    result commits data + manifest atomically and resumes the module; a
    surviving deferral stays a visible **preparing** state. Scope-guarded with
    Knowledge's epoch-first semantics, so a chat switch mid-conversion
    discards the re-gate and the new chat re-derives.
  - **`registerSchemaGateRetryHandlers()`** — the §5.4 Retry button now works
    for every chat-metadata store: Retry re-runs the gate and the privileged
    preparations, and keeps the banner up when the block survives.
  - **Lazy compatibility writes retired**: Chronicle's `getSnapshots()` and
    Story Planner's `getArcs()` never persist from a read path anymore (the
    gate owns the persisted repair); both keep their in-memory read fallbacks.
  - Coverage: `test/schema_runtime_gate.test.js` (22 tests — startup,
    chat-switch sync, §7.3 one-save atomicity, per-store blocking, deferral +
    privileged conversion, chat-switch discard, persistence failure,
    idempotent re-runs, decline/write-seam guards, Retry) and the static
    purity guard extension in `test/schema_engine.test.js` (no pure schema
    module may import the runtime orchestration).

### Fixed
- **A paused module's chat-change handler was skipped ENTIRELY, leaving the
  previous chat's prompt injection active in the blocked chat** (the CHAT_CHANGED
  dispatch in `index.js`). Those handlers also perform scope-independent
  cleanup — clearing the old injection, cancelling auto-refresh/auto-generate
  and editor-persist timers, dropping Interiority's DOM thought blocks, and
  resetting transient UI state — so switching from a healthy chat to a blocked
  one kept the healthy chat's World State / Chronicle / Story Planner /
  Interiority prompt riding along. Each module now exposes
  `onChatChangedWhilePaused()`: exactly that safe half (the injection
  appliers' paused branch clears the slot), with zero reads of the blocked
  store — the hydration half stays skipped exactly as before, and the resume
  initializers still own the post-Retry re-hydration. Coverage:
  `test/paused_chat_cleanup.test.js`.
- **A Retry could resume stores whose owning modules were never
  re-initialized** (`schema/runtime.js`). One `applySchemaLoadGate()` run can
  resume several stores at once (repairing a future-version manifest makes
  every affected store ready), but the Retry wrapper only re-ran the resume
  initializer for the store whose button was clicked — the other modules
  stayed unpaused with the stale in-memory state their skipped chat-change
  hydration left behind, and their next event persisted it over the repaired
  data. The retry handler and the §7.5 re-gate now snapshot the paused set
  before the run and run every resumed store's initializer afterwards (the
  run-once-per-pause-generation memo keeps each owning module to a single
  re-hydration). Coverage: the multi-resume Retry test in
  `test/schema_runtime_gate.test.js`.
- **Resuming several stores of ONE module re-initialized it once per store id,
  overlapping the same re-hydration** (`core/schema_status.js`). The run-once
  memo for resume initializers was keyed by store id, but index.js registers
  the module's `onChatChanged()` for every store the module owns — so a gate
  run resuming Knowledge's two chat-metadata stores (with `knowledgeStore`
  resuming in the same window through its own path) invoked the same
  asynchronous reset/hydration once per store id, and the overlapping starts
  raced to rebuild the same in-memory state. The memo is now keyed by the
  OWNING module — once per pause generation per module — so whichever store
  ids a resume reports, and however many paths observe it, the module
  re-hydrates exactly once. Coverage: the same-module resume tests in
  `test/schema_runtime_gate.test.js` and `test/schema_status_surface.test.js`.
- **Manual World State generation still bypassed the pause**
  (`world_state/refresh.js`, `world_state/sections.js`). The Refresh button,
  `/wt-refresh`, and `regenerateSection()` reach their API-spending choke
  points without the event router's decline predicate, so a paused store was
  read and one or more API calls spent before the checked write finally
  refused. Both choke points now refuse first — auto refresh declines
  silently, manual paths throw the same repairable "paused for this chat"
  error the other modules use. Coverage: `test/schema_pause_bypass.test.js`.
- **Manual Knowledge scans still ran while the module was paused**
  (`knowledge/index.js`). `/wt-scan` (`triggerScan()`) and `scanAndAccept()`
  bypass the router without checking any of the module's three pause states:
  a blocked lorebook store was scanned through its blank placeholder, and a
  counters/evidence-only pause still let `scanAndAccept()` modify lorebook
  entries. Both entry points now refuse up front — `triggerScan()` throws the
  repairable error, `scanAndAccept()` returns its empty "nothing happened"
  array — before reading state or spending the API call. Coverage:
  `test/schema_pause_bypass.test.js`.
- **A PARTIAL module resume consumed the resume-initializer run-once memo too
  early** (`core/schema_status.js runStoreResumeInitializer()`). One Knowledge
  store resuming while a sibling stayed paused for the same chat ran the
  module's `onChatChanged()` initializer immediately — re-hydrating against
  the still-blocked sibling — and marked the module-keyed run-once memo, so
  when the final store later resumed WITHOUT a new pause transition the memo
  suppressed the required re-hydration and the module kept stale in-memory
  state (its next event would persist it over the repaired store). The
  initializer now runs — and the memo is only consumed — when NO store of that
  module remains paused for the current scope; a sibling paused for another
  chat/scope never defers (the pause registry is per chat/scope). Coverage:
  the partial-resume tests in `test/schema_status_surface.test.js`.
- **The NPC Growth modal survived a chat switch** (`knowledge/index.js`).
  Both chat-change paths removed only `#kt-view-modal`; `#kt-growth-modal` is
  independently appended to `document.body` and kept displaying the previous
  chat's evidence and profile — and on an unpaused destination chat its
  still-live handlers could save that old profile or edit evidence against
  the new chat's stores. Both `onChatChanged()` and
  `onChatChangedWhilePaused()` now remove it (pure DOM removal — the paused
  half still performs no store read). Coverage: the modal-drop tests in
  `test/paused_chat_cleanup.test.js`.
- **Continuous capture still bypassed the pause guard**
  (`knowledge/growth.js runContinuousCapture()`). The lower-level choke point
  every capture path flows through (Capture's delta pass, the auto cadence,
  Catch Up) was exported without `refuseIfGrowthPaused()`, so a direct caller
  could read the paused stores and spend the API call before the evidence
  write seam refused the result — the same false-success
  ("Capture complete: +1 observation" over a write that never landed) these
  guards exist to prevent. The guard now fires first, before the
  settings/registry reads; the automatic path is still declined by the router
  before it ever gets there. Coverage: `test/schema_pause_bypass.test.js`.

## [1.8.5]

### Added

- **Schema validation + migrations — Part 5: the visible paused state, diagnostics,
  and recovery export** (design §5.3/§5.4/§9 of the schema validation plan; lands
  before the Part 6 runtime cutover so the state the cutover can produce is
  already visible when it first occurs).
  - **`core/schema_status.js`** — the ONE owner of the paused-store state
    (§5.4): `pauseStore()`/`resumeStore()` plus a per-store Retry seam, so the
    module banner, 🗂️ Scope & storage, ❤️ Health, and the console can never
    disagree about the reason. ONE user notification per chat/scope — never
    repeated toasts. §9.3 schema events (`schema_store_paused`,
    `schema_store_resumed`, `schema_quarantine_cleared`, …) go through
    `recordSchemaEvent()`, whose detail allowlist makes "store/version/count
    metadata, never user prose" a structural guarantee.
  - **Knowledge lorebook hydration now pauses visibly** (`knowledge/store.js`):
    a blocked hydration (future store version, corrupt store JSON, failed book
    load, unpersistable migration) pauses `knowledgeStore`; the red banner in
    Knowledge's own tab carries the reason plus **↻ Retry** (re-runs hydration —
    privileged orchestration, not queued module work) and **⬇ Download recovery
    data**. A later load of BOTH books resumes the store — one book hydrating
    can never clear the other book's pause. New read-only accessors
    `peekStoreData()` / `getHydratedBooks()` / `clearStoreQuarantine()`.
  - **🗂️ Scope & storage** gained a **Schema status** section (§9.1): per
    registered store — stored vs. current version, the pure fast-gate
    classification (ready / will-migrate / blocked / unknown), whether a
    migration was persisted, the quarantined-record count, the Knowledge
    lorebook store's hydration + version, and the SAME pause reason the module
    banner shows. Read-only by contract. Console twin:
    `MWT.diagnostics.schemaStatus()`.
  - **🛡️ Integrity** enumerates its per-store rows from **`schema/registry.js`**
    (§9.2 — never a second list), validates the **Knowledge lorebook store when
    reliably hydrated** (a dim not-checked row otherwise — never a finding), and
    reports structured **issue codes × count @ path** alongside the reason
    strings (`backup/validate.js validateSectionWithIssues()` — one validation
    pass feeds both shapes).
  - **❤️ Health** rows carry a ⛔ PAUSED badge with the banner's exact message,
    and a paused-module banner leads the pane.
  - **Recovery export + confirmed clear** (§5.3, `backup/recovery.js`):
    **"⬇ Download recovery data"** in the Settings → Backup panel (and on every
    paused-module banner) exports every quarantined record — chat-local
    container plus each hydrated book's embedded container, deduplicated — as a
    `mwt-quarantine-export` JSON with store/path/reasonCode/raw
    record/sourceVersion/detectedAt/fingerprint: enough metadata to repair a
    record externally and re-import it through the validated Backup → Restore
    path. The clear is console-only by design, with a literal confirmation
    token: `MWT.recovery.clear({ confirm: 'CLEAR' })` (per-store filter and
    embedded-container clearing opt-in); `MWT.recovery.status()` /
    `MWT.recovery.export()` complete the namespace.
  - The 📋 Copy Report gained a **Schema status** section (safe output: metadata
    by construction, redaction-gated). Coverage:
    `test/schema_status_surface.test.js` (65 tests).

### Fixed
- **Character/chat scopes resolved the WRONG books in Schema status,
  Integrity, and the recovery export** (the `resolveKnowledgeBooks()`
  identity source, now in `knowledge/scope.js`). The two-book resolver was
  fed the `core/scope.js` identity flavours — whose `getCharacterIdentity(ctx)`
  requires a context argument (called with none it ALWAYS returned null →
  character scope fell back to inspecting the GLOBAL books) and whose
  `getChatIdentity()` returns `{ chatId, characterKey, groupKey }` with no
  `.key`/`.name` the explainer reads (chat scope mis-resolved the same way).
  Schema status and Integrity therefore inspected the global books under a
  character/chat scope, and — once the recovery export's fail-closed §5.3
  guard consumed the same resolver — every export under a non-global scope
  would have blocked forever on global books the chat never hydrates. The
  resolver and the `explainBookResolution()` mirror it builds on now live in
  `knowledge/scope.js` beside `resolveBookNames()` (so `backup/` no longer
  imports from a UI panel module — diagnostics and backup both import
  downward), using knowledge/scope.js's zero-arg `{ key, name }` identity
  helpers. Coverage: the character-scope export test in
  `test/schema_status_surface.test.js` (every suite previously exported only
  under `scope: 'global'`).
- **Schema status banner: healthy Knowledge books never counted as ready**
  (`diagnostics_panel/schema_status.js`). `totals.ready` summed only the
  chat-metadata store rows, so two loaded books rendered beside "✅ Schema
  status: 0 ready · 0 to migrate · 0 blocked" while `blocked` DID count a
  failed book — a book could appear on the blocked side of the banner but
  never the ready side. A loaded book now counts as ready; it is at the
  current version by construction (hydration migrates and persists before the
  slot hydrates — an un-persistable migration blocks the load), which is also
  why "to migrate" deliberately gains no book term.


## [1.8.4]

### Added
- Diagnostics: every captured API call now records **what caused it**. The
  `api_call` telemetry carries a `trigger` (`message_received` / `swipe` /
  `edit` / `manual` / `slash_command`, plus a `:dormant_poll` suffix for the
  §20 poll's second call in the same turn) and `panic` — the state of the
  master switch at the moment the request *fired*, not when it returned. The
  Last-request tab shows both, with ⛔ next to a trigger whose request left
  while the panic switch was already on.
  Why: a "panic is on and Interiority is still spending tokens" report could
  only be diagnosed by subtracting `durationMs` from `at` and lining the result
  up against neighbouring `injection_applied` timestamps to infer the entry
  point. Interiority has five entry points with three gating rules, and two of
  them (💭 Generate and `/wt-thoughts`) pass `force: true` and bypass the panic
  gate *by design* — so "a call fired during a panic window" is not by itself a
  bug, and the trigger is the whole diagnosis. `panic` separates a gate leak
  (request left after the switch was on) from a call that was merely still in
  flight when the user flipped it.
- Interiority: a gated generation now records a `generation_blocked`
  diagnostics event naming its trigger. Previously a panic window produced no
  interiority evidence at all, so "the gate held" and "the module never ran"
  were indistinguishable in a user's screenshot.
- Covered by `test/interiority_trigger_telemetry.test.js` (every entry point
  stamps its own trigger, and the trigger never changes behaviour) and new
  cases in `test/api_diagnostics.test.js` (fire-time panic capture, trigger
  absent for modules that don't report one).
- Prompt for Knowledge Tracker enforcement: plans/intentions were being entered as knowledge ledger items
- Prompt for Interiority enforcement: Regards knowledge_ledger as background information, not to be reused as intentions


## [1.8.3]

### Fixed
- Added a panic gate for interiority to stop it from making API calls on swipe. Note: The Generate button CAN still make calls while panic is active.
- Knowledge Tracker: relationship graph "Scroll to zoom" (and background-drag
  panning) never visibly worked. `wireRelationshipGraphInteractions` seeded its
  pan/zoom state from `svg.viewBox.baseVal.w/.h`, but `SVGRect` exposes
  `width`/`height` — there are no `w`/`h` properties — so the state started as
  `{w: undefined, h: undefined}` and the first wheel/pan event wrote an invalid
  `NaN NaN NaN NaN` viewBox that browsers silently discard, leaving the graph
  stuck at its previous zoom. The state is now parsed from the viewBox
  attribute (`x y w h`) instead. Covered by
  `test/relationship_graph_zoom.test.js`, whose fake `SVGRect` faithfully
  exposes only `x/y/width/height`.


## [1.8.2]

### Added

- Schema Validation (Part 4) — the Knowledge lorebook store's hydration is
  now schema-owned and fail-closed (design §6.7 of the schema validation
  plan). `hydrateBook()` runs parse → version gate → migration → validation
  through the same `prepareStore()` runner backup/import uses, and only then
  sets `hydrated = true`; a store written by a NEWER MWT is refused untouched
  (previously any non-number version was silently re-stamped, and a future
  version loaded writable). Legacy `chat_metadata` seeds are validated BEFORE
  adoption — rejected records land in the book's embedded quarantine
  container, persisted by the same save as the migrated data — and the
  commit, quarantine merge, and flush run as one critical section under the
  store lock: a failed flush rolls the cache back wholesale, so the untouched
  on-disk store stays the recoverable state, the book stays un-writable, and
  the idempotent migration simply retries on the next load. The §6.7 record
  contract is complete: `profileUid` null-or-non-negative-integer checks,
  relationship-edge and stance-source provenance enums, NPC-registry
  normalized-name collision pruning (first key wins, colliders preserved
  whole in quarantine — the State Tracker registry is exempt, since its
  accessors are exact-key lookups and two case-differing names are two real
  trackers), relationship-target reference findings (retained, not
  rejected), and the `[MWT:store]` ghost removal recorded as a repair inside
  the 0 → 1 migration instead of a silent in-place scrub. A cache reset that
  lands between hydration's read and its commit retires the slot and the
  commit abandons quietly, rather than reporting a persistence failure the
  store was never in. Coverage: `test/knowledge_store_hydration.test.js`.

## [1.8.1]

### Fixed

- **A future schema manifest aborts the export visibly instead of relabelling
  future-format stores as legacy data** (`backup/collect.js`, `backup/index.js`).
  `getStoredStoreVersion()` deliberately reads a manifest from a newer MWT as
  "legacy 0" so defensive displays stay usable — but `collectBackup()` used that
  same reading to stamp the backup's section wrappers, so a chat whose manifest
  declares `manifestVersion: 99` exported successfully with every section
  stamped `schemaVersion: 0`. Restoring that file made this build run the legacy
  0 → 1 migration over future-format data instead of refusing the unknown
  version, potentially discarding fields or records. The collector now detects
  `isFutureManifest()` and cancels the export with an explicit error, exactly as
  it already does for unreadable future quarantine containers, and the restore's
  `manifest-version-future` refusal now runs before its pre-restore snapshot
  export so a refused restore reports the designed refusal rather than the
  export's abort (and downloads no snapshot for a restore that cannot proceed).

Eight fixes from the fifth audit pass over Parts 1–3 (regression coverage in
`test/schema_audit_round5.test.js`):

- **A backup taken from a legacy chat no longer restores empty**
  (`backup/collect.js`, `backup/data.js`, `backup/validate.js`). The export
  stamped each section wrapper with its descriptor's `currentVersion` while
  `collectBackup()` read the stores RAW — but the runtime cutover that stamps
  the manifest is Part 6, so every live chat's stores are still at legacy 0.
  The wrapper therefore told the importer "already migrated", `prepareStore()`
  skipped the 0 → 1 step, and the v1 validator refused exactly what that
  migration exists to repair: a legacy Chronicle round-tripped with **zero**
  snapshots (every id-less record quarantined) and a legacy Story Planner with
  no arcs at all. The collector now reports the version each store is actually
  at, read from the chat's manifest through `getStoredStoreVersion()` (missing
  ⇒ 0), and `validateBackupEnvelope()` accepts 0 for chat-metadata sections —
  it previously refused it as "not a positive integer", which made the entire
  legacy path unreachable across the backup wire even though the migrations
  had shipped in Part 2. The lorebook store keeps a floor of 1 (its version
  lives inside the store, not the manifest). **Compatibility note:** a backup
  containing legacy sections is refused by an older MWT with a per-section
  version error rather than silently mis-restored; backups from already-stamped
  chats are unchanged and stay readable.
- **A deferred store no longer drops the records its canonical value removed**
  (`core/schema.js`). `prepareStore()` returned before collecting quarantine
  items whenever a DEFER finding was present. That is right for the default
  `pause` policy — the original is kept untouched — but the import/restore
  boundary passes `deferPolicy: 'canonicalize'` and commits the canonical
  value, which has already dropped everything the validator rejected. So an
  import of an Interiority store with legacy per-message keys (the exact
  population deferral exists for) plus any invalid ledger entry, tombstone, or
  `turnCounter` listed those records in `summary.skipped` and then lost them:
  canonical data committed, quarantine list empty. Both exits now run one
  shared `preserveDetected()` helper, so a deferral suspends the version stamp
  and nothing else — the §5.2 preservation, and the storage-ceiling refusal
  that blocks rather than dropping, apply identically.
- **Interiority reads stage their working copy instead of deep-cloning per
  call** (`interiority/data.js`). The fourth pass's detach fix made
  `getInteriorityData()` clone the whole store on every read, and every read
  accessor goes through it. On a 400-message chat whose `perMessage` entries
  carry the usual per-message `ledgerSnapshot` (~3 MB store) that measured
  ~46 ms for a single `getLedger()`, 564 ms to open the Interiority tab (20 ×
  `getPerMessage`) and 334 ms to build a generation prompt (one
  `getRecentThoughtsForNpc` per roster NPC) — and `core/ui.js` calls
  `getTotalTokens()` + `getLedgerCount()`, two full clones, on a 5-second
  interval, so the extension blocked the main thread for ~90 ms every 5 seconds
  while the user typed. The whole §7.2 budget, spent on copying. The copy is
  now staged once against the live object's identity and reused until the next
  commit (the model `knowledge/evidence.js` already used, and the shared-view
  semantics callers had when reads returned the live object): 564 ms → 46 ms,
  334 ms → 10 ms, and ten `getLedger()` calls → 0.1 ms. The commit also writes
  a DETACHED clone, closing the aliasing hole that let a caller mutate a
  returned ledger entry straight into metadata after the save.
- **A refused write drops the staged copy** (`interiority/data.js`,
  `knowledge/evidence.js`). Callers mutate the working copy in place and hand
  it to the seam; on a refusal both seams returned without clearing it, so the
  refused mutation stayed in the cached copy every later read returns and was
  re-proposed on every subsequent save. "The previous value was kept" now
  holds for what the module reads next, not only for what is in metadata.
- **The standalone World State import prepares from legacy version 0**
  (`world_state/data.js`, `world_state/render.js`). It was the one import path
  that never ran `prepareStore()` — `parseWorldStateImport()` validated at the
  current version — and `setWorldStateDataChecked()` stamped ALL external
  findings with the destination's `currentVersion`. Both are the bugs the
  fourth pass fixed for the Chronicle importer, unfixed in its twin: an
  unversioned legacy archive's rejected records were recorded as current-version
  data. The parser now prepares from a shared `LEGACY_IMPORT_VERSION`, and the
  checked seam accepts a `{ issues, sourceVersion }` group exactly like
  `setChronicleDataChecked()` (a bare array keeps the historical stamping).
- **A legacy chat's Chronicle Trash survives its migration**
  (`chronicle/schema.js`). `migrateChronicleV0ToV1()` backfilled ids on
  `snapshots` but not `_deletedBin`, while the v1 validator checks both with
  the same per-record rule — so structurally identical records got opposite
  outcomes and every id-less trash entry was quarantined out of the store,
  emptying the user's Trash on migration. §6.2 asks this step to re-cap the
  trash, not evict it. `backfillSnapshotIds()` takes a `prefix` so the two
  lists get separate id namespaces (restore-from-trash matches on id, so a
  cross-list collision would alias two records).
- **`collectCurrentVersions()` reads the manifest through its owner**
  (`backup/index.js`). It re-derived the version map by indexing
  `normalizeManifest()`'s output — which returns a FUTURE manifest UNCHANGED by
  design, so its `sections` may be a shape this build has never seen, or absent.
  Indexing it threw a TypeError out of `previewRestore()` before
  `preflightDestinationContainers()` could report the refusal the design calls
  for. It now calls the exported, guarded `getStoredStoreVersion()`.
- **Quarantine preserves its own rejected records whole** (`core/quarantine.js`).
  `item-missing-fields` / `item-unrecoverable` / `item-not-object` findings put
  only the item's id (or index) in `record`, so re-quarantining a malformed
  recovery item preserved a bare string — §5.2's "the complete invalid record,
  not merely its ID" applied to quarantine itself. The complete item now rides
  in `record` with the display identity separate, so summaries still print an
  identifier rather than a raw payload.

Also hardened, without a reproducible failure behind it:
`commitHistorySnapshot()`'s corrupt-history branch (`world_state/data.js`) used
to commit the caller's patch together with the container repair and then append
into the LIVE array before the second write validated it. The repair now commits
alone — carrying no caller data, so a refused snapshot write means the patch
genuinely did not land — and the append runs on a detached copy.

Three more integrity fixes from the fourth audit pass (regression coverage in
`test/restore_quarantine_integrity.test.js`):

- **Interiority no longer hands out the live store** (`interiority/data.js`).
  When the containers had valid shapes, `getInteriorityData()` returned the
  LIVE metadata object, so callers mutated chat metadata before
  `saveInteriorityData()` validated — an invalid stored scalar (e.g. a
  `turnCounter` of `"RAW-BAD"`) was overwritten in place by
  `incrementTurnCounter()`, validation then saw only the repaired `1`, and no
  quarantine record was ever created. Reads now return a fully DETACHED deep
  working copy (invalid containers still sanitized on the copy), so anything
  a proposal displaces stays in the live value for the same commit's
  quarantine preservation (§5.2). `validateAndApply()`
  (`interiority/generation.js`) re-reads the ledger after the wake/age
  mutators commit — the pre-turn copy it held used to alias the live array —
  so post-wake statuses and ages are evaluated exactly as before.
- **Evidence now actually fails closed** (`knowledge/evidence.js`).
  `getEvidenceMap()` returned the live metadata map and invited callers to
  mutate it before `saveEvidenceMap()`, so a refused write (validation or
  quarantine preservation) could not restore the promised previous value —
  the mutation was already in metadata — and invalid nested evidence could be
  overwritten before validation saw it. The seam is now a staged clone /
  checked commit: reads hand out a stable DETACHED copy (mutations never
  touch metadata), `saveEvidenceMap()` validates the staged value, and only a
  fully accepted validation replaces the live map wholesale — with a fully
  DETACHED clone of the canonical value, because the validator's output still
  shares its nested objects (file meta containers, accepted records,
  pass-through fields) with the staged input it validated: committing it
  as-is, or syncing it back into the staged map, would have re-aliased the
  staged graph into metadata, letting later held-reference edits (a
  `touch()` meta stamp, a raw-record change, a tier push) land in metadata
  before the next validation could see or refuse them. Refusals leave
  the previous stored value intact by construction; a commit is also refused
  when the live map was replaced underneath an uncommitted edit (chat switch
  / restore) rather than clobbering the replacement, and committed findings
  quarantine the invalid tiers they displace in the same write.
- **Imported Chronicle findings keep their own source version**
  (`chronicle/data.js`, `chronicle/import-export.js`, `core/schema.js`).
  `setChronicleDataChecked()` combined the current store's findings with the
  caller's external `preserveIssues` and stamped them ALL with Chronicle's
  current version — but the standalone importer prepares an unversioned
  legacy file as version 0, so its rejected snapshots were stored with
  `sourceVersion: 1`. `collectQuarantineItems()` now honors a per-issue
  integer `sourceVersion` override (one preservation call, one refusal
  point), and the checked seam accepts an external group as
  `{ issues, sourceVersion }` — a bare array keeps the historical
  current-version stamping. The import passes its `LEGACY_IMPORT_VERSION`
  constant (shared with the `prepareStore` version) so recovery metadata
  always names the version the record actually came from.

Two more integrity fixes from the third audit pass (regression coverage in
`test/restore_quarantine_integrity.test.js`):

- **The Chronicle import commits through a checked write**
  (`chronicle/import-export.js`, `chronicle/data.js`). The standalone import
  merged its rejected snapshots into the quarantine container BEFORE the
  destination store was validated and then committed through the unchecked
  setter, so with an unreadable current Chronicle the store kept its old
  value while `msgSinceSnapshot` moved, injection was re-applied, the view
  rerendered, the import reported success, and the quarantine records
  stranded in a chat whose import never landed. The import now uses the new
  `setChronicleDataChecked()` (a discriminated twin of the World State
  checked seam that accepts external `preserveIssues`): the destination is
  validated first, the file's findings ride the same commit, and
  module/UI state only moves — with a success report — after the write is
  confirmed. A refusal reports failure and mutates neither the store nor
  the container.
- **Interiority reads no longer erase invalid data before its write seam
  sees it** (`interiority/data.js`). `getInteriorityData()` replaced a
  falsey invalid root with defaults and overwrote invalid
  `ledger`/`perMessage`/`deletedIntentions` containers in live metadata
  while merely reading, so `saveInteriorityData()` validation received the
  already-sanitized object and could never quarantine the rejected raw
  values. Reads now return a safe working view (a detached canonical
  default for an absent/unreadable root; a detached sanitized copy when a
  container is invalid; the live object otherwise) and never write; the
  store is created only by a committed write. `saveInteriorityData()`
  validates against the LIVE value — an unreadable root fails closed — and
  a sanitized proposal's displaced live containers ride the same commit's
  quarantine preservation (§5.2), so the raw values stay recoverable.
  Chronicle's `getChronicleData()` and Knowledge evidence's
  `getEvidenceMap()` were audited under the same rule: both now initialize
  only a genuinely absent root and hand a detached default back over a
  present-but-invalid one instead of destroying it on read.

Eight more integrity fixes from the second audit pass (regression coverage in
`test/restore_quarantine_integrity.test.js`):

- **The destination is migrated before merging** (`backup/restore.js`,
  `backup/index.js`). The planner prepared only the imported half of each
  section at its declared version and revalidated the completed value at the
  current version — so a legacy Chronicle snapshot without an id was
  quarantined by the v1 validator even though its v0 → v1 migration would have
  backfilled a deterministic id, leaving valid legacy data inactive with the
  wrong `sourceVersion`. The current half is now prepared from the version the
  destination manifest actually declares (`planRestore`'s new
  `currentVersions`, missing ⇒ legacy 0) before the merge, and records
  quarantined out of the current half ride the commit's preservation (§5.2).
  A migration the write persists is stamped (§7.7).
- **Keep/skip restores no longer modify the kept section**
  (`backup/restore.js`). A keep/skip value was revalidated and — when
  canonicalization changed it — written, quarantined into, and stamped, even
  though the preview said the section was not replaced (keeping World State
  with an invalid `autoSaveHistory` removed and quarantined that field). A
  keep/skip section is now omitted from the write plan entirely; integrity
  repair is a separate operation.
- **Quarantine refusal aborts the write** (`core/metadata.js`). A refused
  quarantine merge returned 0 while every write-seam caller proceeded to
  commit its canonical value — the rejected records were removed from the
  store yet absent from quarantine. `preserveQuarantinedRecords()` now returns
  an explicit `{ ok, stored, reason }` and every caller (World State,
  Chronicle, Interiority, Story Planner, Knowledge counters/evidence, the
  standalone imports) leaves the previous store intact when `ok` is false. A
  present-but-malformed container is refused too (merging would canonicalize
  its rejected records away); an absent container still merges normally, and
  the test stub mirrors the contract.
- **Clean restores are no longer blocked by unrelated quarantine**
  (`backup/index.js`). The destination quarantine container was preflighted
  unconditionally, so a future container blocked a clean restore that had no
  quarantine additions and would never modify it. The refusal now applies only
  when the plan actually merges chat-local quarantine; the manifest preflight
  and the Knowledge books' own container checks are unchanged.
- **Legacy Knowledge recovery data is store-owned again** (`backup/restore.js`,
  `backup/index.js`). Top-level recovery items were appended wholesale to the
  chat-local container, so a recovery export (or a backup written by the
  earlier implementation) re-assigned `store:'knowledgeStore'` records to the
  wrong owner. Recovery items are now partitioned by store alongside the
  section findings: Knowledge records ride the lorebook flush into the
  affected book(s), and the commit resolves the store plan for them even when
  the backup carries no `knowledgeStore` section.
- **Future book quarantine no longer disappears from exports**
  (`backup/collect.js`, `knowledge/store.js`). `getStoreQuarantineItems()`
  reads a refused (future/malformed) embedded container as "no items", so a
  backup silently omitted all such recovery data while claiming to carry every
  quarantined record. Exports now inspect each book's container status (new
  `getStoreQuarantineContainerStatus()`) and abort visibly instead of emitting
  an incomplete backup — including the pre-restore snapshot inside a restore.
- **Malformed embedded recovery data is never overwritten**
  (`knowledge/store.js`). The embedded-container merge refused only future
  versions; for any other validation finding it merged into the canonical form
  and overwrote the original container, silently deleting malformed existing
  recovery items. Any non-repair finding that cannot itself be preserved is
  now a failed merge, and the book is left untouched.
- **Quarantined records are no longer reported as already tracked**
  (`knowledge/staging.js`). The NPC import counted a refused record in
  `skipped`, so an import with one invalid NPC reported both "1 already
  tracked" and "1 invalid record quarantined" for the same entry. Refused
  records are now reported once, as quarantined.

Nine integrity fixes across the schema/quarantine/restore subsystem (regression
coverage in `test/restore_quarantine_integrity.test.js`):
- **The completed restore plan is revalidated** (`backup/restore.js`). Only the
  incoming half of each section was ever prepared: merge functions could copy
  malformed records out of the *current* store, and keep/skip returned the
  current value wholesale — yet the commit wrote and stamped it current-version.
  Every planned section now runs through `prepareStore()`: invalid records are
  quarantined (riding the commit's quarantine merge, §5.2), a fatal result
  leaves the section unwritten and unstamped, and the manifest is stamped only
  for sections whose canonical value actually changed (`plan.canonicalSections`).
- **Restore bookkeeping exceptions can no longer bypass rollback**
  (`backup/index.js`). The destination manifest is preflighted (`isFutureManifest`
  now exported) before any transaction write, and all metadata mutation and
  manifest/quarantine bookkeeping runs inside the rollback-guarded block —
  `stampStoreVersion()`'s deliberate throw on a future manifest used to leave
  metadata mutated and a durable Knowledge flush un-rolled-back.
- **A corrupt store root fails closed at the write seam** (`core/schema.js`).
  `prepareNextStoreValue()` substituted the canonical default for any non-object
  current value, so a World State root of `"CORRUPT ROOT"` plus a text patch
  committed a fresh store and destroyed the unreadable original with `ok: true`.
  Only a genuinely absent store starts from the default now; a present invalid
  root fails closed preserving the previous value.
- **Future quarantine containers are never downgraded** (`core/metadata.js`).
  `preserveQuarantinedRecords()` used the tolerant normalizer on the write path,
  so the first write with a quarantine finding could re-stamp a newer release's
  container as v1. It now validates first and refuses a future container
  unchanged (warns; nothing merged). The test stub mirrors the new behavior.
- **Knowledge quarantine is owned by the affected lorebook store** (§5.1).
  Flattening every section's findings into chat metadata wrongly claimed
  `knowledgeStore` records for one chat even though global/scoped books are
  shared. The Knowledge lorebook store now carries an embedded, schema-validated
  `quarantine` container (`knowledge/schema.js`/`knowledge/store.js`); restore
  findings are partitioned per book (`stateRegistry`-path items → the State
  book) and merged atomically inside the store flush, backups carry the embedded
  container with the `knowledgeStore` section, and only chat-metadata-store
  findings reach the chat-local container. A future container inside a
  destination book refuses the restore before any write.
- **A future chat quarantine container refuses the restore unchanged**
  (`backup/index.js`). The restore used to normalize-and-overwrite the
  destination container directly, silently downgrading one written by a newer
  MWT as soon as a single recovery item imported. It now preflights the
  container and aborts (`quarantine-version-future`) before any transaction
  write.
- **World State imports no longer drop rejected recovery data**
  (`world_state/data.js`, `world_state/render.js`). The archive validation
  quarantined invalid records (e.g. a non-array `autoSaveHistory`) and then
  discarded the findings, losing the raw values permanently.
  `parseWorldStateImport()` returns its issues and the import handler preserves
  the rejected records via `preserveQuarantinedRecords()` in the same commit.
- **Refused Knowledge NPC imports are quarantined, not discarded**
  (`knowledge/staging.js`). Invalid staging records were warned about and
  dropped — the schema-owned check ran but the recovery guarantee did not hold.
  Refused records are now quarantined inside the affected Knowledge lorebook
  store (validated up front, before any registry mutation), and the import
  blocks entirely if preserving them fails.
- **The §7.2 migration budget is enforced on the tail, not the median**
  (`test/schema_perf_harness.test.js`). A median-of-7 assertion could pass while
  several measured migrations exceeded the 50 ms synchronous boundary. The
  harness now asserts p95 over 20 runs (tolerating exactly one environment
  outlier) and records median/p95/worst; baselines re-recorded in
  `archive/completed_plans/SCHEMA_PERF_BASELINES.md`.

Three more integrity fixes (regression coverage in
`test/restore_quarantine_integrity.test.js` and
`test/remediation_followups.test.js`):
- **Failed imports can no longer mutate quarantine state**
  (`world_state/render.js`, `world_state/data.js`). The World State import
  merged the archive's rejected records into the live quarantine container
  *before* the checked write validated the destination, so a refused write (an
  unreadable current store) kept the old World State but had already changed
  its container. The archive's schema findings now ride the checked commit
  itself (`commitHistorySnapshot()`/`setWorldStateDataChecked()` gained a
  `preserveIssues` option): the destination is validated first, so a refused
  import mutates neither the store nor the container, and a committed one
  preserves the records in the same write.
- **Section regeneration uses the checked commit path**
  (`world_state/sections.js`). `regenerateSection()` still called
  `pushToHistory()` and `setWorldStateData()` separately and ignored both
  results, so a store that refused after the awaited generation/retry got the
  injection applied, a success logged, and the uncommitted text returned (the
  UI then reported the section as regenerated). The outgoing snapshot and the
  updated document now commit through one `commitHistorySnapshot()`, and a
  refusal returns null before any injection/provenance work.
- **Removal-only blocked sections keep their refusal reason**
  (`backup/index.js`). For a section present only in the destination, exact
  planning's helper returned a bare boolean, discarding `prepareStore()`'s
  fatal issue or future-version error — the exact preview said "destination
  store refused" with an empty skipped-details list. The helper now returns
  the refusal as a display-safe `{ record, reason }` entry (the same §10.3
  shape the merge planner records), attached to that section's exact summary.

## [1.8.0]

### Added

- **Lorebook auto-activation (opt-in)** — MWT creates its lorebook files but
  never switched them on in SillyTavern's World Info, so ST scanned nothing
  the trackers wrote until each book was enabled by hand. Two toggles in
  Knowledge → Settings now let MWT claim activation slots itself:
  - **Knowledge Tracker → the chat's bound-book slot** (`chat_metadata.world_info`,
    single-entry by ST design). No-clobber: the slot is only claimed when empty
    or already holding an MWT book; a foreign book produces a visible conflict
    note instead. Unbinding deletes the key exactly like ST's own UI.
  - **State Tracker → a `stateScope`-chosen slot**: `character` (default) adds
    the book to the card's *additional* books (`charLore[].extraBooks` via ST's
    `charUpdateAddAuxWorld`/`charSetAuxWorlds` — settings-only, no card re-save,
    never touches the card's primary lorebook), or `global`
    (`updateWorldInfoSettings()` — active in every chat). `chat` targets and
    group chats are skipped with a note (the chat slot belongs to Knowledge;
    ST's character scan is inert in group chats).
  - Every slot write is recorded in a ledger (`settings.activation`), so
    toggle-off removes **exactly** MWT's entries and nothing else, and a
    lorebook-scope change unbinds the old books before binding the new ones.
  - Bindings re-apply after book hydration on init, chat change, and scope
    change (`reloadStores`); the Scope & storage diagnostics warnings now point
    at the toggles; the settings panel warns when the State target is wider
    than the underlying book's scope. Design doc:
    `archive/completed_plans/LOREBOOK_ACTIVATION_PLAN.md`; implementation:
    `knowledge/activation.js` (+ suite `test/activation.test.js`).

- **Lorebook auto-activation — safety rules** — the guarantees the feature
  above is built on, each covered by `test/activation.test.js`:
  - **Nothing is adopted.** A slot that merely already holds the target book
    is never recorded as MWT's, so turning a toggle off can never remove a
    binding you made yourself — for the chat slot, the global selection, and
    character books alike.
  - **Never guess, never erase.** Both setters replace a whole list, so an
    unreadable global selection or character aux list is treated as unknown,
    never as empty: binding skips with a visible note and unbinding keeps its
    ledger entry to retry later, rather than writing a list that would drop
    your own books. A merely *missing* `charLore` is stock SillyTavern and
    still reads as empty, so character binding works on a clean install.
  - **A failed unbind is remembered.** If a book cannot be switched off
    (missing setter, unreadable selection, a rejected write) it stays in the
    ledger and is retried automatically on the next init / chat change,
    instead of being forgotten while still active.
  - **Chat-slot ownership is per chat**, marked in that chat's own metadata
    (`mwt_chat_world_info`). Binding a second chat cannot orphan the first:
    each chat is cleaned when revisited, a stale MWT-owned slot is reclaimed
    on a scope change rather than reported as a conflict, and a slot you
    rebound by hand instantly stops counting as MWT's.
  - **One State book per card.** With lorebook scope `chat` and the State
    target `character`, each chat's State book superseded the last but left it
    switched on, so a card slowly accumulated dead books that all injected at
    once. Superseded bindings MWT itself made are now swept when the
    replacement is bound (never before, so a failed write cannot leave a card
    with no State book) — books you added yourself are untouched, and a card
    that already accumulated them is healed on the next activation.

- **Diagnostics: Scope & storage tab** (`diagnostics_panel/scope_storage.js`) —
  a book absent from the readable activation slots was reported "inactive"
  even when the chat or character slot could not be inspected. Partial reads
  now report "unknown" (never a false "inactive"), and `detectable` requires
  every applicable slot to have been read. A hostile character accessor
  (card fields, `charLore`) no longer leaves the character slot falsely
  marked readable after a failed read.

- Schema Validation (Part 2) — per-store schema version manifest (`mwt_schema_manifest`),
  pure 0 → 1 migrations for all seven authoritative stores, structured issue
  policies, and quarantine container validation plus recovery export/import
  shapes. All dry-run only: no live persistence behavior changes until Part 6.

- Schema Validation (Part 3) — backup/import integration and the performance
  harness. Backup section wrappers now carry their store's `currentVersion`
  from the schema registry (replacing the one global `SECTION_SCHEMA_VERSION`);
  every unified-backup import migrates each section from its declared version
  through `prepareStore()` BEFORE validation and merge planning, so a restore
  plan is always built against current-version canonical data (`migrated` /
  `deferred` appear in summaries only when they apply); an unreadable or
  future-versioned section now refuses the import instead of smuggling in an
  empty replacement. The restore COMMIT is one transaction: section data, the
  `mwt_schema_manifest` stamp for every restored section, and any quarantine
  additions land in the same `chat_metadata` object and are flushed by the same
  save — a failed persist rolls all three back together, so the manifest can
  never end up ahead of its data. Quarantine recovery data now rides with every
  backup export (top-level `quarantine` container) and MERGES into the
  destination chat's container on restore, deduplicated by content
  fingerprint — and records an import refuses are persisted to quarantine in
  the same commit instead of being dropped. Module write seams (World State,
  Chronicle, Story Planner, Interiority, Knowledge counters, Knowledge
  evidence) now validate the COMPLETE proposed next store — commit canonical
  data or leave the previous value intact — with rejected records preserved in
  `mwt_schema_quarantine` via `preserveQuarantinedRecords()`; the live-object
  evidence map is canonicalized in place so held references stay attached.
  Standalone imports (Chronicle JSON with deterministic legacy-id backfill,
  World State archives, Knowledge NPC staging) route through the same module
  schemas. The pure O(stores) fast load gate landed as
  `schema/gate.js runFastLoadGate()` (ready for the Part 6 runtime cutover),
  and §7.2's budgets are now ENFORCED by `test/schema_perf_harness.test.js`
  against a ~1,925-record reference fixture — fast gate p95 ≤ 5 ms, every 0 → 1
  migration < 50 ms — with recorded baselines in
  `archive/completed_plans/SCHEMA_PERF_BASELINES.md` (all migrations pass with an
  order of magnitude of headroom; none needs a module-local preparation state
  on performance grounds). Merge/replace previews now include import-time
  quarantine results in their skipped counts (§10.3).

### Fixed
- **Interiority's preparation deferral no longer leaks into live user surfaces
  as a fatal.** Interiority's legacy `perMessage` keys (numeric / `sd-*`,
  pending the chat-dependent conversion) were reported through the FATAL
  channel, so `toBackupSummary()` counted them as *skipped* while the same
  entries were also counted as *added*, ❤️ Health rendered them as
  "quarantined record(s) … records a backup import would refuse" when nothing
  was quarantined and an import accepts them, and the reason string named the
  internal `migrateIndexKeys()` function. Deferral now has its own
  disposition (design §7.5): a `defer` issue severity + policy category,
  `prepareStore()` returning `status: 'deferred'` (original untouched,
  nothing quarantined or stamped, no error), backup summaries limited to
  quarantine and genuine fatal findings with deferrals in a separate
  `deferred` list, and the Diagnostics Integrity tab rendering deferred
  stores as **"preparing"** (own badge, sampled reasons, one
  `store-preparing` warning) instead of counting them toward quarantined
  records or findings. The message is now user-facing: "Interiority needs a
  one-time compatibility update before it can be used (N legacy message
  key(s) still to convert); the saved data was left unchanged." The Part 6
  ordering rule — preparation runs as privileged orchestration, never through
  the paused module's own `queueWork` (it would deadlock its own recovery at
  `interiority/index.js` init) — is written into plan §7.5.
- **`createDefault()` is now canonical for every store.** World State's
  default lacked `autoSaveHistory: []` and Interiority's lacked
  `turnCounter: 0` — both existed only after the 0 → 1 migration ran, so a
  freshly created store and a just-migrated empty one had different shapes.
  Both defaults now match what the migrations converge on, pinned by a new
  generic invariant test (migrating a store's own default must converge on
  the default itself, for all seven stores).
- **Renamed `checkUniqueRecordList()` → `checkPlainRecordList()`** — the name
  read backwards: it never deduplicated (`checkRecordList()` is the one that
  quarantines duplicate ids). Story Planner keeps the non-deduplicating check
  deliberately (`sanitizeArcs()` mints a fresh id for a repeat, per
  STORY-PLANNER-09), now documented at the call site; the rename stops the
  name from misleading whoever implements §6.5's quarantine-on-duplicate.
- The store-schema policy authoring error now names all five categories it
  actually requires (`repair/record/reference/fatal/defer`); it previously
  omitted `repair` (and, with this release, `defer`).
- **A migration no longer replaces a corrupt container.** Two 0 → 1 migrations
  destroyed a present-but-invalid container instead of leaving it for the
  validator to quarantine — the exact loss the subsystem exists to prevent.
  Chronicle routed `snapshots` through `backfillSnapshotIds()`, which coerces
  any non-array to `[]`; Story Planner treated a non-array `arcs` as "legacy"
  and overwrote it with the text-parse result. Both then reported
  `changed: true` with an EMPTY quarantine list, so the Part 6 cutover would
  have persisted the loss with nothing to recover from. Chronicle now
  backfills only an actual array, and Story Planner quarantines the raw
  container before converting (so a corrupt `arcs` alongside legacy plan text
  still yields the parsed plan AND a recoverable copy). Both stores now
  quarantine exactly what the validate-only path quarantines.
- **The migration path is now tested, not just the validators.** The Part 2
  policy batteries only ever called `validate()` directly, so nothing drove a
  corrupt container through `prepareStore()` at version 0 — which is why
  neither bug above surfaced. A table of corrupt containers across all seven
  stores now pins the rule: migrating a legacy chat can never lose more than
  opening an already-current one.
- Backup summaries render **display identities again, not rejected prose**.
  The Phase 1 adapter in `backup/validate.js` exported each issue's complete
  raw record as the skipped-entry `record`, changing the long-standing
  `{ record, reason }` contract from ids/labels to whole objects — so the
  restore preview and Diagnostics summaries showed the full rejected payload
  (potentially quoting the chat) instead of the snapshot id, NPC key, or field
  label. The adapter now uses `issue.identity ?? issue.record`, restoring the
  pre-adapter display value; quarantine creation still consumes the complete
  `issue.record`, and the validator-parity tests pin the legacy expectations
  again instead of blessing the regression.
- **Future quarantine containers are refused unchanged.**
  `validateQuarantineStoreData()` ignored a persisted container's `version`,
  so a container written by a newer MWT was silently re-stamped as version 1 —
  potentially discarding fields that release introduced. An integer version
  above `QUARANTINE_SCHEMA_VERSION` now returns a fatal `future-version`
  finding with the original container untouched (same guardrail as quarantine
  imports and the schema manifest); garbage versions still converge on the
  canonical shape.
- **Quarantine items must be recoverable.** `checkQuarantineItems()` accepted
  `{ store, reasonCode }`-only objects, which have no raw record to recover,
  no message to display, and no fingerprint/id to deduplicate on. Items now
  need their `raw` record and a non-empty `message`; everything safely
  derivable (fingerprint from `raw`, id as `store:fingerprint`, default
  path/detectedAt/sourceVersion) is canonicalized instead of demanded. The
  container validator and imports share one check so the two paths cannot
  drift, with export/import tests added for incomplete objects.
- **Imported fingerprints are recomputed from the raw record.** Quarantine
  canonicalization trusted a supplied non-empty fingerprint, so a hand-edited
  recovery export could stamp one fingerprint onto two DIFFERENT raw records
  and have `mergeQuarantineItems()` silently discard the second as a duplicate
  — losing recovery data to a forged field. The canonical fingerprint is now
  always computed from `item.raw`; a supplied fingerprint that disagrees is
  replaced and reported as a `fingerprint-mismatch` repair finding while the
  item itself stays recoverable.

## [1.7.11]

### Added
- Schema Validation (Part 1)

## [1.7.10]

### Added
- Environment tab — SillyTavern **version now resolved from the DOM** when no
  API field exposes it. Live testing on stock ST 1.18.0 confirmed the three
  field probes (`SillyTavern.version`, `SillyTavern.manifest.version`,
  `context.version`) genuinely find nothing — `globalThis.SillyTavern` is only
  `{ libs, getContext }` and `getContext()` carries no version — so the tab had
  read "version not exposed on this build", which reads like a fault. A fourth,
  last-resort source reads `#version_display` (what ST paints for the user,
  filled from its `/version` fetch), drops the redundant "SillyTavern " prefix,
  and reports e.g. `1.18.0 'release' (abc1234)` with source `DOM
  #version_display`. It is LAST in probe order, so a fork that exposes a real
  version field still wins; the bare "SillyTavern" placeholder before the fetch
  resolves still reads as not-exposed. `environment.js` gains an injectable
  `doc` dependency to keep the probe unit-testable.

## [1.7.9]

### Added
- Diagnostics Phase 13 — **Copy-report finalize + redaction sweep** (the last
  v1 phase): the 📋 Copy Report button now serializes the **tab accessors**
  alongside the Phase 0–4 accessors — `collectReportSections()`
  (`diagnostics_panel/report.js`) gained `health`, `environment` (shared.js
  Connection-Manager probe awaited up front, exactly like
  `MWT.diagnostics.environment()`), `scope`, `injection`, and `integrity`
  sections, so a pasted report, a console dump, and the panel can never
  disagree. The 📡 Last request and 📋 Log tabs deliberately get **no** extra
  section: their stores were already serialized as `apiCalls` (Phase 1) and
  `events` (Phase 0); their snapshots only add derived digest lines over the
  same rows, so a report reader loses no data. The collect is **async** (the
  Integrity section reads a lorebook) and the button press is the Phase 12
  "on demand only" trigger for it — one press = one collect, never on
  tab/modal open, never a render loop (decision D2 untouched).
- The copy flow was extracted into the exported, injectable
  `runCopyReport()` (`diagnostics_panel/render.js`, the `runIntegrityChecks`
  precedent): the button disables + relabels ("⏳ Building report…") while the
  async collect runs and is restored in `finally`; the content opt-in is
  still read live and never persisted; the clipboard still goes through
  `copyTextToClipboard()` (async API → legacy `execCommand` fallback →
  console-dump escape hatch).
- Console bridge `MWT.diagnostics.report({ includeContent })` — **async**,
  returns the paste-ready D1 Markdown STRING the button copies (so
  `copy(await MWT.diagnostics.report())` works even where the clipboard API
  is missing), logging the section count + content mode. One
  `collectReportSections()` backs the button and the bridge, so they can
  never disagree.

### Fixed
- **Phase 13 redaction sweep (QA):** the new sections route through the same
  single `redactForReport()` gate in `buildReport()` — pinned by a new
  tab-shaped sweep suite (`test/diagnostics_report.test.js`): the Phase 9
  rows' `snapshot.payload` and the Scope tab's captured
  `scope_fallback_global` toast body are content-gated to size-only markers
  by default (returning, still secret-scrubbed, on opt-in); keys interpolated
  into free text (warning strings, last-run model names) and URL paths are
  struck in BOTH modes; identity strings (character/chat names in scope keys
  and context fields) deliberately survive — the header still says to skim
  before pasting. A collector that throws now degrades to a `collectionError`
  section via the async guard (an ERROR_KEY: size-only marker with the opt-in
  off) instead of breaking the report. The module cycle this phase creates
  (`report.js` ↔ `injection.js` / `integrity.js` over `collectKnownSecrets`)
  is function-reference-only and documented on both sides.

## [1.7.8]

### Added
- Diagnostics Phase 12 — 🛡️ Integrity tab: the Diagnostics panel's seventh
  and final v1 sub-tab answers "do my stores reference things that exist?"
  — on-demand read-only checks over lorebooks and chat metadata: duplicate
  profile entries (the visible half of lost `profileUid` pointers), dangling
  `profileUid` pointers (the duplicate-generating state
  `MWT.profiles.relink()` recovers), evidence↔profile orphans in both
  directions, `validateSection()` per store (reused as-is from
  backup/validate.js over the chat-metadata sections — the same records a
  backup import would refuse are quarantined with the validator's own
  reasons), and Interiority ledger reference integrity (duplicate ledger
  ids, tombstoned-but-still-live intentions via the real
  `isIntentionDeleted` rule, duplicate tombstone ids). Every check reports a
  count + a top-5 sample, with a **📋 Copy full JSON** escape hatch for the
  complete lists. No repair actions in v1 — the mutating console tools
  (`MWT.profiles.*`, `MWT.evidence.*`, `MWT.interiority.*`) stay where they
  have dry-run guards.
- Unlike Tabs 1–6 this pane is **on demand only**: every check is O(entries)
  and one is an async lorebook read, so the pane renders an idle state + a
  **▶ Run integrity checks** button (`runIntegrityChecks()`, extracted and
  injectable for the Node suite) and nothing runs on tab/modal open — one
  collect per press, never a render loop (decision D2 untouched).
- Two judgment calls are pinned by tests: an empty NPC-Profiles read over
  SET registry pointers flags the affected checks `unreliable` + a
  `profile-book-unreadable` warning instead of flooding false findings
  (evidence alone does not trip the guard — an empty book over pointer-less
  evidence is the ordinary young-chat state, so "evidence with no profile"
  stays a counted READING, never a warning); and the snapshot carries **no
  chat prose by construction** — no profile previews, evidence quotes, or
  quarantined records, only names/uids/counts and the validators' own
  reason strings — while both surfaces still route through
  `redactIntegritySnapshot()` (= `redactForReport()`), so every string is
  Rule-1b secret-scrubbed. As a backstop, the redaction layer now also gates
  the `preview` field name (the profile-body snippet `listProfileEntries()`
  returns) as content, so the shared helper's chat prose is protected even if
  a future tab surfaces a whole entry row rather than picking fields by hand.
  Evidence↔profile joins go through canonical registry names
  (`resolveRegistryKey`), so alias spellings join through the real identity
  rules.
- Console bridge `MWT.diagnostics.integrity()` — **async** (awaits the
  profile-book read), warns on every finding, tables the per-check counts
  and the per-store validation rows, and returns the redacted snapshot.
  Console bridge and tab share one collector
  (`diagnostics_panel/integrity.js`), so they can never disagree.
- With all seven v1 tabs live, the "later tabs still show their
  placeholders" assertions in the environment + scope + injection +
  last-request + log suites retired in favour of "no placeholder remains".

## [1.7.7]

### Added
- Diagnostics Phase 11 — 📋 Log tab: the Diagnostics panel's sixth live sub-tab
  answers "what has MWT been doing this session?" — the Phase 0 event ring
  (every captured toast, API-call echo, and silent-recovery warn), newest
  first, with per-level and per-module counts in the stat header. The level
  chips and module select are **view toggles over the rendered rows** — they
  never re-read the store, so decision D2's open-and-read model is untouched
  (re-open the tab to refresh). A **Chat** column stamps each event with the
  operation epoch (resolved chat identity on hover), the correlation dimension
  that survives forks where identity cannot group events on its own. A warn
  banner fires when error-level events are in the ring (warn-level silent
  recoveries stay rows, not verdicts).
- Redaction on this tab is strict by default and follows the Phase 9/10
  precedent on both surfaces: the ring CAN carry content (toast bodies quote
  the chat; `wi_script_unavailable` records a raw `detail.error`), so the pane
  renders `redactLogSnapshot()` output — message/error bodies collapse to
  size-only markers, every string is secret-scrubbed — and the content opt-in
  checkbox reveals the full (still scrubbed) detail per row via
  `wireDiagnosticsPanel()`: deferred insertion (the `<code>` ships hidden and
  EMPTY carrying only a fingerprint key `seq|ts|epoch|module|event`; the raw
  detail enters the DOM only on opt-in, as `textContent`, and leaves it on
  un-tick) + secret scrubbing (`scrubLogDetailForDisplay()`). The reveal
  matches rows against the LIVE ring by fingerprint, not array index — a row
  whose event was evicted keeps its safe summary. One review find is pinned
  by tests: the snapshot's level counts ship as `{ level, count }` pairs
  (never a map keyed `error`) because the shared redaction layer gates any
  field literally named `error` (ERROR_KEYS), which would have replaced the
  error COUNT with an exclusion marker the moment the snapshot was redacted.
- Console bridge `MWT.diagnostics.log({ level, module, includeContent })` —
  so named because Phase 0 already took `events()` (the RAW ring). Takes the
  same filter shapes `events()` accepts (data-side filtering, unlike the
  tab's view toggles). Synchronous; warns on every finding; tables the rows.
  **Safe by default:** what it RETURNS is `redactLogSnapshot()` output —
  toast bodies gated to size markers, error bodies to error markers, every
  string secret-scrubbed — so the return value pastes without auditing it;
  `log({ includeContent: true })` includes the (still scrubbed) full details.
  Console bridge and tab share one collector (`diagnostics_panel/log.js`),
  so they can never disagree.
- Collector `diagnostics_panel/log.js` is DOM-free with every dependency
  injectable and every accessor individually guarded (a throwing store
  degrades to an empty snapshot + an `errors` note), and normalises each
  event defensively — a malformed entry degrades its own cells, never the
  table. Tests: `test/log_tab.test.js` (63). Maintenance: the "later tabs
  still show their placeholders" assertions in the environment + scope +
  injection + last-request suites moved from Phase 11 to Phase 12.

### Fixed
- Three review finds in the new 📋 Log tab (post-implementation pass), all
  pinned by new wiring tests that drive the real logic with element-like
  fakes (the `copyTextToClipboard()` precedent):
  - **Level filters hid every row (P1).** The level chips shipped without a
    `value` attribute, so each checkbox's DOM `value` read as the default
    string `"on"` — the active-level set became `{'on'}`, no row level ever
    matched, and toggling ANY chip blanked the ENTIRE table. The chips now
    carry `value="<level>"`, and the filter logic was extracted into the
    exported `applyLogViewFilters()` (called by `wireDiagnosticsPanel()`),
    which reads `data-diag-log-filter-level` first and filters on `.checked`
    itself rather than delegating to a `:checked` selector.
  - **Evicted rows lost their safe summary (P2).** On opt-in, a row whose
    event had already been evicted from the live ring had its safe summary
    hidden and an EMPTY detail body shown — the opposite of the documented
    fallback. The reveal (extracted into the exported `revealLogDetails()`)
    now consults the fingerprint map with `has()` before revealing: an
    unknown key keeps the summary visible and the body hidden and empty
    until the tab is re-opened.
  - **The event fingerprint could select the wrong detail (P2).**
    `ts|epoch|module|event` is not unique — `record()` stamps `ts` at
    millisecond resolution, so repeated events from one module in one
    millisecond share all four fields, and the reveal Map collapsed them
    onto one detail (several rows displayed the wrong event content).
    `record()` now stamps every ring event with a monotonic `seq` (reset
    only by `_resetDiagnostics()`), carried through `normaliseLogEvent()`
    and leading the fingerprint: `logEventKey()` =
    `seq|ts|epoch|module|event`. Pinned at the store level in
    `test/diagnostics.test.js` and at the tab level in `test/log_tab.test.js`.

## [1.7.6]

### Added
- Diagnostics Phase 10 — 📡 Last request tab: the Diagnostics panel's fifth
  live sub-tab answers "what did MWT's last API call look like, and how have
  the recent ones been going?" — a detail card for the most recent captured
  call (module · mode with an inline explanation of `custom` vs `cm` ·
  model/profile · HTTP status · duration · retries · `finish_reason` · token
  usage · error class), the short history table (every retained call, newest
  first — the store's `API_CALL_CAPACITY = 20` cap **is** the "short
  history"), and window stats (ok/failed, retries, token totals, avg/max
  duration) in the stat header. A warn banner fires when the most recent call
  FAILED — an older failure stays a reading in the table, not a verdict.
  Telemetry by construction (`captureApiCall()` records ABOUT a call — never
  the prompt, API key, custom headers, or response body), so there is no
  content to gate and the report opt-in changes nothing on this tab.
- Console bridge `MWT.diagnostics.lastRequest()` — so named because Phase 1
  already took `apiCalls()` / `lastApiCall()` / `lastApiCalls()`.
  Synchronous; warns on every finding; tables the history. **Safe by
  default:** what it RETURNS is `redactLastRequestSnapshot()` output — the
  shared layer's sanctioned telemetry-only mode (`redactSecretsDeep()`), with
  Rule 1b string scrubbing (this install's live secret values, embedded URLs
  → scheme+host, key/bearer shapes) applied to every model/profile id,
  finish reason, and error class, so the return value pastes without
  auditing it; raw telemetry-only copies stay on the Phase 1 paths.
  Console bridge and tab share one collector
  (`diagnostics_panel/last_request.js`), so they can never disagree.
- Collector `diagnostics_panel/last_request.js` is DOM-free with every
  dependency injectable and every accessor individually guarded (a throwing
  store degrades to an empty snapshot + an `errors` note), and normalises
  each captured call defensively — a malformed entry degrades its own cells,
  never the table. Tests: `test/last_request_tab.test.js` (29). Maintenance:
  the "later tabs still show their placeholders" assertions in the
  environment + scope + injection suites moved from Phase 10 to Phase 11.

### Fixed
- Interiority no longer generates thoughts and intentions for the player
  character when the scene uses a shorter form of their name. `{{user}}` =
  "Alex Hiro" with a `Present:` line saying "Alex" put the PC on the roster,
  and the injection then instructed the narrator to act for the player. This is
  the inverse of the v1.5.x fix and that fix could not reach it: the exclusion
  widened `{{user}}` in one direction only — through the knowledge registry,
  which turns a short persona into the fuller name the tracker recorded. Here
  the persona *is* the fuller name and the scene holds the shorthand, and no
  registry entry can bridge them, because the knowledge tracker deliberately
  never records the player. The one bridge the filter had is the one the PC
  structurally cannot have. The exclusion now applies the registry's
  unambiguous-alias rule directly (`isUserName`), keeping its refusal: if
  another character in the scene also answers to "Alex", the shorthand is
  ambiguous and nobody is excluded, so a real NPC is never silently denied
  interiority. Applied at all three gates — roster build, result validation,
  and the leaked-entry purge. The purge matters most: a leak entered the ledger
  as "Alex", `getActiveLedger()` re-seeds the roster from the ledger every
  turn, and a purge matching only "alex hiro" could never remove it — so one
  slipped turn became permanent for the chat. Existing leaks are cleaned up on
  the next chat load. Regression tests in `test/interiority.test.js`.



## [1.7.5]

### Fixed
- Knowledge auto-trigger countdowns no longer advance on swipes and
  regenerations. SillyTavern emits `MESSAGE_RECEIVED` again for every
  replacement generation of the same reply, so each swipe consumed a step of
  the World State / NPC scan / growth / relationship cadences — and once a
  countdown landed on a discarded generation, the run spent tokens analysing a
  reply that was about to disappear. Each cadence now counts a given assistant
  *message slot* at most once, keyed by the message's stable receipt identity
  (`extra.mwt_uuid`), which survives regeneration because ST mutates a swiped
  message's `extra` in place rather than replacing it. A receipt that has
  already been counted is a no-op for that cadence, and stays one after the
  cadence completes, so regenerating the message that triggered a run cannot
  re-trigger it. Deletes still reverse exactly the contribution a receipt made
  to the cadence in progress. The per-receipt bookkeeping is bounded: markers
  spent by a completed cadence are released beyond a short recency window
  (only the tail of a chat can be regenerated), so the map persisted to chat
  metadata no longer grows one entry per message for the life of the chat.
  Regression tests in `test/knowledge_countdown.test.js`.


## [1.7.4]

### Added
- Diagnostics Phase 9 — 💉 Injection tab: the Diagnostics panel's fourth live
  sub-tab answers "what is MWT actually putting in the narrator's prompt right
  now, where, and why there?" — one row per module showing on/off · gate ·
  **resolved role and depth with provenance** · a token estimate · and the
  Registered column (time + age of the exact `setExtensionPrompt`
  registration, a "cleared" badge when the last apply emptied the slot).
  The recorded payloads render below the table as collapsed `<details>`
  blocks, age-stamped — and, because payloads are chat-derived content that
  can quote secrets (an upstream error pasted into a state document, a token
  in a card), two guards stack on them: the payload text is **not in the DOM
  at all** until the content opt-in checkbox is ticked (the `<pre>` ships
  empty carrying only the snapshot key; a one-shot listener in
  `wireDiagnosticsPanel()` fills it on opt-in and clears it again on un-tick
  — not a render loop), and what gets inserted is first scrubbed through the
  shared redaction layer (`core/redaction.js` via `scrubPayloadForDisplay()`:
  embedded URLs cut to scheme+host — which removes `user:pass@` credentials
  and key-bearing paths — vendor key/bearer shapes redacted, and this
  install's live secret values struck via `collectKnownSecrets()`), then
  assigned as `textContent`, so payload text is never parsed as HTML either.
  Opting into content never opts into secrets.
  Token columns state their kind: *recorded* (tokens of the exact registered
  payload), *est.* (module accessor estimate, only while nothing is
  registered this session), and *stored* (Knowledge's lorebook corpus —
  never prompt load, never summed into the registered total).
- **Per-module injection placement provenance** (the design's §I.4.6 "small
  provenance helpers"): `resolveInjectionPlacement()` is now exported from
  World State, Chronicle, Story Planner, and Interiority `injection.js` — and
  each applier CALLS its own helper, so the tab reports precedence
  (global override → module setting → built-in default; Chronicle's "module"
  level is this chat's `injectDepth`) from the same function the apply path
  uses. Parity is pinned by tests that drive the real appliers and compare
  the registered snapshot against the resolver. Story Planner's missing
  global pair is stated in its row.
- **Injection warning set** (tab + console both surface these): the Knowledge
  lorebook caveat is now ALWAYS visible on this tab — amber normally, red
  with "NOT stopped by the panic switch" wording when the switch is on —
  closing `TODO.md` §4 "Panic switch UI clarity"; a panic-switch banner
  (SillyTavern keeps whatever was registered before the flip);
  `flag-on-registered-empty` (flag on, gate open, but the last registration
  was a CLEAR — usually "nothing to inject yet");
  `flag-off-registered-live` (module off/gated yet a live payload is STILL
  registered — the missed re-apply, e.g. the panic switch flipped without a
  re-apply event); and `placement-drift` (settings now resolve to a
  different depth/role than the live registration — the stale-registration
  case made actionable).
- Console bridge `MWT.diagnostics.injectionStatus()` — so named because
  Phase 2 already took `injections()` (all keys) and `injection(key)` (one
  raw snapshot). Synchronous; warns on every finding; tables the rows plus
  the registered depth/role per key. **Safe by default:** what it RETURNS is
  `redactInjectionSnapshot()` output — payload text gated to
  `[content excluded — N chars]` markers and every string secret-scrubbed
  (same shared layer, same live `collectKnownSecrets()` list as Copy
  Report) — so the return value pastes without auditing.
  `injectionStatus({ includeContent: true })` includes (still scrubbed)
  payloads, and one key's byte-EXACT text stays on the deliberate
  single-key path, `injection(key)`. Console bridge and tab share one
  collector (`diagnostics_panel/injection.js`), so they can never disagree.
  Tests: `test/injection_tab.test.js` (52).
- **Post-landing review fix (same release):** the payload display originally
  shipped the (HTML-escaped) payload in the markup behind `hidden`. That met
  the content gate but not the redaction contract — escapeHtml() stops HTML
  injection, not secrets. The payload body is now DEFERRED (empty `<pre>` +
  snapshot key in the markup; `wireDiagnosticsPanel()` inserts it only on
  opt-in, as `textContent`, and clears it on un-tick) and SCRUBBED through
  the shared layer (`scrubPayloadForDisplay()` → `redactForReport()` with
  `collectKnownSecrets()`), pinned by tests carrying a key-shaped secret and
  an authenticated `user:pass@` URL. The same review closed the console
  side: `MWT.diagnostics.injectionStatus()` now returns
  `redactInjectionSnapshot()` output (payloads gated to size markers, all
  strings secret-scrubbed) by default, with `{ includeContent: true }` for
  scrubbed payloads and `injection(key)` as the deliberate exact-text path.

## [1.7.3]

### Added
- Diagnostics Phase 8 — 🗂️ Scope & storage tab: the Diagnostics panel's third
  live sub-tab answers "which lorebooks is this chat actually using, and
  WHY?" — the resolved character/chat identity and the current operation
  epoch (core/scope.js), the three lorebook names this scope resolves to
  with the reason each step of the resolution produced them, the saved
  bindings (stable identity key → book names, with the current one
  marked), per-book hydration and store versions, and the loud warning
  when scope silently fell back to the global books (fueled by Phase 3's
  `scope_fallback_global` counter: the banner names a LIVE fallback, and a
  footer line counts every fallback already recorded this session, so a
  fallback on a chat the user has since switched away from still shows).
  Resolution modes mirror `resolveBookNames()` branch-for-branch — global,
  saved-binding, newly-derived (flagged as save-on-next-resolve),
  collision-disambiguated (the shared-display-name case),
  sanitize-fallback-global (a name like "???" cannot become a filename),
  and fallback-global — but are RE-DERIVED read-only: the real resolver
  persists a binding on first sight of an identity, and the diagnostics
  panel is read-only by contract, so opening the tab never writes anything.
  That needed one new read-only accessor, `peekStore()` in
  `knowledge/store.js` (hydration · dirty · version per cached book; the
  existing `readField()` was unusable because it installs its fallback
  INTO the store). A Knowledge store whose load FAILED is the one
  red-level banner state ("writes blocked — the deliberate duplicate
  guard"); a store that simply has not been hydrated yet is amber and says
  so, because hydration is asynchronous and runs on chat change — the
  ordinary early state is not a fault. Amber also covers the other
  safe-but-silent recoveries. Same snapshot available to
  testers as `MWT.diagnostics.scope()` (synchronous), which warns on
  every finding; console bridge and tab share one collector
  (`diagnostics_panel/scope_storage.js`), so they can never disagree.
  `MWT.scope.diagnose()` remains the deeper dump (raw context fields).
  Read-only and open-and-read like every tab.

- Diagnostics Phase 7 — 🌐 Environment tab (the fork-compat probe): the
  Diagnostics panel's second live sub-tab answers "which SillyTavern is this,
  and which context APIs does it actually expose?" — MWT + SillyTavern
  versions (probing `SillyTavern.version`, `SillyTavern.manifest.version`,
  and the context's `version` field; "(not exposed)" is itself reported,
  since no client-side version field is documented for extensions), a
  feature-detection table for `getCurrentChatId`, `ctx.chatId`, the
  tokenizer (`estimateTokens()`'s exact three-source order, verified with a
  live call — a tokenizer that exists but throws is the state that silently
  degrades every token figure MWT shows), `ConnectionManagerRequestService`
  both on the context object and via the `shared.js` import core/api.js uses
  (with `constructPrompt` as its own line item, the member the Aikobots-4
  fork removed), and the world-info module tri-state behind Knowledge's
  reads/writes — plus the eleven raw context fields `MWT.scope.diagnose()`
  prints, with the same sentinels, so a pasted pane and a console dump
  compare line for line. The tab's headline is a banner verdict on the
  `getCurrentChatId()` premise underpinning `core/scope.js`, validated live
  on the running build: **ok** (quiet footnote), **fallback** (amber — scope
  is running on its `ctx.chatId` fallback; include the row when reporting
  from that fork), or **fail-closed** (red — no usable chat id, identity
  compares fail closed and chat-switch detection leans on the epoch counter
  alone). This is how the scope premise finally gets validated on real forks
  from tester reports, without a manual live-ST check per fork. Read-only and
  open-and-read like every tab; the one async probe (shared.js) renders as a
  "probing…" cell filled in once on open. The same snapshot is available to
  testers as the async `MWT.diagnostics.environment()`, which warns on any
  non-ok premise. Console bridge and tab share one collector
  (`diagnostics_panel/environment.js`), so they can never disagree.

## [1.7.2]

### Added
- Diagnostics Phase 6 — ❤️ Health tab (first live panel tab): the 🩺
  Diagnostics panel's Health sub-tab answers "is anything broken right now?"
  in one table — a row per module showing enabled · injection gate · busy ·
  tokens · auto-countdown · last run (time · ok/failed · duration; hover for
  model / HTTP status / retries) — under a header with the MWT version, the
  injected token load, and an unmissable red banner whenever the
  ⛔ panic switch (`injectionMasterOff`) is on. **Token counts state what they
  are counting.** Four modules report what they are injecting into the prompt
  right now; Knowledge reports the size of the lorebook it has written, which
  is a library, not prompt load — it has no injection path at all, and
  SillyTavern activates only the entries whose keywords match recent chat. The
  two are shown separately and never summed (`injecting: 4,651 tokens · +
  36,412 stored in lorebook (not injected)`), because a single combined figure
  reads as though the extension were sending its entire knowledge base every
  turn. Read-only and open-and-read:
  the snapshot is collected when the modal is built (re-open to refresh).
  Inconsistent per-module accessors are normalized (Chronicle's
  `threshold`-shaped countdown; Interiority's per-turn schedule with its
  dormant-poll state; negative countdowns clamp at 0), every accessor call is
  individually guarded so one broken cell can never blank the tab, and the
  same snapshot is available to testers as `MWT.diagnostics.health()`. To make
  the "last run" column real, all five modules' settings now stamp their key
  (`module: '<id>'`) onto API telemetry — previously every live call was
  recorded under module `'api'`, so `MWT.diagnostics.lastApiCall('<module>')`
  and the per-module `reasoning_content_fallback` warns never keyed
  correctly. Console bridge and tab share one collector
  (`diagnostics_panel/health.js`), so they can never disagree.
- Diagnostics Phase 5 — panel shell + redaction core + report shape: a new
  **🩺 Diagnostics** tab in the main MWT modal mounts the diagnostics panel
  with placeholders for the seven v1 tabs (Health, Environment, Scope &
  storage, Injection, Last request, Log, Integrity). The shared redaction
  layer (`core/redaction.js`) redacts `apiKey`, `customHeaders` values, and
  `apiUrl` (host only) unconditionally, and gates prompt / injected-payload
  content behind an explicit opt-in checkbox (default off, consequence stated
  in the label, never persisted). Because MWT interpolates the resolved
  endpoint and the upstream error body into its own error messages — and
  `core/notifications.js` captures every toast into the event ring — matching
  on field names alone was not enough: every string in a report is also
  scrubbed for this install's live key values, embedded URLs (reduced to
  scheme + host), and recognizable key/bearer-token shapes, and captured toast
  bodies are gated as content alongside payloads. **📋 Copy Report** produces the support-ready
  Markdown report — fenced JSON appendix (fence length adapts so payload
  content can never break out), header states whether content is included —
  serialized from the Phase 0–4 accessors, i.e. the same data the
  `MWT.diagnostics` console bridge shows. Still read-only, in-memory only;
  the redaction gate for Phases 6–12 is now in place.
- Diagnostics Phase 4 — settings provenance + Interiority auto-status (no UI
  yet): `resolveApiCall()` now reports which of its four config levels won
  (`module-profile → module-custom → global-profile → global-custom`) as a
  `source` field, and World State's `getEffectiveWorldSetting()` plus Story
  Planner's `getEffectivePlanSetting()` accept `{ provenance: true }` to
  return `{ value, source }` for their 3-level chain (per-chat override →
  legacy chat field → global) — making "the value is right but came from
  somewhere else" visible. Interiority gains `getAutoStatus()`, the auto-run
  accessor the other four modules already expose (null when autoMode is off;
  otherwise the §20 dormant-poll schedule). Console bridge:
  `MWT.diagnostics.settingsProvenance()` also surfaces that Chronicle,
  Knowledge, and Interiority have no per-chat/global settings split at all —
  see `DIAGNOSTICS_CONSOLE_GUIDE.md`. Instrumentation for the diagnostics
  panel is now complete; panel work (Phase 5) begins.

### Fixed
- Chronicle world-state sync: the trailing-time split of the Time Anchor line
  ("June 4, 2024 2:30pm" → Date + Time) now matches against a short bounded
  tail of the model-generated line instead of an end-anchored `\s+…$` pattern
  over the whole string. The old form rescanned an unusually long
  whitespace-heavy line once per start position (quadratic in the worst
  case); the cost is now constant regardless of line length. The same audit
  pass found the twin of that pattern in the World State injection rebuild:
  `splitWorldState()`'s archive-section pattern led with an unanchored `\s*`
  before its literal and rescanned whitespace runs the same way — and the
  chronicle sync feeds the parsed Date line straight into that rebuild, so
  the sync path stayed quadratic even with the split bounded. It is now
  line-anchored (`(?:^|\n)\s*`, the WORLD-STATE-06 convention already used
  by `extractOnlySection`/`replaceSection`), which also means a body line
  that merely mentions "## Archive (Stale)" mid-sentence no longer triggers
  removal. Regression tests in `test/remediation_followups.test.js` (audit P3).
- Dev tooling: refreshed `package-lock.json` so the transitive `nanoid`
  dependency (dev-only, via Vitest/Vite/PostCSS) resolves to 3.3.18,
  clearing GHSA-2v37-7h3g-55p8 — extension users were never exposed. Verified
  with a clean `npm audit` and the full test suite (audit P2).
- Pinned CI actions immutably (Taverany.org unpinned-action finding)

## [1.7.1]

### Fixed: Knowledge Tracker duplicate entries; mismatch UIDs

## [1.7.0]

### Added
- Diagnostics Phase 3 — silent-recovery counters (no UI yet): five quiet
  fallbacks now record `warn` events into the diagnostics ring, so "why is my
  data weird" reports arrive with evidence instead of guesswork:
  `json_repaired` (lenient parse recovered JSON that strict `JSON.parse`
  rejected), `reasoning_content_fallback` (empty `content`, reasoning channel
  used instead), `output_stripped` (markdown fences / "Here is…" preamble
  removed from an output), `scope_fallback_global` (Knowledge scope fell back
  to the shared global lorebooks), and `wi_script_unavailable` (ST world-info
  module missing — reads empty, writes blocked). Sizes and flags only, never
  content. See `DIAGNOSTICS_CONSOLE_GUIDE.md` → "Reading the output".
- Diagnostics Phase 2 — injected-payload snapshots (no UI yet):
  `applyExtensionPromptInjection()` now records exactly what it registered
  with SillyTavern via `setExtensionPrompt` — one snapshot per injection key,
  overwritten on each apply (`{ key, payload, role, depth, enabled, at }`,
  in-memory only), so a future panel can show the payload actually registered
  (placement in the final prompt stays unverified) instead of a misleading
  rebuild. Console bridge:
  `MWT.diagnostics.injections()` / `MWT.diagnostics.injection(key)` — see
  `DIAGNOSTICS_CONSOLE_GUIDE.md`.


## [1.6.1] - 2026-08-14

### Fixed
- **Interiority produced nothing on every turn** for the batched (default) and
  split generation modes. `getEvaluatedNpcNames` built its fallback candidate
  list as a `Set`, which fails the `Array.isArray` guard directly above it and
  then throws `candidates.map is not a function`. Only strict mode passed the
  optional `reportedNames` array that routed around the fallback, so it was the
  one unaffected path. The throw was swallowed by the `generateForCurrentMessage`
  try/catch, so the failure was silent: no thoughts, no intentions, and no ledger
  write, with only a console error to show for it. Introduced in v1.6.0.

## [1.6.0] - 2026-08-13

### Added
- Setting to change how many recent messages to ignore (Does NOT apply to interiority)

### Fixed
- Trackers should now ignore last 2 messages (except interiority)
- Swipes advancing the dormant-poll schedule
- Wake-survival leak for intentions

## [1.5.2] - 2026-08-13

### Fixed
- Interiority roster: strip parenthetical location/status annotations from the
  World State `Present:` line before parsing, so names like
  `Simon (living room, unpacking)` are no longer shattered into garbage NPC
  tokens (`Simon (living room`, `unpacking)`, …) (commit eb345fb).
- Corrected shared-module import paths in `core/api.js` and the Vitest config
  (commit 2fadb30).

## [1.5.1]

### Added
- Diagnostics (partial; Phase 1 no UI);  please see DIAGNOSTICS_CONSOLE_GUIDE.md to use it!

### Fixed
- Potential bug with Intentions/Thoughts not picking up second NPC Card (changed the fallback to include last few messages instead of only Present field in World State (commit ccd72239b74ff5999147deae9b46fac07b51423e))


## [1.5.0]

### Added
- CHANGELOG.md
- Phase 1 - 3 of unified backup/restore
- **Phase 4 — unified backup/restore UI** (`backup/render.js`): a "Backup /
  Restore" panel in the Settings tab plus a dry-run summary modal. Export
  downloads a versioned backup; Restore runs the two-step preview → confirm flow
  (with per-section added/updated/skipped/conflict counts, identity warnings, and
  per-message resolve counts), auto-downloads a pre-restore backup before
  writing, and supports merge vs exact (replace) modes and undo-last-restore.
  Backed by new pure-presenter unit tests (`test/backup_ui.test.js`). Phases
  2–3 of the engine (`collect.js`, `restore.js` lorebook-store round trip,
  preview fingerprint) are now user-reachable rather than console-only.

### Changed
- Added more lint rules: eqeqeq; prefer-const; no-shadow

### Fixed
- world-info.js warning in Vitest
- Intention resurection: tightened a guard to prevent deleted intentions from reappearing

## [1.4.23] - 2026-08-07

The reliability release. It closes the full 2026-08-02 audit baseline (every
flagged code finding and test-coverage gap), hardens async and chat-switch
behavior across all modules, and introduces the project's first lint gate and CI.

### Added
- **Lint + CI:** an ESLint correctness-only gate, plus a GitHub Actions workflow
  that runs lint + tests on every push (Node 20 & 22, with concurrency
  cancellation).
- **Shared core primitives** built and wired into production: `core/scope.js`,
  `core/revision.js`, `core/prompt.js`, and `core/api.js`.
- **Stable chat identity + operation-epoch guard** that underpins the new
  cross-chat contamination protections.
- **Relationship & stance provenance** tracking, with automatic and manual
  management.
- **Automatic relationship extraction** across the Knowledge Tracker.
- `finiteNumber` guard and safer API payload handling for non-finite values.
- `escapePromptBoundary` for safe narrator-facing text.
- Test suite expanded from 165 tests (9 files) to **430 tests (21 files)**,
  adding Tier 4 and Tier 5 regression tests, integration contracts, and a
  chat-switch harness.

### Changed
- Refactored message-event handling into a dedicated `core/event_router.js`;
  `onMessageDeleted` now accepts an `adjustCounters` option.
- `onMessageReceived` gained a `countMessage` flag for panic-counter symmetry.

### Fixed
- **Cross-chat contamination** during async operations: scope capturing and
  validation across world-state refresh, section regeneration, chronicle
  snapshots, interiority generation, and plan generation. In-flight scope tokens
  are now invalidated on chat change.
- **Auto-generate races:** replaced with a single cancellable timer and aligned
  cadence scheduling.
- **Chronicle:** no longer drops messages that arrive mid-snapshot, and message
  counting during snapshot generation is corrected.
- **World State:** provenance invalidation and character-budget limits on
  injected state; grounding-gate logic for strict and soft section regen;
  editor persist debounce is now scoped to its own chat; the document is re-read
  before a section-regeneration write; corrected an undefined `setStatus` call.
- **Knowledge:** NPC-registry access and cycle detection to prevent data loss
  and improve name resolution; entry-identity verification before overwrite;
  registry-name normalization to prevent stale-UID issues (case/whitespace); the
  store no longer hydrates erroneously on load failure.
- **Interiority:** key-migration collisions resolved; ledger field lengths
  capped to prevent payload bloat; turn-counter logic now aligns dormant-poll
  scheduling with successful generations and cleans stale thought blocks.
- **Presets:** the "YIELD RULE" no longer fires on ordinary disagreement.

## [1.4.7] - 2026-08-02 *(reconstructed)*

A stability pass focused on Interiority and store persistence.

### Fixed
- **Interiority:** now respects user settings for generating thoughts vs.
  intentions in split calls; hand-edited intentions survive rollbacks and are no
  longer re-added as duplicates; deleted intentions use a tombstone mechanism to
  prevent re-proposals; the player character no longer appears in the NPC roster
  during entry purging.
- **Store / Knowledge:** immediate saves to avoid lost profile pointers; the
  store stays dirty until its save actually lands.
- **World State:** a stale editor is no longer synced into a newly-loaded chat.

### Changed
- NPC behavior and simulation-mechanics enhancements.

## [1.4.0] - 2026-08-01 *(reconstructed)*

Story Planner feature work plus styling refinements.

### Added
- **Story Planner:** beat reminders and user notifications for overdue beats.
- **Story Planner:** arc-flag handling, with serialization round-trip tests.

### Changed
- Improved chat-message layout (better text wrapping and visibility).
- Updated preset content structure for clearer narrative handling.

## [1.3.0] - 2026-08-01 *(reconstructed — covers initial v1.0 → v1.3.0 development)*

The first tagged release, encompassing the initial build-out of all five modules
and the shared core. Summarized here by theme rather than by individual commit.

### Added
- **💭 Interiority module** (NPC private thoughts and persistent hidden
  intentions), including manual intention entries with inline editing, intention
  age tracking / grace periods, UUID-based per-message identifiers, and Aikobots
  v4 fork compatibility (hydration checks + fallbacks).
- **NPC Growth Profiles:** evidence capture and review (with quote
  verification), a consolidation pass with user overrides, profile generation
  with truncation detection, continuous incremental capture, ILS backfill, and a
  "Catch Up" action.
- **🗺️ Story Planner:** arc management and UI rendering, with enforcement modes
  for narrative control.
- **🧠 Knowledge Tracker:** NPC profile handling, quote verification for
  observations, and immediate metadata persistence.
- **Per-lorebook store** (`[MWT:store]`) with a stale-UID guard and scope-aware
  hydration, plus lorebook-resolution diagnostics.
- **Floating quick-access buttons** with viewport-clamped positioning and a
  reset-to-defaults action, including a mobile fixed-positioning fix.
- MIT license and a full-featured README; comprehensive core tests with
  SillyTavern-runtime stubs.

### Fixed
- Snapshot, proposal, and superseded-content handling to prevent data loss
  during rescans; message-window character-budget and chat-metadata handling for
  counter persistence; snapshot and chat-context validation to prevent data
  corruption.

---

[1.6.1]: https://github.com/brasen56/merged_world_tracker/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/brasen56/merged_world_tracker/compare/v1.5.2...v1.6.0
[1.5.2]: https://github.com/brasen56/merged_world_tracker/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/brasen56/merged_world_tracker/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/brasen56/merged_world_tracker/compare/v1.4.23...v1.5.0
[1.4.23]: https://github.com/brasen56/merged_world_tracker/compare/v1.4.7...v1.4.23
[1.4.7]: https://github.com/brasen56/merged_world_tracker/compare/v1.4.0...v1.4.7
[1.4.0]: https://github.com/brasen56/merged_world_tracker/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/brasen56/merged_world_tracker/releases/tag/v1.3.0

