import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as core from './stubs/core.js';
import { saveSettings } from '../knowledge/settings.js';
import { buildProfileEvidenceView, formatProfileEvidence } from '../knowledge/growth_timeline.js';
import { fitGrowthEvidenceRequest, growthFitNotice } from '../knowledge/growth_view_budget.js';
import { growthDossierPromptEvidence } from '../knowledge/growth_dossier.js';
import { bumpEpoch } from '../core/scope.js';
import { generateProfile, generatePsychoanalyzeProfile } from '../knowledge/growth.js';
import { getEvidenceFile } from '../knowledge/evidence.js';

const measure = text => Math.ceil(text.length / 4.5);
function fixture() {
    const raw = Array.from({ length: 60 }, (_, i) => ({ id: `obs-${String(i).padStart(3, '0')}`,
        category: 'trait', claim: `Behavior ${i} ${'claim '.repeat(12)}`, quote: 'receipt '.repeat(50),
        ts: 1000 + i * 100, tsSource: 'message', verified: true, canon: i === 0 }));
    return { raw, consolidated: [], archivedRaw: [] };
}

beforeEach(() => { core.resetCoreStubs(); saveSettings({ contextLimit: 0, maxTokens: 100 }); });
afterEach(() => vi.restoreAllMocks());

describe('budgeted Growth evidence view', () => {
    test('unbounded behavior is identical and the store is never mutated', () => {
        const file = fixture();
        const snapshot = structuredClone(file);
        expect(buildProfileEvidenceView(file, { maxTokens: Infinity })).toEqual(buildProfileEvidenceView(file));
        buildProfileEvidenceView(file, { maxTokens: 1800 });
        expect(file).toEqual(snapshot);
    });

    test('degrades receipts before items, keeps canon in full, and states omissions', () => {
        const file = fixture();
        const view = buildProfileEvidenceView(file, { maxTokens: 4000, measure });
        expect(view.items).toHaveLength(60);
        expect(view.fit.lean).toBeGreaterThan(0);
        const small = buildProfileEvidenceView(file, { maxTokens: 1500, measure });
        expect(measure(formatProfileEvidence(small))).toBeLessThanOrEqual(1500);
        expect(small.items.length).toBeLessThan(60);
        expect(small.items.find(o => o.canon)).toMatchObject({ quote: file.raw[0].quote });
        expect(small.items.find(o => o.canon).lean).toBeUndefined();
        expect(formatProfileEvidence(small).split('\n')[0]).toContain('Showing');
        expect(formatProfileEvidence(small)).toContain('not evidence that it stopped');
        expect(buildProfileEvidenceView(file, { maxTokens: 1500, measure })).toEqual(small);
    });

    test('early/middle reservations preserve whole items while late evidence wins the general pool', () => {
        const view = buildProfileEvidenceView(fixture(), { maxTokens: 1800, measure });
        expect(view.items.some(o => !o.canon && o.phase === 'early')).toBe(true);
        expect(view.items.some(o => o.phase === 'middle')).toBe(true);
        expect(view.items.some(o => o.id === 'obs-059')).toBe(true);
    });

    test('unknown chronology uses id priority without inventing phase membership', () => {
        const file = fixture();
        file.raw.forEach(o => { o.tsSource = 'capture'; o.canon = false; });
        const view = buildProfileEvidenceView(file, { maxTokens: 900, measure });
        expect(view.items.every(o => o.phase === null)).toBe(true);
        expect(view.items[0].id).toBe('obs-000');
        expect(view.fit.omitted.unknown).toBeGreaterThan(0);
        expect(view.fit.omitted.early).toBe(0);
    });

    test('sample sets go before receipts and claims', () => {
        const file = fixture();
        file.archivedRaw = file.raw;
        file.raw = [];
        file.consolidated = [{ id: 'con-1', category: 'trait', claim: 'Persistent habit', sources: file.archivedRaw.map(o => o.id) }];
        const full = buildProfileEvidenceView(file);
        const reduced = buildProfileEvidenceView(file, { maxTokens: measure(formatProfileEvidence(full)) - 1, measure });
        expect(reduced.fit.samplesReduced).toBe(1);
        expect(reduced.fit.lean).toBe(0);
        expect(reduced.items).toHaveLength(1);
    });

    test('custom JSON projection is fitted without quote payloads', () => {
        const file = fixture();
        expect(JSON.stringify(growthDossierPromptEvidence(file))).not.toContain('receipt');
        const format = view => JSON.stringify(view.items.map(o => ({ id: o.id, claim: o.claim })));
        const view = buildProfileEvidenceView(file, { maxTokens: 700, measure, format });
        expect(measure(format(view))).toBeLessThanOrEqual(700);
        expect(view.items.some(o => o.canon)).toBe(true);
    });
});

describe('complete Growth request fitting', () => {
    const content = view => `Fixed context\n${view ? formatProfileEvidence(view) : ''}`;
    test('large stores use bounded host tokenization rather than per-item calls', async () => {
        saveSettings({ contextLimit: 2200, maxTokens: 100 });
        const file = fixture();
        file.raw = Array.from({ length: 500 }, (_, i) => ({ ...file.raw[i % 60], id: `obs-${i}` }));
        const counter = vi.spyOn(core, 'estimateTokens').mockImplementation(async text => measure(text));
        await fitGrowthEvidenceRequest(file, 'system', content);
        expect(counter.mock.calls.length).toBeLessThanOrEqual(20);
    });

    test('required evidence refuses instead of returning a zero-item view', async () => {
        saveSettings({ contextLimit: 300, maxTokens: 100 });
        const file = { raw: [{ id: 'obs-1', category: 'trait', claim: 'Unabridgeable '.repeat(500) }] };
        await expect(fitGrowthEvidenceRequest(file, 'system', content, { requireEvidence: true }))
            .rejects.toMatchObject({ _isInputBudgetError: true });
    });

    test.each(['generate', 'psychoanalyze'])('%s never dispatches after its last evidence item is too large', async kind => {
        saveSettings({ apiUrl: 'https://example.test', modelName: 'test', contextLimit: 1000, maxTokens: 100 });
        const file = { raw: [{ id: 'obs-1', category: 'trait', claim: 'Unabridgeable '.repeat(1000) }], consolidated: [], archivedRaw: [] };
        Object.assign(getEvidenceFile('Mara'), file);
        const api = vi.fn();
        core.setFakeApi(api);
        await expect(kind === 'generate' ? generateProfile('Mara', file.raw, '')
            : generatePsychoanalyzeProfile('Mara', file.raw, ''))
            .rejects.toMatchObject({ _isInputBudgetError: true });
        expect(api).not.toHaveBeenCalled();
    });

    test('optional context yields to the last required evidence item', async () => {
        saveSettings({ contextLimit: 1000, maxTokens: 100 });
        const file = { raw: [{ id: 'obs-1', category: 'trait', claim: 'Observed behavior '.repeat(30) }] };
        let optional = 'x'.repeat(3200);
        const result = await fitGrowthEvidenceRequest(file, 'system', view => optional + content(view), {
            requireEvidence: true,
            dropContext: () => { if (!optional) return null; optional = ''; return 'chronicle'; },
        });
        expect(result.view.items).toHaveLength(1);
        expect(result.view.fit.contextDropped).toEqual(['chronicle']);
    });
    test('disabled limit leaves the original view alone', async () => {
        const result = await fitGrowthEvidenceRequest(fixture(), 'system', content);
        expect(result.view.fit).toBeUndefined();
        expect(result.content).toBe(content(buildProfileEvidenceView(fixture())));
        expect(growthFitNotice(result.view.fit)).toBe('');
    });

    test('fits complete requests with asynchronous, non-additive token counting', async () => {
        saveSettings({ contextLimit: 2200, maxTokens: 100 });
        const counter = vi.spyOn(core, 'estimateTokens').mockImplementation(async text => measure(text) + (text ? 17 : 0));
        const result = await fitGrowthEvidenceRequest(fixture(), 'system', content);
        expect(await counter('system') + await counter(result.content)).toBeLessThanOrEqual(1880);
        expect(result.view.fit.reduced).toBe(true);
        expect(growthFitNotice(result.view.fit)).toContain('Fitted to the Knowledge model');
    });

    test('refuses impossible canon without trimming it', async () => {
        saveSettings({ contextLimit: 300, maxTokens: 100 });
        await expect(fitGrowthEvidenceRequest(fixture(), 'system', content)).rejects.toMatchObject({ _isInputBudgetError: true });
    });

    test('drops optional fixed context in order only when necessary', async () => {
        saveSettings({ contextLimit: 2200, maxTokens: 100 });
        const parts = ['chronicle', 'world state'];
        const result = await fitGrowthEvidenceRequest(fixture(), 'system', view =>
            parts.map(() => 'x'.repeat(10000)).join('') + content(view), { dropContext: () => parts.shift() });
        expect(result.view.fit.contextDropped).toEqual(['chronicle', 'world state']);
    });

    test('chat switch during preparation cancels the request', async () => {
        saveSettings({ contextLimit: 2200, maxTokens: 100 });
        vi.spyOn(core, 'estimateTokens').mockImplementationOnce(async () => { bumpEpoch(); return 1; });
        await expect(fitGrowthEvidenceRequest(fixture(), 'system', content)).rejects.toMatchObject({ name: 'AbortError' });
    });

    test.each([
        { partsToDrop: ['chronicle'] },
        { partsToDrop: ['chronicle', 'world state'] },
    ])('drops optional context before refusing mandatory canon: $partsToDrop', async ({ partsToDrop }) => {
        saveSettings({ contextLimit: 1000, maxTokens: 100 });
        const file = fixture();
        file.raw = file.raw.slice(0, 1);
        const snapshot = structuredClone(file);
        const parts = [...partsToDrop];
        const buildContent = view => 'Historical baseline.\n'
            + parts.map(part => `${part}: ${'x'.repeat(3000)}\n`).join('')
            + (view ? formatProfileEvidence(view) : '');
        // Fixed text fits after at most the first drop, but canon still needs room.
        if (parts.length === 1) expect(measure('system') + measure(buildContent(null))).toBeLessThanOrEqual(800);
        const dropContext = vi.fn(() => parts.shift());
        const result = await fitGrowthEvidenceRequest(file, 'system', buildContent, { dropContext });
        expect(result.view.fit.contextDropped).toEqual(partsToDrop);
        expect(dropContext).toHaveBeenCalledTimes(partsToDrop.length);
        expect(result.content).toContain('Historical baseline.');
        expect(result.content).toContain(file.raw[0].claim);
        expect(result.content).toContain(file.raw[0].quote);
        expect(result.view.items[0].lean).toBeUndefined();
        expect(measure('system') + measure(result.content)).toBeLessThanOrEqual(800);
        expect(file).toEqual(snapshot);
    });

    test('keeps optional context when it fits alongside canon', async () => {
        saveSettings({ contextLimit: 1000, maxTokens: 100 });
        const file = fixture();
        file.raw = file.raw.slice(0, 1);
        const dropContext = vi.fn();
        const result = await fitGrowthEvidenceRequest(file, 'system', view =>
            `Chronicle retained.\n${view ? formatProfileEvidence(view) : ''}`, { dropContext });
        expect(dropContext).not.toHaveBeenCalled();
        expect(result.view.fit.contextDropped).toEqual([]);
        expect(result.content).toContain('Chronicle retained.');
    });

    test('refuses impossible canon only after optional context is exhausted', async () => {
        saveSettings({ contextLimit: 300, maxTokens: 100 });
        let optional = 'Chronicle.';
        const dropContext = vi.fn(() => {
            if (!optional) return null;
            optional = '';
            return 'chronicle';
        });
        const file = fixture();
        file.raw[0].quote = 'canon '.repeat(500);
        const snapshot = structuredClone(file);
        await expect(fitGrowthEvidenceRequest(file, 'system', view => optional + content(view), { dropContext }))
            .rejects.toMatchObject({ _isInputBudgetError: true });
        expect(optional).toBe('');
        expect(dropContext).toHaveBeenCalled();
        expect(file).toEqual(snapshot);
    });

    test.each(['generate', 'psychoanalyze'])('%s sends a fitted request and reports the reduction', async kind => {
        saveSettings({ apiUrl: 'https://example.test', modelName: 'test-model', contextLimit: 7000, maxTokens: 100 });
        const file = fixture();
        file.raw.forEach(o => { o.quote = o.quote.repeat(10); });
        Object.assign(getEvidenceFile('Mara'), file);
        const api = vi.fn(() => 'Complete prose.');
        core.setFakeApi(api);
        const onFit = vi.fn();
        const output = kind === 'generate'
            ? await generateProfile('Mara', file.raw, 'Never cut this canon.', onFit)
            : await generatePsychoanalyzeProfile('Mara', file.raw, 'Historical baseline.',
                `<world_state>${'w'.repeat(35000)}</world_state>\n<chronicle>${'c'.repeat(35000)}</chronicle>`, onFit);
        expect(output).toBe('Complete prose.');
        expect(api).toHaveBeenCalledTimes(1);
        expect(api.mock.calls[0][0].requestDiagnostics.needed).toBeLessThanOrEqual(7000);
        expect(api.mock.calls[0][0].userContent).toContain('Showing');
        expect(onFit).toHaveBeenCalledWith(expect.objectContaining({ reduced: true }));
        if (kind === 'generate') expect(api.mock.calls[0][0].userContent).toContain('Never cut this canon.');
        else expect(onFit.mock.calls[0][0].contextDropped).toEqual(['chronicle', 'world state']);
    });
});