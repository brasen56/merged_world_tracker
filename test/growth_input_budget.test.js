import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as core from './stubs/core.js';
import { getSettings, saveSettings } from '../knowledge/settings.js';
import { ktFetchFromApi } from '../knowledge/lorebook.js';
import { getLastApiCall } from '../core/diagnostics.js';
import { fetchFromApi, fetchViaConnectionProfile } from '../core/api.js';
import { knowledgeInputAllowance, measureKnowledgeInput, addKnowledgeOverflowHint } from '../knowledge/input_budget.js';

beforeEach(() => {
    core.resetCoreStubs();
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