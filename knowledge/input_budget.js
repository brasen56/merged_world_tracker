/** Knowledge-only input budgeting. Never infer a limit from the main chat. */
import { recordApiCall } from '../core/diagnostics.js';
export const INPUT_BUDGET_MARGIN = 0.1;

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