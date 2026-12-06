import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import * as core from './stubs/core.js';
import { getEvidenceFile, saveEvidenceMap, applyClaimMerges, unmergeConsolidated,
    updateConsolidated, nextObsId, expandConsolidated, mergeEvidenceFiles, deleteRawObservation,
    validateClaimMerges, removeRepeatedClaims, clearEvidence, clearAllEvidence } from '../knowledge/evidence.js';
import { checkConsolidated, knowledgeEvidenceSchema } from '../knowledge/schema.js';
import { buildProfileEvidenceView } from '../knowledge/growth_timeline.js';
import { proposeClaimMerges, approveClaimMerges, clusterMergeClaims, mergeSourceMessageSummary, mergeReviewNotes } from '../knowledge/growth_merge.js';
import { growthDossierEvidence, growthDossierPromptEvidence } from '../knowledge/growth_dossier.js';
import { saveSettings } from '../knowledge/settings.js';
import { _clearCacheForTests, _setCacheForTests } from '../knowledge/store.js';
import { state } from '../knowledge/state.js';
import { bumpEpoch } from '../core/scope.js';
import { buildBackupEnvelope } from '../backup/data.js';
import { planRestore } from '../backup/restore.js';

const claim = (n, extra = {}) => ({ id: `con-${String(n).padStart(3, '0')}`, category: 'trait',
    claim: `Keeps watch ${n}`, sources: [`obs-${n}`], firstSeen: n, lastSeen: n, confidence: 'medium', ...extra });
const group = (ids = ['con-001', 'con-002'], extra = {}) => ({ ids, claim: 'Keeps watch even when tired', confidence: 'high', ...extra });
function seed(name = 'Mara', claims = [claim(1), claim(2), claim(3)]) {
    const file = getEvidenceFile(name);
    file.consolidated = claims;
    file.archivedRaw = Array.from({ length: 8 }, (_, i) => ({ id: `obs-${i + 1}`, category: 'trait', claim: 'Watches',
        quote: `watch ${i}`, ts: 1000 + i, tsSource: 'message', msgKey: `message-${i}` }));
    expect(saveEvidenceMap().ok).toBe(true);
    return structuredClone(getEvidenceFile(name));
}
beforeEach(() => {
    core.resetCoreStubs();
    _clearCacheForTests();
    saveSettings({ scope: 'global', apiUrl: 'https://example.test', modelName: 'test', contextLimit: 0 });
    _setCacheForTests('Knowledge Tracker', { registry: { Mara: { uid: 7, type: 'major' } } });
    state.consolidationInFlight.clear();
});
afterEach(() => { vi.restoreAllMocks(); _clearCacheForTests(); });

test('union chronology, nested undo, exact originals, and reserved history ids', () => {
    const initial = seed();
    expect(applyClaimMerges('Mara', [group()], initial.consolidated)).toMatchObject({ mergedCount: 2, createdCount: 1 });
    let file = getEvidenceFile('Mara');
    const merged = structuredClone(file.consolidated.find(c => c.mergedFrom));
    expect(merged.sources).toEqual(['obs-1', 'obs-2']);
    expect([merged.firstSeen, merged.lastSeen]).toEqual([1, 2]);
    const view = buildProfileEvidenceView(file, { maxTimestampShare: 1 });
    expect(view.items.find(c => c.id === merged.id)).toMatchObject({ position: 0, lastPosition: 50, sourceMessages: 2,
        spread: { early: 1, middle: 1, late: 0 } });
    expect(applyClaimMerges('Mara', [group([merged.id, 'con-003'])], structuredClone(file.consolidated)).ok).toBe(true);
    file = getEvidenceFile('Mara');
    expect(unmergeConsolidated('Mara', file.consolidated[0].id)).toBe(true);
    expect(getEvidenceFile('Mara').consolidated.find(c => c.id === merged.id)).toEqual(merged);
    expect(unmergeConsolidated('Mara', merged.id)).toBe(true);
    expect(getEvidenceFile('Mara').consolidated).toEqual([initial.consolidated[0], initial.consolidated[1], initial.consolidated[2]]);
    const history = seed('Other', [claim(2, { mergedFrom: [claim(90), claim(91)] })]);
    expect(nextObsId(history, 'consolidated')).toBe('con-092');
});

test.each([
    ['one id', group(['con-001'])], ['repeated id', group(['con-001', 'con-001'])],
    ['unknown', group(['con-001', 'missing'])], ['empty text', group(undefined, { claim: ' ' })],
    ['invalid confidence', group(undefined, { confidence: 'certain' })],
])('invalid %s group is dropped independently', (_label, invalid) => {
    const initial = seed();
    expect(applyClaimMerges('Mara', [invalid, group()], initial.consolidated)).toMatchObject({ mergedCount: 2, createdCount: 1 });
});

test('unpresented, cross-category, edited, changed, canon and overlapping groups are excluded', () => {
    const file = { consolidated: [claim(1), claim(2), claim(3), claim(4)] };
    const snapshot = structuredClone(file.consolidated);
    expect(validateClaimMerges(file, [group(), group(['con-002', 'con-003'])], snapshot)).toHaveLength(1);
    expect(validateClaimMerges(file, [group()], snapshot.slice(1))).toHaveLength(0);
    for (const patch of [{ category: 'speech' }, { editedAt: 1 }, { claim: 'Changed' }, { sources: ['other'] }, { canon: true }]) {
        file.consolidated[0] = { ...claim(1), ...patch };
        expect(validateClaimMerges(file, [group()], snapshot)).toHaveLength(0);
    }
    seed();
    expect(updateConsolidated('Mara', 'con-001', { claim: 'Hand edited' })).toBe(true);
    expect(getEvidenceFile('Mara').consolidated[0].editedAt).toBeTypeOf('number');
});

test('Expand restores union; NPC merge rewrites all nested ids and sources', () => {
    const initial = seed();
    applyClaimMerges('Mara', [group()], initial.consolidated);
    seed('Keep', []);
    expect(mergeEvidenceFiles('Keep', 'Mara', 'tag').ok).toBe(true);
    const merged = getEvidenceFile('Keep').consolidated.find(c => c.mergedFrom);
    expect(merged.mergedFrom[0]).toMatchObject({ id: 'tag::con-001', sources: ['tag::obs-1'] });
    expect(expandConsolidated('Keep', merged.id)).toBe(true);
    expect(getEvidenceFile('Keep').raw.map(o => o.id)).toEqual(['tag::obs-1', 'tag::obs-2']);
});

test('normalized no-op edits preserve eligibility, metadata, and existing edit timestamps', () => {
    const initial = seed();
    for (const patch of [{}, { claim: `  ${initial.consolidated[0].claim}  ` },
        { category: 'trait' }, { category: 'unknown' }]) {
        expect(updateConsolidated('Mara', 'con-001', patch)).toBe(true);
        expect(getEvidenceFile('Mara')).toEqual(initial);
        expect(validateClaimMerges(getEvidenceFile('Mara'), [group()], initial.consolidated)).toHaveLength(1);
    }
    expect(updateConsolidated('Mara', 'con-001', { category: 'speech' })).toBe(true);
    const edited = structuredClone(getEvidenceFile('Mara'));
    expect(edited.consolidated[0]).toMatchObject({ category: 'speech', editedAt: expect.any(Number) });
    expect(updateConsolidated('Mara', 'con-001', { category: 'speech' })).toBe(true);
    expect(getEvidenceFile('Mara')).toEqual(edited);
    expect(updateConsolidated('Mara', 'missing', {})).toBe(false);
});

test('raw deletion removes references from nested undo history', () => {
    const initial = seed();
    applyClaimMerges('Mara', [group()], initial.consolidated);
    const file = getEvidenceFile('Mara');
    file.raw.push(file.archivedRaw.shift());
    saveEvidenceMap();
    expect(deleteRawObservation('Mara', 'obs-1')).toBe(true);
    const merged = getEvidenceFile('Mara').consolidated.find(c => c.mergedFrom);
    expect(merged.sources).toEqual(['obs-2']);
    expect(merged.mergedFrom[0].sources).toEqual([]);
});

test('damaged merge history is quarantined, not trusted', () => {
    const damaged = claim(4, { mergedFrom: [claim(1), { id: 'broken', claim: 'bad', sources: 3 }] });
    expect(checkConsolidated(damaged)?.code).toBe('consolidated-invalid-history');
    const result = knowledgeEvidenceSchema.validate({ Mara: { consolidated: [damaged, claim(5)] } });
    expect(result.data.Mara.consolidated).toEqual([claim(5)]);
    expect(result.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'consolidated-invalid-history' })]));
});

test('backup merge preserves the complete nested original records', () => {
    const initial = seed();
    applyClaimMerges('Mara', [group()], initial.consolidated);
    const file = structuredClone(getEvidenceFile('Mara'));
    const envelope = buildBackupEnvelope({ metadata: { knowledgeEvidence: { Mara: file } } });
    const plan = planRestore(envelope, { knowledgeEvidence: { Mara: { raw: [], consolidated: [], archivedRaw: [] } } });
    expect(plan.ok).toBe(true);
    expect(plan.plan.sections.knowledgeEvidence.Mara.consolidated).toEqual(file.consolidated);
});

test('restoring pre-merge claims preserves the live merge and its ability to unmerge', () => {
    const initial = seed();
    const envelope = buildBackupEnvelope({ metadata: { knowledgeEvidence: { Mara: initial } } });
    applyClaimMerges('Mara', [group()], initial.consolidated);
    const current = structuredClone(getEvidenceFile('Mara'));
    const result = planRestore(envelope, { knowledgeEvidence: { Mara: current } });
    expect(result.ok).toBe(true);
    const restored = result.plan.sections.knowledgeEvidence.Mara;
    expect(restored.consolidated).toEqual(current.consolidated);
    expect(result.summary.knowledgeEvidence.conflicts).toBeGreaterThanOrEqual(2);
    expect(result.summary.knowledgeEvidence.skipped).toEqual(expect.arrayContaining([
        expect.objectContaining({ record: 'con-001', reason: expect.stringContaining('merge history') }),
        expect.objectContaining({ record: 'con-002', reason: expect.stringContaining('merge history') }),
    ]));
    seed('Mara', restored.consolidated);
    expect(unmergeConsolidated('Mara', current.consolidated.find(c => c.mergedFrom).id)).toBe(true);
    expect(getEvidenceFile('Mara').consolidated.map(c => c.id).sort()).toEqual(['con-001', 'con-002', 'con-003']);
});

test.each([
    ['incoming history versus live claim', [claim(1)], [claim(4, { mergedFrom: [claim(1), claim(2)] })]],
    ['nested history versus live claim', [claim(1)], [claim(6, { mergedFrom: [claim(4, { mergedFrom: [claim(1), claim(2)] }), claim(5)] })]],
    ['live history versus incoming claim', [claim(6, { mergedFrom: [claim(4, { mergedFrom: [claim(1), claim(2)] }), claim(5)] })], [claim(1)]],
    ['history versus history', [claim(4, { mergedFrom: [claim(1), claim(2)] })], [claim(6, { mergedFrom: [claim(1), claim(5)] })]],
    ['incoming siblings', [], [claim(4, { mergedFrom: [claim(1), claim(2)] }), claim(1)]],
    ['new NPC incoming siblings', null, [claim(4, { mergedFrom: [claim(1), claim(2)] }), claim(1)]],
])('backup conflicts reserve all undo ids: %s', (_label, current, incoming) => {
    const file = consolidated => ({ npc: 'Mara', raw: [], archivedRaw: [], consolidated });
    const envelope = buildBackupEnvelope({ metadata: { knowledgeEvidence: { Mara: file([...incoming, claim(9)]) } } });
    const destination = { knowledgeEvidence: current === null ? {} : { Mara: file(current) } };
    const before = structuredClone(destination);
    const result = planRestore(envelope, destination);
    expect(result.ok).toBe(true);
    expect(result.plan.sections.knowledgeEvidence.Mara.consolidated).toEqual([
        ...(current?.length ? current : [incoming[0]]), claim(9),
    ]);
    // Conflicts already inside the imported file are now caught by validation,
    // before the destination merge runs, and preserved in quarantine instead.
    const importConflict = current === null || current.length === 0;
    expect(result.summary.knowledgeEvidence.conflicts).toBe(importConflict ? 0 : 1);
    if (importConflict) {
        expect(result.validation.quarantine.knowledgeEvidence).toEqual(expect.arrayContaining([
            expect.objectContaining({ reasonCode: 'consolidated-invalid-history', raw: claim(1) }),
        ]));
    }
    expect(result.summary.knowledgeEvidence.skipped).toEqual([
        expect.objectContaining({ reason: expect.stringContaining('merge history') }),
    ]);
    expect(destination).toEqual(before);
});

test('proposal is read-only, approval rechecks edits, malformed replies throw and guard releases', async () => {
    const initial = seed();
    core.setFakeApi(() => JSON.stringify({ merges: [group()] }));
    const review = await proposeClaimMerges('Mara');
    expect(review.groups[0]).toMatchObject({ sourceMessages: 2 });
    expect(getEvidenceFile('Mara').consolidated).toEqual(initial.consolidated);
    updateConsolidated('Mara', 'con-001', { claim: 'Hand edited' });
    expect(approveClaimMerges(review, review.groups)).toMatchObject({ createdCount: 0 });
    core.setFakeApi(() => '{}');
    await expect(proposeClaimMerges('Mara')).rejects.toThrow('"merges" list');
    expect(state.consolidationInFlight.size).toBe(0);
});

test('an unreadable reply is retried once with a reminder', async () => {
    seed();
    const requests = [];
    core.setFakeApi(request => { requests.push(request); return requests.length === 1 ? 'not json' : JSON.stringify({ merges: [group()] }); });
    const review = await proposeClaimMerges('Mara');
    expect(requests).toHaveLength(2);
    expect(requests[1].userContent).toContain('previous_attempt_rejected');
    expect(requests[1].userContent.match(/\[con-\d+\]/g)).toEqual(requests[0].userContent.match(/\[con-\d+\]/g));
    expect(review.groups).toHaveLength(1);
    expect(review.failure).toBeNull();
});

test('a later failed batch keeps the groups already proposed and says where it stopped', async () => {
    seed('Mara', [claim(1), claim(2), claim(3, { category: 'value' }), claim(4, { category: 'value' })]);
    const api = vi.fn(request => request.userContent.includes('[con-001]') ? JSON.stringify({ merges: [group()] }) : 'not json');
    core.setFakeApi(api);
    const review = await proposeClaimMerges('Mara');
    expect(api).toHaveBeenCalledTimes(3);
    expect(review.groups.map(g => g.ids)).toEqual([['con-001', 'con-002']]);
    expect(review.failure).toMatchObject({ category: 'value', batch: 1, message: expect.stringContaining('after 2 attempts') });
    expect(mergeReviewNotes(review).join(' ')).toContain('Stopped early: value batch 1 failed');
    expect(state.consolidationInFlight.size).toBe(0);
    expect(approveClaimMerges(review, review.groups)).toMatchObject({ ok: true, mergedCount: 2, createdCount: 1 });
});

test('a scope change after earlier groups still discards the whole proposal', async () => {
    seed('Mara', [claim(1), claim(2), claim(3, { category: 'value' }), claim(4, { category: 'value' })]);
    core.setFakeApi(request => {
        if (request.userContent.includes('[con-001]')) return JSON.stringify({ merges: [group()] });
        bumpEpoch();
        return '{"merges":[]}';
    });
    await expect(proposeClaimMerges('Mara')).rejects.toThrow('Chat changed');
    expect(state.consolidationInFlight.size).toBe(0);
});

test('confidence case is normalized, missing confidence is low, and dropped groups are counted', async () => {
    seed('Mara', [claim(1), claim(2), claim(3), claim(4)]);
    core.setFakeApi(() => JSON.stringify({ merges: [
        group(undefined, { confidence: ' High ' }),
        group(['con-003', 'con-004'], { confidence: undefined }),
        group(['con-001', 'missing']),
    ] }));
    const review = await proposeClaimMerges('Mara');
    expect(review.groups.map(g => g.confidence)).toEqual(['high', 'low']);
    expect(review.inadmissible).toBe(1);
    expect(mergeReviewNotes(review)[0]).toContain('1 proposed group was not admissible');
});

test('budget fits clustered batches and reports cross-batch omissions', async () => {
    seed('Mara', Array.from({ length: 6 }, (_, i) => claim(i + 1, { claim: `watch duty ${i}` })));
    saveSettings({ contextLimit: 1000, maxTokens: 100 });
    vi.spyOn(core, 'estimateTokens').mockImplementation(text => text.includes('<claims>') ? (text.match(/\[con-/g) || []).length * 300 : 1);
    const requests = [];
    core.setFakeApi(request => { requests.push(request); return '{"merges":[]}'; });
    const review = await proposeClaimMerges('Mara');
    expect(requests).toHaveLength(3);
    expect(review.split).toBe(true);
    for (const request of requests) {
        expect((request.userContent.match(/\[con-/g) || [])).toHaveLength(2);
        expect(request.userContent).not.toMatch(/Quote:|watch 0|Source claims/);
    }
});

test('scope changes invalidate pending approval and in-flight replies', async () => {
    seed();
    core.setFakeApi(() => JSON.stringify({ merges: [group()] }));
    const review = await proposeClaimMerges('Mara');
    bumpEpoch();
    expect(() => approveClaimMerges(review, review.groups)).toThrow('Chat changed');
    core.setFakeApi(() => { bumpEpoch(); return '{"merges":[]}'; });
    await expect(proposeClaimMerges('Mara')).rejects.toThrow('Chat changed');
});

test('preclustering is deterministic and retains negation tokens', () => {
    const items = [claim(1, { claim: 'not' }), claim(2, { claim: 'not' }), claim(3, { claim: 'yes' })];
    expect(clusterMergeClaims(items)).toEqual(clusterMergeClaims([...items].reverse()));
    expect(clusterMergeClaims(items).map(c => c.id)).toEqual(['con-001', 'con-002', 'con-003']);
});

test('retired merge ids remain reserved after undo and reload', () => {
    const initial = seed();
    applyClaimMerges('Mara', [group()], initial.consolidated);
    expect(unmergeConsolidated('Mara', 'con-004')).toBe(true);
    core.getChatMeta().knowledge_growth_evidence = structuredClone(core.getChatMeta().knowledge_growth_evidence);
    const snapshot = structuredClone(getEvidenceFile('Mara').consolidated);
    applyClaimMerges('Mara', [group(['con-002', 'con-003'])], snapshot);
    expect(getEvidenceFile('Mara').consolidated.find(c => c.mergedFrom).id).toBe('con-005');
});

test('repeat cleanup preserves merge history and hand edits; blank edits are rejected', () => {
    const initial = seed('Mara', [claim(1), claim(2), claim(3, {
        claim: 'Keeps watch even when tired', sources: ['obs-1', 'obs-2'],
    })]);
    applyClaimMerges('Mara', [group()], initial.consolidated);
    const before = structuredClone(getEvidenceFile('Mara'));
    expect(updateConsolidated('Mara', 'con-004', { claim: '  ' })).toBe(false);
    expect(getEvidenceFile('Mara')).toEqual(before);
    expect(removeRepeatedClaims('Mara').removed).toBe(0);
    expect(unmergeConsolidated('Mara', 'con-004')).toBe(true);
    seed('Mara', [claim(1), claim(2, { claim: claim(1).claim, sources: ['obs-1'], editedAt: 1 })]);
    expect(removeRepeatedClaims('Mara').removed).toBe(0);
});

test('missing sources cannot enter review or block valid sibling groups', async () => {
    const initial = seed('Mara', [claim(1, { sources: undefined }), claim(2), claim(3), claim(4)]);
    const api = vi.fn(() => '{"merges":[]}');
    core.setFakeApi(api);
    await proposeClaimMerges('Mara');
    expect(api.mock.calls[0][0].userContent).not.toContain('[con-001]');
    expect(applyClaimMerges('Mara', [group(), group(['con-003', 'con-004'])], initial.consolidated))
        .toMatchObject({ ok: true, mergedCount: 2, createdCount: 1 });
});

test('merge and unmerge work without metadata, and retained citations do not duplicate prompt evidence', () => {
    const initial = seed();
    delete core.getChatMeta().knowledge_growth_evidence.Mara.meta;
    core.getChatMeta().knowledge_growth_evidence = structuredClone(core.getChatMeta().knowledge_growth_evidence);
    expect(applyClaimMerges('Mara', [group()], initial.consolidated).ok).toBe(true);
    const file = getEvidenceFile('Mara');
    expect(growthDossierEvidence(file, { includeHistory: true }).some(c => c.id === 'con-001')).toBe(true);
    expect(growthDossierPromptEvidence(file).some(c => c.id === 'con-001')).toBe(false);
    delete core.getChatMeta().knowledge_growth_evidence.Mara.meta;
    core.getChatMeta().knowledge_growth_evidence = structuredClone(core.getChatMeta().knowledge_growth_evidence);
    expect(unmergeConsolidated('Mara', 'con-004')).toBe(true);
    expect([...getEvidenceFile('Mara').consolidated].sort((a, b) => a.id.localeCompare(b.id))).toEqual(initial.consolidated);
});

test('duplicate ids across undo branches and ancestors are invalid', () => {
    const left = claim(4, { mergedFrom: [claim(1), claim(2)] });
    const right = claim(5, { mergedFrom: [claim(1), claim(3)] });
    expect(checkConsolidated(claim(6, { mergedFrom: [left, right] }))?.code).toBe('consolidated-invalid-history');
    expect(checkConsolidated(claim(1, { mergedFrom: [claim(1), claim(2)] }))?.code).toBe('consolidated-invalid-history');
});

test('an over-depth approved group cannot prevent a valid sibling from committing', () => {
    let deep = claim(100);
    for (let i = 0; i < 50; i++) deep = claim(200 + i, { mergedFrom: [deep, claim(300 + i)] });
    expect(checkConsolidated(deep)).toBeNull();
    const initial = seed('Mara', [deep, claim(2), claim(3), claim(4)]);
    const result = applyClaimMerges('Mara', [group([deep.id, 'con-002']), group(['con-003', 'con-004'])], initial.consolidated);
    expect(result).toMatchObject({ ok: true, mergedCount: 2, createdCount: 1 });
    expect(getEvidenceFile('Mara').consolidated).toEqual(expect.arrayContaining([deep, claim(2)]));
});

test('capture timestamps and missing receipts are unknown, not distinct source messages', () => {
    expect(mergeSourceMessageSummary({ raw: [
        { id: 'a', ts: 1, tsSource: 'capture' }, { id: 'b', ts: 2 },
        { id: 'c', msgKey: 'same' }, { id: 'd', msgKey: 'same' },
        { id: 'e', ts: 3, tsSource: 'message' },
    ] }, [{ sources: ['a', 'b', 'c', 'd', 'e', 'missing'] }]))
        .toEqual({ sourceMessages: 3, unknownSources: 2 });
});

test.each([['single NPC', clearEvidence], ['all NPCs', clearAllEvidence]])('claim IDs survive evidence reset: %s', (_label, reset) => {
    const initial = seed('Mara', [claim(1), claim(2)]);
    applyClaimMerges('Mara', [group()], initial.consolidated);
    expect(reset('Mara')).toBeTruthy();
    core.getChatMeta().knowledge_growth_evidence = structuredClone(core.getChatMeta().knowledge_growth_evidence);
    expect(nextObsId(getEvidenceFile('Mara'), 'consolidated')).toBe('con-004');
    // Legacy files may have no persisted watermark, including nested IDs.
    seed('Mara', [claim(5, { mergedFrom: [claim(20), claim(21)] })]);
    delete getEvidenceFile('Mara').meta.consolidatedHighWater;
    reset('Mara');
    expect(nextObsId(getEvidenceFile('Mara'), 'consolidated')).toBe('con-022');
});

test.each([false, true])('file validation reserves IDs across claim trees (reverse=%s)', reverse => {
    const merged = claim(3, { mergedFrom: [claim(1), claim(2)] });
    const claims = reverse ? [claim(1), merged] : [merged, claim(1)];
    const result = knowledgeEvidenceSchema.validate({ Mara: { consolidated: [...claims, claim(4)] }, Other: { consolidated: [claim(1)] } });
    expect(result.data.Mara.consolidated).toEqual([claims[0], claim(4)]);
    expect(result.data.Other.consolidated).toEqual([claim(1)]);
    expect(result.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'consolidated-invalid-history' })]));
});

test('four claims fitting three per request are sent as two pairs', async () => {
    seed('Mara', [claim(1), claim(2), claim(3), claim(4)]);
    saveSettings({ contextLimit: 1000, maxTokens: 100 });
    vi.spyOn(core, 'estimateTokens').mockImplementation(text => text.includes('<claims>') ? (text.match(/\[con-/g) || []).length * 250 : 1);
    const requests = [];
    core.setFakeApi(request => { requests.push(request); return '{"merges":[]}'; });
    const review = await proposeClaimMerges('Mara');
    expect(review).toMatchObject({ batches: 2, split: true });
    expect(requests.map(request => request.userContent.match(/\[con-\d+\]/g)))
        .toEqual([['[con-001]', '[con-002]'], ['[con-003]', '[con-004]']]);
});

test('merge review uses timeline validity for legacy timestamp receipts', () => {
    const raw = [{ id: 'a', ts: 100, verified: true }, { id: 'b', ts: 200 },
        { id: 'c', ts: 300, capturedAt: 310 }, { id: 'd', ts: 400, verified: false },
        { id: 'e', ts: 500, tsSource: 'cited' }, { id: 'f', ts: 0 }];
    expect(mergeSourceMessageSummary({ raw }, [{ sources: raw.map(o => o.id) }]))
        .toEqual({ sourceMessages: 2, unknownSources: 4 });
});

test('future evidence is skipped before walking malformed history; other sections still restore', () => {
    const envelope = buildBackupEnvelope({ metadata: { knowledgeEvidence: { Mara: { consolidated: [claim(1)] } },
        chronicle: { snapshots: [] } } });
    const destination = { knowledgeEvidence: { Mara: { consolidated: [claim(2, { mergedFrom: {} })] } } };
    const before = structuredClone(destination);
    const result = planRestore(envelope, destination, { currentVersions: { knowledgeEvidence: 999 } });
    expect(result.ok).toBe(true);
    expect(result.plan.sections.knowledgeEvidence).toBeUndefined();
    expect(result.plan.sections.chronicle).toBeDefined();
    expect(destination).toEqual(before);
});

test('backup merge retains the larger retired-id watermark from either file', () => {
    for (const [currentWater, incomingWater] of [[20, 40], [40, 20]]) {
        const file = highWater => ({ consolidated: [claim(1)], meta: { consolidatedHighWater: highWater } });
        const envelope = buildBackupEnvelope({ metadata: { knowledgeEvidence: { Mara: file(incomingWater) } } });
        const result = planRestore(envelope, { knowledgeEvidence: { Mara: file(currentWater) } });
        expect(result.ok).toBe(true);
        expect(result.plan.sections.knowledgeEvidence.Mara.meta.consolidatedHighWater).toBe(40);
    }
});