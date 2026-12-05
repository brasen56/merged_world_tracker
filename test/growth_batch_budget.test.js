import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import * as core from './stubs/core.js';
import { _resetEpoch, bumpEpoch } from '../core/scope.js';
import { saveSettings } from '../knowledge/settings.js';
import { state } from '../knowledge/state.js';
import { _clearCacheForTests, _setCacheForTests } from '../knowledge/store.js';
import { appendRawObservations, getEvidenceFile, getCaptureCursor, getBackfillWatermark, setCaptureWatermark } from '../knowledge/evidence.js';
import { runConsolidation, runCaptureOnly, runContinuousCapture, runIlsBackfillCapture } from '../knowledge/growth.js';
import { fitGrowthWindow, dropGrowthOptionalContext } from '../knowledge/growth_batch_budget.js';

let requests;
beforeEach(() => {
    core.resetCoreStubs();
    _resetEpoch();
    _clearCacheForTests();
    saveSettings({ scope: 'global', apiUrl: 'https://example.test', modelName: 'test', contextLimit: 1000, maxTokens: 600 });
    _setCacheForTests('Knowledge Tracker', { registry: { Mara: { uid: 7, type: 'major', entityId: 'mara', aliases: [] } } });
    _setCacheForTests('State Tracker', { stateRegistry: {} });
    state.consolidationInFlight.clear();
    core.setFakeChat([...Array.from({ length: 6 }, (_, i) => ({ name: 'Mara', mes: `Message ${i}`, send_date: 1000 + i })),
        { is_system: true, mes: 'in flight' }, { is_system: true, mes: 'in flight' }]);
    // Complete-prompt, asynchronous tokenizer: at most two numbered items fit.
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text =>
        text.includes('<target_npc>') ? 1 + [...text.matchAll(/^\[(?:restored\]\[)?\d+\]/gm)].length * 100 : 0);
    requests = [];
    core.setFakeApi(request => {
        requests.push(request);
        return JSON.stringify({ observations: [], consolidated: [] });
    });
});
afterEach(() => { vi.restoreAllMocks(); _clearCacheForTests(); state.wiScript = null; });

function seed() {
    appendRawObservations('Mara', Array.from({ length: 6 }, (_, i) => ({ category: 'trait', claim: `Claim ${i}`, quote: `Message ${i}`, msgIdx: i })));
}
const messageIds = request => [...request.userContent.matchAll(/^\[(\d+)\] Mara:/gm)].map(m => Number(m[1]));

test('manual batches use lowest IDs once, including uncited stayers, with progress and guard', async () => {
    seed();
    getEvidenceFile('Mara', false).raw.reverse();
    const progress = vi.fn();
    core.setFakeApi(request => {
        expect(state.consolidationInFlight.has('Mara')).toBe(true);
        requests.push(request);
        return JSON.stringify({ consolidated: [] });
    });
    const result = await runConsolidation('Mara', { onProgress: progress });
    expect(result).toMatchObject({ batchesApplied: 3, totalBatches: 3, consolidatedCount: 0 });
    expect(requests.map(r => [...r.userContent.matchAll(/Claim (\d+)/g)].map(m => Number(m[1])))).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(progress).toHaveBeenLastCalledWith({ applied: 3, total: 3 });
    expect(state.consolidationInFlight.size).toBe(0);
});

test('manual failure stops with applied evidence kept and progress attached', async () => {
    seed();
    core.setFakeApi(request => {
        requests.push(request);
        if (requests.length === 2) throw new Error('backend failed');
        return JSON.stringify({ consolidated: [{ category: 'trait', claim: 'Distilled', sources: [1, 2] }] });
    });
    await expect(runConsolidation('Mara')).rejects.toMatchObject({ batchesApplied: 1, totalBatches: 3 });
    expect(requests).toHaveLength(2);
    expect(getEvidenceFile('Mara', false).archivedRaw).toHaveLength(2);
    expect(state.consolidationInFlight.size).toBe(0);
});

test('automatic operation sends only one fitted batch, leaving the rest unseen', async () => {
    seed();
    await runConsolidation('Mara', { limit: 150, unseenOnly: true, trigger: 'auto' });
    expect(requests).toHaveLength(1);
    expect(getEvidenceFile('Mara', false).meta.autoConsolidation.watermark).toBe(2);
});

test('disabled budget preserves the single whole-pool manual call', async () => {
    saveSettings({ contextLimit: 0 });
    seed();
    await runConsolidation('Mara');
    expect(requests).toHaveLength(1);
    expect(requests[0].userContent).toContain('Claim 5');
});

test('bootstrap keeps newest messages and seeds only its fitted cursor', async () => {
    core.setFakeApi(request => {
        requests.push(request);
        return JSON.stringify({ observations: [{ category: 'trait', claim: 'Watches', quote: 'Message 5', msgIdx: 5 }] });
    });
    await runCaptureOnly('Mara');
    expect(messageIds(requests[0])).toEqual([4, 5]);
    expect(getCaptureCursor('Mara')).toMatchObject({ ts: 1005000, index: 5 });
});

test('delta keeps oldest pending messages; the next call reads the unsent tail', async () => {
    setCaptureWatermark('Mara', 999000, -1);
    await runContinuousCapture('Mara', { minMessages: 1 });
    expect(messageIds(requests[0])).toEqual([0, 1]);
    expect(getCaptureCursor('Mara')).toMatchObject({ ts: 1001000, index: 1 });
    await runContinuousCapture('Mara', { minMessages: 1 });
    expect(messageIds(requests[1])).toEqual([2, 3]);
});

test('backfill cursor covers only the fitted oldest pending messages', async () => {
    await runIlsBackfillCapture('Mara');
    expect(messageIds(requests[0])).toEqual([0, 1]);
    expect(getBackfillWatermark('Mara')).toBe(1001000);
    await runIlsBackfillCapture('Mara');
    expect(messageIds(requests[1])).toEqual([2, 3]);
});

test('backfill never splits a timestamp group to fit', async () => {
    core.setFakeChat(Array.from({ length: 3 }, (_, i) => ({ name: 'Mara', mes: `Message ${i}`, send_date: 1000 })));
    await expect(runIlsBackfillCapture('Mara')).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(requests).toHaveLength(0);
    expect(getBackfillWatermark('Mara')).toBeNull();
});

test('minimum payload refusal never sends or advances a cursor', async () => {
    saveSettings({ contextLimit: 100, maxTokens: 90 });
    setCaptureWatermark('Mara', 999000, -1);
    const before = getCaptureCursor('Mara');
    await expect(runContinuousCapture('Mara', { minMessages: 1 })).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(requests).toHaveLength(0);
    expect(getCaptureCursor('Mara')).toEqual(before);
});

test('optional context drops chronicle then world state before refusing mandatory input', async () => {
    const context = { chronicle: 'chronicle', worldState: 'world' };
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text => text.length * 100);
    const dropped = [];
    await expect(fitGrowthWindow('', 2, () => context.chronicle + context.worldState + 'mandatory', {
        dropContext: () => { const key = dropGrowthOptionalContext(context); dropped.push(key); return key; },
    })).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(dropped).toEqual(['chronicle', 'worldState', null]);
});

test('scope changes during fitting cancel before dispatch', async () => {
    vi.spyOn(core, 'estimateTokens').mockImplementation(async () => { bumpEpoch(); return 0; });
    await expect(fitGrowthWindow('', 2, () => '')).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toHaveLength(0);
});