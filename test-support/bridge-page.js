import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// 受控浏览器环境只代替 DOM、标签页存储与网络断开；请求进入真实本地 HTTP 服务。
export async function openBridgePage(t, url, { storage = new Map(), network = { offline: false, posts: 0 }, html } = {}) {
  const page = html ?? await (await fetch(url)).text();
  const elements = new Map([...page.matchAll(/id="([^"]+)"/g)].map((m) => [m[1], { value: '', disabled: m[1] === 'submit', hidden: false, textContent: '', dataset: {}, listeners: {}, addEventListener(type, listener) { this.listeners[type] = listener; }, focus() {}, scrollIntoView() {}, replaceChildren(...children) { this.children = children; }, append(...children) { (this.children ??= []).push(...children); } }]));
  const timers = new Set();
  const context = vm.createContext({
    document: { getElementById: (id) => elements.get(id), createElement: () => ({ dataset: {}, addEventListener(type, listener) { this[type] = listener; } }) },
    crypto: { randomUUID },
    sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    fetch: async (path, options) => { if (network.offline) throw new Error('受控网络断开'); if (options?.method === 'POST') network.posts++; const response = await fetch(new URL(path, url), options); if (options?.method === 'POST' && network.dropPostResponse) { network.dropPostResponse = false; throw new Error('提交已送达但响应丢失'); } if (network.deferNextRead && path.startsWith('/api/requests/') && !options?.method) { network.deferNextRead = false; await new Promise((resolve) => { network.releaseRead = resolve; }); } return response; },
    setTimeout: (fn, ms) => { const timer = setTimeout(() => { timers.delete(timer); fn(); }, Math.min(ms, 15)); timers.add(timer); return timer; },
    clearTimeout: (timer) => { clearTimeout(timer); timers.delete(timer); },
  });
  const close = () => { for (const timer of timers) clearTimeout(timer); timers.clear(); };
  t.after(close);
  await vm.runInContext(`(async () => { ${await (await fetch(`${url}/app.js`)).text()}\n})()`, context);
  return { elements, storage, network, close,
    submit: (text) => { elements.get('message').value = text; return elements.get('form').listeners.submit({ preventDefault() {} }); },
    click: (id) => { const element = elements.get(id); if (!element) throw new Error(`页面缺少入口 ${id}`); return element.listeners.click(); },
  };
}

export async function until(check) {
  for (let attempt = 0; attempt < 100; attempt++) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 10)); }
  throw new Error('等待可观察页面状态超时');
}
