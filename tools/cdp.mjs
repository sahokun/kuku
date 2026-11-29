/**
 * 起動済みの Chrome のタブへ CDP で接続する、検証ツール用の小さな部品。
 * ブラウザやタブは作らない。対象のタブが無ければ、理由を示して失敗する。
 */

const SEND_TIMEOUT_MS = 20000;
const CONNECT_TIMEOUT_MS = 5000;

/**
 * 対象の URL を開いているタブへ接続する。
 * @param {string} endpoint CDP の接続先（例: http://127.0.0.1:9222）
 * @param {string} target 対象のタブの URL
 * @returns {Promise<{send: Function, evaluate: Function, close: Function, errors: object[]}>} CDP の操作
 */
export async function connectTab(endpoint, target) {
    const tabs = await (await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) })).json();
    const tab = tabs.find(t => t.type === 'page' && t.url === target);
    if (!tab)
        throw Error(`Open ${target} in the existing debugging Chrome first. No browser or tab will be created.`);
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((ok, no) => {
        const timer = setTimeout(() => no(Error('Chrome connection timeout')), CONNECT_TIMEOUT_MS);
        ws.onopen = () => { clearTimeout(timer); ok(); };
        ws.onerror = e => { clearTimeout(timer); no(e); };
    });
    let sequence = 0;
    const pending = new Map(), errors = [];
    ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.error) p.no(Error(`${p.method}: ${JSON.stringify(m.error)}`));
        else p.ok(m.result);
    };
    /** CDP のコマンドを送り、結果を返す。 */
    const send = (method, params = {}) => new Promise((ok, no) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); no(Error('timeout ' + method)); }, SEND_TIMEOUT_MS);
        pending.set(id, { ok, no, timer, method });
        ws.send(JSON.stringify({ id, method, params }));
    });
    /** ページの中で式を評価し、値を返す。例外は式とともに失敗させる。 */
    const evaluate = async expression => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
        if (r.exceptionDetails) throw Error(`evaluate failed: ${JSON.stringify(r.exceptionDetails)}`);
        return r.result.value;
    };
    /**
     * ページの中で関数を呼び、値を返す。引数はコードに埋め込まず値として渡すので、外から来た文字列でも式として解釈されない。
     * @param {Function} fn ページで実行する関数（外の変数は参照できない）
     * @param {...unknown} args JSON にできる引数
     */
    const call = async (fn, ...args) => {
        const global = await send('Runtime.evaluate', { expression: 'globalThis' });
        const r = await send('Runtime.callFunctionOn', { objectId: global.result.objectId, functionDeclaration: fn.toString(), arguments: args.map(value => ({ value })), returnByValue: true, awaitPromise: true, userGesture: true });
        if (r.exceptionDetails) throw Error(`call failed: ${JSON.stringify(r.exceptionDetails)}`);
        return r.result.value;
    };
    return { send, evaluate, call, close: () => ws.close(), errors };
}
