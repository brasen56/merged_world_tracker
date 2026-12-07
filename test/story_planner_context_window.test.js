/** @vitest-environment jsdom */
/**
 * Story Planner context size: the Recent Story Window setting (how much recent
 * chat the planner reads) and the Chronicle Entries setting (how many recent
 * Chronicle entries it reads, picked in story order).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
    buildChroniclePlannerContext, chronicleTimelineOrder, PLANNER_CHRONICLE_MAX_ENTRY_CHARS,
} from '../core/chronicle_context.js';
import { MAX_ENTRY_WORD_COUNT } from '../chronicle/data.js';
import {
    buildUserPrompt, collectRecentMessagesForPlan, generatePlan, getRecentMessagesForPlan,
} from '../story_planner/generation.js';
import { buildTargetedUserPrompt } from '../story_planner/targeted.js';
import {
    CHRONICLE_ENTRY_OPTIONS, RECENT_STORY_WINDOWS, getChronicleEntryCount, getRecentStoryWindow,
    getSettings, saveSettings,
} from '../story_planner/settings.js';
import { render, wireEvents } from '../story_planner/render.js';
import { state } from '../story_planner/data.js';
import {
    getContextSafe, getFakeMeta, resetCoreStubs, setFakeApi, setFakeChat, setFakeContextExtras,
} from './stubs/core.js';

const entry = (id, createdAt, text, extra = {}) => ({ id, createdAt, text, ...extra });
const seedChronicle = (snapshots, deletedBin = []) => {
    getFakeMeta().session_chronicle_data = { snapshots, _deletedBin: deletedBin };
};

/** `pairs` user/assistant exchanges plus the unstable in-flight pair. */
function storyChat(pairs, { userChars = 500, replyChars = 3300 } = {}) {
    const chat = [];
    for (let i = 0; i < pairs; i++) {
        chat.push({ name: 'User', is_user: true, mes: `U${i} `.padEnd(userChars, 'u') });
        chat.push({ name: 'Mara', mes: `A${i} `.padEnd(replyChars, 'a') });
    }
    chat.push({ name: 'User', is_user: true, mes: 'IN FLIGHT USER' });
    chat.push({ name: 'Mara', mes: 'IN FLIGHT REPLY' });
    return chat;
}

beforeEach(() => {
    resetCoreStubs();
    setFakeContextExtras({
        extensionSettings: { merged_world_tracker: {} }, saveMetadataDebounced: vi.fn(), setExtensionPrompt: vi.fn(),
        getCurrentChatId: () => 'context-window-chat',
    });
    vi.stubGlobal('SillyTavern', { getContext: getContextSafe });
});

afterEach(() => {
    state.modal = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
});

describe('settings resolvers', () => {
    test('default to Standard and two Chronicle entries', () => {
        expect(getRecentStoryWindow()).toMatchObject({ key: 'standard', chars: 30000, messages: 40 });
        expect(getChronicleEntryCount()).toBe(2);
    });

    test('each larger window raises the message cap with the character budget', () => {
        expect(RECENT_STORY_WINDOWS.map(w => [w.key, w.chars, w.messages])).toEqual([
            ['standard', 30000, 40], ['extended', 60000, 80], ['large', 90000, 120], ['extralarge', 180000, 160],
        ]);
    });

    test.each([
        ['extended', 'extended'], ['large', 'large'], ['huge', 'standard'], [undefined, 'standard'], [3, 'standard'],
    ])('window %j resolves to %j', (value, expected) => {
        expect(getRecentStoryWindow({ recentStoryWindow: value }).key).toBe(expected);
    });

    test.each([
        [1, 1], [2, 2], [3, 3], ['3', 3], [0, 1], [-4, 1], [9, 3], [2.7, 2], ['abc', 2], [undefined, 2], [null, 2], ['', 2],
    ])('Chronicle entries %j resolve to %j', (value, expected) => {
        expect(getChronicleEntryCount({ chronicleEntries: value })).toBe(expected);
    });

    test('the offered counts are 1–3', () => {
        expect([...CHRONICLE_ENTRY_OPTIONS]).toEqual([1, 2, 3]);
    });
});

describe('recent story window', () => {
    test('Standard keeps today\'s 30,000-character budget and excludes the in-flight pair', () => {
        setFakeChat(storyChat(30));
        const recent = collectRecentMessagesForPlan();
        expect(recent.window).toBe('standard');
        expect(recent.chars).toBeLessThanOrEqual(30000);
        expect(recent.text).not.toContain('IN FLIGHT');
        expect(recent.text.endsWith('a')).toBe(true);
        expect(getRecentMessagesForPlan()).toBe(recent.text);
        // ~3,800 characters per exchange: about seven exchanges fit.
        expect(recent.messages).toBeGreaterThanOrEqual(14);
        expect(recent.messages).toBeLessThanOrEqual(16);
    });

    test('Extended and Large read roughly two and three times as much', () => {
        setFakeChat(storyChat(40));
        const standard = collectRecentMessagesForPlan({ recentStoryWindow: 'standard' });
        const extended = collectRecentMessagesForPlan({ recentStoryWindow: 'extended' });
        const large = collectRecentMessagesForPlan({ recentStoryWindow: 'large' });
        expect(extended.chars).toBeLessThanOrEqual(60000);
        expect(large.chars).toBeLessThanOrEqual(90000);
        expect(extended.messages).toBeGreaterThanOrEqual(standard.messages * 2 - 1);
        expect(large.messages).toBeGreaterThanOrEqual(standard.messages * 3 - 2);
        // Large is not held back by Standard's 40-message cap.
        expect(large.messages).toBeGreaterThan(40);
        expect(large.text.endsWith(standard.text)).toBe(true);
    });

    test('the message cap still bounds a chat of very short messages', () => {
        setFakeChat(storyChat(100, { userChars: 20, replyChars: 20 }));
        expect(collectRecentMessagesForPlan({ recentStoryWindow: 'standard' }).messages).toBe(40);
        expect(collectRecentMessagesForPlan({ recentStoryWindow: 'extended' }).messages).toBe(80);
        expect(collectRecentMessagesForPlan({ recentStoryWindow: 'large' }).messages).toBe(120);
    });

    test('stripped trackers do not count against the window', () => {
        const tracker = `<details><summary>Scene tracker</summary>${'t'.repeat(1100)}</details>`;
        setFakeChat(storyChat(20).map(message => (message.is_user ? message : { ...message, mes: `${message.mes}${tracker}` })));
        const recent = collectRecentMessagesForPlan();
        expect(recent.text).not.toContain('Scene tracker');
        expect(recent.messages).toBeGreaterThanOrEqual(14);
    });

    test('the saved setting reaches both full-plan and single-arc prompts', () => {
        setFakeChat(storyChat(40));
        saveSettings({ recentStoryWindow: 'extended' });
        const arc = { title: 'Arc', body: '', section: 'emerging', beats: [] };
        const targeted = buildTargetedUserPrompt('rework', arc);
        const recentBlock = targeted.match(/<recent_stable_messages>([\s\S]*?)<\/recent_stable_messages>/)[1];
        expect(recentBlock.length).toBeGreaterThan(30000);
        expect(recentBlock.length).toBeLessThanOrEqual(60000);
        expect(getRecentMessagesForPlan().length).toBe(recentBlock.length);
    });
});

describe('Chronicle planner context', () => {
    test('no store or no usable entry gives no context', () => {
        expect(buildChroniclePlannerContext(undefined, 2)).toEqual({ text: '', entries: 0, omitted: 0 });
        expect(buildChroniclePlannerContext({ snapshots: [entry('a', 1, '   ')] }, 2)).toEqual({ text: '', entries: 0, omitted: 0 });
    });

    test('one entry is sent exactly as before, with no label', () => {
        const data = { snapshots: [entry('a', 1, 'First stretch.'), entry('b', 2, ' Second stretch. ')] };
        expect(buildChroniclePlannerContext(data, 1)).toEqual({ text: 'Second stretch.', entries: 1, omitted: 0 });
    });

    test('several entries are the newest ones, oldest first and labelled', () => {
        const data = { snapshots: [entry('a', 1, 'FIRST'), entry('b', 2, 'SECOND'), entry('c', 3, 'THIRD')] };
        const two = buildChroniclePlannerContext(data, 2);
        expect(two.entries).toBe(2);
        expect(two.text).not.toContain('FIRST');
        expect(two.text.indexOf('SECOND')).toBeLessThan(two.text.indexOf('THIRD'));
        expect(two.text).toContain('### Chronicle entry 1 of 2\nSECOND');
        expect(two.text).toContain('### Chronicle entry 2 of 2 (most recent)\nTHIRD');
        expect(buildChroniclePlannerContext(data, 3).entries).toBe(3);
        // Fewer entries than asked for: all of them, still labelled.
        expect(buildChroniclePlannerContext({ snapshots: data.snapshots.slice(0, 2) }, 3).entries).toBe(2);
    });

    test('entries are ordered by the story they cover, not by when they were created', () => {
        // A consolidation of b+d sits in b's display slot but covers through d,
        // so it, not c, is the most recent entry.
        const merged = entry('m', 2, 'MERGED B+D', { _consolidatedFrom: ['b', 'd'] });
        const data = {
            snapshots: [entry('a', 1, 'A'), merged, entry('c', 3, 'C')],
            _deletedBin: [entry('b', 2, 'B'), entry('d', 4, 'D')],
        };
        expect(chronicleTimelineOrder(data.snapshots, data._deletedBin).map(e => e.id)).toEqual(['a', 'c', 'm']);
        expect(buildChroniclePlannerContext(data, 1).text).toBe('MERGED B+D');
        const two = buildChroniclePlannerContext(data, 2).text;
        expect(two.indexOf('\nC')).toBeLessThan(two.indexOf('MERGED B+D'));
    });

    // Sizes measured in a tester's chats: entries run about 6.3 characters per
    // word. A 744-word regular entry was 4,726 characters; a 1,821-word
    // consolidated entry was 11,552.
    const words = count => Array.from({ length: count }, (_, i) => `w${i % 10}xxxx`).join(' ');

    test('real entry sizes fit: an ordinary entry plus a large consolidated one', () => {
        const consolidated = words(1821);
        const regular = words(744);
        expect(consolidated.length).toBeGreaterThan(11000);
        const data = { snapshots: [entry('m', 1, `MERGED ${consolidated}`), entry('r', 2, `RECENT ${regular}`)] };
        const result = buildChroniclePlannerContext(data, 2);
        expect(result).toMatchObject({ entries: 2, omitted: 0 });
        expect(result.text).toMatch(/MERGED[\s\S]*RECENT/);
    });

    test('three 800-word entries all fit', () => {
        const data = { snapshots: ['a', 'b', 'c'].map((id, i) => entry(id, i + 1, `${id.toUpperCase()} ${words(800)}`)) };
        expect(buildChroniclePlannerContext(data, 3)).toMatchObject({ entries: 3, omitted: 0 });
    });

    test("the per-entry limit clears Chronicle's own entry word limit", () => {
        expect(MAX_ENTRY_WORD_COUNT * 6.5).toBeLessThanOrEqual(PLANNER_CHRONICLE_MAX_ENTRY_CHARS);
    });

    test('an older entry over the limit is left out whole, with everything older, and the gap is stated', () => {
        const huge = 'x'.repeat(PLANNER_CHRONICLE_MAX_ENTRY_CHARS + 1);
        const data = { snapshots: [entry('a', 1, 'OLDEST'), entry('b', 2, huge), entry('c', 3, 'NEWEST')] };
        const result = buildChroniclePlannerContext(data, 3);
        expect(result).toMatchObject({ entries: 1, omitted: 2 });
        expect(result.text).toContain('NEWEST');
        expect(result.text).not.toContain('xxx');
        // Selection stops at the first entry that does not fit: no skipping over it.
        expect(result.text).not.toContain('OLDEST');
        expect(result.text).toContain('[2 older chronicle entries were left out');
    });

    test('the newest entry is always sent whole, however long', () => {
        const huge = 'y'.repeat(PLANNER_CHRONICLE_MAX_ENTRY_CHARS * 2);
        expect(buildChroniclePlannerContext({ snapshots: [entry('a', 1, huge)] }, 1).text).toBe(huge);
        const result = buildChroniclePlannerContext({ snapshots: [entry('a', 1, 'OLDER'), entry('b', 2, huge)] }, 2);
        expect(result).toMatchObject({ entries: 2, omitted: 0 });
        expect(result.text).toContain(huge);
        expect(result.text).toContain('OLDER');
    });

    test('the full-plan prompt sends the chosen entries with a lead that fits the count', () => {
        seedChronicle([entry('a', 1, 'Mara swore an oath to the guild.'), entry('b', 2, 'The harbour fire was set on purpose.')]);
        const two = buildUserPrompt('story');
        expect(two).toContain('<recent_chronicle>[The most recent chronicle summaries, oldest first.');
        expect(two).toContain('Mara swore an oath to the guild.');
        expect(two).toContain('The harbour fire was set on purpose.');

        saveSettings({ chronicleEntries: 1 });
        const one = buildUserPrompt('story');
        expect(one).toContain('<recent_chronicle>[The most recent chronicle summary of events so far.');
        expect(one).not.toContain('Mara swore an oath');
        expect(one).toContain('The harbour fire was set on purpose.');
    });

    test('a custom template\'s {{lastChronicle}} receives the chosen entries', () => {
        seedChronicle([entry('a', 1, 'OLD OATH'), entry('b', 2, 'NEW FIRE')]);
        saveSettings({ customUserPrompt: 'CUSTOM {{lastChronicle}} {{chatHistory}}' });
        const prompt = buildUserPrompt('story');
        expect(prompt).toContain('OLD OATH');
        expect(prompt).toContain('NEW FIRE');
    });

    test('the single-arc prompt reads the same setting', () => {
        seedChronicle([entry('a', 1, 'FIRST'), entry('b', 2, 'SECOND'), entry('c', 3, 'THIRD')]);
        saveSettings({ chronicleEntries: 3 });
        const prompt = buildTargetedUserPrompt('develop', { title: 'Arc', body: '', section: 'emerging', beats: [] });
        expect(prompt).toContain('<recent_chronicle>');
        expect(prompt).not.toContain('<latest_chronicle>');
        expect(prompt).toMatch(/FIRST[\s\S]*SECOND[\s\S]*THIRD/);
    });
});

describe('a generated plan reports the context it sent', () => {
    test('request diagnostics and the console carry the window and Chronicle counts', async () => {
        setFakeChat(storyChat(30));
        seedChronicle([entry('a', 1, 'OLD OATH'), entry('b', 2, 'NEW FIRE')]);
        saveSettings({ apiUrl: 'https://example.test', modelName: 'test-model', recentStoryWindow: 'extended' });
        const api = vi.fn(() => [
            '## Immediate Hooks',
            '- Ledger proof — Mara identifies the forged signature.',
            '- Customs witness — an established clerk confirms the archive entry.',
            '- Sealed warning — a familiar ally finds a matching counterfeit mark.',
        ].join('\n'));
        setFakeApi(api);
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});

        await expect(generatePlan(false)).resolves.not.toBeNull();

        const [call] = api.mock.calls[0];
        const expected = collectRecentMessagesForPlan();
        expect(call.requestDiagnostics).toMatchObject({
            recentStoryWindow: 'extended',
            recentStoryMessages: expected.messages,
            recentStoryChars: expected.chars,
            chronicleEntries: 2,
        });
        expect(expected.chars).toBeGreaterThan(30000);
        expect(call.userContent).toContain('OLD OATH');
        expect(log.mock.calls.flat().join('\n')).toContain(`recent story: ${expected.messages} messages`);
    });
});

describe('settings panel', () => {
    test('shows the defaults, saves new choices and re-renders them', () => {
        document.body.innerHTML = `<div id="planner">${render()}</div>`;
        state.modal = document.getElementById('planner');
        wireEvents();
        const windowSelect = state.modal.querySelector('#sp-recent-story-window');
        const entriesSelect = state.modal.querySelector('#sp-chronicle-entries');
        expect(windowSelect.value).toBe('standard');
        expect(entriesSelect.value).toBe('2');
        expect(windowSelect.textContent).toContain('Large — 90k characters, ~22k tokens');
        expect([...entriesSelect.options].map(option => option.value)).toEqual(['1', '2', '3']);

        windowSelect.value = 'large';
        entriesSelect.value = '3';
        state.modal.querySelector('#sp-save-settings').click();
        expect(getSettings()).toMatchObject({ recentStoryWindow: 'large', chronicleEntries: 3 });

        document.body.innerHTML = render();
        expect(document.getElementById('sp-recent-story-window').value).toBe('large');
        expect(document.getElementById('sp-chronicle-entries').value).toBe('3');
    });
});
