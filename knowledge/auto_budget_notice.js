/** One guard-refusal toast per call type/chat, rearmed by a successful run. */
import { notify } from '../core/index.js';
import { captureScope } from '../core/scope.js';

const refusals = new Set();
function key(type, scope) {
    return `${scope.identity.key}|${type}`;
}

export function clearAutoBudgetRefusal(type, scope = captureScope()) {
    refusals.delete(key(type, scope));
}

export function notifyAutoBudgetRefusal(type, error, scope = captureScope()) {
    if (!error?._isInputBudgetError) return false;
    const id = key(type, scope);
    if (!refusals.has(id)) {
        refusals.add(id);
        notify('Knowledge Tracker', `Auto ${type} refused by the input budget: ${error.message}`, 'error');
    }
    return true;
}