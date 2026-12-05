import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import * as core from './stubs/core.js';
import { _resetEpoch, bumpEpoch } from '../core/scope.js';
import { saveSettings } from '../knowledge/settings.js';
import { state } from '../knowledge/state.js';
import { _clearCacheForTests, _setCacheForTests } from '../knowledge/store.js';
import { appendRawObservations, getEvidenceFile, getCaptureCursor, getBackfillWatermark, setCaptureWatermark } from '../knowledge/evidence.js';
import { runConsolidation, runCaptureOnly, runContinuousCapture, runIlsBackfillCapture, runCatchUpCapture } from '../knowledge/growth.js';
import { fitGrowthWindow, dropGrowthOptionalContext } from '../knowledge/growth_batch_budget.js';
import { getLastApiCall } from '../core/diagnostics.js';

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

test.each([
    ['system', 1], ['stripped', 1], ['system', 80], ['stripped', 80],
])('backfill includes narrative after a %s prefix at the %s-message boundary', async (kind, cap) => {
    const prefix = Array.from({ length: cap }, () => ({
        name: 'Mara', send_date: 1000,
        ...(kind === 'system' ? { is_system: true, mes: 'System notice' } : { mes: '<details><summary>tracker</summary>Hidden text</details>' }),
    }));
    core.setFakeChat([...prefix,
        { name: 'Mara', mes: 'Narrative at the shared timestamp', send_date: 1000 },
        { name: 'Mara', mes: 'Later narrative', send_date: 1001 },
    ]);
    const opts = cap === 80 ? {} : { maxMessages: cap };

    await runIlsBackfillCapture('Mara', opts);
    expect(requests).toHaveLength(1);
    expect(requests[0].userContent).toContain('Narrative at the shared timestamp');
    expect(requests[0].userContent).not.toContain('Later narrative');
    expect(getBackfillWatermark('Mara')).toBe(1000000);

    await runIlsBackfillCapture('Mara', opts);
    expect(requests).toHaveLength(2);
    expect(requests[1].userContent).toContain('Later narrative');
    expect(getBackfillWatermark('Mara')).toBe(1001000);
});

test('backfill refuses an oversized timestamp group after an empty-text prefix without advancing', async () => {
    core.setFakeChat([
        { is_system: true, mes: 'System notice', send_date: 1000 },
        ...Array.from({ length: 3 }, (_, i) => ({ name: 'Mara', mes: `Message ${i}`, send_date: 1000 })),
        { name: 'Mara', mes: 'Later narrative', send_date: 1001 },
    ]);
    await expect(runIlsBackfillCapture('Mara', { maxMessages: 1 }))
        .rejects.toMatchObject({ _isInputBudgetError: true });
    expect(requests).toHaveLength(0);
    expect(getBackfillWatermark('Mara')).toBeNull();
});

test('backfill advances a wholly empty timestamp group without an API call', async () => {
    core.setFakeChat([
        { is_system: true, mes: 'System notice', send_date: 1000 },
        { name: 'Mara', mes: '<details><summary>tracker</summary>Hidden text</details>', send_date: 1000 },
        { name: 'Mara', mes: 'Later narrative', send_date: 1001 },
    ]);
    await expect(runIlsBackfillCapture('Mara', { maxMessages: 1 })).resolves.toMatchObject({ added: 0, maxTs: 1000000 });
    expect(requests).toHaveLength(0);
    expect(getBackfillWatermark('Mara')).toBe(1000000);

    await runIlsBackfillCapture('Mara', { maxMessages: 1 });
    expect(requests).toHaveLength(1);
    expect(requests[0].userContent).toContain('Later narrative');
    expect(getBackfillWatermark('Mara')).toBe(1001000);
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

test('manual consolidation keeps a valid prefix before an oversized observation', async () => {
    seed();
    getEvidenceFile('Mara', false).raw.splice(3);
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text => text.includes('Claim 2') ? 1000
        : text.includes('<target_npc>') ? 1 + [...text.matchAll(/^\[\d+\]/gm)].length * 100 : 0);
    core.setFakeApi(request => {
        requests.push(request);
        return JSON.stringify({ consolidated: [{ category: 'trait', claim: 'Distilled', sources: [1, 2] }] });
    });
    await expect(runConsolidation('Mara')).rejects.toMatchObject({
        _isInputBudgetError: true, batchesApplied: 1, totalBatches: 2,
    });
    expect(requests).toHaveLength(1);
    expect(getEvidenceFile('Mara', false).archivedRaw).toHaveLength(2);
    expect(state.consolidationInFlight.size).toBe(0);
});

test('delta fitting follows timestamp order rather than array order', async () => {
    core.setFakeChat([...[1002, 1000, 1001, 1003].map((send_date, i) => ({ name: 'Mara', mes: `Message ${i}`, send_date })),
        { is_system: true, mes: 'in flight' }, { is_system: true, mes: 'in flight' }]);
    saveSettings({ maxTokens: 750 }); // Only one message fits.
    setCaptureWatermark('Mara', 999000, -1);
    for (let i = 0; i < 4; i++) await runContinuousCapture('Mara', { minMessages: 1 });
    expect(requests.map(messageIds)).toEqual([[1], [2], [0], [3]]);
});

test('delta cursor retains the fitted boundary reference across deletion during counting', async () => {
    const chat = [...['A', 'B', 'C', 'D'].map(mes => ({ name: 'Mara', mes, send_date: 1000 })),
        { is_system: true, mes: 'in flight' }, { is_system: true, mes: 'in flight' }];
    core.setFakeChat(chat);
    setCaptureWatermark('Mara', 999000, -1);
    let deleted = false;
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text => {
        if (!deleted) { chat.shift(); deleted = true; }
        return text.includes('<target_npc>') ? 1 + [...text.matchAll(/^\[\d+\]/gm)].length * 100 : 0;
    });
    await runContinuousCapture('Mara', { minMessages: 1 });
    expect(requests[0].userContent).toContain('[1] Mara: B');
    await runContinuousCapture('Mara', { minMessages: 1 });
    expect(requests[1].userContent).toContain('Mara: C');
    expect(requests[1].userContent).toContain('Mara: D');
});

test('backfill never dispatches an empty fitted prefix before narrative', async () => {
    core.setFakeChat([
        { is_system: true, mes: 'Notice', send_date: 1000 },
        { name: 'Mara', mes: 'Narrative', send_date: 1001 },
    ]);
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text => text.includes('Mara: Narrative') ? 1000 : 0);
    await expect(runIlsBackfillCapture('Mara')).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(requests).toHaveLength(0);
    expect(getBackfillWatermark('Mara')).toBeNull();
});

test('bootstrap minimum window includes narrative beyond trailing system messages', async () => {
    core.setFakeChat([
        { name: 'Mara', mes: 'Narrative', send_date: 1000 },
        { is_system: true, mes: 'Notice', send_date: 1001 },
        { is_system: true, mes: 'in flight' }, { is_system: true, mes: 'in flight' },
    ]);
    core.setFakeApi(request => {
        requests.push(request);
        return JSON.stringify({ observations: [{ category: 'trait', claim: 'Acts', quote: 'Narrative', msgIdx: 0 }] });
    });
    await runCaptureOnly('Mara');
    expect(requests[0].userContent).toContain('Mara: Narrative');
});

test('minimum-fit context removal measures the first narrative candidate', async () => {
    const context = { chronicle: 'Chronicle', worldState: '' };
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text =>
        text.includes('Chronicle') && text.includes('Narrative') ? 1000 : 1);
    const buildContent = n => context.chronicle + (n >= 2 ? 'Narrative' : '');
    await expect(fitGrowthWindow('', 2, buildContent, {
        minimumCount: 2, dropContext: () => dropGrowthOptionalContext(context),
    })).resolves.toBe(2);
    expect(context.chronicle).toBe('');
});

test('Catch Up never retries the same indivisible timestamp group', async () => {
    core.setFakeChat([...Array.from({ length: 30 }, (_, i) => ({ name: 'Mara', mes: `Message ${i}`, send_date: 1000 })),
        { is_system: true, mes: 'in flight' }, { is_system: true, mes: 'in flight' }]);
    vi.spyOn(core, 'estimateTokens').mockResolvedValue(0);
    core.setFakeApi(request => {
        requests.push(request);
        if (request.userContent.includes('<messages>')) throw Object.assign(new Error('Truncated'), { _isLengthError: true });
        return JSON.stringify({ observations: [] });
    });
    await runCatchUpCapture('Mara');
    expect(requests.filter(request => request.userContent.includes('<messages>'))).toHaveLength(1);
});

test('Catch Up does not repeat a fitted two-message prompt after truncation', async () => {
    core.setFakeApi(request => {
        requests.push(request);
        throw Object.assign(new Error('Output truncated'), { _isLengthError: true });
    });
    const result = await runCatchUpCapture('Mara');
    expect(result.stoppedOnError).toBe(true);
    // One attempt per phase, not four identical attempts per phase.
    expect(requests).toHaveLength(2);
});

test('Growth fitting refusals appear in Knowledge Last Request diagnostics', async () => {
    seed();
    vi.spyOn(core, 'estimateTokens').mockResolvedValue(1000);
    await expect(runConsolidation('Mara')).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(getLastApiCall('knowledge')).toMatchObject({ mode: 'local', ok: false,
        errorClass: '_isInputBudgetError', requestDiagnostics: { contextLimit: 1000, needed: 2700 } });
    expect(requests).toHaveLength(0);
});