/* Game records are independent of the spaced-repetition mastery rules. */
(function (root, factory) {
    const api = factory(typeof module === 'object' && module.exports ? require('./learning.js') : root.KukuLearning);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.KukuRewards = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (L) {
    'use strict';
    const MAX_ANSWER_MS = 86400000;
    // The same nine ばらばら facts lose their freshness when repeated: after two misses in a row the home card offers one other round,
    // and after four misses in a day it waits until tomorrow. A daily stop after two misses alone delayed the tests by about a week
    // for a child who sometimes errs (tools/simulate-roadmap.cjs), since the new row's facts were then practised only twice a day.
    const ROW_MISSES_IN_A_ROW = 2;
    const ROW_MISSES_PER_DAY = 4;
    const ROW_LOG_LIMIT = 100;
    const courses = [];
    for (let a = 2; a <= 9; a++) courses.push({ id: `dan-${a}`, dans: [a], title: `${a}のだん`, count: 9, pass: 9 });
    for (let a = 2; a <= 8; a += 2) courses.push({ id: `pair-${a}`, dans: [a, a + 1], title: `${a}・${a + 1}のだん`, count: 10 });
    courses.push({ id: 'final', dans: [2,3,4,5,6,7,8,9], title: '50もん テスト', count: 50, pass: 45, test: true });
    courses.push({ id: 'all-81', dans: [1,2,3,4,5,6,7,8,9], title: '81もん テスト', count: 81, pass: 81, test: true });
    const course = id => courses.find(c => c.id === id);
    const count = (v, max = 1e7) => Number.isInteger(v) && v >= 0 && v <= max ? v : 0;
    const dateOK = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && L.day(new Date(v + 'T12:00:00').getTime()) === v;
    const fresh = () => ({ version: 1, bests: {}, legacyBests: {}, days: {}, trail: { cleared: [], selected: [], mixed: [], rounds: 0, passed: false, passedAll: false }  });
    const emptyDay = () => ({ ms: 0, games: 0, answers: 0, correct: 0, recited: 0, reviewed: 0, finished: 0, bestRoundCorrect: 0, mixRounds: 0, danClears: 0, rowMisses: [], missionVersion: 2, missions: [], reviewKeys: [], seal: false });
    const missionIds = ['play', 'play-three', 'round-correct', 'review', 'recite', 'correct'];
    function restore(raw, learning) {
        const r = fresh();
        if (raw?.version === 1) {
            for (const c of courses) {
                const v = raw.bests?.[c.id];
                if (c.id.startsWith('pair-')) {
                    const old = v?.count === 18 ? v : raw.legacyBests?.[c.id];
                    if (old?.count === 18 && dateOK(old.date)) r.legacyBests[c.id] = {
                        date: old.date, count: 18, score: count(old.score, 18 * 1050), correct: count(old.correct, 18),
                        answerMs: count(old.answerMs, 18 * MAX_ANSWER_MS), runs: count(old.runs)
                    };
                }
                if (!v || !dateOK(v.date) || v.count !== c.count) continue;
                r.bests[c.id] = { score: count(v.score, c.count * (c.count > 60 ? 5050 : c.count > 20 ? 3050 : 1050)), correct: count(v.correct, c.count),
                    answerMs: count(v.answerMs, c.count * MAX_ANSWER_MS), count: c.count, date: v.date, pace: ['first','easy','normal','hard','robot'].includes(v.pace) ? v.pace : null, runs: Math.max(1, count(v.runs)),
                    last: v.last && dateOK(v.last.date) ? { score: count(v.last.score, c.count * (c.count > 60 ? 5050 : c.count > 20 ? 3050 : 1050)), correct: count(v.last.correct, c.count),
                        answerMs: count(v.last.answerMs, c.count * MAX_ANSWER_MS), date: v.last.date, pace: ['first','easy','normal','hard','robot'].includes(v.last.pace) ? v.last.pace : null } : null };
            }
            for (const [date, v] of Object.entries(raw.days || {}).filter(([d]) => dateOK(d)).sort().slice(-730)) {
                if (!v || typeof v !== 'object') continue;
                const d = emptyDay();
                for (const key of ['ms', 'games', 'answers', 'correct', 'recited', 'reviewed', 'finished', 'bestRoundCorrect', 'mixRounds', 'danClears']) d[key] = count(v[key], key === 'ms' ? 86400000 : 1e6);
                d.missionVersion = v.missionVersion === 2 ? 2 : 0;
                d.missions = [...new Set(Array.isArray(v.missions) ? v.missions.filter(id => missionIds.includes(id)) : [])].slice(0, 4);
                d.reviewKeys = [...new Set(Array.isArray(v.reviewKeys) ? v.reviewKeys.filter(id => /^[2-9]x[1-9]$/.test(id)) : [])].slice(0, 72);
                d.rowMisses = Array.isArray(v.rowMisses) ? v.rowMisses.filter(a => a === 0 || Number.isInteger(a) && a >= 2 && a <= 9).slice(-ROW_LOG_LIMIT) : [];
                d.seal = v.seal === true;
                r.days[date] = d;
            }
        }
        const t = raw?.trail;
        if (t) {
            for (const field of ['cleared', 'selected']) r.trail[field] = [...new Set(Array.isArray(t[field]) ? t[field].filter(a => Number.isInteger(a) && a >= 2 && a <= 9) : [])];
            r.trail.mixed = [...new Set(Array.isArray(t.mixed) ? t.mixed.filter(id => /^[2-9]x[1-9]$/.test(id)) : [])];
            r.trail.rounds = count(t.rounds); r.trail.passed = t.passed === true; r.trail.passedAll = t.passedAll === true;
        }
        if (learning) syncCalendar({ ...learning, rewards: r });
        return r;
    }
    function syncCalendar(s) {
        for (const [date, source] of Object.entries(s.days)) {
            if (!dateOK(date) || !source.answers && !source.ms && !source.games) continue;
            const d = s.rewards.days[date] ||= emptyDay();
            for (const key of ['ms', 'games', 'answers']) d[key] = Math.max(d[key], Math.round(source[key] || 0));
        }
        const dates = Object.keys(s.rewards.days).sort();
        dates.slice(0, Math.max(0, dates.length - 730)).forEach(date => delete s.rewards.days[date]);
    }
    function ensureDay(s, date = L.day()) {
        syncCalendar(s);
        const d = s.rewards.days[date] ||= emptyDay();
        if (!d.missions.length) {
            d.reviewKeys = Object.entries(s.problems).filter(([id, r]) => id[0] !== '1' && r.lastAt && L.day(r.lastAt) < date && r.due && r.due <= date).map(([id]) => id);
        }
        d.missions = ['play', 'play-three', 'round-correct', ...(d.reviewKeys.length ? ['review'] : [])];
        d.missionVersion = 2;
        return d;
    }
    function missions(s, date = L.day()) {
        const d = ensureDay(s, date);
        const defs = {
            play: { text: '1かい さいごまで あそぼう', goal: 1, value: d.finished },
            'play-three': { text: '3かい さいごまで あそぼう', goal: 3, value: d.finished },
            'round-correct': { text: '1かいで 5もん せいかいしよう', goal: 5, value: d.bestRoundCorrect },
            review: { text: 'まえの 九九を おさらいしよう', goal: 1, value: d.reviewed }
        };
        return d.missions.map(id => ({ id, ...defs[id], done: defs[id].value >= defs[id].goal }));
    }
    function event(s, date, ev) {
        const d = ensureDay(s, date), before = new Set(missions(s, date).filter(m => m.done).map(m => m.id));
        if (ev.type === 'answer' && ev.ok) { d.correct++; d.bestRoundCorrect = Math.max(d.bestRoundCorrect, count(ev.roundCorrect, 81)); }
        if (ev.type === 'recite') { d.recited++; if (ev.review) d.reviewed++; }
        if (ev.type === 'finish') d.finished++;
        const list = missions(s, date), earned = list.filter(m => m.done && !before.has(m.id));
        const sealed = !d.seal && list.every(m => m.done);
        if (sealed) d.seal = true;
        return { earned, sealed };
    }
    function points(ok, ms, combo, size = 10) {
        if (!ok) return { base: 0, speed: 0, chain: 0, total: 0, label: 'もういちど おぼえよう' };
        const speed = Math.round(30 * Math.max(0, 1 - Math.max(0, ms - 1500) / 3500));
        const chain = Math.min(20, Math.max(0, combo - 1) * 4);
        const base = size > 60 ? 5000 : size > 20 ? 3000 : 1000;
        return { base, speed, chain, total: base + speed + chain, label: ms <= 1500 ? 'すばやい！' : ms <= 3000 ? 'いいリズム！' : 'できた！' };
    }
    function available(s, c) {
        if (!c) return false;
        if (c.test) return finalReady(s);
        // A row course clears the row on 9/9, so it waits for くだり; rows cleared before くだり existed stay open.
        const open = cleared(s);
        return c.dans.every(a => s.descended.includes(a) || open.includes(a));
    }
    function questions(c, random = Math.random) {
        // A fixed, balanced sample keeps final-test records comparable between runs.
        const list = c.id === 'final' ? c.dans.flatMap((a, row) => Array.from({ length: row < 2 ? 7 : 6 }, (_, i) => ({ a, b: (i + row * 2) % 9 + 1 }))) : c.id.startsWith('pair-') ? c.dans.flatMap((a, row) => Array.from({ length: 5 }, (_, i) => ({ a, b: (i * 2 + row) % 9 + 1 }))) : c.dans.flatMap(a => Array.from({ length: 9 }, (_, i) => ({ a, b: i + 1 })));
        for (let i = list.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(random() * (i + 1))); [list[i], list[j]] = [list[j], list[i]]; }
        return list;
    }
    /**
     * 段の9問すべてが、きょうより前に ★1になっていたかを返す。
     * @param {number} dan 段
     * @param {string} date きょうの日付（YYYY-MM-DD）
     * @returns {boolean} きょう ★1になった問題が1つでもあれば false
     */
    function wasRowReadyBefore(s, dan, date) {
        return Array.from({ length: 9 }, (_, i) => s.problems[L.key(dan, i + 1)]).every(r => r?.everReady && !(r.stage === 1 && r.lastReview === date));
    }
    function recordRun(s, id, answers, date = L.day(), pace = null) {
        const c = course(id);
        if (!c || answers.length !== c.count) return null;
        const expected = new Set(questions(c).map(q => L.key(q.a, q.b)));
        let score = 0, correct = 0, answerMs = 0, combo = 0;
        for (const a of answers) {
            if (!expected.delete(L.key(a.a, a.b)) || typeof a.ok !== 'boolean' || !Number.isFinite(a.ms) || a.ms < 0 || a.ms > MAX_ANSWER_MS) return null;
            combo = a.ok ? combo + 1 : 0; correct += a.ok ? 1 : 0;
            answerMs += Math.round(a.ms); score += points(a.ok, a.ms, combo, c.count).total;
        }
        const dan = id.startsWith('dan-') ? c.dans[0] : 0;
        if (dan && !s.rewards.trail.cleared.includes(dan) && (correct === 9 || cleared(s).includes(dan))) {
            // This run may itself have earned the last ★1 of the row, so only a clear from an earlier day is an old one.
            const wasCleared = s.rewards.bests[id]?.correct === 9 || wasRowReadyBefore(s, dan, date);
            s.rewards.trail.cleared.push(dan);
            if (!wasCleared) {
                (s.rewards.days[date] ||= emptyDay()).danClears++;
                // A newly cleared row joins a hand-picked mix so the new row is reviewed too.
                if (s.rewards.trail.selected.length && !s.rewards.trail.selected.includes(dan)) s.rewards.trail.selected.push(dan);
            }
        }
        if (id === 'final' && correct >= 45) s.rewards.trail.passed = true;
        if (id === 'all-81' && correct === 81) s.rewards.trail.passedAll = true;
        const current = { score, correct, answerMs, count: c.count, date, pace: ['first','easy','normal','hard','robot'].includes(pace) ? pace : null };
        const previous = s.rewards.bests[id] || null;
        const improved = !!previous && score > previous.score;
        s.rewards.bests[id] = { ...(!previous || improved ? current : previous), runs: (previous?.runs || 0) + 1, last: current };
        return { current, previous, improved, first: !previous, best: s.rewards.bests[id] };
    }
    function route(s, dan) {
        const records = Array.from({ length: 9 }, (_, i) => s.problems[L.key(dan, i + 1)]);
        return { dan, introduced: dan === 1 ? s.tutorial : s.introduced.includes(dan), ordered: s.ordered.includes(dan), descended: s.descended.includes(dan),
            ready: records.filter(r => r?.everReady).length, mastered: records.filter(r => r?.mastered).length,
            repair: records.filter(r => r?.repair).length };
    }
    function cleared(s) {
        return Array.from({length: 8}, (_, i) => i + 2).filter(a => s.rewards.trail.cleared.includes(a) || s.rewards.bests[`dan-${a}`]?.correct === 9 || route(s, a).ready === 9);
    }
    function selected(s) {
        const open = cleared(s), chosen = s.rewards.trail.selected.filter(a => open.includes(a));
        return chosen.length ? chosen : open;
    }
    function finalReady(s) { return cleared(s).length === 8 && s.rewards.trail.mixed.length === 72; }
    function rowPlan(s, dan) {
        if (!s.tutorial) return {kind: 'intro', dan: 1, count: 9, title: 'あそびかたを おぼえよう'};
        if (!s.introduced.includes(dan)) return {kind: 'intro', dan, count: 9, title: `${dan}のだんを きこう`};
        if (!s.ordered.includes(dan)) return {kind: 'ordered', dan, count: 9, title: `${dan}のだんを のぼりで`};
        // A row cleared before くだり existed stays cleared; its くだり is offered here but the home plan never asks for it.
        if (!s.descended.includes(dan)) return {kind: 'descending', dan, count: 9, title: `${dan}のだんを くだりで`};
        return {kind: 'challenge', courseId: `dan-${dan}`, dans: [dan], count: 9, title: `${dan}のだん`, queue: questions(course(`dan-${dan}`))};
    }
    /**
     * 問題の直近の答え（聞いただけの回を除く）が、ヒントで できた回かを返す。
     * @param {object|undefined} r 問題の記録
     * @returns {boolean} 直近がヒントの回なら true。記録が無い・聞いただけなら false
     */
    function isHintedLast(r) {
        return r?.history.findLast(x => x.kind !== 'intro')?.kind === 'hint';
    }
    const MAX_RETRIES = 2, RETRY_GAP = 3;
    /**
     * まぜての ラウンドで まちがえた（ヒントを つかった）問題を、同じラウンドの おわりの方で もういちど出す場所を返す。
     * まだ出していない いちばん後ろの問題と入れかえ、10問のまま、あいだに ほかの問題を3問以上はさむ。
     * @param {{kind: string, count: number, queue?: {a:number,b:number}[]}} plan ラウンドの計画
     * @param {number} index いま答えた問題の位置（0から）
     * @param {{a:number,b:number}} q いま答えた問題
     * @param {number[]} slots このラウンドで もう入れかえた位置
     * @returns {number} 入れかえる位置。出しなおさないときは -1
     */
    function retrySlot(plan, index, q, slots = []) {
        if (plan?.kind !== 'mix' || !Array.isArray(plan.queue) || slots.length >= MAX_RETRIES) return -1;
        const id = L.key(q.a, q.b);
        if (plan.queue.slice(index + 1).some(x => L.key(x.a, x.b) === id)) return -1;
        let slot = plan.count - 1;
        while (slots.includes(slot)) slot--;
        return slot - index - 1 >= RETRY_GAP ? slot : -1;
    }
    function mixPlan(s, dans = selected(s), now = Date.now(), random = Math.random) {
        dans = [...new Set(dans)].filter(a => cleared(s).includes(a)).sort();
        if (dans.length < 2) return null;
        const used = new Set(), rows = new Map(dans.map(a => [a, 0])), queue = [];
        const pool = dans.flatMap(a => Array.from({length: 9}, (_, i) => ({a, b: i + 1, tie: random()})));
        for (let i = 0; i < 10; i++) {
            // A fact back in practice (missed, or one check left today) comes first: slow but right answers keep
            // ★2 facts due for days, so being due alone would leave a missed fact to random tie-breaks.
            // A fact last answered with the hint comes first too, so it is soon tried without the hint.
            const rank = q => {
                const id = L.key(q.a, q.b), r = s.problems[id];
                const practising = r?.stage === 0 && r.history.some(x => x.kind !== 'intro') || isHintedLast(r);
                return (r && !L.eligible(s, r, now) ? 100 : 0) + (practising ? 0 : 20) + (s.rewards.trail.mixed.includes(id) ? 10 : 0) + (L.isDue(r, now) ? 0 : 2) + q.tie;
            };
            const min = Math.min(...rows.values());
            const candidates = pool.filter(q => !used.has(L.key(q.a, q.b)) && rows.get(q.a) === min).sort((a,b) => rank(a) - rank(b));
            const q = candidates[0]; queue.push({a:q.a,b:q.b}); used.add(L.key(q.a,q.b)); rows.set(q.a, rows.get(q.a)+1);
        }
        return {kind:'mix', title: 'まぜて 10もん', dans, count:10, queue};
    }
    function finishMix(s, plan, answers, date = L.day()) {
        if (plan.kind !== 'mix' || plan.count !== 10 || answers.length !== 10 || plan.dans.length < 2 || !plan.dans.every(a => cleared(s).includes(a))) return false;
        // A fact may come twice only as a retry (R.retrySlot): its first answer was a miss or used the hint.
        const right = new Set();
        for (let i = 0; i < answers.length; i++) {
            const a = answers[i], q = plan.queue[i], id = L.key(a.a,a.b);
            if (!q || a.a !== q.a || a.b !== q.b || !plan.dans.includes(a.a) || right.has(id) || typeof a.ok !== 'boolean') return false;
            if (a.ok) right.add(id);
        }
        s.rewards.trail.rounds++;
        ensureDay(s, date).mixRounds++;
        s.rewards.trail.mixed = [...new Set([...s.rewards.trail.mixed, ...answers.filter(a => a.ok).map(a => L.key(a.a,a.b))])];
        return true;
    }
    function nextDan(s, dan) {
        const open = cleared(s);
        return [...Array.from({length: 9 - dan}, (_, i) => dan + 1 + i), ...Array.from({length: dan - 2}, (_, i) => 2 + i)].find(a => !open.includes(a)) || null;
    }
    /**
     * まだ合格していないテストを、その日のおすすめにするときの計画を返す。
     * 50問に合格するまでは50問、そのあとは81問。テストは4〜12分かかるので、50問と81問を合わせて1日に1回まで。
     * @returns {object|null} テストの計画。テストが開いていない・両方合格した・きょう どちらかを受けたときは null
     */
    function testPlan(s, now = Date.now()) {
        if (!finalReady(s)) return null;
        const id = !s.rewards.trail.passed ? 'final' : !s.rewards.trail.passedAll ? 'all-81' : null;
        if (!id || ['final', 'all-81'].some(test => s.rewards.bests[test]?.last?.date === L.day(now))) return null;
        const c = course(id);
        return {kind: 'challenge', courseId: id, title: c.title, dans: c.dans, count: c.count, queue: questions(c), test: true};
    }
    /**
     * 段の問題に、きょう まぜてで進められるものが残っているかを返す。
     * 進められるのは、★1までの確かめ・期限の来た確かめ（3秒を超えて期限が残ったものを含む）・まぜてで まだ正解していない種類。
     * @param {number[]} dans 確かめる段
     * @returns {boolean} 1問でも残っていれば true
     */
    function hasProgressToday(s, dans, now = Date.now()) {
        const today = L.day(now);
        return dans.some(a => Array.from({length: 9}, (_, i) => L.key(a, i + 1)).some(id => {
            const r = s.problems[id];
            if (!s.rewards.trail.mixed.includes(id) || !r || r.stage === 0) return true;
            return L.isDue(r, now) && r.lastReview !== today;
        }));
    }
    /**
     * きょうの確かめが終わった日に すすめる、スコアのチャレンジの計画を返す。
     * きょう まだ遊んでいないコースのうち、記録の無いもの、前に遊んだ日が古いものの順に選ぶ。
     * @param {number} [skipDan] 選ばないコースの段（ばらばらを休む段。0なら どれも選ぶ）
     * @param {boolean} [canRepeat] true なら、きょう遊んだコースも選ぶ
     * @returns {object|null} チャレンジの計画。選べるコースが無ければ null
     */
    function restPlan(s, now = Date.now(), skipDan = 0, canRepeat = false) {
        const today = L.day(now), last = c => s.rewards.bests[c.id]?.last?.date || '';
        const c = courses.filter(x => !x.test && available(s, x) && (canRepeat || last(x) !== today) && !x.dans.includes(skipDan)).sort((x, y) => last(x).localeCompare(last(y)))[0];
        return c ? {kind: 'challenge', courseId: c.id, title: c.title, dans: c.dans, count: c.count, queue: questions(c), rest: true} : null;
    }
    /**
     * 選んだ段の確かめが きょうは終わっていて、選んでいない段に きょう進められる問題があるとき、その段を加えた まぜての計画を返す。
     * 子どもが選んだ組み合わせ（trail.selected）は変えず、この1回だけ段を加える。
     * @param {object|null} mix 選んだ段の まぜての計画（選んだ段が1つだけのときは null）
     * @returns {object|null} 段を加えた まぜての計画（others: true）。加える段が無ければ null
     */
    function widerMixPlan(s, mix, now = Date.now()) {
        const chosen = mix ? mix.dans : selected(s);
        const others = cleared(s).filter(a => !chosen.includes(a) && hasProgressToday(s, [a], now));
        const wider = others.length ? mixPlan(s, [...chosen, ...others], now) : null;
        return wider && {...wider, others: true};
    }
    /**
     * 最後まで遊んだラウンドを、その日の ばらばらの記録（rowMisses）に足す。
     * 落とした ばらばらは段の番号、それ以外のラウンド（合格した ばらばらを含む）は 0 を足す。0 は「続けて落とした」の区切りになる。
     * @param {object} p 遊んだラウンドの計画
     * @param {number} correct 正解した数
     * @param {string} [date] 日付（YYYY-MM-DD）
     */
    function noteRound(s, p, correct, date = L.day()) {
        const isMissedRow = p.kind === 'challenge' && !!p.courseId?.startsWith('dan-') && correct < p.count;
        (s.rewards.days[date] ||= emptyDay()).rowMisses.push(isMissedRow ? p.dans[0] : 0);
    }
    /**
     * その段の ばらばら（段のチャレンジ）を、いま ホームで すすめるのを休むかを返す。
     * 最後まで答えて落とした回を数える。きょう続けて2回 落としたら、ほかのラウンドを1回 終えるまで休み、
     * きょう4回 落としたら、あしたまで休む。
     * @param {number} dan 段
     * @returns {'later'|'tomorrow'|null} 休む長さ。休まないときは null
     */
    function rowRest(s, dan, now = Date.now()) {
        const log = s.rewards.days[L.day(now)]?.rowMisses || [];
        if (log.filter(a => a === dan).length >= ROW_MISSES_PER_DAY) return 'tomorrow';
        let inRow = 0;
        while (log[log.length - 1 - inRow] === dan) inRow++;
        return inRow >= ROW_MISSES_IN_A_ROW ? 'later' : null;
    }
    /**
     * ばらばらを休む段の代わりに すすめる計画を返す。
     * まぜて（きょう進められる問題があるもの）→ その段を含まないチャレンジ → まぜて → きょう遊んだ チャレンジ の順。
     * どれも無い（クリアした段が無い）ときは、その段の くだりを1回はさむ。
     * @param {number} dan 休む段
     * @param {'later'|'tomorrow'} until 休む長さ（説明の文に使う）
     * @returns {object|null} 代わりの計画（detour: 段、detourUntil: 休む長さ）。くだりを はさんだ あとで代わりが無ければ null
     */
    function detourPlan(s, dan, until, now = Date.now()) {
        const mix = mixPlan(s, undefined, now);
        const review = mix && hasProgressToday(s, mix.dans, now) ? mix : widerMixPlan(s, mix, now);
        const p = review || restPlan(s, now, dan) || mix || restPlan(s, now, dan, true);
        if (p) return {...p, detour: dan, detourUntil: until};
        // With no other row to play, くだり of the same row (in order, with hints) breaks the run once; it would loop if offered all day.
        const log = s.rewards.days[L.day(now)]?.rowMisses || [];
        return log.at(-1) === dan ? {kind: 'descending', dan, count: 9, title: `${dan}のだんを くだりで`, detour: dan, detourUntil: 'later'} : null;
    }
    /** 段の次のステップの計画を返す。休む ばらばらは、代わりの計画に替える（代わりが無ければ そのまま）。 */
    function rowStepPlan(s, dan, now = Date.now()) {
        const row = rowPlan(s, dan), until = row.kind === 'challenge' ? rowRest(s, dan, now) : null;
        return until && detourPlan(s, dan, until, now) || row;
    }
    function plan(s, now = Date.now()) {
        const dan = s.focusDan || 2;
        if (!s.tutorial || !cleared(s).includes(dan)) return rowStepPlan(s, dan, now);
        // Review the cleared rows first each day; after one finished mix, move on to a new row unless a row was cleared today.
        // A mix that cannot move any star or mixed fact today gives way at once: to a new row, an open test, or a score course.
        const d = s.rewards.days[L.day(now)], next = nextDan(s, dan), mix = mixPlan(s, undefined, now);
        const selectedDone = !mix || !hasProgressToday(s, mix.dans, now);
        // A hand-picked mix must not hide checks due in the other cleared rows, so they join this one mix.
        const review = selectedDone && widerMixPlan(s, mix, now) || mix;
        const reviewDone = !review || review === mix && selectedDone;
        if (next && (!review || (reviewDone || d?.mixRounds >= 1) && !d?.danClears)) {
            const step = rowStepPlan(s, next, now);
            return step.detour ? step : {...step, next: true};
        }
        // An open test comes after the day's first review mix, the same place a new row would take.
        const test = testPlan(s, now);
        const recommendation = test && (reviewDone || d?.mixRounds >= 1) ? test :
            review && reviewDone ? restPlan(s, now) || review :
            review || {kind:'route', title:'つぎの だんを えらぼう'};
        // When another row exists but today's clear keeps it out of the recommendation,
        // tell the child that they can choose a row themselves.
        return next && review && d?.danClears ? {...recommendation, nextTomorrow: true} : recommendation;
    }
    /** The result button's label and destination use the same recommendation rule. */
    function continuation(s, previous, now = Date.now()) {
        if (previous?.kind === 'challenge' && previous.picked)
            return {label:'だんを えらぶ →', plan:{kind:'route'}};
        if (previous?.kind === 'manual')
            return {label:'つぎの れんしゅう →', plan:previous};
        const p = plan(s, now);
        return {
            label: p.next ? 'つぎの だんへ →' :
                previous?.kind === 'mix' && p.kind === 'mix' ? 'つぎの 10もん →' : 'つぎの れんしゅう →',
            plan: p
        };
    }
    function estimate(s, p, now = Date.now()) {
        // Minutes per round from recent real play; null until there is enough history.
        const recent = Object.entries(s.days || {}).filter(([date]) => date <= L.day(now) && date >= L.plusDays(L.day(now), -14));
        const ms = recent.reduce((t, [, d]) => t + (d.ms || 0), 0), games = recent.reduce((t, [, d]) => t + (d.games || 0), 0);
        if (games < 3 || !ms) return null;
        const per = ms / games * (p.count || 10) / 10 / 60000;
        const lo = Math.max(1, Math.floor(per));
        return [lo, Math.max(lo + 1, Math.ceil(per))];
    }
    function calendar(s, year, month) {
        syncCalendar(s);
        return Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
            const date = L.day(new Date(year, month, i + 1, 12).getTime()), d = s.rewards.days[date];
            return { date, number: i + 1, played: !!d?.answers, seal: !!d?.seal, ...(d || emptyDay()) };
        });
    }
    return { fresh, restore, retrySlot, courses, course, available, questions, syncCalendar, ensureDay, missions, event, points, recordRun, route, calendar, cleared, selected, finalReady, rowPlan, mixPlan, finishMix, testPlan, hasProgressToday, widerMixPlan, restPlan, noteRound, rowRest, detourPlan, plan, continuation, nextDan, estimate };
});
