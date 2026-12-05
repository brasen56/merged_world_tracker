import { createKnowledgeWindow } from '../knowledge/input_budget.js';
/** Review probes for the Module 3 (Knowledge) findings (docs/TODO.md §0).
 *
 * Regression coverage for the reviewed fixes. Some tests extract functions
 * from source with explicit boundary stubs; these are not host integration
 * tests. Store and imported-UID probes use the real modules under core stubs.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, test, beforeEach, afterEach } from 'vitest';
import { pauseStore, _setScopeKeyResolver, _resetPausedStores } from '../core/schema_status.js';
import { getFakeMeta, resetCoreStubs } from './stubs/core.js';
import { GROWTH_EVIDENCE_KEY } from '../knowledge/state.js';
import {
    getEvidenceFile, appendRawObservations, getCaptureCursor, updateRawObservation, deleteRawObservation, toggleCanon,
    updateConsolidated, deleteConsolidated, expandConsolidated,
    addUserOverride, updateUserOverride, deleteUserOverride,
    clearEvidence, clearAllEvidence, obsSeq, isUnseenForAuto,
} from '../knowledge/evidence.js';

beforeEach(() => {
    resetCoreStubs();
    _setScopeKeyResolver(() => 'chat:knowledge-review');
});
afterEach(() => _resetPausedStores());

test('evidence editors and resets report a refused write without mutating the stored file', () => {
    getEvidenceFile('Mara');
    const live = getFakeMeta()[GROWTH_EVIDENCE_KEY];
    const file = live.Mara;
    file.raw.push({ id: 'obs-001', category: 'trait', claim: 'Claim', quote: 'Receipt' });
    file.consolidated.push({ id: 'con-001', category: 'trait', claim: 'Summary', sources: [] });
    file.userOverrides = [{ id: 'usr-001', text: 'Original' }];
    pauseStore('knowledgeEvidence', { reasonCode: 'future-version', message: 'blocked' });
    expect(updateRawObservation('Mara', 'obs-001', { claim: 'Edited' })).toBe(false);
    expect(deleteRawObservation('Mara', 'obs-001')).toBe(false);
    expect(toggleCanon('Mara', 'obs-001')).toBeNull();
    expect(updateConsolidated('Mara', 'con-001', { claim: 'Edited' })).toBe(false);
    expect(deleteConsolidated('Mara', 'con-001')).toBe(false);
    expect(expandConsolidated('Mara', 'con-001')).toBe(false);
    expect(addUserOverride('Mara', 'New')).toBeNull();
    expect(updateUserOverride('Mara', 'usr-001', 'Edited')).toBe(false);
    expect(deleteUserOverride('Mara', 'usr-001')).toBe(false);
    expect(clearEvidence('Mara')).toBe(false);
    expect(clearAllEvidence()).toBe(0);
    expect(getFakeMeta()[GROWTH_EVIDENCE_KEY]).toBe(live);
    expect(live.Mara).toEqual(file);
});

test('capture observations and cursor are one checked evidence commit', () => {
    const observation = { category: 'trait', claim: 'Mara is wary', quote: 'Be careful', msgIdx: 0 };
    const cursor = { ts: 1234, index: 4 };
    pauseStore('knowledgeEvidence', { reasonCode: 'future-version', message: 'blocked' });
    expect(() => appendRawObservations('Mara', [observation], cursor)).toThrow('could not be saved');
    expect(getFakeMeta()[GROWTH_EVIDENCE_KEY].Mara).toBeUndefined();
    _resetPausedStores();
    expect(appendRawObservations('Mara', [observation], cursor).added).toBe(1);
    expect(getCaptureCursor('Mara')).toEqual(cursor);
    expect(getFakeMeta()[GROWTH_EVIDENCE_KEY].Mara.raw).toHaveLength(1);
});

import { reconcileImportedUid } from '../knowledge/reconcile.js';
import { validateFields, validateKnowledgeList } from '../knowledge/field_contract.js';
import { DOSSIER_ENRICH_RESPONSE, buildRetryReminder } from '../knowledge/prompts.js';
import { assertResponseShape, retryReasonFor } from '../knowledge/response_shape.js';
import {
    _clearCacheForTests, hydrateBook, peekStore, readField, resetStoreCache, writeField,
} from '../knowledge/store.js';
import { state as knowledgeState } from '../knowledge/state.js';

function load(file, start, end, context) {
    const source = readFileSync(new URL(`../knowledge/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    if (from < 0 || to < 0) throw new Error(`Missing source boundary: ${file}`);
    vm.runInNewContext(source.slice(from, to).replace(/^export /gm, ''), context);
}

describe('Module 3 review — regression probes', () => {
    test('consolidation preserves a source promoted to canon while generation was pending', () => {
        const file = { raw: [{ id: 'obs-001', claim: 'User canon', quote: 'receipt', canon: true, ts: 1 }], consolidated: [], archivedRaw: [] };
        const c = { getEvidenceFile: () => file, obsIdSequence: () => () => 'con-001', validCategory: x => x, touch: () => ({ ok: true }),
            // obsSeq / isUnseenForAuto: the auto-consolidation watermark advance
            // runs on every applied pass, including this zero-claim one.
            obsSeq, isUnseenForAuto };
        load('evidence.js', 'export function applyConsolidation(', '/**\n * Update a consolidated', c);
        c.applyConsolidation('Mara', [{ claim: 'Model inference', sources: [1] }], ['obs-001']);
        expect(file.raw).toHaveLength(1);
        expect(file.archivedRaw).toHaveLength(0);
        load('evidence.js', 'export function getEvidenceForProfile(', '/**\n * Return a summary', c);
        expect(c.getEvidenceForProfile('Mara').some(item => item.canon)).toBe(true);
    });

    test('enrichment preserves growth-owned personality but still allows canon updates', async () => {
        let forwarded;
        const c = { hasValidSettings: () => true, loadEntryContent: async () => 'Existing dossier',
            stripRelationshipBlock: x => x, getRecentMessageLines: () => ['Recent scene'], createKnowledgeWindow,
            getWorldStateFactual: () => '', getLatestChronicleEntry: () => '',
            DOSSIER_ENRICH_PROMPT: '', ktFetchFromApi: async () => '{}', normaliseOutput: x => x,
            parseJsonLenient: () => ({ fields: { canon_lock: 'Replaced canon', personality: 'Replaced profile' } }),
            applyFieldOwnership: (name, fields) => name === 'Mara' ? { ...fields, personality: null } : fields,
            // Phase 1: runNpcEnrich validates through the shared field
            // contract at seam S4 — the real implementation, not a pass-through
            // stub, so this probe also covers ownership surviving validation.
            validateFields, validateKnowledgeList,
            // The real shape check too: the stubbed reply has a "fields"
            // object, so it must pass through unchanged.
            DOSSIER_ENRICH_RESPONSE, buildRetryReminder, assertResponseShape, retryReasonFor,
            buildUpdatedDossierContent: (text, fields) => { forwarded = fields; return text; } };
        load('lorebook.js', 'export async function runNpcEnrich(', '// ─── Dossier per-field refresh', c);
        await c.runNpcEnrich('Mara', 1);
        expect(forwarded.canon_lock).toBe('Replaced canon');
        expect(forwarded.personality).toBeNull();
    });

    // NK-01 + NK-09 (fixed in 2.10.2): a failed flush no longer evicts the
    // dirty book from the cache. The slot survives the reset with its retry
    // armed, so the edits are persisted by the later retry instead of being
    // dropped (and re-created as a duplicate entry by the next save).
    test('failed reset flush retains the dirty book and the later retry persists it', async () => {
        _clearCacheForTests();
        const books = new Map();
        let failSave = true;
        knowledgeState.wiScript = {
            loadWorldInfo: async name => (books.has(name) ? structuredClone(books.get(name)) : { entries: {} }),
            saveWorldInfo: async (name, book) => {
                if (failSave) throw new Error('disk unavailable');
                books.set(name, structuredClone(book));
            },
        };
        try {
            await hydrateBook('Knowledge Tracker');
            writeField('Knowledge Tracker', 'registry', { Mara: { uid: 3, keywords: ['Mara'] } });
            // The reset reports that a book failed to flush…
            expect(await resetStoreCache()).toBe(false);
            // …and the failed slot survives it, still dirty, still holding the
            // only copy of the edits.
            expect(peekStore('Knowledge Tracker')).toMatchObject({ hydrated: true, dirty: true });
            expect(readField('Knowledge Tracker', 'registry')).toHaveProperty('Mara');
            // Once the disk is back, the retained slot flushes cleanly.
            failSave = false;
            expect(await resetStoreCache()).toBe(true);
            expect(books.get('Knowledge Tracker')).toBeTruthy();
        } finally {
            _clearCacheForTests();
            knowledgeState.wiScript = undefined;
        }
    });

    test('the sanitizer alone truncates a 64-character suffix (the resolver reserves space)', () => {
        const c = { ILLEGAL_FILENAME_CHARS: /[\\/:*?"<>|\u0000-\u001f]/g, MAX_SUFFIX_LENGTH: 64 };
        load('scope.js', 'export function sanitizeLorebookName(', '/**\n * Build the three book names', c);
        const name = 'A'.repeat(64);
        expect(c.sanitizeLorebookName(`${name} (unique123)`)).toBe(name);
    });

    test('delta cursor resumes the remainder of a tied timestamp batch', () => {
        const chat = [1, 2, 3].map(n => ({ name: 'Mara', mes: `message ${n}`, send_date: 100 }));
        const c = { getChat: () => chat, getEligibleChatEnd: () => chat.length,
            isIlsSummary: () => false, normalizeSendDate: x => x, stripNonNarrative: x => x,
            getOrCreateReceiptIdentity: msg => `message:${msg.mes}` };
        load('growth.js', 'function buildDeltaWindow(', '/**\n * Run a continuous', c);
        const first = c.buildDeltaWindow(null, 2, 1);
        expect(first.count).toBe(2);
        expect(c.buildDeltaWindow(first.maxTs, 2, 1, { index: first.lastIndex })).toMatchObject({ count: 1, lastIndex: 2 });
    });

    test('all-stripped leading delta batch advances its cursor without model text', () => {
        const chat = [1, 2, 3].map(n => ({ mes: n === 3 ? 'narrative' : 'stripped', send_date: n }));
        const c = { getChat: () => chat, getEligibleChatEnd: () => chat.length,
            isIlsSummary: () => false, normalizeSendDate: x => x,
            stripNonNarrative: x => x === 'stripped' ? '' : x,
            getOrCreateReceiptIdentity: msg => `message:${msg.send_date}` };
        load('growth.js', 'function buildDeltaWindow(', '/**\n * Run a continuous', c);
        expect(c.buildDeltaWindow(null, 2, 1)).toMatchObject({ text: '', lastIndex: 1, maxTs: 2 });
    });

    test('consolidation does not apply after scope changes when transport resolves', async () => {
        let complete;
        let scope = 'A';
        let writtenScope;
        const c = { refuseIfGrowthPaused() {}, captureScope: () => scope,
            hasValidSettings: () => true, getSettings: () => ({ contextLimit: 0 }),
            getRawForConsolidation: () => [{ id: 'obs-001' }],
            fitConsolidationBatch: async (_name, pool) => pool,
            isCancellation: () => false,
            scopeStillCurrent: token => ({ ok: token === scope }), getRegistry: () => ({ Mara: { uid: 1 } }),
            consolidateEvidence: () => new Promise(resolve => { complete = resolve; }),
            applyConsolidation: () => { writtenScope = scope; return {}; },
            // runConsolidation's per-NPC overlap guard (auto-consolidation).
            state: { consolidationInFlight: new Set() } };
        load('growth.js', 'export async function runConsolidation(', '// ─── Profile regeneration', c);
        const pending = c.runConsolidation('Mara');
        for (let i = 0; i < 10 && !complete; i++) await Promise.resolve();
        scope = 'B';
        complete({ consolidated: [], sourceIds: [] });
        await expect(pending).rejects.toThrow(/Chat changed/);
        expect(writtenScope).toBeUndefined();
        // The finally clause releases the guard even on the failure path.
        expect(c.state.consolidationInFlight.has('Mara')).toBe(false);
    });

    // NK-07 (fixed in 2.10.2): an imported UID is kept only when the entry it
    // points at is verified to belong to the same NPC, by name and by content.
    test('UID reconciliation refuses unverified imports instead of trusting any non-null content', async () => {
        const read = async (uid, name) => (uid === 7 && name === 'Mara' ? 'Mara dossier' : 'Unrelated NPC');
        // The old defect: no exported content + any non-null load = trusted,
        // which could strip the UID from its real owner's registry record.
        expect(await reconcileImportedUid(7, null, read, 'Mara')).toBeNull();
        // A name is required, and the loaded content must match the export.
        expect(await reconcileImportedUid(7, 'Mara dossier', read)).toBeNull();
        expect(await reconcileImportedUid(7, 'wrong NPC', read, 'Mara')).toBeNull();
        expect(await reconcileImportedUid(7, 'Mara dossier', read, 'Mara')).toBe(7);
    });
});