/** @vitest-environment jsdom */
import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import { resetCoreStubs, setFakeApi } from './stubs/core.js';
import { getEvidenceFile, saveEvidenceMap } from '../knowledge/evidence.js';
import { saveSettings } from '../knowledge/settings.js';
import { _clearCacheForTests, _setCacheForTests } from '../knowledge/store.js';
import { refreshOpenGrowthModal } from '../knowledge/render.js';

beforeEach(() => {
    resetCoreStubs();
    _clearCacheForTests();
    saveSettings({ scope: 'global', apiUrl: 'https://example.test', modelName: 'test' });
    _setCacheForTests('Knowledge Tracker', { registry: { Mara: { uid: 7, type: 'major' } } });
    const file = getEvidenceFile('Mara');
    file.consolidated = [1, 2].map(n => ({ id: `con-00${n}`, category: 'trait', claim: `Watches <${n}>`, sources: [] }));
    saveEvidenceMap();
    document.body.innerHTML = '<div id="kt-growth-modal" data-npc="Mara"><div class="kt-growth-content"></div><div class="mwt-modal-statusbar"><span class="mwt-status" role="status"></span></div></div>';
    setFakeApi(() => JSON.stringify({ merges: [{ ids: ['con-001', 'con-002'], claim: 'Watches <carefully>', confidence: 'medium' }] }));
});
afterEach(() => { document.body.innerHTML = ''; _clearCacheForTests(); vi.restoreAllMocks(); });

test('review is reject-by-default, escapes text, applies only approval, and exposes Unmerge', async () => {
    await refreshOpenGrowthModal('Mara');
    document.querySelector('#kt-growth-merge').click();
    await vi.waitFor(() => expect(document.querySelector('#kt-growth-merge-review')).not.toBeNull());
    expect(getEvidenceFile('Mara').consolidated).toHaveLength(2);
    expect(document.querySelector('[value="reject"]').checked).toBe(true);
    expect(document.querySelector('#kt-growth-merge-review').textContent).toContain('Watches <carefully>');
    expect(document.querySelector('carefully')).toBeNull();
    document.querySelector('[value="accept"]').click();
    document.querySelector('[data-merge-apply]').click();
    await vi.waitFor(() => expect(document.querySelector('.kt-growth-con-unmerge-btn')).not.toBeNull());
    expect(getEvidenceFile('Mara').consolidated).toHaveLength(1);
    document.querySelector('.kt-growth-con-unmerge-btn').click();
    await vi.waitFor(() => expect(getEvidenceFile('Mara').consolidated).toHaveLength(2));
});

test('consolidated inline edits save to the correct tier and disable merging', async () => {
    await refreshOpenGrowthModal('Mara');
    const editor = document.querySelector('.kt-growth-obs-claim');
    editor.textContent = 'Hand-authored watch';
    editor.dispatchEvent(new Event('blur'));
    await vi.waitFor(() => expect(getEvidenceFile('Mara').consolidated[0].editedAt).toBeTypeOf('number'));
    expect(getEvidenceFile('Mara').consolidated[0].claim).toBe('Hand-authored watch');
    expect(document.querySelector('#kt-growth-merge').disabled).toBe(true);
});

test.each(['.kt-growth-con-del-btn', '.kt-growth-con-expand-btn'])('%s immediately updates merge eligibility', async selector => {
    vi.stubGlobal('confirm', () => true);
    try {
        await refreshOpenGrowthModal('Mara');
        expect(document.querySelector('#kt-growth-merge').disabled).toBe(false);
        document.querySelector(selector).click();
        await vi.waitFor(() => expect(document.querySelector('#kt-growth-merge').disabled).toBe(true));
        expect(getEvidenceFile('Mara').consolidated).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
});

test('focusing and blurring unchanged text keeps claims eligible for merge proposals', async () => {
    const before = structuredClone(getEvidenceFile('Mara'));
    const api = vi.fn(() => JSON.stringify({ merges: [{ ids: ['con-001', 'con-002'], claim: 'Watches carefully', confidence: 'medium' }] }));
    setFakeApi(api);
    await refreshOpenGrowthModal('Mara');
    const editor = document.querySelector('.kt-growth-obs-claim');
    editor.focus();
    expect(document.activeElement).toBe(editor);
    editor.blur();
    // Flush the asynchronous blur handler's dynamic import before checking.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(getEvidenceFile('Mara')).toEqual(before);
    await refreshOpenGrowthModal('Mara');
    expect(document.querySelector('#kt-growth-merge').disabled).toBe(false);
    document.querySelector('#kt-growth-merge').click();
    await vi.waitFor(() => expect(document.querySelector('#kt-growth-merge-review')).not.toBeNull());
    expect(api).toHaveBeenCalledOnce();
    expect(getEvidenceFile('Mara')).toEqual(before);
});

const original = n => ({ id: `con-00${n}`, category: 'trait', claim: `Original ${n}`, sources: [] });
function seedMergedClaim(extra = {}) {
    const file = getEvidenceFile('Mara');
    file.consolidated.push({ id: 'con-010', category: 'trait', claim: 'Merged watch', sources: [],
        mergedFrom: [original(8), original(9)], mergedAt: 1, ...extra });
    saveEvidenceMap();
}

test('Unmerge asks before discarding a hand edit of the merged claim', async () => {
    seedMergedClaim({ editedAt: 5 });
    const answers = [false, true];
    const asked = [];
    vi.stubGlobal('confirm', message => { asked.push(message); return answers.shift(); });
    try {
        await refreshOpenGrowthModal('Mara');
        document.querySelector('.kt-growth-con-unmerge-btn').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(asked[0]).toContain('edited its text by hand');
        expect(getEvidenceFile('Mara').consolidated.map(c => c.id)).toContain('con-010');
        document.querySelector('.kt-growth-con-unmerge-btn').click();
        await vi.waitFor(() => expect(getEvidenceFile('Mara').consolidated.map(c => c.id)).toEqual(['con-001', 'con-002', 'con-008', 'con-009']));
    } finally { vi.unstubAllGlobals(); }
});

test('Unmerge of an unedited merged claim does not ask', async () => {
    seedMergedClaim();
    const confirmSpy = vi.fn(() => false);
    vi.stubGlobal('confirm', confirmSpy);
    try {
        await refreshOpenGrowthModal('Mara');
        document.querySelector('.kt-growth-con-unmerge-btn').click();
        await vi.waitFor(() => expect(getEvidenceFile('Mara').consolidated.map(c => c.id)).not.toContain('con-010'));
        expect(confirmSpy).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
});

test('an open merge review and its choices survive the window refreshing', async () => {
    seedMergedClaim();
    await refreshOpenGrowthModal('Mara');
    document.querySelector('#kt-growth-merge').click();
    await vi.waitFor(() => expect(document.querySelector('#kt-growth-merge-review')).not.toBeNull());
    document.querySelector('[value="accept"]').click();
    // Unmerge refreshes the whole content area.
    document.querySelector('.kt-growth-con-unmerge-btn').click();
    await vi.waitFor(() => expect(document.querySelector('.kt-growth-con-unmerge-btn')).toBeNull());
    const panel = document.querySelector('#kt-growth-merge-review');
    expect(panel).not.toBeNull();
    expect(panel.nextElementSibling?.classList.contains('kt-growth-evidence')).toBe(true);
    expect(document.querySelector('[value="accept"]').checked).toBe(true);
    document.querySelector('[data-merge-apply]').click();
    await vi.waitFor(() => expect(document.querySelector('#kt-growth-merge-review')).toBeNull());
    expect(getEvidenceFile('Mara').consolidated.find(c => c.mergedFrom)?.mergedFrom.map(c => c.id)).toEqual(['con-001', 'con-002']);
});

test('blank inline edits restore the saved text without removing evidence', async () => {
    await refreshOpenGrowthModal('Mara');
    const before = structuredClone(getEvidenceFile('Mara'));
    const editor = document.querySelector('.kt-growth-obs-claim');
    const text = editor.textContent;
    editor.textContent = ' ';
    editor.dispatchEvent(new Event('blur'));
    await vi.waitFor(() => expect(editor.textContent).toBe(text));
    expect(getEvidenceFile('Mara')).toEqual(before);
});