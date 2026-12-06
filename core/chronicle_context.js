/**
 * core/chronicle_context.js — Chronicle entries in story order, for planner
 * prompts. Pure: callers pass the Chronicle store they read, so this never
 * touches chat metadata, writes nothing, and imports no feature module.
 */

/** Chat metadata key of the Chronicle store (chronicle/data.js CHRONICLE_KEY). */
export const CHRONICLE_METADATA_KEY = 'session_chronicle_data';

/**
 * The longest OLDER entry the planner will send, in characters. Entries run
 * about 6.3 characters per word: a regular 400–800-word entry is roughly
 * 2,500–5,100 characters, and a consolidated entry measured at 1,821 words
 * was 11,552. This clears Chronicle's own 2,000-word entry limit
 * (MAX_ENTRY_WORD_COUNT, ~13,000 characters; a test pins the two) with room
 * to spare, so ordinary and consolidated entries both fit. Consolidations
 * are only held to 1.5× their sources' length, so an unusually large merge
 * or a pasted manual entry can still exceed it; that one is left out whole
 * rather than crowding the request. The newest entry is always sent whole,
 * as the single-entry context always was.
 */
export const PLANNER_CHRONICLE_MAX_ENTRY_CHARS = 16000;

// When an entry's coverage ends. A consolidated entry takes its EARLIEST
// source's createdAt (its display slot) but covers through its LATEST source,
// so it ranks by the newest source it merged. The trash keeps every live
// consolidation's sources, nested merges included (retainChronicleTrash).
function coveredThroughMs(entry, trashById, seen = new Set()) {
    const created = new Date(entry?.createdAt).getTime();
    let latest = Number.isFinite(created) ? created : -Infinity;
    for (const id of Array.isArray(entry?._consolidatedFrom) ? entry._consolidatedFrom : []) {
        const source = trashById.get(id);
        if (!source || seen.has(id)) continue;
        seen.add(id);
        latest = Math.max(latest, coveredThroughMs(source, trashById, seen));
    }
    return latest;
}

/**
 * Entries oldest first by when their coverage ends: the order World State
 * reads "newest" from. Message indices cannot order entries, because
 * condensing (ILS summaries) and bulk deletes renumber the chat, so every entry
 * written afterwards records lower indices than the older ones.
 *
 * @param {object[]} snapshots the Chronicle's entries
 * @param {object[]} [deletedBin] the Chronicle trash (consolidation sources)
 * @returns {object[]} the same entry objects, oldest coverage first
 */
export function chronicleTimelineOrder(snapshots, deletedBin = []) {
    const trash = Array.isArray(deletedBin) ? deletedBin : [];
    const trashById = new Map(trash.map(entry => [entry?.id, entry]));
    return (Array.isArray(snapshots) ? snapshots : [])
        .map((entry, position) => ({ entry, position, at: coveredThroughMs(entry, trashById) }))
        // Ties keep list order. Compared explicitly: -Infinity - -Infinity is NaN.
        .sort((a, b) => (a.at === b.at ? a.position - b.position : a.at < b.at ? -1 : 1))
        .map(item => item.entry);
}

/**
 * The newest `count` Chronicle entries for a planner prompt, oldest first.
 *
 * Entries are non-overlapping (each covers the messages since the one before
 * it), so every extra entry reaches further back in the story. Selection runs
 * newest first: the newest entry always goes in whole; each older one goes in
 * whole if it is within PLANNER_CHRONICLE_MAX_ENTRY_CHARS, and the walk stops
 * at the first that is not, so the entries sent are always consecutive.
 *
 * @param {object|null|undefined} chronicleData the chat's Chronicle store
 * @param {number} count how many entries were asked for (at least 1)
 * @returns {{ text: string, entries: number, omitted: number }}
 *   `text` is '' when there is no usable entry. A single entry is its text
 *   exactly; several are labelled so the model can tell them apart.
 */
export function buildChroniclePlannerContext(chronicleData, count = 1) {
    const wanted = Math.max(1, Math.floor(Number(count)) || 1);
    const data = chronicleData && typeof chronicleData === 'object' ? chronicleData : {};
    const usable = chronicleTimelineOrder(data.snapshots, data._deletedBin)
        .map(entry => (typeof entry?.text === 'string' ? entry.text.trim() : ''))
        .filter(Boolean);
    if (!usable.length) return { text: '', entries: 0, omitted: 0 };

    const candidates = usable.slice(-wanted).reverse();
    const picked = [];
    for (const text of candidates) {
        if (picked.length && text.length > PLANNER_CHRONICLE_MAX_ENTRY_CHARS) break;
        picked.push(text);
    }
    const omitted = candidates.length - picked.length;
    picked.reverse();

    if (picked.length === 1 && !omitted) return { text: picked[0], entries: 1, omitted: 0 };
    const sections = picked.map((text, index) => {
        const label = `### Chronicle entry ${index + 1} of ${picked.length}${index === picked.length - 1 ? ' (most recent)' : ''}`;
        return `${label}\n${text}`;
    });
    if (omitted) {
        sections.unshift(`[${omitted} older chronicle entr${omitted === 1 ? 'y was' : 'ies were'} left out to keep this context within its length limit.]`);
    }
    return { text: sections.join('\n\n---\n\n'), entries: picked.length, omitted };
}
