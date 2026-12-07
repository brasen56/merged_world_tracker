/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, test } from 'vitest';
import { resetCoreStubs, useRealApiSettingsFields } from './stubs/core.js';
import { getSettings, saveSettings, showKnowledgeSettings } from '../knowledge/settings.js';
import { state } from '../knowledge/state.js';

beforeEach(() => {
    resetCoreStubs();
    useRealApiSettingsFields();
    document.body.innerHTML = '<div id="knowledge-settings"></div>';
    state.npcsContentEl = document.querySelector('#knowledge-settings');
});
afterEach(() => { state.npcsContentEl = null; document.body.innerHTML = ''; });

test.each(['', 'profile-1'])('context control works in custom/profile mode (%s) and updates the allowance', profile => {
    saveSettings({ connectionProfileId: profile, contextLimit: 32768, maxTokens: 8000 });
    showKnowledgeSettings();
    const input = document.querySelector('#kt-cfg-context-limit');
    const output = document.querySelector('#kt-cfg-max-tokens');
    const hint = document.querySelector('#kt-cfg-input-allowance');
    expect(output.nextElementSibling.htmlFor).toBe(input.id);
    expect(input.value).toBe('32768');
    expect(input.style.display).not.toBe('none');
    expect(hint.textContent).toContain('21,491 tokens');
    output.value = '4000';
    output.dispatchEvent(new Event('input'));
    expect(hint.textContent).toContain('25,491 tokens');
    input.value = '0';
    input.dispatchEvent(new Event('input'));
    expect(hint.textContent).toContain('disabled');
    input.value = '1024';
    input.dispatchEvent(new Event('input'));
    expect(hint.textContent).toContain('reserve and margin alone exceed');
});

test('saving preserves the manual context limit', () => {
    showKnowledgeSettings();
    document.querySelector('#kt-cfg-context-limit').value = '32768';
    document.querySelector('#kt-save-settings').click();
    expect(getSettings().contextLimit).toBe(32768);
});