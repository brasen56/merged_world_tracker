/** Request-level fitting for the three evidence-view consumers (not capture/batching). */
import { estimateTokens } from '../core/index.js';
import { getSettings } from './settings.js';
import { knowledgeInputAllowance, measureKnowledgeInput, assertKnowledgeInputBudget } from './input_budget.js';
import { buildProfileEvidenceView, formatProfileEvidence } from './growth_timeline.js';
import { captureScope, scopeStillCurrent } from '../core/scope.js';

export function growthFitNotice(fit) {
    if (!fit?.reduced && !fit?.contextDropped?.length) return '';
    return `Fitted to the Knowledge model's context: ${fit.used} of ${fit.total} evidence items used.`
        + (fit.lean ? ` ${fit.lean} items use lean receipts.` : '')
        + (fit.samplesReduced ? ` ${fit.samplesReduced} sample sets reduced.` : '')
        + (fit.contextDropped?.length ? ` Optional context omitted: ${fit.contextDropped.join(', ')}.` : '');
}

/** Pure view fitting uses cached per-form estimates. Host tokenizers may return
 * promises: resolve those costs outside the synchronous builder, then replay it.
 * Each unique form is tokenized once across all fitting retries.
 */
export async function fitGrowthEvidenceRequest(file, system, buildContent, { format = formatProfileEvidence, dropContext } = {}) {
    const scope = captureScope();
    const assertCurrent = () => {
        if (!scopeStillCurrent(scope).ok) throw Object.assign(new Error('Growth request cancelled: chat scope changed.'), { name: 'AbortError' });
    };
    const settings = getSettings();
    const allowance = knowledgeInputAllowance(settings);
    if (!allowance.contextLimit) {
        const view = buildProfileEvidenceView(file);
        return { view, content: buildContent(view) };
    }
    const cache = new Map();
    const resolve = async text => {
        let count;
        try { count = await estimateTokens(text); } catch { /* fallback */ }
        return Number.isFinite(count) && count >= 0 ? count : Math.ceil(text.length / 4.5);
    };
    const systemCost = await resolve(system);
    const contextDropped = [];
    // Remove obviously oversized fixed context first. Mandatory evidence may
    // require further context removal after the complete view is measured.
    let fixed;
    while (true) {
        fixed = await resolve(buildContent(null));
        if (fixed + systemCost <= allowance.inputAllowance || !dropContext) break;
        const dropped = dropContext();
        if (!dropped) break;
        contextDropped.push(dropped);
    }
    let maxTokens = Math.max(0, allowance.inputAllowance - systemCost - fixed);
    let previousSize = Infinity;
    while (true) {
        assertCurrent();
        const pending = new Set();
        const measure = text => {
            if (cache.has(text)) return cache.get(text);
            pending.add(text);
            return Math.ceil(text.length / 4.5);
        };
        const view = buildProfileEvidenceView(file, { maxTokens, measure, format });
        if (pending.size) {
            await Promise.all([...pending].map(async text => cache.set(text, await resolve(text))));
            continue;
        }
        const content = buildContent(view);
        const budget = await measureKnowledgeInput(system, content, settings, estimateTokens);
        assertCurrent();
        view.fit.contextDropped = contextDropped;
        if (budget.needed <= budget.contextLimit) return { view, content };
        // Full-prompt tokenization is not additive. Retry a tighter view; never
        // send an oversized immutable canon/fixed payload or loop indefinitely.
        if (content.length >= previousSize || !view.items.some(o => !o.canon)) {
            const dropped = dropContext?.();
            if (dropped) {
                contextDropped.push(dropped);
                fixed = await resolve(buildContent(null));
                assertCurrent();
                // Refit from the newly available allowance, retaining cached
                // evidence costs and all canon rather than slicing the prompt.
                maxTokens = Math.max(0, allowance.inputAllowance - systemCost - fixed);
                previousSize = Infinity;
                continue;
            }
            assertKnowledgeInputBudget(budget);
        }
        previousSize = content.length;
        maxTokens = Math.max(0, maxTokens - (budget.needed - budget.contextLimit) - 1);
    }
}