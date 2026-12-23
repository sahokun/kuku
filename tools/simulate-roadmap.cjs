/**
 * 九九を おぼえるまでの ながれ（docs/learning.md）を、子どもの型ごとに日を進めて模擬する。
 * ホームのおすすめ（R.plan）だけを毎日10分遊ぶ子を想定し、app.js の処理（段の練習を始めるときの chooseDan、
 * 終えたときの finishIntro・のぼり/くだりの記録・recordRun・finishMix・noteRound）を同じ順で行う。
 * 行き止まり（おすすめが無くなる日）があれば、終了コード1で知らせる。
 * 制限: 答えにかかる時間と正誤は単純な型で、実際の子どもとは違う。日数は目安にだけ使う。
 * 使い方: node tools/simulate-roadmap.cjs
 */
const L = require('../js/learning.js');
const R = require('../js/rewards.js');

const DAY_MS = 600000;
const CORRECT_OVERHEAD_MS = 2100; // 答えまでの読み上げ（約1.2秒）と次までの余裕 900ms
const WRONG_OVERHEAD_MS = 9000; // 九九 → せーのっ → 九九 と「つぎの もんだいへ ▶」
const INTRO_MS = 9000; // きく → せーのっ → いっしょに
const MAX_DAYS = 60;

/** 乱数を固定して、型ごとの結果を毎回同じにする。 */
const seeded = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

/** 子どもの型。答えにかかる時間と正誤を、その問題に正解した回数から決める。 */
const profiles = {
    fast: { ms: () => 2000, ok: () => true },
    counter: { ms: n => Math.max(1800, 8000 - 700 * n), ok: () => true },
    sometimes: { ms: n => Math.max(1800, 8000 - 700 * n), ok: (n, rnd) => rnd() > (n < 3 ? 0.25 : 0.08) }
};

const deadEnds = [];

/** 1つの型の子を MAX_DAYS 日ぶん進め、節目の日と毎日の★の数を返す。 */
function simulate(name) {
    const profile = profiles[name], rnd = seeded(7);
    // The app shuffles ばらばら and mixes with Math.random; a fixed sequence keeps the docs' day counts reproducible.
    Math.random = seeded(11);
    const s = L.fresh(); s.rewards = R.fresh();
    const milestones = { cleared: {}, finalReady: null, passed: null, passedAll: null, star3all: null };
    const days = [];
    let now = new Date('2026-12-01T17:00:00').getTime(), correctInRound = 0;
    const answer = (q, kind) => {
        const id = L.key(q.a, q.b), n = s.problems[id]?.correct || 0;
        const ok = profile.ok(n, rnd), ms = profile.ms(n);
        L.submit(s, q, ok, now, ms, kind);
        if (ok) correctInRound++;
        now += ms + (ok ? CORRECT_OVERHEAD_MS : WRONG_OVERHEAD_MS);
        return { ...q, ok, ms };
    };
    for (let day = 1; day <= MAX_DAYS; day++) {
        const start = now, rounds = [];
        while (now - start < DAY_MS) {
            const p = R.plan(s, now);
            correctInRound = 0;
            const label = p.kind + (p.dan ? p.dan : p.dans ? p.dans.join('') : '') + (p.courseId ? ':' + p.courseId : '');
            if (p.kind === 'route') { rounds.push('route'); deadEnds.push(`${name} ${day}日目`); break; }
            const rowDan = ['intro', ...L.ORDERED_PLANS].includes(p.kind) ? p.dan : p.courseId?.startsWith('dan-') ? p.dans[0] : 0;
            if (rowDan >= 2) L.chooseDan(s, rowDan);
            if (p.kind === 'intro') {
                for (let b = 1; b <= 9; b++) { L.submit(s, { a: p.dan, b }, false, now, 0, 'intro'); now += INTRO_MS; }
                L.finishIntro(s, p.dan);
            }
            else if (p.kind === 'ordered') {
                for (let b = 1; b <= 9; b++) answer({ a: p.dan, b }, 'ordered');
                s.ordered.push(p.dan);
            }
            else if (p.kind === 'descending') {
                for (let b = 9; b >= 1; b--) answer({ a: p.dan, b }, 'descending');
                s.descended.push(p.dan);
            }
            else if (p.kind === 'challenge') {
                const answers = p.queue.map(q => answer(q, 'random'));
                R.recordRun(s, p.courseId, answers, L.day(now));
                if (p.courseId.startsWith('dan-') && answers.every(a => a.ok) && !milestones.cleared[p.dans[0]]) milestones.cleared[p.dans[0]] = day;
            }
            else if (p.kind === 'mix') {
                // The same retry as app.js queueRetry(): a missed fact replaces a later question in the round.
                const answers = [], slots = [];
                p.queue = p.queue.slice();
                for (let i = 0; i < p.count; i++) {
                    answers.push(answer(p.queue[i], 'random'));
                    const slot = answers[i].ok ? -1 : R.retrySlot(p, i, p.queue[i], slots);
                    if (slot >= 0) { p.queue[slot] = { a: p.queue[i].a, b: p.queue[i].b }; slots.push(slot); }
                }
                R.finishMix(s, p, answers, L.day(now));
            }
            else { rounds.push('unknown:' + p.kind); break; }
            R.noteRound(s, p, correctInRound, L.day(now));
            L.daily(s, L.day(now)).games++;
            rounds.push(label);
        }
        if (!milestones.finalReady && R.finalReady(s)) milestones.finalReady = day;
        if (!milestones.passed && s.rewards.trail.passed) milestones.passed = day;
        if (!milestones.passedAll && s.rewards.trail.passedAll) milestones.passedAll = day;
        const stars = [0, 0, 0, 0];
        for (let a = 2; a <= 9; a++) for (let b = 1; b <= 9; b++) stars[L.mapStars(s.problems[L.key(a, b)])]++;
        if (!milestones.star3all && stars[3] === 72) milestones.star3all = day;
        days.push({ day, rounds: rounds.length, stars: stars.join('/'), plans: rounds.join(' ') });
        now = start + 86400000;
    }
    return { name, milestones, days };
}

for (const name of Object.keys(profiles)) {
    const r = simulate(name);
    console.log(`== ${name}`);
    console.log('段のクリアの日:', JSON.stringify(r.milestones.cleared), '/ テスト解放:', r.milestones.finalReady, '/ 50問合格:', r.milestones.passed, '/ 81問合格:', r.milestones.passedAll, '/ 72問すべて★3:', r.milestones.star3all);
    for (const d of r.days.slice(0, 14)) console.log(`  ${d.day}日目 ★0/1/2/3=${d.stars} ${d.plans}`);
    const late = r.days.filter(d => d.day % 5 === 0 && d.day > 14).map(d => `${d.day}日目 ${d.stars}`);
    console.log('  ' + late.join(' | '));
}
if (deadEnds.length) {
    console.error('おすすめが無くなった日: ' + deadEnds.join(', '));
    process.exit(1);
}
