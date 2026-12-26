const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { version } = require('../js/version.js');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const ids = ['choose-course-row', 'next-row-note', 'storage-conflict-dialog', 'storage-reload'];
function fixture({ oldStore = false, oldRewards = false, missingId = null, missingApp = false, href = 'https://example.test/kuku/?x=1#diagnostics' } = {}) {
    const calls = [], nodes = [], normalInit = new Error('normal app initialization');
    const forbidden = name => () => { calls.push(name); throw Error(name); };
    const mount = { replaceChildren: (...items) => nodes.push(...items) };
    const document = {
        getElementById: id => id === 'app' ? (missingApp ? null : mount) : ids.includes(id) && id !== missingId ? {} : null,
        body: mount,
        createElement: tagName => ({tagName, setAttribute(name,value) { this[name] = value; }}),
        addEventListener: forbidden('document event'),
        querySelectorAll: forbidden('input initialization')
    };
    const store = { get state() { throw normalInit; }, save: forbidden('save'), queueSave: forbidden('queueSave'), reset: forbidden('reset') };
    if (!oldStore) store.checkCurrent = forbidden('storage check');
    const rewards = oldRewards ? {} : { continuation: forbidden('continuation') };
    const location = { href, replace: value => calls.push(['replace',value]), reload: () => calls.push(['reload']) };
    const window = { KukuStore: store, KukuRewards: rewards, location, addEventListener: forbidden('window event') };
    const localStorage = { getItem: forbidden('storage get'), setItem: forbidden('storage set'), removeItem: forbidden('storage remove') };
    const context = { window, document, URL, localStorage, KukuStore: store, KukuRewards: rewards, KukuLearning: {}, setInterval: forbidden('timer') };
    return { run: () => vm.runInNewContext(app, context), calls, nodes, normalInit };
}
test('incompatible JS/HTML fails closed before storing data or binding game input', () => {
    for (const condition of [{oldStore:true}, {oldRewards:true}, ...ids.map(missingId => ({missingId})), {missingId:'next-row-note',missingApp:true}]) {
        const f = fixture(condition);
        f.run();
        assert.deepEqual(f.calls, []);
        assert.equal(f.nodes.length, 2);
        assert.equal(f.nodes[0].tagName, 'p');
        assert.equal(f.nodes[0].role, 'alert');
        assert.match(f.nodes[0].textContent, /ほかの がめんを とじて/);
        assert.equal(f.nodes[1].textContent, 'よみなおす');
        assert.equal(typeof f.nodes[1].onclick, 'function');
    }
    const f = fixture();
    assert.throws(f.run, e => e === f.normalInit, 'compatible assets enter normal initialization');
    assert.deepEqual(f.nodes, []);
});
test('mixed-version notice reload is explicit and preserves the origin, path and diagnostics mode', () => {
    const f = fixture({oldStore:true});
    f.run();
    assert.deepEqual(f.calls, []);
    f.nodes[1].onclick();
    const to = new URL(f.calls[0][1]);
    assert.equal(f.calls[0][0], 'replace');
    assert.equal(to.origin, 'https://example.test');
    assert.equal(to.pathname, '/kuku/');
    assert.equal(to.searchParams.get('x'), '1');
    assert.ok(to.searchParams.has('_reload'));
    assert.equal(to.hash, '#diagnostics');
    const local = fixture({oldRewards:true,href:'file:///kuku/index.html#diagnostics'});
    local.run();
    local.nodes[1].onclick();
    assert.deepEqual(local.calls, [['reload']]);
});
test('all local scripts and styles request one release version and exist by file path', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/\b(?:src|href)="((?:js|css)\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(refs.length > 5);
    for (const expected of ['css/theme.css','js/version.js','js/rewards.js','js/store.js','js/app.js']) {
        assert.ok(refs.includes(expected + '?v=' + version), expected);
    }
    for (const ref of refs) {
        const url = new URL(ref, pathToFileURL(root + path.sep));
        assert.equal(url.searchParams.get('v'), version, ref);
        assert.ok(fs.existsSync(fileURLToPath(url)), ref);
    }
});
