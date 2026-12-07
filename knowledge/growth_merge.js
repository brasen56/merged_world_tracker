/** Manual, review-first duplicate-claim merging. Profiles never enter this path. */
import { normaliseOutput, parseJsonLenient, isCancellation } from '../core/index.js';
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

function mergeRetryReminder(error) {
    const reason = String(error?.message || 'unreadable reply').slice(0, 200);
    return `\n\n<previous_attempt_rejected>Reason: ${reason}</previous_attempt_rejected>\n`
        + 'Return ONLY JSON: {"merges":[{"ids":["con-012","con-088"],"claim":"Specific shared behavior","confidence":"high"}]}, or {"merges":[]} when none qualify.';
}

/**
 * One batch: a request plus one reminder retry for an unreadable reply. The
 * retry is refitted with its reminder and never presents more claims than the
 * first attempt; claims it leaves out stay in the pool for the next batch.
 */
async function requestMergeBatch(scope, pool, content) {
    let count = pool.length;
    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
        const suffix = attempt === 1 ? '' : mergeRetryReminder(lastError);
        count = await fitGrowthWindow(GROWTH_MERGE_PROMPT, count, n => content(pool.slice(0, n)) + suffix, { minimumCount: 2 });
        if (pool.length - count === 1 && count > 2) count--;
        assertCurrent(scope);
        try {
            const response = await ktFetchFromApi(GROWTH_MERGE_PROMPT, content(pool.slice(0, count)) + suffix, { retries: 1 });
            assertCurrent(scope);
            const result = parseJsonLenient(normaliseOutput(response));
            if (!Array.isArray(result?.merges)) throw new Error('The merge reply had no "merges" list.');
            return { count, merges: result.merges };
        } catch (error) {
            assertCurrent(scope);
            if (isCancellation(error) || error?._noRetry) throw error;
            if (attempt === 2) throw new Error(`Merge request failed after 2 attempts: ${error.message}`);
            lastError = error;
        }
    }
    throw new Error('Merge request failed.');
}

/**
 * No evidence writes: the caller must explicitly approve returned groups.
 * A failed batch stops the pass. Groups from earlier batches are returned with
 * `failure` set, so paid-for proposals are not discarded; with no groups yet,
 * the error is thrown. A scope change or cancellation always throws.
 */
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
        let proposed = 0;
        let failure = null;
        const content = batch => `<target_npc>${name}</target_npc>\n<claims>\n`
            + batch.map(c => `[${c.id}] [${c.category}] ${c.claim}\n${mergeClaimSpan(c)}`).join('\n') + '\n</claims>';
        categories: for (const category of [...new Set(items.map(c => c.category))].sort()) {
            let pool = clusterMergeClaims(items.filter(c => c.category === category));
            if (pool.length < 2) continue;
            let categoryBatches = 0;
            while (pool.length >= 2) {
                assertCurrent(scope);
                categoryBatches++;
                onProgress?.({ category, batch: categoryBatches });
                let reply;
                try {
                    reply = await requestMergeBatch(scope, pool, content);
                } catch (error) {
                    assertCurrent(scope);
                    if (isCancellation(error) || !groups.length) throw error;
                    failure = { category, batch: categoryBatches, message: error.message };
                    break categories;
                }
                const batch = pool.slice(0, reply.count);
                pool = pool.slice(reply.count);
                if (pool.length) split = true;
                const batchIds = new Set(batch.map(c => c.id));
                const presented = snapshot.filter(c => batchIds.has(c.id));
                const valid = validateClaimMerges(getEvidenceFile(name, false), reply.merges, presented);
                proposed += reply.merges.length;
                for (const group of valid) {
                    const originals = group.ids.map(id => snapshot.find(c => c.id === id));
                    groups.push({ ...group, originals, spans: group.ids.map(id => mergeClaimSpan(items.find(c => c.id === id))),
                        ...mergeSourceMessageSummary(file, originals) });
                }
                batches++;
            }
        }
        return { name, groups, snapshot, scope, batches, split, failure, inadmissible: proposed - groups.length };
    } finally {
        state.consolidationInFlight.delete(name);
    }
}

/** Status text for what a proposal left out; empty when nothing was. */
export function mergeReviewNotes(review) {
    const notes = [];
    const n = review?.inadmissible || 0;
    if (n > 0) {
        notes.push(`${n} proposed group${n === 1 ? ' was' : 's were'} not admissible (an id not presented or no longer eligible, mixed categories, a repeated id, empty text, or an unrecognized confidence) and ${n === 1 ? 'is' : 'are'} not shown.`);
    }
    if (review?.failure) {
        const { category, batch, message } = review.failure;
        notes.push(`Stopped early: ${category} batch ${batch} failed (${message}). Groups shown come from earlier batches; later batches were not reviewed.`);
    } else if (review?.split) {
        notes.push('Input was split into batches. Duplicates across batches may remain.');
    }
    return notes;
}

/** Approval can arrive much later than the response: recheck scope and records. */
export function approveClaimMerges(review, groups) {
    assertCurrent(review.scope);
    const approved = groups.filter(group => review.groups.includes(group));
    return applyClaimMerges(review.name, approved, review.snapshot);
}