import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import * as core from './stubs/core.js';
import { saveSettings } from '../knowledge/settings.js';
import { state, TRACKER_SENTINEL } from '../knowledge/state.js';
import { _clearCacheForTests, _setCacheForTests } from '../knowledge/store.js';
import { runScan, runStateUpdate, runNpcUpdate, runNpcEnrich, runDossierFieldRefresh, getRecentMessages, getRecentMessageLines } from '../knowledge/lorebook.js';
import { runRelationshipExtract } from '../knowledge/relationships.js';
import { createKnowledgeWindow, fitKnowledgeWindow, knowledgeWindowNotice } from '../knowledge/input_budget.js';
import { clearAutoBudgetRefusal, notifyAutoBudgetRefusal } from '../knowledge/auto_budget_notice.js';
import { buildStagingItems, mergeScanResults } from '../knowledge/staging.js';
import { getLastApiCall } from '../core/diagnostics.js';

const entry = '[Dossier] Mara | Human | Watcher\nRole: Watcher';
const calls = [
    ['Scan', () => runScan(), { new_minor: [], new_major: [], update_minor: [], update_major: [] }],
    ['State', () => runStateUpdate('Mara', 8), 'Role: Watcher'],
    ['Update', () => runNpcUpdate('Mara', 7), { fields: {}, new_knowledge: [] }],
    ['Enrich', () => runNpcEnrich('Mara', 7), { fields: {}, new_knowledge: [] }],
    ['Fields', () => runDossierFieldRefresh('Mara', 7, ['role']), { fields: { role: null } }],
    ['Relationships', () => runRelationshipExtract(), { edges: [], stances: [] }],
];
let requests;
beforeEach(() => {
    core.resetCoreStubs();
    vi.stubGlobal('SillyTavern', { getContext: () => ({ chatId: 'part-d-chat', extensionSettings: {} }) });
    _clearCacheForTests();
    saveSettings({ scope: 'global', apiUrl: 'https://example.test', modelName: 'test', contextLimit: 1000, maxTokens: 600 });
    _setCacheForTests('Knowledge Tracker', { registry: { Mara: { uid: 7, type: 'major', entityId: 'mara', aliases: [] } } });
    _setCacheForTests('State Tracker', { stateRegistry: {} });
    state.wiScript = { loadWorldInfo: async () => ({ entries: {
        7: { uid: 7, comment: 'Mara', content: entry },
        8: { uid: 8, comment: `${TRACKER_SENTINEL} Mara`, content: 'Role: Watcher' },
    } }) };
    core.setFakeChat([...Array.from({ length: 50 }, (_, i) => ({ name: 'Mara', mes: `Message ${i}\nwhole message` })), {}, {}]);
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text =>
        [...text.matchAll(/^Mara: Message /gm)].length * 20 + (text.includes('previous_attempt_rejected') || text.includes('previous response') ? 40 : 0));
    requests = [];
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); _clearCacheForTests(); state.wiScript = null; });

test.each(calls)('%s keeps the newest whole messages and returns fit metadata', async (_name, call, reply) => {
    core.setFakeApi(request => { requests.push(request); return typeof reply === 'string' ? reply : JSON.stringify(reply); });
    const result = await call();
    expect(result).toMatchObject({ messagesRequested: 50, messagesUsed: 15, contextDropped: [] });
    expect(requests).toHaveLength(1);
    expect(requests[0].userContent).not.toContain('Message 34\n');
    expect(requests[0].userContent).toContain('Message 35\nwhole message');
    expect(requests[0].userContent).toContain('Message 49\nwhole message');
    expect(requests[0].requestDiagnostics).toMatchObject({ messagesRequested: 50, messagesUsed: 15 });
    expect(knowledgeWindowNotice(result)).toContain('15 of 50');
});

test.each(calls)('%s disabled budget retains its full request text', async (_name, call, reply) => {
    core.setFakeApi(request => { requests.push(request); return typeof reply === 'string' ? reply : JSON.stringify(reply); });
    saveSettings({ contextLimit: 0 });
    await call();
    saveSettings({ contextLimit: 100000 });
    await call();
    expect(requests[1].userContent).toBe(requests[0].userContent);
    expect(requests[0].userContent).toContain(getRecentMessages());
});

test.each(calls)('%s refits its actual second-attempt reminder', async (_name, call, reply) => {
    core.setFakeApi(request => {
        requests.push(request);
        if (requests.length === 1) return _name === 'State' ? '' : '{"invented_key": true}';
        return typeof reply === 'string' ? reply : JSON.stringify(reply);
    });
    const result = await call();
    expect(requests).toHaveLength(2);
    expect(requests[0].requestDiagnostics.messagesUsed).toBe(15);
    expect(requests[1].requestDiagnostics.messagesUsed).toBe(13);
    expect(result.messagesUsed).toBe(13);
    expect(requests[1].userContent).toContain('Mara: Message 37\nwhole message');
    expect(requests[1].userContent).not.toContain('Mara: Message 36\n');
});

test.each([
    ['scan', () => runScan({ trigger: 'auto' })],
    ['state', () => runStateUpdate('Mara', 8, { trigger: 'auto' })],
    ['relationships', () => runRelationshipExtract({ trigger: 'auto' })],
])('auto %s refuses rather than fit below twice its cadence', async (_name, call) => {
    saveSettings({ npcAutoScanEveryN: 10, autoTriggerEveryN: 10, relationshipAutoExtractEveryN: 10 });
    const fetch = vi.fn(); core.setFakeApi(fetch);
    await expect(call()).rejects.toMatchObject({ _isInputBudgetError: true, _noRetry: true });
    expect(fetch).not.toHaveBeenCalled();
});

test('optional context yields chronicle then world state, never mandatory text', async () => {
    vi.spyOn(core, 'estimateTokens').mockImplementation(async text => text.length);
    const window = createKnowledgeWindow(Array(10).fill('m'), { chronicle: 'c'.repeat(400), worldState: 'w'.repeat(400) });
    const text = await window.fit('', (messages, context) => `MANDATORY\n${context.chronicle}${context.worldState}${messages}`);
    expect(text).toContain('MANDATORY');
    expect(window.metadata()).toMatchObject({ messagesUsed: 10, contextDropped: ['chronicle', 'worldState'] });
});

test('retry refits with its exact reminder and cannot enlarge the first window', async () => {
    const window = createKnowledgeWindow(Array.from({ length: 50 }, (_, i) => `Mara: Message ${i}`));
    await window.fit('', text => text);
    expect(window.metadata().messagesUsed).toBe(15);
    const second = await window.fit('', text => `${text}\nprevious response`);
    expect(window.metadata().messagesUsed).toBe(13);
    expect(second).not.toContain('Message 36\n');
    await window.fit('', text => text);
    expect(window.metadata().messagesUsed).toBe(13);
});

test('short chats cap both manual and auto minimum; Growth alias minimum is clamped', async () => {
    const window = createKnowledgeWindow(['Mara: Message 0'], {}, { trigger: 'auto', cadence: 100 });
    await window.fit('', text => text);
    expect(window.metadata().messagesUsed).toBe(1);
    expect(await fitKnowledgeWindow('', 1, () => '', { minimumCount: 99 })).toBe(1);
});

test('list helpers retain multiline messages and Knowledge slot selection', () => {
    expect(getRecentMessageLines().join('\n')).toBe(getRecentMessages());
    expect(core.getRecentMessageLines({ stableHistory: true }).join('\n')).toBe(core.getRecentMessages({ stableHistory: true }));
    core.setFakeChat([{ is_system: true, mes: 'hidden' }, { name: 'Mara', mes: 'visible\nwhole' }, {}, {}]);
    expect(getRecentMessageLines()).toEqual(['', 'Mara: visible\nwhole']);
});

test('scan staging retains a reduction notice even for later review', () => {
    const items = buildStagingItems({ new_minor: [{ name: 'Jonah', description: 'A sailor' }], new_major: [], update_minor: [], update_major: [], messagesRequested: 50, messagesUsed: 22, contextDropped: ['chronicle'] });
    expect(items.length).toBeGreaterThan(0);
    expect(items[0].inputFitNotice).toContain('22 of 50');
    expect(items[0].inputFitNotice).toContain('chronicle left out');
});

test('auto refusal notices dedupe by chat/type and rearm only after success', () => {
    const a = { identity: { key: 'notice-chat-a' } }, b = { identity: { key: 'notice-chat-b' } };
    clearAutoBudgetRefusal('scan', a); clearAutoBudgetRefusal('scan', b); clearAutoBudgetRefusal('state', a);
    const error = Object.assign(new Error('too large'), { _isInputBudgetError: true });
    notifyAutoBudgetRefusal('scan', error, a); notifyAutoBudgetRefusal('scan', error, a);
    notifyAutoBudgetRefusal('state', error, a); notifyAutoBudgetRefusal('scan', error, b);
    expect(core.getFakeNotifications()).toHaveLength(3);
    clearAutoBudgetRefusal('scan', a); notifyAutoBudgetRefusal('scan', error, a);
    expect(core.getFakeNotifications()).toHaveLength(4);
    expect(notifyAutoBudgetRefusal('scan', new Error('network'), a)).toBe(false);
});

test('a sibling success does not rearm a refused state tracker notice', () => {
    const chat = { identity: { key: 'notice-chat-subjects' } };
    const error = Object.assign(new Error('too large'), { _isInputBudgetError: true });
    const before = core.getFakeNotifications().length;
    // Every auto run: Small succeeds, Big is refused — in either order.
    for (let run = 0; run < 3; run++) {
        clearAutoBudgetRefusal('state update', chat, 'Small');
        notifyAutoBudgetRefusal('state update', error, chat, 'Big');
        notifyAutoBudgetRefusal('state update', error, chat, 'Other');
    }
    const toasts = core.getFakeNotifications().slice(before);
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toContain('state update for "Big"');
    // Quiet until every refused tracker has succeeded again.
    clearAutoBudgetRefusal('state update', chat, 'Big');
    notifyAutoBudgetRefusal('state update', error, chat, 'Big');
    expect(core.getFakeNotifications().slice(before)).toHaveLength(1);
    clearAutoBudgetRefusal('state update', chat, 'Big');
    clearAutoBudgetRefusal('state update', chat, 'Other');
    notifyAutoBudgetRefusal('state update', error, chat, 'Big');
    expect(core.getFakeNotifications().slice(before)).toHaveLength(2);
    clearAutoBudgetRefusal('state update', chat, 'Big');
});

test('fitting cannot dispatch an empty suffix after dropping the only narrative message', async () => {
    const window = createKnowledgeWindow(['Mara: Message oversized', ...Array(10).fill('')]);
    vi.spyOn(core, 'estimateTokens').mockImplementation(text => text.includes('oversized') ? 10000 : 1);
    await expect(window.fit('', text => text)).rejects.toMatchObject({ _isInputBudgetError: true, _noRetry: true });
    expect(getLastApiCall('knowledge')).toMatchObject({ mode: 'local', ok: false,
        errorClass: '_isInputBudgetError', requestDiagnostics: { messagesUsed: 11 } });
});

test('minimum suffix includes the newest usable message before dropping optional context', async () => {
    vi.spyOn(core, 'estimateTokens').mockImplementation(text => text.length);
    const window = createKnowledgeWindow(['Mara: narrative'.padEnd(100, '.'), ...Array(10).fill('')], { chronicle: 'c'.repeat(250) });
    const text = await window.fit('', (messages, context) => context.chronicle + messages);
    expect(text).toBe('Mara: narrative'.padEnd(100, '.'));
    expect(window.metadata()).toMatchObject({ messagesUsed: 11, contextDropped: ['chronicle'] });
});

test('an entirely empty window records a local refusal diagnostic', async () => {
    const window = createKnowledgeWindow(['', ''], {}, { trigger: 'manual' });
    await expect(window.fit('', text => text)).rejects.toThrow('No usable recent messages');
    expect(getLastApiCall('knowledge')).toMatchObject({ mode: 'local', ok: false, trigger: 'manual',
        errorClass: '_isInputBudgetError', requestDiagnostics: { messagesRequested: 2, messagesUsed: 2 } });
});

test('disabled budgeting preserves the legacy speaker line for stripped-only messages', async () => {
    saveSettings({ contextLimit: 0 });
    core.setFakeChat([{ name: 'Mara', mes: '<details><summary>Tracker</summary>hidden</details>' }, {}, {}]);
    expect(getRecentMessageLines()).toEqual(['Mara: ']);
    expect(getRecentMessages()).toBe('Mara: ');
    core.setFakeApi(request => { requests.push(request); return '{"new_minor":[],"new_major":[],"update_minor":[],"update_major":[]}'; });
    await runScan();
    expect(requests).toHaveLength(1);
    expect(requests[0].userContent).toContain('Mara: ');
});

test('relationship budgeting sees the full slot count before the legacy character cap', async () => {
    saveSettings({ relationshipAutoExtractEveryN: 10 });
    core.setFakeChat([...Array.from({ length: 50 }, (_, i) => ({ name: 'Mara', mes: i === 43 ? 'x'.repeat(500001) : `Message ${i}` })), {}, {}]);
    vi.spyOn(core, 'estimateTokens').mockImplementation(text => text.includes('x'.repeat(100)) ? 10000 : 1);
    const api = vi.fn(); core.setFakeApi(api);
    await expect(runRelationshipExtract({ trigger: 'auto' })).rejects.toMatchObject({ _isInputBudgetError: true });
    expect(api).not.toHaveBeenCalled();
});

test('rescans retain the fit notice alongside edited and superseded proposal text', () => {
    state.stagingItems = [{ id: 'old', name: 'Mara', uid: 7, type: 'major', proposedContent: 'old text', inputFitNotice: '15 of 50' }];
    mergeScanResults([{ id: 'new', name: 'Mara', uid: 7, type: 'major', proposedContent: 'new text', inputFitNotice: '40 of 50' }], () => {});
    expect(state.stagingItems[0].supersededContent[0]).toMatchObject({ content: 'old text', inputFitNotice: '15 of 50' });
    state.stagingItems[0].edited = true;
    mergeScanResults([{ id: 'next', name: 'Mara', uid: 7, type: 'major', proposedContent: 'next text', inputFitNotice: '50 of 50' }], () => {});
    expect(state.stagingItems[0]).toMatchObject({ proposedContent: 'new text', inputFitNotice: '40 of 50' });
    expect(state.stagingItems[0].supersededContent[0].inputFitNotice).toBe('15 of 50');
    state.stagingItems = [];
});