/**
 * knowledge/evidence.js — Two-tier NPC growth evidence store (Slice 2).
 *
 * Implements the evidence file data model from NPC_GROWTH_BLUEPRINT.md:
 *
 *   {
 *     npc: "Name",
 *     raw: [ { id, category, claim, quote, msgIdx, ts, capturedAt, canon? } ],
 *     consolidated: [ { id, category, claim, sources: [rawId...], firstSeen, lastSeen, confidence } ],
 *     archivedRaw: [ ...same shape as raw, retained for audit... ],
 *     meta: { createdAt, updatedAt, lastProfileAt, lastCaptureTs }
 *   }
 *
 * Invariants enforced here (from the blueprint's non-negotiable rules):
 *
 * - **Accumulate, don't overwrite** — capture appends to `raw[]` only.
 *   Only consolidation or a user edit distills/moves evidence.
 * - **Anchoring** — every raw observation carries a quote receipt.
 * - **`ts` canonical, `msgIdx` diagnostic** — timestamps survive message
 *   deletion/edit; message indices do not.
 * - **Canon override** — user-authored canon beats all inference and survives
 *   regeneration. Canon claims are flagged on raw entries.
 *
 * Slice 3 will add the consolidation pass (raw → consolidated with back-
 * references, raw → archived). The schema and helpers are designed for it
 * from day one so no migration is needed later.
 */

import { getChatMeta, persistChatMeta, preserveQuarantinedRecords, getChat, sendDateToMs, record } from '../core/index.js';
import { GROWTH_EVIDENCE_KEY } from './state.js';
import { knowledgeEvidenceSchema, checkConsolidated } from './schema.js';
import { fingerprintValue } from '../core/quarantine.js';
import { clonePlainData } from '../core/schema.js';
import { getReceiptIdentity } from '../core/message_identity.js';
// Part 6 write-seam pause guard. Direct import (not the barrel) so the REAL
// pause singleton is read even under the test barrel→stub alias.
import { isStoreWriteBlocked } from '../core/schema_status.js';

// ─── Evidence map (all NPCs in this chat) ─────────────────────────────────────

// ─── Staged working copy (checked-commit boundary) ────────────────────────────
//
// getEvidenceMap() hands callers a DETACHED clone of the live map, staged once
// and reused (same object) until the next commit, so the established
// mutate-then-saveEvidenceMap() programming model is unchanged — but the
// mutations land in the staged copy, never in chat metadata. saveEvidenceMap()
// validates the STAGED value and only then replaces the live one — with a
// fully DETACHED clone of the canonical value, since the validator's output
// still shares its nested objects with the staged input it validated — so a
// refused write (a fatal finding, or a quarantine container that refuses the
// records) really does leave the previous value intact: there is nothing to
// restore, because nothing was ever mutated in place, and a committed write
// leaves the staged copy and live metadata sharing no object at any depth.
//
// _stagedEvidenceBase pins the live object the copy was staged from. If the
// live value is replaced underneath us (chat switch, backup restore), a commit
// is refused rather than clobbering the replacement with stale staged data.

let _stagedEvidenceMap = null;
let _stagedEvidenceBase = undefined;

function _resetEvidenceStaging() {
    _stagedEvidenceMap = null;
    _stagedEvidenceBase = undefined;
}

/**
 * Get the evidence map for this chat: { npcName: EvidenceFile }.
 * Returns a DETACHED staged working copy (mutate, then call saveEvidenceMap()
 * to validate and commit it — mutations never touch chat metadata directly).
 *
 * The same staged object is returned until the next commit, so callers may
 * hold several references (the map, an evidence file, a nested array) across
 * several mutations and they all see each other before the save.
 *
 * @returns {Object<string, EvidenceFile>}
 */
export function getEvidenceMap() {
    const meta = getChatMeta();
    const stored = meta?.[GROWTH_EVIDENCE_KEY];
    // Only a GENUINELY ABSENT map (undefined/null) is created eagerly — that
    // write is lossless, and callers need a map to mutate before
    // saveEvidenceMap() commits it. A PRESENT-but-invalid map ('' / 0 / any
    // non-object) must survive the read untouched: replacing it here would
    // destroy the raw value before the write seam could refuse on it, so the
    // reader gets a DETACHED throwaway {} and saveEvidenceMap() keeps the
    // previous value intact.
    if (stored === undefined || stored === null) {
        if (!meta) return {};
        meta[GROWTH_EVIDENCE_KEY] = {};
    } else if (typeof stored !== 'object' || Array.isArray(stored)) {
        _resetEvidenceStaging();
        return {};
    }
    const live = meta[GROWTH_EVIDENCE_KEY];
    if (_stagedEvidenceMap !== null && _stagedEvidenceBase === live) {
        return _stagedEvidenceMap;
    }
    _stagedEvidenceMap = clonePlainData(live);
    _stagedEvidenceBase = live;
    return _stagedEvidenceMap;
}

/**
 * Commit the staged evidence map to chat metadata.
 * Call after mutating the object returned by getEvidenceMap().
 *
 * The evidence WRITE SEAM (design §8, Part 3): the COMPLETE staged map is
 * validated by the registered knowledgeEvidence schema, and only a fully
 * successful validation (with quarantine preservation accepted) commits —
 * chat metadata is replaced wholesale, by a fully DETACHED clone of the
 * canonical value (the validator's output shares nested objects with the
 * staged input, so it must never be committed as-is). Because mutations only
 * ever landed in the staged copy, every refusal (an unreadable proposal, or a
 * quarantine container that declines the records) genuinely leaves the
 * PREVIOUS stored value intact: there is nothing that was mutated in place
 * and would need restoring. A record the schema rejects is quarantined
 * (design §5.2) out of the committed map but preserved whole in the
 * chat-local quarantine container, in the same write.
 *
 * The commit is CHECKED: callers that re-key or merge evidence files depend
 * on knowing whether the write landed — a refusal leaves the files under
 * their OLD names, and reporting that as a success would strand them there
 * silently. Every path returns a result:
 *
 *   { ok: true }                     — nothing was staged; a no-op save
 *   { ok: true, committed: true }    — the staged map was committed
 *   { ok: false, reason: 'store-paused' }        — runtime schema gate (§7.5)
 *   { ok: false, reason: 'invalid-store' }       — the stored map is not an object
 *   { ok: false, reason: 'store-replaced' }      — live value replaced underneath staging
 *   { ok: false, reason: 'validation-fatal' }    — the staged map is unreadable
 *   { ok: false, reason: 'quarantine-refused', detail } — quarantine records
 *       could not be preserved; `detail` carries preserveQuarantinedRecords'
 *       reason
 *
 * @returns {{ok: boolean, committed?: boolean, reason?: string, detail?: string}}
 */
export function saveEvidenceMap() {
    const meta = getChatMeta();
    const live = meta?.[GROWTH_EVIDENCE_KEY];
    // Part 6: a store paused by the runtime schema gate keeps its untouched
    // original as the recoverable state — a module write would validate the
    // unprepared value at the current version and replace it (a silent
    // downgrade for a future-version store, exactly what §12 forbids). The
    // only exception is the §7.5 privileged-preparation window.
    if (isStoreWriteBlocked(knowledgeEvidenceSchema.id)) {
        console.warn('[MWT:Knowledge] Evidence write refused — the store is paused for this chat (schema preparation); the previous value was kept.');
        _resetEvidenceStaging();
        return { ok: false, reason: 'store-paused' };
    }
    // Nothing to validate when the store does not exist yet — getEvidenceMap()
    // callers create it before mutating, and a save without a store is a no-op.
    if (!live || typeof live !== 'object' || Array.isArray(live)) {
        if (live !== undefined && live !== null) {
            console.warn('[MWT:Knowledge] Evidence write refused — the evidence map is not an object; the previous value was kept.');
            persistChatMeta();
            return { ok: false, reason: 'invalid-store' };
        }
        persistChatMeta();
        return { ok: true };
    }
    if (_stagedEvidenceMap === null) {
        // Nothing was staged since the last commit (or the last refusal reset
        // staging) — there is no edit to commit.
        return { ok: true };
    }
    if (_stagedEvidenceBase !== live) {
        // The live value was replaced underneath us (chat switch / backup
        // restore). Committing the staged copy now would clobber that
        // replacement with stale data — refuse closed and drop the edit
        // instead.
        console.warn('[MWT:Knowledge] Evidence write refused — the evidence map changed underneath an uncommitted edit; the edit was dropped and the current value was kept.');
        _resetEvidenceStaging();
        return { ok: false, reason: 'store-replaced' };
    }
    const staged = _stagedEvidenceMap;
    const validation = knowledgeEvidenceSchema.validate(staged);
    for (const issue of validation.issues) {
        console.warn(`[MWT:Knowledge] ${issue.severity}: ${issue.message}`);
    }
    if (validation.issues.some(issue => issue.severity === 'fatal')) {
        // An unreadable proposal must not be committed: leave the previous
        // (live) value intact (design §3.5 category 4). Nothing was mutated
        // in place, so metadata is already correct — but the STAGED copy still
        // holds the refused edit, and every later read returns that same
        // object. Drop it so "the previous value was kept" is true of what the
        // module reads next too, instead of the refused mutation persisting in
        // the working copy and being re-proposed on every subsequent save.
        _resetEvidenceStaging();
        return { ok: false, reason: 'validation-fatal' };
    }
    // §5.2: the canonical commit is only allowed to land if rejected records
    // were preserved. A refused quarantine container means they cannot be —
    // keep the live map exactly as it is instead of replacing it.
    const preserved = preserveQuarantinedRecords(knowledgeEvidenceSchema.id, validation.issues, {
        sourceVersion: knowledgeEvidenceSchema.currentVersion,
    });
    if (!preserved.ok) {
        console.warn(`[MWT:Knowledge] Evidence write refused — quarantined records could not be preserved (${preserved.reason}); the previous value was kept.`);
        // Same rule as the fatal refusal above: drop the staged copy so the
        // refused edit does not survive in what later reads hand back.
        _resetEvidenceStaging();
        return { ok: false, reason: 'quarantine-refused', detail: preserved.reason };
    }
    // CHECKED COMMIT: only now does chat metadata change — wholesale, to the
    // canonical form of the staged copy. The live value's previous contents
    // were never exposed to caller mutations, so the "previous value kept"
    // promise holds by construction.
    const canonical = validation.data;
    // The validator builds its canonical value AROUND the staged input: fresh
    // file shells, but the SAME nested objects (a file's meta container, the
    // accepted raw/consolidated records, pass-through fields). Committing it
    // directly would alias the staged graph INTO chat metadata — every later
    // caller mutation on the object getEvidenceMap() still hands out (touch()
    // stamping file.meta, an edit to a raw record, a push into a tier) would
    // land in metadata BEFORE the next validation could see or refuse it.
    // Commit a fully DETACHED clone instead, so live metadata and the staged
    // copy share no object at any depth.
    const committed = clonePlainData(canonical);
    meta[GROWTH_EVIDENCE_KEY] = committed;
    // Re-bind staging to the committed value and sync the canonical form back
    // INTO the staged map in place (top-level identity preserved). Callers
    // still holding the staged map keep the old live-object semantics: their
    // map matches what was committed, and the next mutate→save cycle stages
    // against the new base. The synced values come from the canonical
    // PROPOSAL — a dead object no reader can reach — never from `committed`,
    // so this sync cannot re-introduce aliasing with live metadata.
    for (const key of Object.keys(staged)) {
        if (!Object.prototype.hasOwnProperty.call(canonical, key)) delete staged[key];
    }
    for (const [key, value] of Object.entries(canonical)) {
        if (staged[key] === value) continue;
        let unchanged = false;
        try {
            unchanged = fingerprintValue(staged[key]) === fingerprintValue(value);
        } catch { /* unfingerprintable ⇒ treat as changed */ }
        if (!unchanged) staged[key] = value;
    }
    _stagedEvidenceBase = committed;
    persistChatMeta();
    return { ok: true, committed: true };
}

// ─── Per-NPC evidence file ───────────────────────────────────────────────────

/**
 * Get the evidence file for a specific NPC, creating an empty skeleton if it
 * doesn't exist yet.
 *
 * @param {string} name — NPC name
 * @param {boolean} [create=true] — if false, return null when no file exists
 * @returns {EvidenceFile|null}
 */
export function getEvidenceFile(name, create = true) {
    const map = getEvidenceMap();
    if (!map[name] && create) {
        map[name] = {
            npc: name,
            raw: [],
            consolidated: [],
            archivedRaw: [],
            meta: { createdAt: Date.now(), updatedAt: Date.now(), lastProfileAt: null },
        };
        saveEvidenceMap();
    }
    return map[name] || null;
}

/**
 * Does this NPC have an evidence file (i.e. has growth capture been run)?
 * Used by the registry gate and to decide whether DOSSIER_UPDATE_PROMPT
 * should skip the Personality: line.
 *
 * @param {string} name — NPC name
 * @returns {boolean}
 */
export function hasEvidenceFile(name) {
    const file = getEvidenceMap()[name];
    // The `enrolled` flag keeps an NPC in the continuous-capture gate even
    // after clearEvidence() wipes its tiers to empty (item 7 fix). Without it,
    // a cleared NPC is silently dropped from background capture until the user
    // manually captures again — which is exactly when you want it running.
    return !!(file && (file.enrolled === true || file.raw?.length > 0 || file.consolidated?.length > 0));
}

/**
 * Delete an NPC's entire evidence file (all tiers + meta).
 * Used when an NPC is removed from the registry.
 *
 * @param {string} name — NPC name
 */
export function deleteEvidenceFile(name) {
    const map = getEvidenceMap();
    delete map[name];
    saveEvidenceMap();
}

// ─── Rename / merge support (TODO §1 entity identity service) ────────────────
//
// Evidence files are keyed by NPC name in chat metadata, so an identity
// rename or merge has to re-key them or the dossier/profile machinery silently
// re-enrolls the NPC with empty evidence — losing every quote receipt the
// growth system is built on. These helpers exist so identity.js never touches
// the staged-map internals directly.

/**
 * Preflight an identity rekey (rename or merge) against the evidence store.
 *
 * renameEvidenceFile()/mergeEvidenceFiles() re-key evidence files through the
 * checked commit seam, and a refused commit leaves every file under its OLD
 * name. For a rename that strands the file behind the registry's new key
 * (nothing but the alias keeps it reachable); for a merge it is worse — the
 * absorbed name no longer has a registry record at all, so its evidence is
 * orphaned. The identity service therefore asks BEFORE it mutates anything:
 * when any of these NPCs has evidence to move and the store cannot accept a
 * write right now, the rename/merge is refused while every surface is still
 * consistent and can be retried once the store accepts writes again.
 *
 * This is a PREFLIGHT, not a guarantee: it sees the refusals that are visible
 * without doing the work (the §7.5 pause gate). Refusals only the full
 * validate-and-preserve pass can see (a fatal proposal, a quarantine
 * container that declines records) are still reported by the checked
 * saveEvidenceMap() result the re-key helpers propagate.
 *
 * @param {...string} names — the NPC name(s) whose evidence files would move
 * @returns {{ok:boolean, reason?:string, affected?:string[]}} — ok:true when
 *   no evidence is affected, or the store can accept the re-key write
 */
export function canRekeyEvidence(...names) {
    const map = getEvidenceMap();
    const affected = names.filter(name => name && map[name] !== undefined);
    if (affected.length === 0) return { ok: true };
    if (isStoreWriteBlocked(knowledgeEvidenceSchema.id)) {
        return { ok: false, reason: 'store-paused', affected };
    }
    return { ok: true };
}

/**
 * Preflight a RENAME's evidence re-key — canRekeyEvidence's pause gate plus
 * the destination check renameEvidenceFile() itself makes.
 *
 * A file already sitting under the NEW name (typically an orphan left behind
 * by a removed record) makes renameEvidenceFile() refuse with
 * `target-exists`: two evidence histories colliding is the merge flow's
 * decision, not the rename's. Without this preflight that refusal surfaces
 * only as a warning AFTER the registry has already moved, stranding the old
 * file behind an alias; with it, the rename refuses up front while every
 * surface is still consistent, and the collision can be resolved (merge or
 * clear the orphan) before retrying. The destination check only matters when
 * there is a file to move — an orphan under the new name with no old-name
 * file re-keys nothing and does not block the rename.
 *
 * @param {string} oldName — the current (canonical) NPC name
 * @param {string} newName — the new canonical NPC name
 * @returns {{ok:boolean, reason?:string, affected?:string[]}} — ok:true when
 *   no evidence is affected, or the re-key write can proceed
 */
export function canRenameEvidence(oldName, newName) {
    const preflight = canRekeyEvidence(oldName);
    if (!preflight.ok) return preflight;
    const map = getEvidenceMap();
    if (map[oldName] && map[newName] !== undefined) {
        return { ok: false, reason: 'target-exists', affected: [oldName] };
    }
    return { ok: true };
}

/**
 * Move one NPC's evidence file to a new name (user-approved rename).
 *
 * @param {string} oldName — the current (canonical) NPC name
 * @param {string} newName — the new canonical NPC name
 * @returns {{ok:boolean, reason?:string, moved:boolean}} — `target-exists`
 *   refuses rather than overwrite: a destination file means two evidence
 *   histories are colliding, which is the merge flow's decision, not the
 *   rename's. A refused commit reports `save-refused:<why>` with moved:false —
 *   the previous map was kept, so the file is still under `oldName`.
 */
export function renameEvidenceFile(oldName, newName) {
    const map = getEvidenceMap();
    if (!map[oldName]) return { ok: true, moved: false };
    if (map[newName]) return { ok: false, reason: 'target-exists', moved: false };
    map[newName] = { ...map[oldName], npc: newName };
    delete map[oldName];
    const commit = saveEvidenceMap();
    if (!commit.ok) {
        // The refusal dropped the staged copy, so the live map still carries
        // the file under the old name — report the refusal, never a success.
        return { ok: false, reason: `save-refused:${commit.reason}`, moved: false };
    }
    return { ok: true, moved: true };
}

/**
 * Merge one NPC's evidence file into another's (user-approved merge). Every
 * observation id from the merged file is NAMESPACED (`<tag>::<id>`) on the way
 * in: ids only had to be unique per file, and a plain concatenation could
 * collide — silently orphaning the consolidated → raw `sources` references
 * that make an observation traceable to its quote. The same rewrite is applied
 * to both sides of every reference, so links survive verbatim.
 *
 * A keep file that does not exist yet is a pure move. Capture/backfill
 * watermarks keep the EARLIER cursor: re-covering messages is safe (captures
 * are quote-verified and deduped), skipping ones only the merged identity had
 * seen is not.
 *
 * @param {string} keepName — the surviving NPC's canonical name
 * @param {string} mergeName — the absorbed NPC's canonical name
 * @param {string} [tag] — namespace tag for merged ids (defaults to mergeName;
 *   the identity service passes the absorbed entityId so the trail survives
 *   even a later rename of the merged-away name)
 * @returns {{ok:boolean, merged?:boolean, moved?:boolean, recordsMerged?:number}}
 */
export function mergeEvidenceFiles(keepName, mergeName, tag) {
    const map = getEvidenceMap();
    const mergeFile = map[mergeName];
    if (!mergeFile) return { ok: true, merged: false };
    const nsTag = (typeof tag === 'string' && tag.trim()) ? tag.trim() : mergeName;

    if (!map[keepName]) {
        map[keepName] = { ...mergeFile, npc: keepName };
        delete map[mergeName];
        const commit = saveEvidenceMap();
        if (!commit.ok) {
            // Refused — the live map was kept, so the file is still under
            // mergeName. Report it; never claim the move happened.
            return { ok: false, reason: `save-refused:${commit.reason}`, moved: false };
        }
        return { ok: true, moved: true };
    }

    const keepFile = map[keepName];
    const rewrite = id => (typeof id === 'string' ? `${nsTag}::${id}` : id);
    const remapObservation = obs => (obs && typeof obs === 'object' ? { ...obs, id: rewrite(obs.id) } : obs);
    const remapConsolidated = obs => (obs && typeof obs === 'object'
        ? {
            ...obs,
            id: rewrite(obs.id),
            sources: Array.isArray(obs.sources) ? obs.sources.map(rewrite) : obs.sources,
            ...(Array.isArray(obs.mergedFrom) ? { mergedFrom: obs.mergedFrom.map(remapConsolidated) } : {}),
        }
        : obs);

    const keep = { ...keepFile };
    let recordsMerged = 0;
    for (const tier of ['raw', 'archivedRaw', 'userOverrides']) {
        const incoming = Array.isArray(mergeFile[tier]) ? mergeFile[tier].map(remapObservation) : [];
        recordsMerged += incoming.length;
        keep[tier] = [...(Array.isArray(keepFile[tier]) ? keepFile[tier] : []), ...incoming];
    }
    const incomingConsolidated = Array.isArray(mergeFile.consolidated)
        ? mergeFile.consolidated.map(remapConsolidated)
        : [];
    recordsMerged += incomingConsolidated.length;
    keep.consolidated = [
        ...(Array.isArray(keepFile.consolidated) ? keepFile.consolidated : []),
        ...incomingConsolidated,
    ];

    const keepMeta = { ...(keepFile.meta ?? {}) };
    const mergeMeta = mergeFile.meta ?? {};
    for (const key of ['lastCaptureTs', 'lastBackfillTs']) {
        const a = keepMeta[key];
        const b = mergeMeta[key];
        keepMeta[key] = (typeof a === 'number' && typeof b === 'number') ? Math.min(a, b) : (a ?? b);
    }
    // The absorbed NPC's capture index belongs to its own timeline. Discard
    // it on merge so the combined watermark cannot skip equal-time messages.
    delete keepMeta.lastCaptureIndex;
    delete keepMeta.lastCaptureIdentity;
    keepMeta.updatedAt = Date.now();
    keepMeta.mergedFrom = [
        ...(Array.isArray(keepMeta.mergedFrom) ? keepMeta.mergedFrom : []),
        { npc: mergeName, at: Date.now() },
    ];
    keep.meta = keepMeta;

    map[keepName] = keep;
    delete map[mergeName];
    const commit = saveEvidenceMap();
    if (!commit.ok) {
        // Refused — the live map was kept, so BOTH files survive under their
        // own names (nothing was lost, nothing was merged). Report it; never
        // claim the merge happened.
        return { ok: false, reason: `save-refused:${commit.reason}`, merged: false };
    }
    return { ok: true, merged: true, recordsMerged };
}

/**
 * Clear ALL evidence for an NPC but keep the file skeleton (so it remains
 * "enrolled" in continuous capture). Wipes raw, consolidated, archivedRaw,
 * userOverrides, and resets both watermarks + the profile stamp. The NPC can
 * then be re-captured from scratch.
 *
 * This is the "start over for one NPC" operation.
 *
 * @param {string} name — NPC name
 * @returns {boolean} true if the file was reset
 */
export function clearEvidence(name) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const consolidatedHighWater = consolidatedIdHighWater(file);
    file.raw = [];
    file.consolidated = [];
    file.archivedRaw = [];
    file.userOverrides = [];
    // Mark the NPC as enrolled so it stays in the continuous-capture gate even
    // though its tiers are now empty (item 7 fix). Clearing to re-capture from
    // scratch is precisely when you WANT background capture running.
    file.enrolled = true;
    // Preserve createdAt: this clears the file's CONTENTS, it does not re-create
    // the file. Resetting it would lose when the NPC was first enrolled and make
    // "how long has this character been tracked" unanswerable.
    file.meta = {
        consolidatedHighWater,
        createdAt: file.meta?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        lastProfileAt: null,
        lastCaptureTs: null,
        lastBackfillTs: null,
    };
    return touch(file).ok;
}

/**
 * Clear ALL growth evidence for EVERY NPC in this chat. Wipes every file's
 * raw, consolidated, archivedRaw, userOverrides, and watermarks — a full reset
 * of the growth feature for the current chat.
 *
 * This is the "start over completely" operation.
 *
 * @returns {number} the count of NPC files reset
 */
export function clearAllEvidence() {
    const map = getEvidenceMap();
    let count = 0;
    for (const name of Object.keys(map)) {
        const consolidatedHighWater = consolidatedIdHighWater(map[name]);
        map[name].raw = [];
        map[name].consolidated = [];
        map[name].archivedRaw = [];
        map[name].userOverrides = [];
        // Keep all NPCs enrolled after a full reset — see clearEvidence().
        map[name].enrolled = true;
        // Preserve createdAt — see clearEvidence().
        map[name].meta = {
            consolidatedHighWater,
            createdAt: map[name].meta?.createdAt ?? Date.now(),
            updatedAt: Date.now(),
            lastProfileAt: null,
            lastCaptureTs: null,
            lastBackfillTs: null,
        };
        count++;
    }
    return count > 0 && !saveEvidenceMap().ok ? 0 : count;
}

// ─── Orphaned profiles (evidence clear consequences) ──────────────────────────

/**
 * Which of these evidence-cleared NPCs still have a generated profile entry.
 *
 * Shared by the console bridge (`MWT.evidence.clear*`) and the Overview Tools
 * preview/apply so the two surfaces cannot drift: the orphan warning is only
 * truthful if both compute the same set. `readProfileUid` is injected (rather
 * than imported) to keep this module free of a registry import edge.
 *
 * @param {string[]} names — evidence-map keys about to lose their evidence
 * @param {Function} readProfileUid — registry reader (knowledge/registry.js getProfileUid)
 * @returns {string[]} names whose profile entry survives the clear unbacked
 */
export function findOrphanedProfiles(names, readProfileUid) {
    return (names || []).filter((name) => {
        try { return readProfileUid(name) !== null; } catch { return false; }
    });
}

/**
 * One shared wording for the "profiles left unbacked by evidence" warning.
 *
 * The default tense is what the console twin prints after applying;
 * `prospective: true` states the same consequence BEFORE the clear, for the
 * Overview Tools preview.
 *
 * @param {string[]} orphaned — result of {@link findOrphanedProfiles}
 * @param {object} [options]
 * @param {boolean} [options.prospective] — phrase as "would be" (preview time)
 * @returns {string} empty when there is nothing to warn about
 */
export function orphanedProfilesWarning(orphaned, { prospective = false } = {}) {
    if (!Array.isArray(orphaned) || orphaned.length === 0) return '';
    const names = orphaned.join(', ');
    return prospective
        ? `${orphaned.length} generated profile(s) would be left UNBACKED by evidence: ${names}. `
            + 'Their entries would remain in the "NPC Profiles" lorebook with nothing supporting them — '
            + 're-capture and regenerate, or delete those entries by hand.'
        : `[MWT] ⚠ ${orphaned.length} generated profile(s) are now UNBACKED by evidence: ${names}.\n`
            + 'Their entries still exist in the "NPC Profiles" lorebook but nothing supports them anymore. '
            + 'Re-capture and regenerate, or delete those entries manually.';
}

/**
 * Stamp `meta.updatedAt` and persist.
 *
 * @param {EvidenceFile} file
 */
function touch(file) {
    file.meta ||= {};
    file.meta.updatedAt = Date.now();
    return saveEvidenceMap();
}

// ─── ID generation ───────────────────────────────────────────────────────────

/**
 * Create an id generator for a tier, seeded once from the file's current
 * contents and incrementing on its own thereafter.
 *
 * Required whenever a BATCH of entries is built into a side array before being
 * written back to the file. {@link nextObsId} re-derives the next number by
 * scanning the stored tier, so it only advances once an entry has actually
 * landed in `file`. A loop that assigns ids while building off-file would hand
 * every entry in the batch the SAME id — and every id-keyed operation
 * (edit/delete/expand) then hits all of its siblings at once.
 *
 * @param {EvidenceFile} file
 * @param {'raw'|'consolidated'} tier
 * @returns {() => string} call to get each successive id
 */
function obsIdSequence(file, tier) {
    const prefix = tier === 'consolidated' ? 'con-' : 'obs-';
    const scan = tier === 'raw'
        ? [...(file.raw || []), ...(file.archivedRaw || [])]
        : [...walkConsolidated(file.consolidated)];
    let max = tier === 'consolidated' && Number.isSafeInteger(file.meta?.consolidatedHighWater)
        ? Math.max(0, file.meta.consolidatedHighWater) : 0;
    for (const entry of scan) {
        const seq = obsSeq(entry.id);
        if (seq != null) max = Math.max(max, seq);
    }
    return () => {
        max++;
        if (tier === 'consolidated') {
            file.meta ||= {};
            file.meta.consolidatedHighWater = max;
        }
        return `${prefix}${String(max).padStart(3, '0')}`;
    };
}

/** Reserve live, nested, and retired claim IDs even when evidence is cleared. */
function consolidatedIdHighWater(file) {
    let max = Number.isSafeInteger(file.meta?.consolidatedHighWater)
        ? Math.max(0, file.meta.consolidatedHighWater) : 0;
    for (const entry of walkConsolidated(file.consolidated)) {
        const seq = obsSeq(entry.id);
        if (seq != null) max = Math.max(max, seq);
    }
    return max;
}

/**
 * Numeric suffix of an observation/claim id ("obs-007" → 7); null when the id
 * has no trailing digits. Raw ids are minted from a sequence that scans
 * raw ∪ archivedRaw, so the value rises monotonically as evidence arrives —
 * the property the auto-consolidation watermark relies on to mean "evidence
 * no previous pass has seen" (auto_consolidation.js).
 *
 * @param {string} id
 * @returns {number|null}
 */
export function obsSeq(id) {
    const m = String(id || '').match(/\d+$/);
    return m ? parseInt(m[0], 10) : null;
}

/**
 * Highest raw-id sequence in the file (raw ∪ archivedRaw — the same scan the
 * id minter uses), so every observation captured after this call gets a
 * higher sequence. The auto-consolidation driver stamps it at each attempt:
 * the failure backoff counts only evidence captured since that attempt.
 *
 * @param {EvidenceFile} file
 * @returns {number} 0 for an empty/absent file
 */
export function rawSeqHighWater(file) {
    let max = 0;
    for (const entry of [...(file?.raw || []), ...(file?.archivedRaw || [])]) {
        const seq = obsSeq(entry?.id);
        if (seq != null && seq > max) max = seq;
    }
    return max;
}

/**
 * Whether an automatic consolidation pass may present this raw observation:
 * non-canon, never restored by the user's Expand (an undone claim must not be
 * redone behind their back — only a manual pass presents those again), and
 * carrying a numeric id above the watermark (no earlier pass has seen it).
 * Ids without a numeric suffix can't be ordered against the watermark, so
 * they are left to manual passes too.
 *
 * @param {object} o — raw observation
 * @param {number} watermark
 * @returns {boolean}
 */
export function isUnseenForAuto(o, watermark) {
    if (!o || o.canon || o.expandedAt != null) return false;
    const seq = obsSeq(o.id);
    return seq != null && seq > watermark;
}

/**
 * Generate the next observation ID for a tier.
 * Scans both the active tier and archivedRaw (for raw) so IDs never collide
 * with archived entries that retain their original ids.
 *
 * Only correct for one id at a time, against the file's CURRENT state. To mint
 * several ids before writing any of them back, use {@link obsIdSequence}.
 *
 * @param {EvidenceFile} file
 * @param {'raw'|'consolidated'} tier
 * @returns {string}
 */
export function nextObsId(file, tier) {
    return obsIdSequence(file, tier)();
}

// ─── Capture: append to raw[] ────────────────────────────────────────────────

/** Advance a staged evidence file's cursor; the caller owns the checked commit. */
function advanceCaptureCursor(meta, { ts, index = null, identity = null }) {
    if (!Number.isFinite(ts)) return false;
    const oldTs = meta.lastCaptureTs;
    const oldIndex = meta.lastCaptureIndex;
    if (!(oldTs == null || ts > oldTs || (ts === oldTs && Number.isInteger(index)
        && (index > (oldIndex ?? -1) || (typeof identity === 'string'
            && meta.lastCaptureIdentity && identity !== meta.lastCaptureIdentity))))) return false;

    meta.lastCaptureTs = ts;
    // A legacy timestamp-only boundary must remain timestamp-only on an
    // equal-time pass; it cannot safely acquire an index until time advances.
    if (Number.isInteger(index) && index >= 0 && (oldTs == null || ts > oldTs || oldIndex != null)) {
        meta.lastCaptureIndex = index;
        if (typeof identity === 'string') meta.lastCaptureIdentity = identity;
        else delete meta.lastCaptureIdentity;
    } else if (ts > oldTs) {
        delete meta.lastCaptureIndex;
        delete meta.lastCaptureIdentity;
    }
    return true;
}

/**
 * Append captured observations to the raw tier. This is the ONLY write path
 * for capture — it never touches consolidated[] and never overwrites.
 *
 * Each incoming observation is stamped with an id, ts (from the cited message,
 * canonical for retrieval), and capturedAt (when the capture ran).
 *
 * Duplicate-suppression: observations whose normalized claim+quote already
 * exist in raw[] are skipped, so re-running capture on the same window doesn't
 * pile up identical receipts.
 *
 * @param {string} name — NPC name
 * @param {Array<{category:string, claim:string, quote:string, msgIdx:number|null, verified?:boolean, ts?:number}>} observations
 * @returns {{added: number, skipped: number}} counts
 */
export function appendRawObservations(name, observations, cursor = null, backfillTs = null, targetedCoverage = []) {
    const file = getEvidenceFile(name);
    const chat = getChat() || [];
    // Dedup against BOTH raw[] and archivedRaw[]. After consolidation moves
    // observations to archivedRaw, a capture pass that overlaps those same
    // messages would re-add them to raw[] — re-worded claims slip past the
    // string-based key and pile up as near-duplicates. Including the archive
    // in the dedup set prevents that resurrection.
    const existing = new Set(
        [...(file.raw || []), ...(file.archivedRaw || [])].map(o => normalizeKey(o.claim, o.quote))
    );

    let added = 0;
    let skipped = 0;
    for (const obs of observations) {
        if (!obs || !obs.claim || !obs.quote) { skipped++; continue; }
        const key = normalizeKey(obs.claim, obs.quote);
        if (existing.has(key)) { skipped++; continue; }
        existing.add(key);

        // Prefer an explicit ts when available (e.g. from ILS backfill, where
        // the msgIdx is a synthetic expanded-array index, not a live one).
        // Otherwise extract from the live chat by index as usual.
        const ts = (typeof obs.ts === 'number' && Number.isFinite(obs.ts))
            ? obs.ts
            : extractMsgTs(chat, obs.msgIdx);
        const explicitTs = typeof obs.ts === 'number' && Number.isFinite(obs.ts);
        const message = obs.msgIdx != null && obs.msgIdx >= 0 && obs.msgIdx < chat.length ? chat[obs.msgIdx] : null;
        // Provenance of `ts` (read-time chronology, growth_timeline.js):
        //   message — the send_date of the message the quote was verified in;
        //   cited   — the send_date of the message the model cited, but the quote
        //             was never matched there (for ILS backfill this can be the
        //             summary's own date), so it must not order the evidence;
        //   capture — no usable send_date; `ts` is the capture time.
        const verified = obs.verified === true;
        const tsSource = explicitTs ? (TS_SOURCES.includes(obs.tsSource) ? obs.tsSource : 'message')
            : !message || sendDateToMs(message.send_date) == null ? 'capture'
                : verified ? 'message' : 'cited';
        file.raw.push({
            id: nextObsId(file, 'raw'),
            category: validCategory(obs.category),
            claim: String(obs.claim).trim(),
            quote: String(obs.quote).trim(),
            msgIdx: typeof obs.msgIdx === 'number' ? obs.msgIdx : null,
            ts,
            tsSource,
            // An unconfirmed citation names no source message, so it never counts as support.
            msgKey: explicitTs ? (obs.msgKey || null) : verified ? getReceiptIdentity(message) : null,
            capturedAt: Date.now(),
            verified,
            canon: false,
            ...(typeof obs.sourceIdentity === 'string' ? { sourceIdentity: obs.sourceIdentity } : {}),
        });
        added++;
    }

    if (cursor) advanceCaptureCursor(file.meta, cursor);
    if (Number.isFinite(backfillTs) && (file.meta.lastBackfillTs == null || backfillTs > file.meta.lastBackfillTs)) {
        file.meta.lastBackfillTs = backfillTs;
    }
    if (targetedCoverage.length) {
        file.meta.targetedCoverage = [...new Map([...(file.meta.targetedCoverage || []), ...targetedCoverage]
            .map(record => [JSON.stringify([record.chat, record.npc, record.identity]), record])).values()];
    }
    if ((added > 0 || cursor || Number.isFinite(backfillTs) || targetedCoverage.length) && !touch(file).ok) throw new Error('Evidence observations could not be saved.');
    return { added, skipped };
}

// ─── Raw observation CRUD (user edits) ───────────────────────────────────────

/**
 * Update a raw observation's claim or quote text. Editing does not change its
 * id or ts. Used by the Evidence Editor.
 *
 * @param {string} name — NPC name
 * @param {string} id — observation id (e.g. "obs-001")
 * @param {{claim?:string, quote?:string, category?:string}} patch
 * @returns {boolean} true if updated
 */
export function updateRawObservation(name, id, patch) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const obs = (file.raw || []).find(o => o.id === id);
    if (!obs) return false;
    // KNOWLEDGE-07: Compute the COMPLETE proposed observation BEFORE mutating,
    // so a failed validation (empty field or collision) leaves the stored
    // observation untouched. The previous implementation set obs.claim first
    // and then returned false on an invalid quote/collision, leaving a
    // partial mutation behind.
    const proposedClaim = patch.claim != null ? String(patch.claim).trim() : obs.claim;
    const proposedQuote = patch.quote != null ? String(patch.quote).trim() : obs.quote;
    if (!proposedClaim) return false; // empty claim rejected
    if (!proposedQuote) return false; // empty quote rejected
    // Check the combined proposed claim+quote against every OTHER raw
    // observation (and the archive) so an edit can't shadow a different entry.
    const collides = [...(file.raw || []), ...(file.archivedRaw || [])].some(o =>
        o.id !== id && normalizeKey(o.claim, o.quote) === normalizeKey(proposedClaim, proposedQuote)
    );
    if (collides) {
        console.warn(`[MWT:Knowledge] updateRawObservation rejected: claim+quote collides with an existing observation.`);
        return false;
    }
    // All checks passed — commit the mutation now.
    obs.claim = proposedClaim;
    obs.quote = proposedQuote;
    if (patch.category != null) obs.category = validCategory(patch.category);
    return touch(file).ok;
}

/**
 * Delete a raw observation from raw[]. If it has been consolidated (referenced
 * by a consolidated entry's sources[]), the back-reference is also removed so
 * it doesn't dangle. The observation is NOT moved to archivedRaw (archive only
 * happens via consolidation in Slice 3) — a user delete is a true delete.
 *
 * @param {string} name — NPC name
 * @param {string} id — observation id
 * @returns {boolean} true if deleted
 */
export function deleteRawObservation(name, id) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const before = (file.raw || []).length;
    file.raw = (file.raw || []).filter(o => o.id !== id);
    if (file.raw.length === before) return false;

    // Clean up dangling back-references in consolidated entries.
    for (const con of walkConsolidated(file.consolidated)) {
        if (Array.isArray(con.sources)) {
            con.sources = con.sources.filter(s => s !== id);
        }
    }
    return touch(file).ok;
}

/**
 * Toggle the canon flag on a raw observation. Canon claims are user-authored,
 * authoritative, and outrank inference during profile generation.
 *
 * @param {string} name — NPC name
 * @param {string} id — observation id
 * @param {boolean} [value] — if omitted, toggles
 * @returns {boolean} the new canon value, or null if not found
 */
export function toggleCanon(name, id, value) {
    const file = getEvidenceFile(name, false);
    if (!file) return null;
    const obs = (file.raw || []).find(o => o.id === id);
    if (!obs) return null;
    obs.canon = value != null ? !!value : !obs.canon;
    return touch(file).ok ? obs.canon : null;
}

// ─── Consolidation: raw → consolidated (Slice 3) ──────────────────────────────

/**
 * Get the raw observations for a consolidation pass, formatted with numeric
 * IDs as the model expects them. Canon-flagged observations are marked so the
 * consolidator knows they're authoritative.
 *
 * Only non-canon observations are returned for consolidation — canon claims
 * are user-authored authoritative facts that should not be distilled away.
 * They remain in raw[] and are passed to the profile generator separately.
 *
 * @param {string} name — NPC name
 * @param {{limit?:number, unseenOnly?:boolean}} [opts] — the automatic
 *   backlog driver's selection. `unseenOnly` keeps only the observations no
 *   earlier pass has presented ({@link isUnseenForAuto}), lowest id first.
 *   It must be the UNSEEN ones: the oldest raws in stored order are the
 *   uncited stayers earlier passes already looked at, and a batch drawn from
 *   them re-sends the same stayers every time while new evidence waits
 *   behind them forever. Lowest-id-first also keeps the watermark exact (see
 *   applyConsolidation). `limit` caps the batch at the first N. Both absent
 *   = present the whole pool (the manual button's behaviour, unchanged).
 * @returns {Array<{numericId:number, id:string, category:string, claim:string, quote:string, canon:boolean}>}
 */
export function getRawForConsolidation(name, { limit, unseenOnly = false } = {}) {
    const file = getEvidenceFile(name, false);
    if (!file) return [];
    let nonCanon = (file.raw || []).filter(o => !o.canon); // canon stays raw, never consolidated away
    if (unseenOnly) {
        const { watermark } = readAutoConsolidationState(file);
        nonCanon = nonCanon
            .map((o, index) => ({ o, index, seq: obsSeq(o.id) }))
            .filter(entry => isUnseenForAuto(entry.o, watermark))
            .sort((a, b) => a.seq - b.seq || a.index - b.index)
            .map(entry => entry.o);
    }
    if (Number.isFinite(limit) && limit > 0) nonCanon = nonCanon.slice(0, Math.trunc(limit));
    return nonCanon.map((o, i) => ({
        numericId: i + 1,
        id: o.id,
        category: validCategory(o.category),
        claim: o.claim,
        quote: o.quote,
        canon: !!o.canon,
    }));
}

/**
 * Apply a consolidation pass: APPEND the distilled entries to consolidated[]
 * and move the raw observations they consumed to archivedRaw[].
 *
 * Raw observations NOT cited by any new consolidated entry stay in raw[] —
 * the user can re-consolidate later or leave them as-is. This preserves the
 * "accumulate, don't overwrite" principle: consolidation only moves what it
 * actually distilled.
 *
 * The tier is APPENDED to, never replaced. Each pass only ever sees the raw
 * observations captured since the last one (consumed raws are archived out of
 * the pool), so overwriting the tier would delete the claims distilled from
 * every earlier era of the chat. Those claims are also the only way back to
 * their sources — the raws they cite live in archivedRaw, which the profile
 * generator never reads directly and Expand can only reach through the citing
 * entry. Appending is what makes consolidation repeatable rather than a
 * one-shot that silently forgets the character's past.
 *
 * @param {string} name — NPC name
 * @param {Array<{category:string, claim:string, sources:number[], confidence?:string}>} consolidated — from the API
 * @returns {{consolidatedCount:number, archivedCount:number, totalConsolidated:number, repeatsFolded:number}}
 *   `consolidatedCount` counts the claims ADDED by this pass;
 *   `totalConsolidated` is the size of the tier afterwards; `repeatsFolded`
 *   counts the reply's repeated claims that were kept once.
 */
export function applyConsolidation(name, consolidated, sourceIds) {
    const file = getEvidenceFile(name, false);
    if (!file) return { consolidatedCount: 0, archivedCount: 0, totalConsolidated: 0, repeatsFolded: 0 };
    if (!file.raw) file.raw = [];
    if (!file.consolidated) file.consolidated = [];
    if (!file.archivedRaw) file.archivedRaw = [];

    // Map numeric source IDs → raw observation ids. The numeric ID is the
    // 1-based position among non-canon raw observations (as presented to the
    // consolidator). We prefer a SNAPSHOT of the ids at presentation time
    // (threaded from consolidateEvidence via `sourceIds`) — re-deriving from
    // the current raw[] state is unsafe because the user can delete an
    // observation or toggle canon during the API round-trip, shifting every
    // position after it and archiving the wrong observations (item 4 fix).
    const numericToId = new Map();
    if (Array.isArray(sourceIds)) {
        sourceIds.forEach((id, i) => numericToId.set(i + 1, id));
    } else {
        // Fallback: re-derive from current state (used by callers that
        // don't thread the snapshot — backward compatible).
        const nonCanonRaw = file.raw.filter(o => !o.canon);
        nonCanonRaw.forEach((o, i) => numericToId.set(i + 1, o.id));
    }

    // Build the new consolidated entries with resolved source ids. Ids come
    // from a seeded sequence, not nextObsId: these entries aren't written back
    // to the file until after the loop, so a per-iteration rescan of the stored
    // tier would hand every claim in the batch the same id.
    const nextConsolidatedId = obsIdSequence(file, 'consolidated');
    const newConsolidated = [];
    const consumedRawIds = new Set();
    // A reply can list the same claim more than once. Small local models can
    // repeat their whole list until they hit Max Tokens, and every copy cites
    // the same raws — still in raw[] until this loop ends, so each copy passes
    // the source checks below. Keep the first copy of each claim and fold any
    // later copy's sources into it.
    const firstByClaim = new Map();
    let repeatsFolded = 0;
    const seenSpan = (ids) => {
        const timestamps = ids
            .map(id => file.raw.find(o => o.id === id)?.ts)
            .filter(t => typeof t === 'number');
        return timestamps.length > 0
            ? { firstSeen: Math.min(...timestamps), lastSeen: Math.max(...timestamps) }
            : { firstSeen: null, lastSeen: null };
    };
    for (const con of consolidated) {
        if (!con || !con.claim) continue;
        const resolvedSourceIds = (Array.isArray(con.sources) ? con.sources : [])
            .map(n => numericToId.get(n))
            .filter(id => id != null);
        if (resolvedSourceIds.length === 0) continue; // a consolidated claim with no valid sources is inadmissible
        // KNOWLEDGE-08: Verify every source still exists in file.raw before
        // committing. A concurrent delete during the API round-trip would
        // leave dangling provenance — a consolidated claim pointing at a
        // source that no longer exists anywhere in the evidence file.
        const validSourceIds = resolvedSourceIds.filter(id => file.raw.some(o => o.id === id && !o.canon));
        if (validSourceIds.length === 0) continue; // all sources deleted during the call — inadmissible
        validSourceIds.forEach(id => consumedRawIds.add(id));

        const category = validCategory(con.category);
        const claim = String(con.claim).trim();
        const key = claimIdentityKey(category, claim);
        const first = firstByClaim.get(key);
        if (first) {
            // The first copy keeps its id and confidence; a repeat only adds
            // any sources the first copy did not already cite.
            for (const id of validSourceIds) {
                if (!first.sources.includes(id)) first.sources.push(id);
            }
            Object.assign(first, seenSpan(first.sources));
            repeatsFolded++;
            continue;
        }

        // Compute firstSeen/lastSeen from the source observations.
        // KNOWLEDGE-08: use validSourceIds (filtered above) so timestamps
        // aren't computed from deleted observations.
        const { firstSeen, lastSeen } = seenSpan(validSourceIds);

        const entry = {
            id: nextConsolidatedId(),
            category,
            claim,
            sources: validSourceIds,
            firstSeen,
            lastSeen,
            confidence: ['high', 'medium', 'low'].includes(con.confidence) ? con.confidence : 'medium',
        };
        newConsolidated.push(entry);
        firstByClaim.set(key, entry);
    }
    if (repeatsFolded > 0) {
        console.warn(`[MWT:Knowledge] The consolidation reply for "${name}" repeated ${repeatsFolded} claim(s); each was kept once.`);
        record({
            level: 'warn',
            module: 'knowledge',
            event: 'consolidation_repeats_folded',
            detail: { repeats: repeatsFolded, claims: newConsolidated.length },
        });
    }

    // Move consumed raw observations to archivedRaw (retain original ids so
    // back-references stay valid). They are NOT deleted — just archived.
    let archivedCount = 0;
    if (consumedRawIds.size > 0) {
        const toArchive = file.raw.filter(o => consumedRawIds.has(o.id));
        file.archivedRaw.push(...toArchive);
        file.raw = file.raw.filter(o => !consumedRawIds.has(o.id));
        archivedCount = toArchive.length;
    }

    // Append to the consolidated tier — see the note above on why this must
    // never be a replacement.
    file.consolidated.push(...newConsolidated);

    // Auto-consolidation watermark ("evidence a pass has seen"): this pass
    // PRESENTED every id in numericToId and the model answered, so automatic
    // passes must not present those observations again — uncited ones stay
    // raw as stayers, and only a manual pass (whole pool) re-presents them.
    // That holds for a zero-claim answer too: the model looked at the batch
    // and found nothing, and re-sending the identical batch would get the
    // same answer (thrown errors never reach this point, so an API or parse
    // failure leaves the watermark alone and the batch is retried).
    //
    // The advance stops below any unseen observation the pass did NOT
    // present — otherwise raising the watermark past it would mark evidence
    // as seen that no model ever saw. Automatic batches take the lowest
    // unseen ids, so this only bites on duplicate sequences (merged
    // `tag::obs-NNN` ids share a number with native ones). Manual passes stamp
    // the same watermark and, when they distil something, clear the
    // automatic failure count: a working pass is the best evidence the
    // backoff no longer needs to hold the trigger back.
    let maxSeq = null;
    const presentedIds = new Set();
    for (const id of numericToId.values()) {
        presentedIds.add(id);
        const seq = obsSeq(id);
        if (seq != null && (maxSeq == null || seq > maxSeq)) maxSeq = seq;
    }
    if (maxSeq != null) {
        const acMeta = ensureAutoConsolidationMeta(file);
        const previous = readAutoConsolidationState(file).watermark;
        let next = maxSeq;
        for (const o of file.raw) {
            if (presentedIds.has(o.id) || !isUnseenForAuto(o, previous)) continue;
            const seq = obsSeq(o.id);
            if (seq <= next) next = seq - 1;
        }
        if (next > previous) acMeta.watermark = next;
        if (newConsolidated.length > 0) acMeta.failures = 0;
    }

    if (!touch(file).ok) throw new Error('Consolidated evidence could not be saved.');
    return {
        consolidatedCount: newConsolidated.length,
        archivedCount,
        totalConsolidated: file.consolidated.length,
        repeatsFolded,
    };
}

// ─── Auto-consolidation bookkeeping (backlog management) ─────────────────────

/**
 * Defensive read of an evidence file's auto-consolidation state. The
 * container only exists once a consolidation pass has stamped it, and every
 * pre-feature file predates it entirely, so readers must tolerate
 * absent/partial state.
 *
 * @param {EvidenceFile} file
 * @returns {{watermark:number, failures:number, attemptHighWater:number}}
 *   `watermark` = highest raw-id sequence a consolidation pass has presented
 *   and got an answer for; `failures` = consecutive automatic passes that
 *   errored or yielded no admissible claims; `attemptHighWater` = the file's
 *   highest raw-id sequence when the last automatic attempt started (the
 *   backoff counts evidence captured after it). A container written before
 *   `attemptHighWater` existed falls back to the watermark.
 */
export function readAutoConsolidationState(file) {
    const meta = file?.meta?.autoConsolidation;
    const watermark = Number.isFinite(meta?.watermark) ? meta.watermark : 0;
    const failures = Number.isFinite(meta?.failures) ? Math.max(0, Math.trunc(meta.failures)) : 0;
    const attemptHighWater = Number.isFinite(meta?.attemptHighWater) ? meta.attemptHighWater : watermark;
    return { watermark, failures, attemptHighWater };
}

/** Create (or return) the file's autoConsolidation meta container. */
function ensureAutoConsolidationMeta(file) {
    if (!file.meta || typeof file.meta !== 'object') file.meta = {};
    const existing = file.meta.autoConsolidation;
    if (existing !== null && typeof existing === 'object' && !Array.isArray(existing)) return existing;
    return (file.meta.autoConsolidation = { watermark: 0, failures: 0, lastAttemptAt: null, lastSuccessAt: null });
}

/**
 * Stamp the outcome of an AUTOMATIC consolidation attempt. Manual passes
 * never call this — their watermark advance (and, on a pass that distils
 * something, the failure reset) happens inside {@link applyConsolidation}.
 *
 * `ok: true`  — the pass distilled at least one claim: reset the failures.
 * `ok: false` — the pass errored or returned nothing admissible: count it, so
 *   the evidence-denominated backoff (auto_consolidation.js backoffRequired)
 *   raises the bar for the next attempt.
 *
 * @param {string} name — NPC name
 * @param {{ok:boolean, attemptHighWater?:number}} outcome — `attemptHighWater`
 *   is {@link rawSeqHighWater} taken BEFORE the attempt, so evidence captured
 *   while the call was in flight still counts toward the next retry's bar.
 * @returns {boolean} true when the stamp was saved
 */
export function recordAutoConsolidationOutcome(name, { ok, attemptHighWater } = {}) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const meta = ensureAutoConsolidationMeta(file);
    meta.lastAttemptAt = Date.now();
    if (Number.isFinite(attemptHighWater)) meta.attemptHighWater = attemptHighWater;
    if (ok) {
        meta.failures = 0;
        meta.lastSuccessAt = Date.now();
    } else {
        meta.failures = readAutoConsolidationState(file).failures + 1;
    }
    return touch(file).ok;
}

// ─── Repeated claims (one reply that listed a claim twice) ───────────────────

/**
 * Identity of a consolidated claim for repeat detection: its category plus
 * its text with case, punctuation and spacing ignored.
 *
 * @param {string} category
 * @param {string} claim
 * @returns {string}
 */
export function claimIdentityKey(category, claim) {
    const text = String(claim ?? '').toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    return `${String(category ?? '')}|${text}`;
}

/**
 * Positions of the claims in one file that repeat an earlier claim exactly:
 * the same {@link claimIdentityKey} and the same non-empty set of sources.
 * Only a consolidation reply that listed a claim twice produces these
 * ({@link applyConsolidation} folds them now; replies applied before that fix
 * did not). The later copy adds nothing: the kept copy cites every source it
 * cites, and those sources stay archived.
 *
 * Claims with the same text but different sources are NOT repeats. They are
 * separate evidence for one behavior, and merging them changes a claim's
 * source list, which this repair never does.
 *
 * @param {EvidenceFile} file
 * @returns {Array<{index:number, keptIndex:number}>}
 */
function repeatedClaimPositions(file) {
    const out = [];
    const firstIndex = new Map();
    (Array.isArray(file?.consolidated) ? file.consolidated : []).forEach((con, index) => {
        if (!con || typeof con !== 'object' || !Array.isArray(con.sources) || con.sources.length === 0) return;
        if (con.mergedFrom !== undefined || con.editedAt != null || con.canon) return;
        const sources = [...new Set(con.sources.map(String))].sort();
        const key = `${claimIdentityKey(con.category, con.claim)}|${JSON.stringify(sources)}`;
        if (firstIndex.has(key)) out.push({ index, keptIndex: firstIndex.get(key) });
        else firstIndex.set(key, index);
    });
    return out;
}

/**
 * Read-only: list the consolidated claims that repeat an earlier claim with
 * the same text and the same sources (see {@link repeatedClaimPositions}).
 *
 * @param {string} [name] — one NPC; omit for every NPC in this chat
 * @returns {Array<{npc:string, keptId:string, removedId:string, category:string, sources:number}>}
 */
export function findRepeatedClaims(name) {
    const map = getEvidenceMap();
    const names = name == null ? Object.keys(map) : [name];
    const rows = [];
    for (const npc of names) {
        const file = map[npc];
        if (!file) continue;
        for (const { index, keptIndex } of repeatedClaimPositions(file)) {
            const con = file.consolidated[index];
            rows.push({
                npc,
                keptId: file.consolidated[keptIndex].id,
                removedId: con.id,
                category: con.category,
                sources: con.sources.length,
            });
        }
    }
    return rows;
}

/**
 * Remove the repeats {@link findRepeatedClaims} lists, in one checked commit.
 * The repeats are found again here rather than taken from a preview, so a
 * claim edited or deleted since the preview is judged as it is now. No source
 * moves: the kept copy still cites every removed copy's sources.
 *
 * @param {string} [name] — one NPC; omit for every NPC in this chat
 * @returns {{ok:boolean, removed:number, npcs:string[], reason?:string}}
 */
export function removeRepeatedClaims(name) {
    const map = getEvidenceMap();
    const names = name == null ? Object.keys(map) : [name];
    let removed = 0;
    const npcs = [];
    for (const npc of names) {
        const file = map[npc];
        if (!file) continue;
        const drop = new Set(repeatedClaimPositions(file).map(p => p.index));
        if (drop.size === 0) continue;
        file.consolidated = file.consolidated.filter((_, index) => !drop.has(index));
        if (file.meta && typeof file.meta === 'object') file.meta.updatedAt = Date.now();
        removed += drop.size;
        npcs.push(npc);
    }
    if (removed === 0) return { ok: true, removed: 0, npcs: [] };
    const saved = saveEvidenceMap();
    return saved.ok
        ? { ok: true, removed, npcs }
        : { ok: false, removed: 0, npcs: [], reason: saved.reason || 'Evidence could not be saved.' };
}

/**
 * Update a consolidated claim's text or category. Editing does not change its
 * sources back-references or id.
 *
 * @param {string} name — NPC name
 * @param {string} id — consolidated entry id (e.g. "con-1")
 * @param {{claim?:string, category?:string}} patch
 * @returns {boolean} true if saved or unchanged
 */
export function updateConsolidated(name, id, patch) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const con = (file.consolidated || []).find(c => c.id === id);
    if (!con) return false;
    const claim = patch.claim != null ? String(patch.claim).trim() : con.claim;
    if (!claim) return false;
    const category = patch.category != null ? validCategory(patch.category) : con.category;
    if (claim === con.claim && category === con.category) return true;
    con.claim = claim;
    con.category = category;
    con.editedAt = Date.now();
    return touch(file).ok;
}

/** Include undo history whenever walking claim ids or source references. */
export function* walkConsolidated(claims = []) {
    for (const claim of claims || []) {
        yield claim;
        if (Array.isArray(claim.mergedFrom)) yield* walkConsolidated(claim.mergedFrom);
    }
}

/** Validate independently; one malformed or stale group cannot discard its siblings. */
export function validateClaimMerges(file, groups, snapshot) {
    const presented = new Map((snapshot || []).map(c => [c.id, c]));
    const live = new Map((file?.consolidated || []).map(c => [c.id, c]));
    const used = new Set();
    const valid = [];
    for (const group of Array.isArray(groups) ? groups : []) {
        const confidence = mergeConfidence(group?.confidence);
        if (!Array.isArray(group?.ids) || group.ids.length < 2
            || new Set(group.ids).size !== group.ids.length
            || typeof group.claim !== 'string' || !group.claim.trim()
            || !confidence) continue;
        const originals = group.ids.map(id => live.get(id));
        if (group.ids.some((id, i) => used.has(id) || !presented.has(id) || !originals[i]
            || !isClaimMergeEligible(originals[i])
            || fingerprintValue(originals[i]) !== fingerprintValue(presented.get(id)))
            || originals.some(c => c.category !== originals[0].category)) continue;
        group.ids.forEach(id => used.add(id));
        valid.push({ ids: [...group.ids], claim: group.claim.trim(), confidence });
    }
    return valid;
}

/** Case and spacing are not a reason to drop a group; a missing value is the lowest confidence. */
function mergeConfidence(value) {
    if (value == null || (typeof value === 'string' && !value.trim())) return 'low';
    const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return ['low', 'medium', 'high'].includes(text) ? text : null;
}

/** An original must remain schema-valid after becoming nested undo history. */
export function isClaimMergeEligible(claim) {
    return !!claim && claim.editedAt == null && !claim.canon
        && Array.isArray(claim.sources) && !checkConsolidated(claim);
}

/** Apply approved groups in one checked commit, rechecking the presented records. */
export function applyClaimMerges(name, groups, snapshot) {
    const file = getEvidenceFile(name, false);
    const valid = validateClaimMerges(file, groups, snapshot);
    if (!valid.length) return { ok: true, mergedCount: 0, createdCount: 0 };
    const nextId = obsIdSequence(file, 'consolidated');
    const removed = new Set();
    const merged = [];
    for (const group of valid) {
        const originals = group.ids.map(id => file.consolidated.find(c => c.id === id));
        const times = key => originals.map(c => c[key]).filter(Number.isFinite);
        const first = times('firstSeen');
        const last = times('lastSeen');
        const candidate = { id: nextId(), category: originals[0].category, claim: group.claim,
            confidence: group.confidence, sources: [...new Set(originals.flatMap(c => c.sources || []))],
            firstSeen: first.length ? Math.min(...first) : null,
            lastSeen: last.length ? Math.max(...last) : null,
            mergedFrom: clonePlainData(originals), mergedAt: Date.now() };
        if (checkConsolidated(candidate)) continue;
        group.ids.forEach(id => removed.add(id));
        merged.push(candidate);
    }
    if (!merged.length) {
        _resetEvidenceStaging();
        return { ok: true, mergedCount: 0, createdCount: 0 };
    }
    file.consolidated = [...file.consolidated.filter(c => !removed.has(c.id)), ...merged];
    const saved = touch(file);
    return saved.ok ? { ok: true, mergedCount: removed.size, createdCount: merged.length }
        : { ok: false, mergedCount: 0, createdCount: 0, reason: saved.reason };
}

/** Undo exactly one merge level. Refuse rather than overwrite a colliding id. */
export function unmergeConsolidated(name, id) {
    const file = getEvidenceFile(name, false);
    const claim = file?.consolidated?.find(c => c.id === id);
    if (!Array.isArray(claim?.mergedFrom) || claim.mergedFrom.length < 2) return false;
    const occupied = new Set(file.consolidated.filter(c => c.id !== id).map(c => c.id));
    if (claim.mergedFrom.some(c => occupied.has(c.id))) return false;
    // Reserve the retiring parent as well as every retained undo id.
    file.meta ||= {};
    file.meta.consolidatedHighWater = Math.max(file.meta.consolidatedHighWater || 0,
        ...[...walkConsolidated(file.consolidated)].map(c => obsSeq(c.id) || 0));
    file.consolidated = file.consolidated.flatMap(c => c.id === id ? clonePlainData(claim.mergedFrom) : [c]);
    return touch(file).ok;
}

/**
 * Delete a consolidated entry. Its source observations stay archived (they
 * were already moved during consolidation). The consolidated claim is removed
 * but NOT moved to any audit tier — it was derived, not observed.
 *
 * @param {string} name — NPC name
 * @param {string} id — consolidated entry id
 * @returns {boolean} true if deleted
 */
export function deleteConsolidated(name, id) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const before = (file.consolidated || []).length;
    file.consolidated = (file.consolidated || []).filter(c => c.id !== id);
    if (file.consolidated.length === before) return false;
    return touch(file).ok;
}

/**
 * Expand a consolidated claim: restore its source observations from
 * archivedRaw back to raw[] and remove the consolidated entry. This lets the
 * user undo a consolidation that went in the wrong direction.
 *
 * @param {string} name — NPC name
 * @param {string} id — consolidated entry id
 * @returns {boolean} true if expanded
 */
export function expandConsolidated(name, id) {
    const file = getEvidenceFile(name, false);
    if (!file) return false;
    const con = (file.consolidated || []).find(c => c.id === id);
    if (!con) return false;

    // Restore archived source observations to raw[]. Each is stamped
    // `expandedAt`: the user just undid the claim built from it, so automatic
    // consolidation must never present it again (isUnseenForAuto) — with the
    // feature on, the next capture would otherwise rebuild the claim the user
    // rejected. A manual Consolidate still includes it, exactly as before.
    // The stamp matters most for files whose watermark predates the
    // observation (claims consolidated before auto-consolidation existed).
    if (Array.isArray(con.sources)) {
        const expandedAt = Date.now();
        for (const sourceId of con.sources) {
            const archivedIdx = (file.archivedRaw || []).findIndex(o => o.id === sourceId);
            if (archivedIdx !== -1) {
                file.raw.push({ ...file.archivedRaw[archivedIdx], expandedAt });
                file.archivedRaw.splice(archivedIdx, 1);
            }
        }
    }

    // Remove the consolidated entry
    file.consolidated = (file.consolidated || []).filter(c => c.id !== id);
    return touch(file).ok;
}

// ─── User overrides (Slice 3) ────────────────────────────────────────────────

/**
 * Get the userOverrides array from the evidence file. These are hand-edits to
 * the profile that survive regeneration — the user can pin specific prose or
 * corrections that the generator should not overwrite.
 *
 * @param {string} name — NPC name
 * @returns {Array<{id:string, text:string, addedAt:number}>}
 */
export function getUserOverrides(name) {
    const file = getEvidenceFile(name, false);
    return file?.userOverrides || [];
}

/**
 * Add a user override — a hand-edit that survives regeneration.
 *
 * @param {string} name — NPC name
 * @param {string} text — the override text
 * @returns {string|null} the new override id, or null on failure
 */
export function addUserOverride(name, text) {
    const file = getEvidenceFile(name, false);
    if (!file) return null;
    if (!file.userOverrides) file.userOverrides = [];
    const id = `usr-${String(file.userOverrides.length + 1).padStart(3, '0')}`;
    file.userOverrides.push({ id, text: String(text).trim(), addedAt: Date.now() });
    return touch(file).ok ? id : null;
}

/**
 * Update a user override's text.
 *
 * @param {string} name — NPC name
 * @param {string} id — override id
 * @param {string} text — new text
 * @returns {boolean} true if updated
 */
export function updateUserOverride(name, id, text) {
    const file = getEvidenceFile(name, false);
    if (!file || !file.userOverrides) return false;
    const ov = file.userOverrides.find(o => o.id === id);
    if (!ov) return false;
    ov.text = String(text).trim();
    return touch(file).ok;
}

/**
 * Delete a user override.
 *
 * @param {string} name — NPC name
 * @param {string} id — override id
 * @returns {boolean} true if deleted
 */
export function deleteUserOverride(name, id) {
    const file = getEvidenceFile(name, false);
    if (!file || !file.userOverrides) return false;
    const before = file.userOverrides.length;
    file.userOverrides = file.userOverrides.filter(o => o.id !== id);
    if (file.userOverrides.length === before) return false;
    return touch(file).ok;
}

// ─── Reading evidence for profile generation ─────────────────────────────────

/**
 * Collect the evidence to send to the profile generator.
 *
 * Order of precedence (blueprint §"How the tiers interact"):
 *   1. Consolidated entries first (stable, distilled) — when present.
 *   2. Raw entries for detail.
 *   3. Canon-flagged entries are always included and marked as canon.
 *
 * `archivedRaw` is NEVER sent to the generator — it's an audit trail.
 *
 * Returns a flat array of observation-shaped objects with a `tier` field
 * ('consolidated' | 'raw') and a `canon` flag.
 *
 * @param {string} name — NPC name
 * @returns {Array<{category:string, claim:string, quote:string, msgIdx:number|null, tier:string, canon:boolean, sources?:string[]}>}
 */
export function getEvidenceForProfile(name) {
    const file = getEvidenceFile(name, false);
    if (!file) return [];

    const out = [];

    // Consolidated first (stable, distilled). Each consolidated claim cites its
    // source observation ids; we attach the first source's quote as a
    // representative receipt so the generator still has a verbatim anchor.
    for (const con of (file.consolidated || [])) {
        const sourceObs = (con.sources || [])
            .map(sid => (file.raw || []).find(o => o.id === sid) || (file.archivedRaw || []).find(o => o.id === sid))
            .filter(Boolean);
        const quote = sourceObs.length > 0 ? sourceObs[0].quote : '';
        out.push({
            category: validCategory(con.category),
            claim: con.claim,
            quote,
            msgIdx: sourceObs.length > 0 ? sourceObs[0].msgIdx : null,
            tier: 'consolidated',
            canon: false,
            sources: con.sources || [],
            id: con.id,
            editedAt: con.editedAt,
            merged: Array.isArray(con.mergedFrom),
        });
    }

    // Raw entries for detail.
    for (const obs of (file.raw || [])) {
        out.push({
            category: validCategory(obs.category),
            claim: obs.claim,
            quote: obs.quote,
            msgIdx: obs.msgIdx,
            tier: 'raw',
            canon: !!obs.canon,
            verified: obs.verified !== false, // carry through the verbatim flag
            id: obs.id,                       // needed by the evidence editor UI
        });
    }

    return out;
}

/**
 * Return a summary of an NPC's evidence file for display.
 *
 * @param {string} name — NPC name
 * @returns {{raw:number, consolidated:number, archivedRaw:number, lastProfileAt:number|null}|null}
 */
export function getEvidenceSummary(name) {
    const file = getEvidenceMap()[name];
    if (!file) return null;
    return {
        raw: (file.raw || []).length,
        consolidated: (file.consolidated || []).length,
        archivedRaw: (file.archivedRaw || []).length,
        lastProfileAt: file.meta?.lastProfileAt || null,
    };
}

// ─── Capture watermark (Part A: continuous incremental capture) ──────────────
//
// `lastCaptureTs` is a high-water mark: the maximum `ts` among all messages
// processed by capture for this NPC. Continuous capture (Part A) processes
// only the delta — messages with send_date > lastCaptureTs — and appends to
// raw[]. This is summary-proof by construction: observations are distilled
// while raw messages are live, so later summarization can't touch them.
// Watermark on ts (not msgIdx) because indices are unstable across edits.

/**
 * Get the capture watermark for an NPC: the max `ts` of all messages whose
 * evidence has been captured. Returns null for a new NPC (nothing captured
 * yet), meaning a full initial window should be scanned.
 *
 * @param {string} name — NPC name
 * @returns {number|null} ms timestamp, or null if no capture has run
 */
export function getCaptureWatermark(name) {
    const file = getEvidenceFile(name, false);
    return file?.meta?.lastCaptureTs ?? null;
}

/** The index only disambiguates messages sharing the timestamp in this chat. */
export function getCaptureCursor(name) {
    const meta = getEvidenceFile(name, false)?.meta;
    return Number.isInteger(meta?.lastCaptureIndex) && meta.lastCaptureIndex >= 0
        ? { ts: meta.lastCaptureTs, index: meta.lastCaptureIndex,
            ...(typeof meta.lastCaptureIdentity === 'string' ? { identity: meta.lastCaptureIdentity } : {}) } : null;
}

/**
 * Advance the capture watermark to the given timestamp (if it's newer than the
 * current value). Called after a successful capture pass.
 *
 * @param {string} name — NPC name
 * @param {number} ts — the max send_date among captured messages
 */
export function setCaptureWatermark(name, ts, index = null, identity = null) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
    const file = getEvidenceFile(name);
    if (advanceCaptureCursor(file.meta, { ts, index, identity })) {
        if (!touch(file).ok) return false;
    }
    return true;
}

// ─── Backfill watermark (Part B: ILS de-summarize backfill) ──────────────────
//
// `lastBackfillTs` is a FORWARD-WALKING cursor separate from the continuous-
// capture watermark (`lastCaptureTs`). It tracks how far through the de-
// summarized history backfill has progressed, so repeat backfill runs continue
// forward rather than re-processing the same batch.
//
// It must be separate because the two watermarks point in different directions:
// continuous capture's watermark is a high-water mark (recent ts); backfill's
// is a low-to-high cursor walking through OLD summarized history (ts << recent).
// Sharing one field would make backfill's old batch max lose to continuous's
// recent max (setCaptureWatermark is monotonic), freezing backfill in place.

/**
 * Get the backfill watermark for an NPC: the max `ts` of the de-summarized
 * messages backfill has processed. Returns null if backfill hasn't run yet.
 *
 * @param {string} name — NPC name
 * @returns {number|null} ms timestamp, or null if no backfill has run
 */
export function getBackfillWatermark(name) {
    const file = getEvidenceFile(name, false);
    return file?.meta?.lastBackfillTs ?? null;
}

/**
 * Advance the backfill watermark to the given timestamp (if newer than the
 * current value). Called after a backfill batch is processed.
 *
 * @param {string} name — NPC name
 * @param {number} ts — the max send_date among backfilled messages in this batch
 */
export function setBackfillWatermark(name, ts) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
    const file = getEvidenceFile(name);
    if (!file.meta) file.meta = {};
    const cur = file.meta.lastBackfillTs;
    if (cur == null || ts > cur) {
        file.meta.lastBackfillTs = ts;
        if (!touch(file).ok) return false;
    }
    return true;
}

// ─── Profile stamp ───────────────────────────────────────────────────────────

/**
 * Stamp that a profile was generated for this NPC at the current time.
 * Called after the profile is written to the NPC Profiles lorebook.
 *
 * @param {string} name — NPC name
 */
export function stampProfileGenerated(name) {
    const file = getEvidenceFile(name);
    file.meta.lastProfileAt = Date.now();
    touch(file);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const VALID_CATEGORIES = ['trait', 'value', 'speech'];
const TS_SOURCES = ['message', 'cited', 'capture'];

function validCategory(cat) {
    return VALID_CATEGORIES.includes(cat) ? cat : 'trait';
}

/**
 * Build a dedup key from claim + quote (normalized) so re-running capture on
 * overlapping windows doesn't pile up identical receipts.
 */
function normalizeKey(claim, quote) {
    const n = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    return `${n(claim)}\u0000${n(quote)}`;
}

/**
 * Extract the canonical timestamp from a chat message by index.
 * `ts` is canonical for retrieval (survives message deletion/edit). We prefer
 * the message's send_date (parsed via the shared, format-agnostic
 * `sendDateToMs` helper); if unavailable (or the index is stale), we fall
 * back to the capture time so the field is always populated.
 *
 * @param {Array} chat
 * @param {number|null} msgIdx
 * @returns {number} ms timestamp
 */
function extractMsgTs(chat, msgIdx) {
    if (msgIdx != null && msgIdx >= 0 && msgIdx < chat.length) {
        const ms = sendDateToMs(chat[msgIdx]?.send_date);
        if (ms != null) return ms;
    }
    return Date.now();
}
