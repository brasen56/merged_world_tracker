/** Manual, review-first duplicate-claim merging. Profiles never enter this path. */
import { normaliseOutput, parseJsonLenient } from '../core/index.js';
import { clonePlainData } from '../core/schema.js';
import { captureScope, scopeStillCurrent } from '../core/scope.js';
import { isModulePausedForCurrentScope } from '../core/schema_status.js';
import { getEvidenceFile, validateClaimMerges, applyClaimMerges, isClaimMergeEligible } from './evidence.js';
import { buildProfileEvidenceView, formatProfileEvidence, isPositionUnknown } from './growth_timeline.js';
import { fitGrowthWindow } from './growth_batch_budget.js';
import { ktFetchFromApi } from './lorebook.js';
import { hasValidSettings } from './settings.js';
import { getRegistry } from './registry.js';
import { state } from './state.js';
import { GROWTH_MERGE_PROMPT } from './prompts.js';

function assertCurrent(scope) {
    if (!scopeStillCurrent(scope).ok) throw new Error('Chat changed during claim merge — result discarded.');
    if (isModulePausedForCurrentScope('knowledge')) throw new Error('Knowledge is paused; no claims were merged.');
}

/** Keep short words (especially negation); overlap only orders input, never decides a merge. */
export function clusterMergeClaims(items) {
    const words = item => new Set(String(item.claim).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
    const sets = new Map(items.map(item => [item, words(item)]));
    const remaining = [...items].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)
        || a.id.localeCompare(b.id, 'en'));
    const ordered = [];
    while (remaining.length) {
        const seed = remaining.shift();
        ordered.push(seed);
        const a = sets.get(seed);
        const score = item => {
            const b = sets.get(item);
            let common = 0;
            for (const word of a) if (b.has(word)) common++;
            return common / (a.size + b.size - common || 1);
        };
        const neighbors = remaining.filter(item => score(item) >= 0.25)
            .sort((x, y) => score(y) - score(x) || x.id.localeCompare(y.id, 'en'));
        for (const item of neighbors) {
            ordered.push(item);
            remaining.splice(remaining.indexOf(item), 1);
        }
    }
    return ordered;
}

export function mergeClaimSpan(item) {
    return formatProfileEvidence({ orderUnknown: item.orderUnknown, items: [{ ...item, lean: true, samples: [],
        omittedMessages: 0, omittedUndated: 0 }] }).split('\n').find(line => line.trim().startsWith('Seen:'))?.trim() || 'Seen: order unknown';
}

/** Count distinct receipts without inventing chronology for undated evidence. */
export function mergeSourceMessageCount(file, originals) {
    return mergeSourceMessageSummary(file, originals).sourceMessages;
}

export function mergeSourceMessageSummary(file, originals) {
    const ids = new Set(originals.flatMap(c => c.sources || []));
    const receipts = [...(file.raw || []), ...(file.archivedRaw || [])].filter(o => ids.has(o.id));
    const messageKey = o => o.msgKey || (!isPositionUnknown(o) ? `ts:${o.ts}` : null);
    const known = receipts.map(messageKey).filter(Boolean);
    const resolved = new Set(receipts.filter(o => messageKey(o)).map(o => o.id));
    return { sourceMessages: new Set(known).size, unknownSources: [...ids].filter(id => !resolved.has(id)).length };
}

/** No evidence writes: the caller must explicitly approve returned groups. */
export async function proposeClaimMerges(name, { onProgress } = {}) {
    const scope = captureScope();
    assertCurrent(scope);
    if (!hasValidSettings()) throw new Error('No API connection configured.');
    if (!getRegistry()[name]) throw new Error(`"${name}" is not in the NPC registry.`);
    if (state.consolidationInFlight.has(name)) throw new Error('A consolidation or merge pass is already running or queued.');
    state.consolidationInFlight.add(name);
    try {
        const file = clonePlainData(getEvidenceFile(name, false) || {});
        const snapshot = (file.consolidated || []).filter(isClaimMergeEligible);
        const eligible = new Set(snapshot.map(c => c.id));
        const items = buildProfileEvidenceView(file, { sampleBudget: 0 }).items.filter(c => eligible.has(c.id));
        const groups = [];
        let batches = 0;
        let split = false;
        const content = batch => `<target_npc>${name}</target_npc>\n<claims>\n`
            + batch.map(c => `[${c.id}] [${c.category}] ${c.claim}\n${mergeClaimSpan(c)}`).join('\n') + '\n</claims>';
        for (const category of [...new Set(items.map(c => c.category))].sort()) {
            let pool = clusterMergeClaims(items.filter(c => c.category === category));
            if (pool.length < 2) continue;
            let categoryBatches = 0;
            while (pool.length >= 2) {
                assertCurrent(scope);
                let count = await fitGrowthWindow(GROWTH_MERGE_PROMPT, pool.length, n => content(pool.slice(0, n)), { minimumCount: 2 });
                if (pool.length - count === 1 && count > 2) count--;
                assertCurrent(scope);
                const batch = pool.slice(0, count);
                pool = pool.slice(count);
                if (pool.length) split = true;
                onProgress?.({ category, batch: ++categoryBatches });
                const response = await ktFetchFromApi(GROWTH_MERGE_PROMPT, content(batch), { retries: 1 });
                assertCurrent(scope);
                const result = parseJsonLenient(normaliseOutput(response));
                if (!Array.isArray(result?.merges)) throw new Error('The merge reply had no "merges" list — nothing was applied.');
                const batchIds = new Set(batch.map(c => c.id));
                const presented = snapshot.filter(c => batchIds.has(c.id));
                const valid = validateClaimMerges(getEvidenceFile(name, false), result.merges, presented);
                for (const group of valid) {
                    const originals = group.ids.map(id => snapshot.find(c => c.id === id));
                    groups.push({ ...group, originals, spans: group.ids.map(id => mergeClaimSpan(items.find(c => c.id === id))),
                        ...mergeSourceMessageSummary(file, originals) });
                }
                batches++;
            }
        }
        return { name, groups, snapshot, scope, batches, split };
    } finally {
        state.consolidationInFlight.delete(name);
    }
}

/** Approval can arrive much later than the response: recheck scope and records. */
export function approveClaimMerges(review, groups) {
    assertCurrent(review.scope);
    const approved = groups.filter(group => review.groups.includes(group));
    return applyClaimMerges(review.name, approved, review.snapshot);
}