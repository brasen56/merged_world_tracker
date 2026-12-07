/**
 * story_planner/settings.js — Settings constants and manager.
 *
 * Leaf module — no imports from other story_planner modules.
 */

import { createSettingsManager } from '../core/index.js';

// ─── Settings ────────────────────────────────────────────────────────────────

export const SETTINGS_KEY = 'mwt_story_planner';

export const { getSettings, saveSettings, hasValidSettings } = createSettingsManager({
    settingsKey: SETTINGS_KEY,
    defaults: {
        // Diagnostics (Phase 6): stamps this module's key onto API telemetry
        // (core/api.js apiModule() → captureApiCall) so per-module views — the
        // Health tab's last-run column,
        // MWT.diagnostics.lastApiCall('story_planner') — actually key on it
        // instead of everything landing under 'api'.
        module: 'story_planner',
        connectionProfileId: '',
        apiUrl: '',
        apiKey: '',
        modelName: '',
        maxTokens: 2000,
        temperature: 0.6,
        topP: 1.0,
        frequencyPenalty: 0,
        presencePenalty: 0,
        customHeaders: '',
        customSystemPrompt: '',
        customUserPrompt: '',
        injectionDepth: 4,
        injectMode: 'all',
        enforcement: 'proactive',
        arcCount: 10,
        autoInterval: 10,
        injectEnabled: true,
        autoEnabled: false,
        includeLedger: true,
        recentStoryWindow: 'standard',
        chronicleEntries: 2,
    },
    logPrefix: '[MWT:StoryPlanner]',
});

// ─── Planner context size ────────────────────────────────────────────────────

/**
 * How much recent chat the planner reads. Characters are counted after
 * trackers and other non-narrative blocks are stripped. Token figures assume
 * about 4 characters per token of English prose. The message cap only guards
 * against a chat of very short messages; the character budget is what binds
 * on ordinary replies, so it scales with the budget to keep Large from being
 * silently held at Standard's message count.
 */
export const RECENT_STORY_WINDOWS = Object.freeze([
    Object.freeze({ key: 'standard', label: 'Standard', chars: 30000, messages: 40, tokens: '~7.5k' }),
    Object.freeze({ key: 'extended', label: 'Extended', chars: 60000, messages: 80, tokens: '~15k' }),
    Object.freeze({ key: 'large', label: 'Large', chars: 90000, messages: 120, tokens: '~22k' }),
    Object.freeze({ key: 'extralarge', label: 'Extra Large', chars: 180000, messages: 160, tokens: '~30k' }),
]);

/** The saved recent-story window, or Standard for an unknown value. */
export function getRecentStoryWindow(settings = getSettings()) {
    return RECENT_STORY_WINDOWS.find(option => option.key === settings?.recentStoryWindow)
        || RECENT_STORY_WINDOWS[0];
}

export const CHRONICLE_ENTRY_OPTIONS = Object.freeze([1, 2, 3]);
export const DEFAULT_CHRONICLE_ENTRIES = 2;

/** How many recent Chronicle entries the planner reads (1–3, default 2). */
export function getChronicleEntryCount(settings = getSettings()) {
    const value = settings?.chronicleEntries;
    const raw = value === null || value === '' ? NaN : Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_CHRONICLE_ENTRIES;
    const first = CHRONICLE_ENTRY_OPTIONS[0];
    const last = CHRONICLE_ENTRY_OPTIONS[CHRONICLE_ENTRY_OPTIONS.length - 1];
    return Math.min(last, Math.max(first, Math.floor(raw)));
}