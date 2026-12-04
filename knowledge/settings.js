/**
 * knowledge/settings.js — Settings manager and settings panel for the Knowledge module.
 */

import { createSettingsManager, syncSharedConnectionSettings, renderApiSettingsFields, readApiSettingsValues, wireApiSettingsFields } from '../core/index.js';

import { SETTINGS_KEY, state, getNpcsContentEl, ktSetStatus } from './state.js';
import { focusSettingsTarget, hasSettingsDraft } from '../core/settings_targets.js';
import { knowledgeInputAllowance } from './input_budget.js';

const { getSettings, saveSettings, hasValidSettings } = createSettingsManager({
    settingsKey: SETTINGS_KEY,
    legacyKey: 'knowledge_tracker_settings',
    defaults: {
        // Diagnostics (Phase 6): stamps this module's key onto API telemetry
        // (core/api.js apiModule() → captureApiCall) so per-module views — the
        // Health tab's last-run column, MWT.diagnostics.lastApiCall('knowledge')
        // — actually key on it instead of everything landing under 'api'.
        module: 'knowledge',
        connectionProfileId: '',
        apiUrl: '',
        apiKey: '',
        modelName: '',
        maxTokens: 8000,
        contextLimit: 0,
        temperature: 0.1,
        topP: 1.0,
        frequencyPenalty: 0,
        presencePenalty: 0,
        customHeaders: '',
        // Which lorebooks this module reads and writes:
        //   'global'    — one shared set of books (legacy behaviour)
        //   'character' — one set per character card, shared across their chats
        //   'chat'      — one set per chat file
        // Defaults to 'global' so existing installs are unchanged on upgrade.
        // See scope.js for how names are resolved and bound.
        scope: 'global',
        // Stable-key → resolved book names, so renaming a card does not orphan
        // its books. Written by scope.js; never edited by hand.
        bookBindings: {},
        // ── Lorebook auto-activation (opt-in; see knowledge/activation.js) ──
        // MWT creates lorebook files but never switched them on in ST's World
        // Info, so ST scanned nothing until each book was enabled by hand.
        // These toggles let MWT switch its own books on. Off by default so an
        // upgrade never changes a user's World Info setup.
        bindKnowledgeToChat: false,
        bindStateBook: false,
        // State activates independently of Knowledge's `scope` — the two
        // modules have different natural lifetimes (open-thread trackers are
        // usually character-wide; daily-state trackers are per-chat).
        //   'character' → the card's ADDITIONAL (aux) books — additive,
        //                  settings-only, never touches the card's own
        //                  primary lorebook (default: the clean case)
        //   'global'    → the global selection (active in every chat)
        //   'chat'      → not auto-bound in v1 (the single-entry chat slot
        //                  is reserved for the Knowledge book)
        stateScope: 'character',
        // Ledger of ONLY the World Info slot writes MWT made, so unbind is
        // surgical (removeActivationBindings undoes exactly these, nothing
        // else). Written by activation.js; never edited by hand.
        activation: { chatSlot: [], global: [], charAux: {} },
        autoTriggerEnabled: false,
        autoTriggerEveryN: 5,
        trackerCooldownMsgs: 3,
        npcAutoScanEnabled: false,
        npcAutoScanEveryN: 10,
        // Dossier Mode: when ON, scans produce richer NPC entries (role,
        // appearance, voice, background, secrets, agenda, etc.) stored in the
        // same lorebook entries. When OFF (default), uses the minimal format.
        dossierMode: false,
        // Continuous growth evidence capture (Part A — summary-proof by
        // construction). When ON, captures behavioral observations for major
        // profiled NPCs on a message cadence, appending to the raw evidence
        // tier. Uses a ts watermark so only the delta is processed.
        growthAutoCaptureEnabled: false,
        growthAutoCaptureEveryN: 15,
        // Debug: when ON, the auto-capture cadence shows a start toast in
        // addition to the completion toast. Off by default (noisy in normal
        // roleplay). Completion toasts for actual results/errors always fire.
        growthDebugToasts: false,
        // Automatic consolidation of the raw evidence backlog (opt-in). When
        // ON, after any capture completes, each NPC with at least `threshold`
        // raw observations that no consolidation pass has looked at yet gets
        // a bounded pass over exactly those (lowest id first), so new evidence
        // doesn't pile up while nobody is looking. Uncited observations a pass
        // already saw stay raw and never count. Manages the raw tier ONLY —
        // the consolidated and archived tiers keep growing unbounded, and
        // profiles / dossier lines are never touched automatically. Backs off
        // after failures and spends at most a few calls per capture; see
        // auto_consolidation.js for the full contract.
        growthAutoConsolidationEnabled: false,
        growthAutoConsolidationThreshold: 100,
        // When ON, the AI-played cast is treated as trackable NPCs rather than
        // excluded as "player names". Lets non-scenario cards flow into the
        // registry so growth profiles and relationships apply to them. Only the
        // human user ({{user}} / name1) stays excluded.
        //
        // Scope note: this swaps getPlayerNames() for getUserNames(), and
        // getPlayerNames covers the whole cast — {{char}} / name2 AND every
        // group-chat member. So in a group chat this unlocks every member, not
        // just the card in focus. That is the intent (relationships between AI
        // cast members are the point), and the UI label says so.
        trackMainCharAsNpc: false,
        // Continuous relationship extraction (auto-log + auto-save). On a message
        // cadence, reads recent messages, proposes edges + stances toward {{user}},
        // applies them to the relationship store, and re-syncs the affected NPC
        // lorebook entries. Manual edits are preserved: extraction only ADDS or
        // UPDATES edges/stances; it never deletes.
        relationshipAutoExtractEnabled: false,
        relationshipAutoExtractEveryN: 10,
    },
    logPrefix: '[MWT:Knowledge]',
});

export { getSettings, saveSettings, hasValidSettings };

export function showKnowledgeSettings() {
    const el = getNpcsContentEl();
    if (!el) return;
    if (el.querySelector('.kt-settings-form')) return focusSettingsTarget(el.querySelector('.kt-settings-form h3'));
    if ((hasSettingsDraft(el) || el.querySelector('#kt-proposal-editor'))
        && !confirm('Leave the current Knowledge view? Unsaved edits or pending previews will be discarded.')) {
        return focusSettingsTarget(el.querySelector('textarea, input, button') || el);
    }
    const s = getSettings();
    // Lorebook activation UI helpers: the effective state scope, and the
    // breadth warning for the case where the State slot is WIDER than the
    // book it switches on (e.g. lorebook scope "per chat" + State target
    // "character" activates each chat's State book in every chat with the
    // card — including chats that never wrote a line of it).
    const stateScopeChoice = ['global', 'character', 'chat'].includes(s.stateScope) ? s.stateScope : 'character';
    const ktScopeChoice = ['global', 'character', 'chat'].includes(s.scope) ? s.scope : 'global';
    const SCOPE_BREADTH = { chat: 1, character: 2, global: 3 };
    const breadthWarning = SCOPE_BREADTH[stateScopeChoice] > SCOPE_BREADTH[ktScopeChoice]
        ? `⚠ Lorebook scope is "${ktScopeChoice}" but the State target is "${stateScopeChoice}" — a ${ktScopeChoice}-level State book will be switched on in ${stateScopeChoice === 'global' ? 'every chat' : 'every chat with this card'}, including ones that never wrote it.`
        : '';
    const apiFieldOpts = {
        profileId: 'kt-cfg-connection-profile',
        urlId: 'kt-cfg-api-url', keyId: 'kt-cfg-api-key', modelId: 'kt-cfg-model',
        maxTokensId: 'kt-cfg-max-tokens', tempId: 'kt-cfg-temp', topPId: 'kt-cfg-top-p',
        freqId: 'kt-cfg-freq-pen', presId: 'kt-cfg-pres-pen', headersId: 'kt-cfg-headers',
        maxTokensDefault: 8000, tempDefault: 0.1,
        headersHintHtml: 'Custom Headers: JSON object of extra HTTP headers. Leave blank if unsure.',
    };
    el.innerHTML = `<div class="kt-settings-form">
        <h3 tabindex="-1">Knowledge Tracker Settings</h3>
        <div class="mwt-settings-grid">
            ${renderApiSettingsFields(s, apiFieldOpts)}
        </div>
        <div style="margin-top:12px">
            <label class="mwt-label" for="kt-cfg-scope">Lorebook scope</label>
            <select id="kt-cfg-scope" class="mwt-input">
                <option value="global" ${s.scope === 'global' || !s.scope ? 'selected' : ''}>Global — one shared set of lorebooks</option>
                <option value="character" ${s.scope === 'character' ? 'selected' : ''}>Per character — one set per character card</option>
                <option value="chat" ${s.scope === 'chat' ? 'selected' : ''}>Per chat — one set per chat file</option>
            </select>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">Which lorebooks NPC entries are written to. <strong>Global</strong> shares one "Knowledge Tracker" book across every chat and character — two characters with an NPC of the same name will share (and both inject) the same entry. <strong>Per character</strong> gives each card its own books, kept across all chats with that card. <strong>Per chat</strong> gives every chat its own. Changing this does not move existing entries; the previous books are left untouched.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-bind-kt-chat"><input type="checkbox" id="kt-cfg-bind-kt-chat" ${s.bindKnowledgeToChat ? 'checked' : ''}> Switch the Knowledge Tracker lorebook on automatically (this chat's World Info slot)</label>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">SillyTavern keeps <strong>one</strong> bound lorebook per chat. When ON, MWT claims that slot for its Knowledge book — but only when the slot is empty or already holds an MWT book; a book you chose yourself is never replaced. When OFF, enable the book by hand in the World Info panel.</p>
            <div style="margin-top:6px">
                <label for="kt-cfg-bind-state"><input type="checkbox" id="kt-cfg-bind-state" ${s.bindStateBook ? 'checked' : ''}> Switch the State Tracker lorebook on automatically</label>
                <div id="kt-cfg-state-scope-row" style="margin-top:6px;${s.bindStateBook ? '' : 'display:none'}">
                    <label class="mwt-label" for="kt-cfg-state-scope">State activation target</label>
                    <select id="kt-cfg-state-scope" class="mwt-input">
                        <option value="character" ${stateScopeChoice === 'character' ? 'selected' : ''}>Character — this card's additional books</option>
                        <option value="global" ${stateScopeChoice === 'global' ? 'selected' : ''}>Global — the shared World Info selection</option>
                        <option value="chat" ${stateScopeChoice === 'chat' ? 'selected' : ''}>Chat — (not auto-bound; slot belongs to Knowledge)</option>
                    </select>
                    <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px"><strong>Character</strong> adds the State book to the current card's <em>additional</em> World Info books — a settings-only write that leaves the card's own lorebook alone and is active in every chat with that card. <strong>Global</strong> switches it on for every chat. <strong>Chat</strong> cannot auto-bind (the chat slot is single-entry and reserved for the Knowledge book).</p>
                    ${breadthWarning ? `<p style="font-size:11px;color:var(--SmartThemeQuoteColor,#e6a23a);margin-top:4px"><strong>${breadthWarning}</strong></p>` : ''}
                </div>
                <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">MWT records every World Info slot it writes and only ever removes its own entries when you turn a toggle off.</p>
            </div>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-auto-trigger"><input type="checkbox" id="kt-cfg-auto-trigger" ${s.autoTriggerEnabled ? 'checked' : ''}> Auto-trigger state tracker updates</label>
            <div style="margin-top:6px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-auto-every">Every <input type="number" id="kt-cfg-auto-every" class="mwt-input" style="width:60px;display:inline-block" value="${s.autoTriggerEveryN || 5}" min="1" max="100"> messages</label>
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-cooldown">Cooldown <input type="number" id="kt-cfg-cooldown" class="mwt-input" style="width:60px;display:inline-block" value="${s.trackerCooldownMsgs || 3}" min="0" max="50"> messages</label>
            </div>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">Auto-trigger scans state trackers every N user messages. Cooldown prevents re-updating recently changed trackers.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-npc-autoscan"><input type="checkbox" id="kt-cfg-npc-autoscan" ${s.npcAutoScanEnabled ? 'checked' : ''}> Auto-scan for NPCs (minor/major)</label>
            <div style="margin-top:6px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-npc-every">Every <input type="number" id="kt-cfg-npc-every" class="mwt-input" style="width:60px;display:inline-block" value="${s.npcAutoScanEveryN || 10}" min="1" max="100"> messages</label>
            </div>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">Auto-scan analyses recent messages for new or updated NPCs every N user messages and stages proposals for review.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-dossier-mode"><input type="checkbox" id="kt-cfg-dossier-mode" ${s.dossierMode ? 'checked' : ''}> <span aria-hidden="true">📋</span> Dossier Mode (richer NPC entries)</label>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, NPC scans capture detailed dossier fields (role, appearance, voice, background, personality, secrets, agenda, canon lock, etc.). Major NPCs gain an <strong>📋 Enrich</strong> button to fill in all dossier fields from chat history, and a <strong>🎯 Fields</strong> button to refresh individual stale fields. Entries stay in the same lorebook. Off = the minimal format.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-growth-auto"><input type="checkbox" id="kt-cfg-growth-auto" ${s.growthAutoCaptureEnabled ? 'checked' : ''}> <span aria-hidden="true">🌱</span> Auto-capture growth evidence (continuous)</label>
            <div style="margin-top:6px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-growth-every">Every <input type="number" id="kt-cfg-growth-every" class="mwt-input" style="width:60px;display:inline-block" value="${s.growthAutoCaptureEveryN || 15}" min="1" max="100"> messages</label>
            </div>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, captures behavioral observations for major profiled NPCs on a message cadence and appends them to the raw evidence tier. Uses a timestamp watermark so only the <em>delta</em> (new messages) is processed — summary-proof by construction (observations are distilled while raw messages are live). Only affects NPCs that already have a growth evidence file; run "Generate growth profile" once per NPC to enroll it.</p>
            <div style="margin-top:6px">
                <label for="kt-cfg-growth-debug"><input type="checkbox" id="kt-cfg-growth-debug" ${s.growthDebugToasts ? 'checked' : ''}> Show "Auto-capturing…" start toast (debug)</label>
                <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, the auto-capture cadence fires a toast when it starts (useful for testing). Off by default — completion toasts for results/errors always fire regardless.</p>
            </div>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-growth-consolidate-auto"><input type="checkbox" id="kt-cfg-growth-consolidate-auto" ${s.growthAutoConsolidationEnabled ? 'checked' : ''}> <span aria-hidden="true">🌿</span> Auto-consolidate raw evidence (backlog management)</label>
            <div style="margin-top:6px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-growth-consolidate-threshold">When an NPC has <input type="number" id="kt-cfg-growth-consolidate-threshold" class="mwt-input" style="width:70px;display:inline-block" value="${s.growthAutoConsolidationThreshold || 100}" min="10" max="1000"> raw observations no consolidation pass has looked at yet</label>
            </div>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, a consolidation pass runs automatically after any capture once enough new evidence has piled up for an NPC, covering only observations no earlier pass has seen (at most 150 per call, and at most 3 calls per capture across all NPCs). Observations a pass looked at but didn't use stay raw and don't count toward the threshold — press Consolidate yourself to give them another look. Claims you Expand are never rebuilt automatically. Failed passes back off, nothing is deleted, and profiles / dossier lines are never touched automatically. 100 is a good default for long-running chats.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-track-mainchar"><input type="checkbox" id="kt-cfg-track-mainchar" ${s.trackMainCharAsNpc ? 'checked' : ''}> <span aria-hidden="true">🎭</span> Track AI characters ({{char}} + group members) as NPCs</label>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, the AI-played cast is no longer excluded from scans — the character card ({{char}}), <em>and every member of a group chat</em>, flow into the NPC registry like any other character, so growth profiles and relationships apply to them too. Only {{user}} stays excluded. Useful for non-scenario cards where the character itself is the focus, and for group chats where you want relationships tracked between the cast.</p>
        </div>
        <div style="margin-top:12px">
            <label for="kt-cfg-rel-auto"><input type="checkbox" id="kt-cfg-rel-auto" ${s.relationshipAutoExtractEnabled ? 'checked' : ''}> <span aria-hidden="true">🔗</span> Auto-log relationships (extract + save)</label>
            <div style="margin-top:6px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                <label style="font-size:12px;color:var(--mwt-text-dim)" for="kt-cfg-rel-every">Every <input type="number" id="kt-cfg-rel-every" class="mwt-input" style="width:60px;display:inline-block" value="${s.relationshipAutoExtractEveryN || 10}" min="1" max="100"> messages</label>
            </div>
            <p style="font-size:11px;color:var(--mwt-text-dim);margin-top:4px">When ON, scans recent messages on a cadence, extracts relationship edges (between tracked NPCs) and each NPC's stance toward {{user}}, saves them to the relationship store, and re-syncs the affected lorebook entries. Manual edits are preserved — extraction only adds or updates, never deletes.</p>
        </div>
        <div class="mwt-flex mwt-gap-4 mwt-mt-8" style="margin-top:12px">
            <button id="kt-save-settings" class="mwt-btn mwt-btn-primary">Save Settings</button>
            <button id="kt-cancel-settings" class="mwt-btn">Cancel</button>
        </div>
        <div id="kt-status" class="kt-status" style="margin-top:8px"></div>
    </div>`;

    focusSettingsTarget(el.querySelector('.kt-settings-form h3'));
    wireApiSettingsFields(el, apiFieldOpts);
    // Keep this Knowledge-only control beside Max Tokens in both connection
    // modes without adding a context setting to other modules' shared fields.
    const maxTokensEl = el.querySelector('#kt-cfg-max-tokens');
    maxTokensEl?.insertAdjacentHTML('afterend', `
        <label class="mwt-label" for="kt-cfg-context-limit">Knowledge model context size (tokens)</label>
        <input id="kt-cfg-context-limit" class="mwt-input" type="number" min="0" step="1"
            value="${knowledgeInputAllowance(s).contextLimit}" aria-describedby="kt-cfg-context-help kt-cfg-input-allowance">
        <p id="kt-cfg-context-help" style="grid-column:1/3;font-size:11px;color:var(--mwt-text-dim)">Total input plus output capacity configured for the backend Knowledge calls use. Includes the response reserve (Max Tokens) and a 10% safety margin. 0 disables input budgeting. This is independent of the main chat's context size.</p>
        <p id="kt-cfg-input-allowance" style="grid-column:1/3;font-size:11px;color:var(--mwt-text-dim)" aria-live="polite"></p>`);
    const updateInputAllowance = () => {
        const budget = knowledgeInputAllowance({
            contextLimit: el.querySelector('#kt-cfg-context-limit')?.value,
            maxTokens: maxTokensEl?.value,
        });
        const hint = el.querySelector('#kt-cfg-input-allowance');
        if (hint) hint.textContent = budget.contextLimit
            ? `Estimated input allowance: ${budget.inputAllowance.toLocaleString('en-US')} tokens (context minus response reserve minus 10% margin).${budget.outputReserve + budget.margin > budget.contextLimit ? ' The response reserve and margin alone exceed the context size.' : ''}`
            : 'Input guard disabled; input estimates are still recorded in diagnostics.';
    };
    el.querySelector('#kt-cfg-context-limit')?.addEventListener('input', updateInputAllowance);
    maxTokensEl?.addEventListener('input', updateInputAllowance);
    updateInputAllowance();
    el.querySelector('#kt-save-settings')?.addEventListener('click', () => {
        const apiValues = readApiSettingsValues(el, apiFieldOpts);
        // Cooldown 0 ("no cooldown") is a legitimate value (the input allows
        // min=0), so don't use `Number(...) || 3` — that clobbers 0 to 3.
        const cooldownN = parseInt(el.querySelector('#kt-cfg-cooldown')?.value, 10);
        // `s` was read when the panel rendered, so it holds the pre-edit value.
        const previousScope = s.scope || 'global';
        const chosenScope = el.querySelector('#kt-cfg-scope')?.value;
        // Same pattern for the activation toggles — prev from `s`, new from
        // the form — so the save handler can reconcile World Info bindings.
        const stateScopeChosen = el.querySelector('#kt-cfg-state-scope')?.value;
        const newBindKt = el.querySelector('#kt-cfg-bind-kt-chat')?.checked ?? false;
        const newBindState = el.querySelector('#kt-cfg-bind-state')?.checked ?? false;
        const prevBindKt = !!s.bindKnowledgeToChat;
        const prevBindState = !!s.bindStateBook;
        const prevStateScope = ['global', 'character', 'chat'].includes(s.stateScope) ? s.stateScope : 'character';
        const newStateScope = ['global', 'character', 'chat'].includes(stateScopeChosen) ? stateScopeChosen : 'character';
        const saved = saveSettings({
            ...apiValues,
            contextLimit: knowledgeInputAllowance({ contextLimit: el.querySelector('#kt-cfg-context-limit')?.value }).contextLimit,
            scope: ['global', 'character', 'chat'].includes(chosenScope) ? chosenScope : 'global',
            autoTriggerEnabled: el.querySelector('#kt-cfg-auto-trigger')?.checked ?? false,
            autoTriggerEveryN: Number(el.querySelector('#kt-cfg-auto-every')?.value) || 5,
            trackerCooldownMsgs: Number.isFinite(cooldownN) && cooldownN >= 0 ? cooldownN : 3,
            npcAutoScanEnabled: el.querySelector('#kt-cfg-npc-autoscan')?.checked ?? false,
            npcAutoScanEveryN: Number(el.querySelector('#kt-cfg-npc-every')?.value) || 10,
            dossierMode: el.querySelector('#kt-cfg-dossier-mode')?.checked ?? false,
            growthAutoCaptureEnabled: el.querySelector('#kt-cfg-growth-auto')?.checked ?? false,
            growthAutoCaptureEveryN: Number(el.querySelector('#kt-cfg-growth-every')?.value) || 15,
            growthDebugToasts: el.querySelector('#kt-cfg-growth-debug')?.checked ?? false,
            growthAutoConsolidationEnabled: el.querySelector('#kt-cfg-growth-consolidate-auto')?.checked ?? false,
            // Clamp to the input's bounds — a hand-edited value outside
            // 10–1000 would silently arm (or disarm) the trigger.
            growthAutoConsolidationThreshold: Math.min(1000, Math.max(10, Number(el.querySelector('#kt-cfg-growth-consolidate-threshold')?.value) || 100)),
            trackMainCharAsNpc: el.querySelector('#kt-cfg-track-mainchar')?.checked ?? false,
            relationshipAutoExtractEnabled: el.querySelector('#kt-cfg-rel-auto')?.checked ?? false,
            relationshipAutoExtractEveryN: Number(el.querySelector('#kt-cfg-rel-every')?.value) || 10,
            bindKnowledgeToChat: newBindKt,
            bindStateBook: newBindState,
            stateScope: newStateScope,
        });
        if (!saved) {
            ktSetStatus('Settings could not be saved.', 'error');
            return;
        }
        state.activeSubTab = 'staging';
        // A scope change points the module at different lorebooks, so the
        // cached stores for the old books must be flushed and the new ones
        // loaded before anything reads the registry again. It must ALSO
        // switch off whatever the OLD scope had MWT activate (the ledger
        // knows; the current names are already the new ones) — otherwise the
        // previous books stay active in ST while MWT stops writing them.
        // reloadStores('scope change') then prunes the ledger and binds the
        // new books, so this branch is the full activation story.
        if (chosenScope !== previousScope) {
            // The relationship NPC/type filters reference the previous scope's
            // NPC/type universe — the re-render below would otherwise carry
            // them into a different lorebook's edge set (the same staleness a
            // chat change resets in onChatChanged).
            state.relFilterNpc = '';
            state.relFilterType = '';
            import('./activation.js')
                .then((m) => m.removeActivationBindings({ chat: true, state: true }))
                .catch(() => { /* activation must never block the reload */ })
                .then(() => import('./index.js'))
                .then(({ reloadStores }) => reloadStores('scope change'))
                .then(() => import('./render.js'))
                .then(({ renderNpcsSubTab }) => renderNpcsSubTab());
        } else {
            // Reconcile World Info activation for the new toggle values.
            // apply/remove are idempotent and guarded. A stateScope switch
            // unbinds the old slot first so the book is not left on in two
            // slots; a toggle-off undoes exactly the ledgered writes.
            const ktTurnedOn = newBindKt && !prevBindKt;
            const ktTurnedOff = !newBindKt && prevBindKt;
            const stateTurnedOn = newBindState && !prevBindState;
            const stateTurnedOff = !newBindState && prevBindState;
            const stateScopeSwitched = newBindState && prevStateScope !== newStateScope;
            if (ktTurnedOn || ktTurnedOff || stateTurnedOn || stateTurnedOff || stateScopeSwitched) {
                import('./activation.js').then(async (m) => {
                    if (ktTurnedOff || stateTurnedOff) {
                        await m.removeActivationBindings({ chat: ktTurnedOff, state: stateTurnedOff });
                    }
                    if (stateScopeSwitched) {
                        await m.removeActivationBindings({ state: true });
                        m.pruneStaleLedger();
                    }
                    if (ktTurnedOn || stateTurnedOn || stateScopeSwitched) {
                        const res = await m.applyActivationBindings('settings-save');
                        const notes = [...res.conflicts, ...res.skipped];
                        if (notes.length) {
                            ktSetStatus(`Settings saved. Lorebook activation: ${notes.join(' · ')}`, 'warning');
                        }
                    }
                }).catch(() => { /* guarded inside; never surface a crash */ });
            }
            import('./render.js').then(({ renderNpcsSubTab }) => renderNpcsSubTab());
        }
        ktSetStatus('Settings saved.', 'success');
    });
    // Show/hide the State activation target row with its toggle.
    el.querySelector('#kt-cfg-bind-state')?.addEventListener('change', (e) => {
        const row = el.querySelector('#kt-cfg-state-scope-row');
        if (row) row.style.display = e.target.checked ? '' : 'none';
    });
    el.querySelector('#kt-cancel-settings')?.addEventListener('click', () => {
        state.activeSubTab = 'staging';
        import('./render.js').then(({ renderNpcsSubTab }) => renderNpcsSubTab());
    });
}

export function syncGlobalSettings(patch) {
    return syncSharedConnectionSettings(getSettings, saveSettings, patch, '[MWT:Knowledge]');
}