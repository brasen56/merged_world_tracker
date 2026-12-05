/** Fit whole ordered windows, never sliced prompt strings or partial messages. */
import { estimateTokens } from '../core/index.js';
import { captureScope, scopeStillCurrent } from '../core/scope.js';
import { getSettings } from './settings.js';
import { knowledgeInputAllowance, measureKnowledgeInput, assertKnowledgeInputBudget } from './input_budget.js';

export async function fitGrowthWindow(system, count, buildContent, { dropContext, minimumCount = 1 } = {}) {
    const settings = getSettings();
    if (!knowledgeInputAllowance(settings).contextLimit) return count;
    const scope = captureScope();
    const measure = async n => {
        const budget = await measureKnowledgeInput(system, buildContent(n), settings, estimateTokens);
        if (!scopeStillCurrent(scope).ok) throw Object.assign(new Error('Growth request cancelled: chat scope changed.'), { name: 'AbortError' });
        return budget;
    };
    // Optional context yields only when the fixed payload cannot fit, or when
    // it prevents even one complete message from fitting. Never drop dossier.
    let minimum;
    while (true) {
        minimum = await measure(minimumCount);
        if (minimum.needed <= minimum.contextLimit) break;
        if (!dropContext?.()) assertKnowledgeInputBudget(minimum);
    }
    let low = minimumCount;
    let high = count;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const budget = await measure(mid);
        if (budget.needed <= budget.contextLimit) low = mid;
        else high = mid - 1;
    }
    // Validate the chosen complete text, including serialization overhead.
    assertKnowledgeInputBudget(await measure(low));
    return low;
}

export function dropGrowthOptionalContext(context) {
    for (const key of ['chronicle', 'worldState']) {
        if (!context[key]) continue;
        context[key] = '';
        return key;
    }
    return null;
}