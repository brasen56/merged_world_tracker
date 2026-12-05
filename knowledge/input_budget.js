/** Knowledge-only input budgeting. Never infer a limit from the main chat. */
import { recordApiCall } from '../core/diagnostics.js';
import { estimateTokens } from '../core/index.js';
import { captureScope, scopeStillCurrent } from '../core/scope.js';
import { getSettings } from './settings.js';
export const INPUT_BUDGET_MARGIN = 0.1;

/** Binary search measures complete prompts, not per-message token estimates. */
export async function fitKnowledgeWindow(system, count, buildContent, { dropContext, minimumCount = 1, trigger = null, diagnostics } = {}) {
    const settings = getSettings();
    if (!knowledgeInputAllowance(settings).contextLimit) return count;
    minimumCount = Math.min(count, Math.max(0, minimumCount));
    const scope = captureScope();
    const measure = async n => {
        const budget = await measureKnowledgeInput(system, buildContent(n), settings, estimateTokens);
        if (!scopeStillCurrent(scope).ok) throw Object.assign(new Error('Knowledge request cancelled: chat scope changed.'), { name: 'AbortError' });
        return { ...budget, ...diagnostics?.(n) };
    };
    while (true) {
        const budget = await measure(minimumCount);
        if (budget.needed <= budget.contextLimit) break;
        if (!dropContext?.()) {
            try { assertKnowledgeInputBudget(budget, { trigger }); }
            catch (error) {
                error.message += ' Even the minimum window did not fit beside the fixed parts. Use a larger context or a smaller response reserve (Max Tokens).';
                throw error;
            }
        }
    }
    let low = minimumCount, high = count;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const budget = await measure(mid);
        if (budget.needed <= budget.contextLimit) low = mid;
        else high = mid - 1;
    }
    assertKnowledgeInputBudget(await measure(low), { trigger });
    return low;
}

export function dropKnowledgeOptionalContext(context) {
    for (const key of ['chronicle', 'worldState']) {
        if (!context[key]) continue;
        context[key] = '';
        return key;
    }
    return null;
}

/** Retain the first window's upper bound and dropped context across retries. */
export function createKnowledgeWindow(lines, context = {}, { trigger = null, cadence = 0 } = {}) {
    const messagesRequested = lines.length;
    let messagesUsed = messagesRequested;
    const contextDropped = [];
    const newestUsable = lines.findLastIndex(line => typeof line === 'string' && line.trim());
    const minimumCount = Math.min(messagesRequested, Math.max(
        trigger === 'auto' ? Math.max(10, 2 * cadence) : 10,
        newestUsable < 0 ? 0 : messagesRequested - newestUsable));
    const metadata = () => ({ messagesRequested, messagesUsed, contextDropped: [...contextDropped],
        chronicleDropped: contextDropped.includes('chronicle'), worldStateDropped: contextDropped.includes('worldState') });
    return {
        metadata,
        async fit(system, buildContent) {
            const build = n => buildContent(n ? lines.slice(-n).filter(Boolean).join('\n') : '', context);
            messagesUsed = await fitKnowledgeWindow(system, messagesUsed, build, {
                minimumCount, trigger,
                diagnostics: n => ({ ...metadata(), messagesUsed: n }),
                dropContext: () => {
                    const key = dropKnowledgeOptionalContext(context);
                    if (key) contextDropped.push(key);
                    return key;
                },
            });
            if (!messagesUsed || !lines.slice(-messagesUsed).some(line => typeof line === 'string' && line.trim())) {
                recordApiCall({ module: 'knowledge', mode: 'local', ok: false,
                    errorClass: '_isInputBudgetError', requestDiagnostics: metadata(),
                    ...(trigger ? { trigger } : {}), retries: 0, status: null,
                    durationMs: 0, usage: null });
                throw Object.assign(new Error('No usable recent messages remain in the fitted Knowledge window. Nothing was sent.'),
                    { _isInputBudgetError: true, _noRetry: true });
            }
            return build(messagesUsed);
        },
    };
}

export function knowledgeWindowNotice(result) {
    if (!result || !(result.messagesUsed < result.messagesRequested || result.contextDropped?.length)) return '';
    const dropped = (result.contextDropped || []).map(key => `${key === 'worldState' ? 'world state' : key} left out`);
    return ` Fitted to the Knowledge model's context: ${result.messagesUsed} of ${result.messagesRequested} messages used${dropped.length ? `; ${dropped.join('; ')}` : ''}.`;
}

export function knowledgeInputAllowance(settings) {
    const value = Number(settings.contextLimit);
    const contextLimit = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    // Match both core transports' response reserve, including their fallback.
    const outputReserve = Number(settings.maxTokens) || 2000;
    const margin = Math.ceil(contextLimit * INPUT_BUDGET_MARGIN);
    return { contextLimit, outputReserve, margin,
        inputAllowance: Math.max(0, contextLimit - outputReserve - margin) };
}

async function measurePromptPart(text, measure) {
    try {
        const count = await measure(text);
        if (Number.isFinite(count) && count >= 0) return count;
    } catch { /* Tokenizer availability must not block Knowledge requests. */ }
    // Match core/context.js's character-based fallback, including empty input.
    return typeof text === 'string' ? Math.ceil(text.length / 4.5) : 0;
}

export async function measureKnowledgeInput(systemPrompt, userContent, settings, measure) {
    const budget = knowledgeInputAllowance(settings);
    // Host tokenizers can be asynchronous. Measure each complete prompt part
    // once, never per evidence item, and retain the estimate when disabled.
    const inputEstimate = await measurePromptPart(systemPrompt, measure) + await measurePromptPart(userContent, measure);
    return { ...budget, inputEstimate,
        needed: inputEstimate + budget.outputReserve + budget.margin,
        guardRan: budget.contextLimit > 0 };
}

export function assertKnowledgeInputBudget(budget, { trigger = null } = {}) {
    if (!budget.guardRan || budget.needed <= budget.contextLimit) return;
    const error = new Error(`This request is about ${budget.needed.toLocaleString('en-US')} tokens including the response reserve and safety margin; the Knowledge model's context is ${budget.contextLimit.toLocaleString('en-US')}. Nothing was sent.`);
    Object.assign(error, budget, { _isInputBudgetError: true, _noRetry: true });
    recordApiCall({ module: 'knowledge', mode: 'local', ok: false,
        errorClass: '_isInputBudgetError', requestDiagnostics: budget,
        ...(trigger ? { trigger } : {}), retries: 0, status: null,
        durationMs: 0, usage: null });
    throw error;
}

/** Advisory only: backend wording is not a reliable diagnosis. */
export function addKnowledgeOverflowHint(error, contextLimit) {
    if (contextLimit || !error || typeof error.message !== 'string') return;
    if (!/(context.{0,40}(length|window|limit|size|exceed)|maximum.{0,20}context|too many tokens|prompt.{0,30}(too long|exceed)|input.{0,30}(too long|exceed.{0,20}(length|token)))/i.test(error.message)) return;
    error.message += ' This may be a context overflow. Set the Knowledge model context size in Knowledge Settings to check requests before sending; use the total input plus output capacity configured for that backend.';
}