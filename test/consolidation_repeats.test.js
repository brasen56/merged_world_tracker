/**
 * Repeated consolidated claims.
 *
 * Host QA found consolidation replies that listed their own claims twice (a
 * small local model repeating its list until Max Tokens). Every copy cited the
 * same raws, which were still in raw[] while the reply was applied, so each
 * copy became its own claim. applyConsolidation now keeps one copy per reply;
 * findRepeatedClaims / removeRepeatedClaims clean up files written before that.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { resetCoreStubs, getFakeMeta } from './stubs/core.js';
import { getEvents } from '../core/diagnostics.js';
import { pauseStore, _resetPausedStores, _setScopeKeyResolver } from '../core/schema_status.js';
import { GROWTH_EVIDENCE_KEY } from '../knowledge/state.js';
import {
    appendRawObservations, applyConsolidation, claimIdentityKey, findRepeatedClaims,
    getEvidenceFile, removeRepeatedClaims, saveEvidenceMap,
} from '../knowledge/evidence.js';

beforeEach(() => {
    resetCoreStubs();
    _setScopeKeyResolver(() => 'chat:consolidation-repeats');
});
afterEach(() => _resetPausedStores());

function seedRaw(name, count) {
    appendRawObservations(name, Array.from({ length: count }, (_, i) => (
        { category: 'trait', claim: `Raw ${i + 1}`, quote: `"quote ${i + 1}"`, msgIdx: 0 })));
    return getEvidenceFile(name, false).raw.map(o => o.id);
}

/** Give each raw a distinct timestamp so a claim's span can be checked. */
function stampRaw(name, stamps) {
    const file = getEvidenceFile(name, false);
    file.raw.forEach((o, i) => { o.ts = stamps[i]; });
    saveEvidenceMap();
}

describe('applyConsolidation keeps a repeated claim once per reply', () => {
    test('a reply that repeats its list adds each claim once', () => {
        const ids = seedRaw('Ezra', 3);
        const list = [
            { category: 'trait', claim: 'Ezra checks on Alex.', sources: [1, 2], confidence: 'high' },
            { category: 'value', claim: 'Ezra values honesty.', sources: [3] },
        ];
        const result = applyConsolidation('Ezra', [...list, ...list], ids);

        expect(result).toMatchObject({ consolidatedCount: 2, archivedCount: 3, totalConsolidated: 2, repeatsFolded: 2 });
        const cons = getEvidenceFile('Ezra', false).consolidated;
        expect(cons.map(c => c.claim)).toEqual(['Ezra checks on Alex.', 'Ezra values honesty.']);
        expect(cons[0].sources).toEqual([ids[0], ids[1]]);
        // A folded repeat mints no id, so the next pass's ids follow on.
        expect(new Set(cons.map(c => c.id)).size).toBe(2);
        const events = getEvents({ module: 'knowledge' }).filter(e => e.event === 'consolidation_repeats_folded');
        expect(events).toHaveLength(1);
        expect(events[0].detail).toEqual({ repeats: 2, claims: 2 });
    });

    test('a repeat that cites other sources adds them to the first copy and widens its span', () => {
        const ids = seedRaw('Ezra', 2);
        stampRaw('Ezra', [100, 300]);
        const result = applyConsolidation('Ezra', [
            { category: 'trait', claim: 'Ezra is quick to forgive.', sources: [1], confidence: 'high' },
            { category: 'trait', claim: 'ezra is QUICK to forgive', sources: [2, 1], confidence: 'low' },
        ], ids);

        expect(result.repeatsFolded).toBe(1);
        const [con] = getEvidenceFile('Ezra', false).consolidated;
        expect(con).toMatchObject({
            claim: 'Ezra is quick to forgive.', sources: [ids[0], ids[1]],
            firstSeen: 100, lastSeen: 300, confidence: 'high',
        });
        expect(getEvidenceFile('Ezra', false).archivedRaw).toHaveLength(2);
    });

    test('the same text in another category is a different claim', () => {
        const ids = seedRaw('Ezra', 2);
        const result = applyConsolidation('Ezra', [
            { category: 'trait', claim: 'Ezra plans ahead.', sources: [1] },
            { category: 'value', claim: 'Ezra plans ahead.', sources: [2] },
        ], ids);
        expect(result).toMatchObject({ consolidatedCount: 2, repeatsFolded: 0 });
        expect(getEvents({ module: 'knowledge' }).some(e => e.event === 'consolidation_repeats_folded')).toBe(false);
    });

    test('a claim restated by a later pass is left alone', () => {
        // Separate passes cite separate evidence; merging those is Part C's
        // job (GROWTH_INPUT_BUDGET_SCOPE.md §6), not this fold's.
        const ids = seedRaw('Ezra', 2);
        applyConsolidation('Ezra', [{ category: 'trait', claim: 'Ezra plans ahead.', sources: [1] }], [ids[0]]);
        const second = applyConsolidation('Ezra', [{ category: 'trait', claim: 'Ezra plans ahead.', sources: [1] }], [ids[1]]);
        expect(second).toMatchObject({ consolidatedCount: 1, repeatsFolded: 0, totalConsolidated: 2 });
    });
});

describe('claimIdentityKey', () => {
    test('ignores case, punctuation and spacing but keeps the category and words like "not"', () => {
        expect(claimIdentityKey('trait', 'Ezra is  quick, to forgive.')).toBe(claimIdentityKey('trait', 'ezra is quick to forgive'));
        expect(claimIdentityKey('trait', 'Ezra plans.')).not.toBe(claimIdentityKey('value', 'Ezra plans.'));
        expect(claimIdentityKey('trait', 'Ezra does not lie.')).not.toBe(claimIdentityKey('trait', 'Ezra does lie.'));
    });
});

describe('repeated claims already in the store', () => {
    /**
     * Build a file the way a pre-fix looping reply left it: claims applied
     * normally, then later copies appended with the same text and sources.
     */
    function seedWithCopies(name) {
        const ids = seedRaw(name, 4);
        applyConsolidation(name, [
            { category: 'trait', claim: 'Ezra checks on Alex.', sources: [1, 2] },
            { category: 'value', claim: 'Ezra values honesty.', sources: [3] },
            { category: 'trait', claim: 'Ezra plans ahead.', sources: [4] },
        ], ids);
        const file = getEvidenceFile(name, false);
        const [checks, honesty, plans] = file.consolidated;
        file.consolidated.push(
            // Same text, same sources (in another order): a repeat.
            { ...checks, id: 'con-004', sources: [...checks.sources].reverse() },
            { ...honesty, id: 'con-005' },
            // Same text, different sources: separate evidence, not a repeat.
            { ...plans, id: 'con-006', sources: [ids[0]] },
        );
        saveEvidenceMap();
        return ids;
    }

    test('findRepeatedClaims lists only copies with the same text and the same sources', () => {
        seedWithCopies('Ezra');
        expect(findRepeatedClaims('Ezra')).toEqual([
            { npc: 'Ezra', keptId: 'con-001', removedId: 'con-004', category: 'trait', sources: 2 },
            { npc: 'Ezra', keptId: 'con-002', removedId: 'con-005', category: 'value', sources: 1 },
        ]);
    });

    test('removeRepeatedClaims removes the copies, keeps the first and moves no source', () => {
        seedWithCopies('Ezra');
        const archivedBefore = getEvidenceFile('Ezra', false).archivedRaw.map(o => o.id);

        expect(removeRepeatedClaims('Ezra')).toEqual({ ok: true, removed: 2, npcs: ['Ezra'] });

        const stored = getFakeMeta()[GROWTH_EVIDENCE_KEY].Ezra;
        expect(stored.consolidated.map(c => c.id)).toEqual(['con-001', 'con-002', 'con-003', 'con-006']);
        expect(stored.archivedRaw.map(o => o.id)).toEqual(archivedBefore);
        expect(stored.raw).toEqual([]);
        expect(findRepeatedClaims('Ezra')).toEqual([]);
        expect(removeRepeatedClaims('Ezra')).toEqual({ ok: true, removed: 0, npcs: [] });
    });

    test('with no name, every NPC is checked; with a name, only that NPC changes', () => {
        seedWithCopies('Ezra');
        seedWithCopies('Derek');
        expect(findRepeatedClaims().map(r => r.npc)).toEqual(['Ezra', 'Ezra', 'Derek', 'Derek']);

        expect(removeRepeatedClaims('Derek')).toMatchObject({ ok: true, removed: 2, npcs: ['Derek'] });
        expect(findRepeatedClaims().map(r => r.npc)).toEqual(['Ezra', 'Ezra']);
        expect(removeRepeatedClaims()).toMatchObject({ ok: true, removed: 2, npcs: ['Ezra'] });
    });

    test('claims without sources are never treated as repeats', () => {
        seedRaw('Ezra', 1);
        const file = getEvidenceFile('Ezra', false);
        const claim = { category: 'trait', claim: 'Ezra plans ahead.', sources: [], firstSeen: null, lastSeen: null, confidence: 'medium' };
        file.consolidated.push({ ...claim, id: 'con-001' }, { ...claim, id: 'con-002' });
        saveEvidenceMap();
        expect(findRepeatedClaims('Ezra')).toEqual([]);
    });

    test('a refused write removes nothing', () => {
        seedWithCopies('Ezra');
        const before = structuredClone(getFakeMeta()[GROWTH_EVIDENCE_KEY].Ezra);
        pauseStore('knowledgeEvidence', { reasonCode: 'future-version', message: 'blocked' });

        expect(removeRepeatedClaims('Ezra')).toMatchObject({ ok: false, removed: 0, reason: 'store-paused' });
        expect(getFakeMeta()[GROWTH_EVIDENCE_KEY].Ezra).toEqual(before);
        _resetPausedStores();
        expect(findRepeatedClaims('Ezra')).toHaveLength(2);
    });
});
