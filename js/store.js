window.KukuStore = (() => {
    const NORMAL_KEY = 'kuku:learning:v1', DIAGNOSTIC_KEY = 'kuku:diagnostics:learning:v1';
    const diagnostic = window.location?.hash === '#diagnostics';
    const KEY = diagnostic ? DIAGNOSTIC_KEY : NORMAL_KEY;
    let available = true, state, pending = null, resetDone = false, conflicted = false, invalid = false;
    let snapshot, sourceSnapshot, snapshotKnown = false, generation = null, lastState;
    function parse(raw) {
        if (raw === null) return null;
        const value = JSON.parse(raw);
        if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1)
            throw Error('Unrecognized saved record');
        if (Object.hasOwn(value, 'resetGeneration') && (typeof value.resetGeneration !== 'string' || !value.resetGeneration) ||
            Object.hasOwn(value, 'reset') && (value.reset !== true || !value.resetGeneration ||
                Object.keys(value).some(k => !['version', 'reset', 'resetGeneration'].includes(k))))
            throw Error('Unrecognized reset marker');
        // Missing legacy fields still migrate through restore(), but gross structural
        // damage must not be silently normalized into a record that can overwrite it.
        const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
        const badObject = (o, keys) => keys.some(k => Object.hasOwn(o, k) && !object(o[k]));
        const badArray = (o, keys) => keys.some(k => Object.hasOwn(o, k) && !Array.isArray(o[k]));
        if (badObject(value, ['problems', 'days', 'settings', 'rewards']) ||
            badArray(value, ['introduced', 'ordered', 'descended']) ||
            value.rewards && (Object.hasOwn(value.rewards, 'version') && value.rewards.version !== 1 ||
                badObject(value.rewards, ['days', 'bests', 'legacyBests', 'trail'])))
            throw Error('Unrecognized saved record structure');
        return value;
    }
    let raw;
    try {
        snapshot = localStorage.getItem(KEY);
        sourceSnapshot = diagnostic ? localStorage.getItem(NORMAL_KEY) : snapshot;
        snapshotKnown = true;
        // A diagnostic session copies the normal record rather than restoring its
        // disposable copy. Its own exact snapshot is still checked for stale writes.
        raw = parse(sourceSnapshot);
        generation = typeof raw?.resetGeneration === 'string' ? raw.resetGeneration : null;
        state = KukuLearning.restore(raw?.reset === true ? null : raw);
        state.rewards = KukuRewards.restore(raw?.reset === true ? null : raw?.rewards, state);
    }
    catch (_) {
        state = KukuLearning.fresh();
        state.rewards = KukuRewards.fresh();
        available = false;
        invalid = snapshotKnown;
    }
    if (!raw?.settings && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        state.settings.motion = 0;
    // Keep the exact stored bytes for detecting a stale writer, and a separate snapshot
    // of the restored in-memory state for skipping writes by an untouched tab.
    lastState = JSON.stringify(state);
    function cancelPending() {
        if (pending === null) return;
        if (window.cancelIdleCallback) window.cancelIdleCallback(pending); else clearTimeout(pending);
        pending = null;
    }
    function conflict() {
        conflicted = true;
        available = false;
        cancelPending();
        return false;
    }
    function checkCurrent() {
        if (resetDone) return true;
        if (conflicted || !snapshotKnown) return false;
        try {
            if (localStorage.getItem(KEY) !== snapshot ||
                diagnostic && localStorage.getItem(NORMAL_KEY) !== sourceSnapshot)
                return conflict();
            return true;
        }
        catch (_) {
            available = false;
            return false;
        }
    }
    function queueSave(done) {
        if (resetDone || conflicted) { done?.(); return; }
        if (pending !== null) return;
        const flush = () => { pending = null; save(); done?.(); };
        pending = window.requestIdleCallback ? window.requestIdleCallback(flush, { timeout: 700 }) : setTimeout(flush, 80);
    }
    function save() {
        if (resetDone) return available;
        const measured = window.KukuDiagnostics?.begin('store.save');
        cancelPending();
        try {
            if (!checkCurrent() || invalid) return false;
            KukuRewards.syncCalendar(state);
            const dates = Object.keys(state.days).sort();
            dates.slice(0, Math.max(0, dates.length - 90)).forEach(d => delete state.days[d]);
            const serialized = JSON.stringify(state);
            if (serialized !== lastState) {
                // Recheck immediately before replacing the record. This detects sequential
                // stale writes, not a transactional compare-and-swap across browser processes.
                if (!checkCurrent()) return false;
                const value = generation === null ? serialized : JSON.stringify({ ...state, resetGeneration: generation });
                localStorage.setItem(KEY, value);
                snapshot = value;
                lastState = serialized;
            }
            available = true;
            return true;
        }
        catch (_) {
            available = false;
            return false;
        }
        finally { measured?.(); }
    }
    function reset() {
        if (resetDone) return true;
        // The diagnostic copy is disposable; it must never erase the real record.
        if (diagnostic || !checkCurrent()) return false;
        cancelPending();
        try {
            // The tiny empty marker contains no learning data. Retaining a new generation
            // on subsequent saves also prevents a stale tab from reviving an erased record
            // when both pre-reset and post-reset learning states happen to be identical.
            const id = window.crypto?.randomUUID?.() || (Date.now().toString(36) + '-' + Math.random().toString(36) + '-' + Math.random().toString(36));
            localStorage.removeItem(DIAGNOSTIC_KEY);
            if (!checkCurrent()) return false;
            localStorage.setItem(NORMAL_KEY, JSON.stringify({ version: 1, reset: true, resetGeneration: id }));
            resetDone = true;
            available = true;
            return true;
        }
        catch (_) {
            available = false;
            return false;
        }
    }
    return { get state() { return state; }, get available() { return available; },
        get conflicted() { return conflicted; }, get invalid() { return invalid; }, get diagnostic() { return diagnostic; },
        checkCurrent, save, queueSave, reset };
})();
