import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as core from './stubs/core.js';
import { getSettings, saveSettings } from '../knowledge/settings.js';
import { ktFetchFromApi, runNpcUpdate, runNpcEnrich, runDossierFieldRefresh } from '../knowledge/lorebook.js';
import { getApiCalls, getLastApiCall } from '../core/diagnostics.js';
import { state } from '../knowledge/state.js';
import { fetchFromApi, fetchViaConnectionProfile } from '../core/api.js';
import { knowledgeInputAllowance, measureKnowledgeInput, addKnowledgeOverflowHint } from '../knowledge/input_budget.js';
import { bumpEpoch, _resetEpoch } from '../core/scope.js';
import { estimateTokens as hostEstimateTokens } from '../core/context.js';

beforeEach(() => {
    core.resetCoreStubs();
    _resetEpoch();
    vi.restoreAllMocks();
    vi.stubGlobal('SillyTavern', { getContext: () => ({ extensionSettings: {} }) });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Knowledge input guard', () => {
    test('defaults to disabled, records an estimate, and preserves request options', async () => {
        expect(getSettings().contextLimit).toBe(0);
        const fetchFn = vi.fn(() => 'ok');
        core.setFakeApi(fetchFn);
        const signal = new AbortController().signal;
        expect(await ktFetchFromApi('system', 'user', { retries: 0, trigger: 'auto', signal })).toBe('ok');
        expect(fetchFn).toHaveBeenCalledWith(expect.objectContaining({
            retries: 0, trigger: 'auto', signal,
            requestDiagnostics: expect.objectContaining({ guardRan: false, contextLimit: 0,
                inputEstimate: core.estimateTokens('system') + core.estimateTokens('user') }),
        }));
    });

    test('refuses before resolving or calling any transport, with numbers and a local diagnostic', async () => {
        saveSettings({ contextLimit: 100, maxTokens: 50 });
        const resolve = vi.spyOn(core, 'resolveApiCall');
        const fetchFn = vi.fn();
        core.setFakeApi(fetchFn);
        const error = await ktFetchFromApi('s'.repeat(450), 'u'.repeat(450), { trigger: 'manual' }).catch(e => e);
        expect(error).toMatchObject({ _isInputBudgetError: true, inputEstimate: 200,
            contextLimit: 100, outputReserve: 50, margin: 10, needed: 260 });
        expect(error.message).toMatch(/260 tokens.*100.*Nothing was sent/);
        expect(resolve).not.toHaveBeenCalled();
        expect(fetchFn).not.toHaveBeenCalled();
        expect(getLastApiCall('knowledge')).toMatchObject({ mode: 'local', ok: false,
            trigger: 'manual', errorClass: '_isInputBudgetError',
            requestDiagnostics: { inputEstimate: 200, guardRan: true, needed: 260 } });
    });

    test('allows an exact fit and refuses one token over', async () => {
        saveSettings({ contextLimit: 100, maxTokens: 50 });
        core.setFakeApi(() => 'ok');
        expect(await ktFetchFromApi('', 'x'.repeat(180))).toBe('ok');
        await expect(ktFetchFromApi('', 'x'.repeat(181))).rejects.toMatchObject({ _isInputBudgetError: true, needed: 101 });
    });

    test('cancellation during token counting never resolves or invokes a transport', async () => {
        const controller = new AbortController();
        const resolve = vi.spyOn(core, 'resolveApiCall');
        const pending = ktFetchFromApi('system', 'user', { signal: controller.signal });
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(resolve).not.toHaveBeenCalled();
    });

    test('a zero limit never refuses even when output reserve alone exceeds a typical context', async () => {
        saveSettings({ contextLimit: 0, maxTokens: 8000 });
        core.setFakeApi(() => 'ok');
        expect(await ktFetchFromApi('', 'x'.repeat(400000))).toBe('ok');
    });

    test.each([0, 100])('a chat switch during deferred counting cancels before budget checks or dispatch (limit %s)', async contextLimit => {
        saveSettings({ contextLimit, maxTokens: 50 });
        let finishCounting;
        vi.spyOn(core, 'estimateTokens').mockImplementationOnce(() => new Promise(resolve => { finishCounting = resolve; }));
        const resolveApi = vi.spyOn(core, 'resolveApiCall');
        const fetchFn = vi.fn();
        core.setFakeApi(fetchFn);
        // No caller signal: the request must protect its own preparation await.
        const pending = ktFetchFromApi('system', 'user');
        bumpEpoch();
        finishCounting(1000);
        const error = await pending.catch(e => e);
        expect(core.isCancellation(error)).toBe(true);
        expect(resolveApi).not.toHaveBeenCalled();
        expect(fetchFn).not.toHaveBeenCalled();
    });

    test('identity drift without an epoch bump cancels deferred counting', async () => {
        const context = { chatId: 'old-chat', extensionSettings: {} };
        vi.stubGlobal('SillyTavern', { getContext: () => context });
        let finishCounting;
        vi.spyOn(core, 'estimateTokens').mockImplementationOnce(() => new Promise(resolve => { finishCounting = resolve; }));
        const resolveApi = vi.spyOn(core, 'resolveApiCall');
        const fetchFn = vi.fn();
        core.setFakeApi(fetchFn);
        const pending = ktFetchFromApi('system', 'user');
        context.chatId = 'new-chat';
        finishCounting(1);
        expect(core.isCancellation(await pending.catch(e => e))).toBe(true);
        expect(resolveApi).not.toHaveBeenCalled();
        expect(fetchFn).not.toHaveBeenCalled();
    });

    test.each([0, 100])('rejecting host tokenizers fall back and allow dispatch (limit %s)', async contextLimit => {
        saveSettings({ contextLimit, maxTokens: 50 });
        const getTokenCount = vi.fn(async () => { throw new Error('Tokenizer unavailable'); });
        vi.stubGlobal('window', {});
        vi.stubGlobal('SillyTavern', { getContext: () => ({ getTokenCount, extensionSettings: {} }) });
        vi.spyOn(core, 'estimateTokens').mockImplementation(hostEstimateTokens);
        const fetchFn = vi.fn(() => 'ok');
        core.setFakeApi(fetchFn);
        expect(await ktFetchFromApi('s'.repeat(9), 'u'.repeat(14))).toBe('ok');
        expect(getTokenCount.mock.calls).toEqual([['s'.repeat(9)], ['u'.repeat(14)]]);
        expect(fetchFn).toHaveBeenCalledWith(expect.objectContaining({
            requestDiagnostics: expect.objectContaining({ inputEstimate: 6, guardRan: contextLimit > 0 }),
        }));
    });

    test('fallback estimates still refuse oversized requests when the guard is enabled', async () => {
        saveSettings({ contextLimit: 100, maxTokens: 50 });
        vi.spyOn(core, 'estimateTokens').mockRejectedValue(new Error('Tokenizer unavailable'));
        const resolveApi = vi.spyOn(core, 'resolveApiCall');
        await expect(ktFetchFromApi('s'.repeat(450), 'u'.repeat(450)))
            .rejects.toMatchObject({ _isInputBudgetError: true, inputEstimate: 200, needed: 260 });
        expect(resolveApi).not.toHaveBeenCalled();
    });

    test('uses a manual limit only, with finite nonnegative settings and transport reserve fallback', () => {
        expect(knowledgeInputAllowance({ contextLimit: 32768, maxTokens: 8000 })).toEqual({
            contextLimit: 32768, outputReserve: 8000, margin: 3277, inputAllowance: 21491,
        });
        for (const contextLimit of [undefined, -1, NaN, Infinity, 'bad']) {
            expect(knowledgeInputAllowance({ contextLimit }).contextLimit).toBe(0);
        }
        expect(knowledgeInputAllowance({ contextLimit: 100, maxTokens: 0 })).toMatchObject({ outputReserve: 2000, inputAllowance: 0 });
    });

    test('awaits host tokenizers and measures each complete prompt part once', async () => {
        const measure = vi.fn(async text => text.length);
        expect(await measureKnowledgeInput('abc', 'defg', { contextLimit: 100, maxTokens: 50 }, measure))
            .toMatchObject({ inputEstimate: 7, needed: 67, guardRan: true });
        expect(measure.mock.calls).toEqual([['abc'], ['defg']]);
    });

    test.each([NaN, Infinity, -Infinity, -1, undefined, null, '12', {}])('invalid resolved token count %s uses a per-part fallback', async invalid => {
        const measure = vi.fn().mockResolvedValueOnce(invalid).mockResolvedValueOnce(7);
        expect(await measureKnowledgeInput('1234567890', 'user', { contextLimit: 100, maxTokens: 50 }, measure))
            .toMatchObject({ inputEstimate: 10, needed: 70 });
        expect(measure.mock.calls).toEqual([['1234567890'], ['user']]);
    });

    test('synchronous tokenizer failures fall back for each part', async () => {
        const measure = vi.fn(() => { throw new Error('Tokenizer unavailable'); });
        expect(await measureKnowledgeInput('1234567890', '', { contextLimit: 0, maxTokens: 50 }, measure))
            .toMatchObject({ inputEstimate: 3, needed: 53, guardRan: false });
    });

    test('valid zero and fractional counts are retained', async () => {
        const measure = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1.5);
        expect(await measureKnowledgeInput('system', 'user', { contextLimit: 0, maxTokens: 50 }, measure))
            .toMatchObject({ inputEstimate: 1.5, needed: 51.5 });
    });

    test('adds an advisory overflow hint only when disabled, preserving error identity', async () => {
        const error = Object.assign(new Error('API error 400: maximum context length exceeded'), { _noRetry: true });
        core.setFakeApi(() => { throw error; });
        await expect(ktFetchFromApi('s', 'u')).rejects.toBe(error);
        expect(error.message).toMatch(/may be a context overflow.*Knowledge Settings/);
        expect(error._noRetry).toBe(true);
        const other = new Error('API error 400: invalid API key');
        addKnowledgeOverflowHint(other, 0);
        expect(other.message).toBe('API error 400: invalid API key');
        const enabled = new Error('maximum context length exceeded');
        addKnowledgeOverflowHint(enabled, 32768);
        expect(enabled.message).toBe('maximum context length exceeded');
    });
});

describe('Callers react to the guard', () => {
    // Scan, State update and Relationship extract fetch outside their retry
    // `try`, so a refusal already leaves them unchanged. These three wrap the
    // fetch in a 2-attempt loop that must not re-measure a larger prompt.
    const NPC = 'Mara Voss';
    const ENTRY = [
        '[Dossier] Mara Voss | Human | weathered harbourmaster',
        'Role: Harbourmaster',
        'Current Agenda: Root out the smugglers.',
    ].join('\n');
    const CALLS = [
        ['Update', () => runNpcUpdate(NPC, 7)],
        ['Enrich', () => runNpcEnrich(NPC, 7)],
        ['Field refresh', () => runDossierFieldRefresh(NPC, 7, ['agenda'])],
    ];

    beforeEach(() => {
        saveSettings({ connectionProfileId: 'test-profile', scope: 'global' });
        state.wiScript = { async loadWorldInfo() { return { entries: { 7: { uid: 7, comment: NPC, content: ENTRY } } }; } };
        core.setFakeChat([
            { is_user: true, mes: 'The harbour bells ring at dusk.' },
            { is_user: false, mes: 'Mara Voss studies the cargo manifest.' },
            { is_user: true, mes: 'Mara slams the ledger shut.' },
            { is_user: false, mes: 'Mara posts extra watchers at the quay gates.' },
            { is_user: true, mes: 'We leave before dawn.' },
            { is_user: false, mes: 'The watchers take their positions.' },
        ]);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => { state.wiScript = null; });

    test.each(CALLS)('%s: a refusal is thrown once as-is, with no transport call', async (_label, call) => {
        saveSettings({ contextLimit: 300, maxTokens: 50 });
        const fetchFn = vi.fn(() => '{}');
        core.setFakeApi(fetchFn);
        const error = await call().catch(e => e);
        // Not "did not return the expected JSON after 2 attempts".
        expect(error.message).toMatch(/^This request is about [\d,]+ tokens.*Nothing was sent\. Even the minimum window.*Max Tokens\)\.$/);
        expect(error).toMatchObject({ _isInputBudgetError: true, _noRetry: true, contextLimit: 300 });
        expect(getApiCalls().filter(c => c.errorClass === '_isInputBudgetError')).toHaveLength(1);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    test.each(CALLS)('%s: an error the transport gave up on gets no second attempt', async (_label, call) => {
        saveSettings({ contextLimit: 0 });
        const fetchFn = vi.fn(() => { throw Object.assign(new Error('API error 401: invalid API key'), { _noRetry: true }); });
        core.setFakeApi(fetchFn);
        await expect(call()).rejects.toThrow('API error 401: invalid API key');
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });
});

describe('Knowledge estimate travels with backend usage', () => {
    test.each(['custom', 'cm'])('%s retains budget diagnostics alongside actual prompt tokens', async mode => {
        saveSettings({ contextLimit: 32768, maxTokens: 100 });
        const requestDiagnostics = await measureKnowledgeInput('system', 'user', getSettings(), core.estimateTokens);
        const settings = { module: 'knowledge', maxTokens: 100, modelName: 'test', apiUrl: 'https://example.test', connectionProfileId: 'profile-1' };
        const originalFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200,
            json: async () => ({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 11 } }) }));
        try {
            await (mode === 'custom' ? fetchFromApi : fetchViaConnectionProfile)({ systemPrompt: 'system', userContent: 'user', settings, requestDiagnostics, retries: 0 });
            expect(getLastApiCall('knowledge')).toMatchObject({ mode, ok: true,
                requestDiagnostics: { inputEstimate: requestDiagnostics.inputEstimate, guardRan: true },
                usage: { prompt_tokens: expect.any(Number) } });
        } finally { globalThis.fetch = originalFetch; }
    });
});