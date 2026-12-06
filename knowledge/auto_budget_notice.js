/**
 * One guard-refusal toast per call type/chat. A call type that runs per subject
 * (State update runs once per tracked entity) stays latched until every
 * refused subject has succeeded again, so a sibling's success cannot rearm it.
 */
import { notify } from '../core/index.js';
import { captureScope } from '../core/scope.js';

const refusals = new Map();
function key(type, scope) {
    return `${scope.identity.key}|${type}`;
}

export function clearAutoBudgetRefusal(type, scope = captureScope(), subject = '') {
    const id = key(type, scope);
    const subjects = refusals.get(id);
    if (!subjects) return;
    subjects.delete(subject);
    if (!subjects.size) refusals.delete(id);
}

export function notifyAutoBudgetRefusal(type, error, scope = captureScope(), subject = '') {
    if (!error?._isInputBudgetError) return false;
    const id = key(type, scope);
    let subjects = refusals.get(id);
    if (!subjects) {
        refusals.set(id, subjects = new Set());
        const target = subject ? ` for "${subject}"` : '';
        notify('Knowledge Tracker', `Auto ${type}${target} refused by the input budget: ${error.message}`, 'error');
    }
    subjects.add(subject);
    return true;
}
