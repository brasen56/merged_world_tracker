/**
 * test/knowledge_token_refresh.test.js — Knowledge's floating-button token
 * counter must not re-copy its lorebooks on every tick.
 *
 * SillyTavern's loadWorldInfo deep-copies the whole book on every call (its
 * worldInfoCache clones on get). refreshTotalTokens runs every 5 seconds and
 * used to call it once per registered NPC and once per state tracker: with 67
 * NPCs and a 4.5 MB Knowledge book that was ~586 MB of garbage per tick, the
 * memory churn behind a Chrome tab OOM. The counter now:
 *   1. reads each book ONCE per count (loadEntryContents /
 *      loadStateTrackerContents), with loadEntryContent's label check intact;
 *   2. counts only when the count may have changed — stale (start-up, chat
 *      change, a save of either book), registries changed, or older than
 *      TOKEN_RECOUNT_MAX_AGE_MS — and otherwise reads no book at all.
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

import { resetCoreStubs } from './stubs/core.js';
import { estimateTokens } from '../core/index.js';
import { state } from '../knowledge/state.js';
import { saveSettings as saveKnowledgeSettings } from '../knowledge/settings.js';
import { _setCacheForTests, _clearCacheForTests } from '../knowledge/store.js';
import { loadEntryContents, loadStateTrackerContents } from '../knowledge/lorebook.js';

// Dynamic import: the barrel's import graph is the widest of the modules
// (same rule paused_chat_cleanup.test.js follows).
const Knowledge = await import('../knowledge/index.js');

const KT = 'Knowledge Tracker';
const ST = 'State Tracker';

/** ST's world-info.js stand-in: loadWorldInfo deep-copies, like the host, and counts reads per book. */
function makeFakeWorldInfo() {
    const books = new Map();
    const reads = new Map();
    return {
        books,
        reads,
        onRead: null,
        readsOf: name => reads.get(name) ?? 0,
        async loadWorldInfo(name) {
            reads.set(name, (reads.get(name) ?? 0) + 1);
            this.onRead?.(name);
            return books.has(name) ? structuredClone(books.get(name)) : null;
        },
        async saveWorldInfo(name, wi, immediately = false) {
            if (immediately) books.set(name, structuredClone(wi));
        },
    };
}

const entry = (uid, comment, content) => ({ uid, comment, key: [comment], content });

let wi;

function seed({ registry, stateRegistry }) {
    _setCacheForTests(KT, { registry });
    _setCacheForTests(ST, { stateRegistry });
}

beforeEach(() => {
    resetCoreStubs();
    _clearCacheForTests();
    saveKnowledgeSettings({ scope: 'global' });
    wi = makeFakeWorldInfo();
    state.wiScript = wi;
    state._cachedTokenCount = 0;
    state._refreshingTokens = false;
    state._tokenCountStale = true;
    state._tokenCountSignature = '';
    state._tokenCountAt = 0;
    globalThis.document = {
        dispatchEvent: vi.fn(),
        getElementById: () => null,
        querySelectorAll: () => [],
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    wi.books.set(KT, {
        entries: {
            1: entry(1, 'Marcus', 'Marcus | Human | blacksmith with a long and storied past'),
            2: entry(2, 'Sophie Simpson', 'Sophie Simpson | Human | clerk'),
            3: entry(3, 'Mara Chen', 'Mara Chen | Human | pilot'),
            // The big disabled bookkeeping entry that made each copy expensive.
            113: { uid: 113, comment: '[MWT:cleanup-recovery]', key: [], content: 'x'.repeat(5000), disable: true },
        },
    });
    wi.books.set(ST, {
        entries: {
            10: entry(10, '[KT:state] Weather', 'Rain over the harbour'),
            11: entry(11, '[KT:state] Town', 'Market day; the square is crowded'),
        },
    });
    seed({
        registry: {
            Marcus: { uid: 1 },
            Sophie: { uid: 2 },             // alias of "Sophie Simpson": counted
            'Mara Vance': { uid: 3 },       // points at Mara Chen: refused, not counted
            Ghost: { uid: null },           // never written: skipped
        },
        stateRegistry: { Weather: { uid: 10 }, Town: { uid: 11 } },
    });
});

afterEach(() => {
    _clearCacheForTests();
    state.wiScript = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const expectedTotal = () => [
    'Marcus | Human | blacksmith with a long and storied past',
    'Sophie Simpson | Human | clerk',
    'Rain over the harbour',
    'Market day; the square is crowded',
].reduce((sum, text) => sum + estimateTokens(text), 0);

describe('batch readers', () => {
    test('loadEntryContents reads the book once and keeps loadEntryContent\'s label check', async () => {
        const out = await loadEntryContents([
            { uid: 1, name: 'Marcus' },
            { uid: 3, name: 'Mara Vance' },   // different NPC: refused
            { uid: 99, name: 'Nobody' },      // missing
            { uid: 2, name: 'Sophie' },       // alias: accepted
            { uid: 2 },                       // no name: no label check
        ]);
        expect(out).toEqual([
            'Marcus | Human | blacksmith with a long and storied past',
            null,
            null,
            'Sophie Simpson | Human | clerk',
            'Sophie Simpson | Human | clerk',
        ]);
        expect(wi.readsOf(KT)).toBe(1);
    });

    test('loadStateTrackerContents reads the book once, null for a missing entry', async () => {
        expect(await loadStateTrackerContents([11, 42, 10])).toEqual([
            'Market day; the square is crowded', null, 'Rain over the harbour',
        ]);
        expect(wi.readsOf(ST)).toBe(1);
    });

    test('an empty request reads nothing', async () => {
        expect(await loadEntryContents([])).toEqual([]);
        expect(await loadStateTrackerContents([])).toEqual([]);
        expect(wi.reads.size).toBe(0);
    });
});

describe('refreshTotalTokens', () => {
    test('a count reads each book exactly once, whatever the registry size', async () => {
        const total = await Knowledge.refreshTotalTokens();
        expect(total).toBe(expectedTotal());
        expect(Knowledge.getTotalTokens()).toBe(total);
        expect(wi.readsOf(KT)).toBe(1);
        expect(wi.readsOf(ST)).toBe(1);
    });

    test('ticks with nothing changed read no book', async () => {
        await Knowledge.refreshTotalTokens();
        for (let tick = 0; tick < 10; tick++) {
            expect(await Knowledge.refreshTotalTokens()).toBe(expectedTotal());
        }
        expect(wi.readsOf(KT)).toBe(1);
        expect(wi.readsOf(ST)).toBe(1);
    });

    test('a save of the Knowledge book triggers one recount with the new content', async () => {
        await Knowledge.refreshTotalTokens();
        wi.books.get(KT).entries[1].content += ' and a new scar across his left hand';
        Knowledge.onWorldInfoUpdated(KT);
        const total = await Knowledge.refreshTotalTokens();
        expect(total).toBe(expectedTotal() - estimateTokens('Marcus | Human | blacksmith with a long and storied past')
            + estimateTokens('Marcus | Human | blacksmith with a long and storied past and a new scar across his left hand'));
        expect(wi.readsOf(KT)).toBe(2);
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(KT)).toBe(2);
    });

    test('a save of the State Tracker book also triggers a recount', async () => {
        await Knowledge.refreshTotalTokens();
        Knowledge.onWorldInfoUpdated(ST);
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(ST)).toBe(2);
    });

    test('a save of an unrelated book does not', async () => {
        await Knowledge.refreshTotalTokens();
        Knowledge.onWorldInfoUpdated('RP Memory Book');
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(KT)).toBe(1);
        expect(wi.readsOf(ST)).toBe(1);
    });

    test('a registry change recounts without waiting for the book save', async () => {
        await Knowledge.refreshTotalTokens();
        wi.books.get(KT).entries[4] = entry(4, 'Peg Drummond', 'Peg Drummond | Human | innkeeper');
        _setCacheForTests(KT, {
            registry: { Marcus: { uid: 1 }, Sophie: { uid: 2 }, 'Mara Vance': { uid: 3 }, 'Peg Drummond': { uid: 4 } },
        });
        const total = await Knowledge.refreshTotalTokens();
        expect(total).toBe(expectedTotal() + estimateTokens('Peg Drummond | Human | innkeeper'));
        expect(wi.readsOf(KT)).toBe(2);
    });

    test('a count older than TOKEN_RECOUNT_MAX_AGE_MS is refreshed as a safety net', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
        await Knowledge.refreshTotalTokens();
        vi.setSystemTime(Date.now() + Knowledge.TOKEN_RECOUNT_MAX_AGE_MS - 1000);
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(KT)).toBe(1);
        vi.setSystemTime(Date.now() + 2000);
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(KT)).toBe(2);
    });

    test('force recounts regardless', async () => {
        await Knowledge.refreshTotalTokens();
        await Knowledge.refreshTotalTokens({ force: true });
        expect(wi.readsOf(KT)).toBe(2);
    });

    test('a save landing mid-count drops that result and the next tick recounts', async () => {
        state._cachedTokenCount = 7;
        wi.onRead = (name) => { if (name === KT) Knowledge.onWorldInfoUpdated(KT); };
        expect(await Knowledge.refreshTotalTokens()).toBe(7);
        expect(state._tokenCountStale).toBe(true);
        wi.onRead = null;
        expect(await Knowledge.refreshTotalTokens()).toBe(expectedTotal());
        expect(state._tokenCountStale).toBe(false);
    });

    test('a chat change (paused path) zeroes the count and marks it stale', async () => {
        await Knowledge.refreshTotalTokens();
        Knowledge.onChatChangedWhilePaused();
        expect(Knowledge.getTotalTokens()).toBe(0);
        expect(state._tokenCountStale).toBe(true);
        await Knowledge.refreshTotalTokens();
        expect(wi.readsOf(KT)).toBe(2);
    });
});
