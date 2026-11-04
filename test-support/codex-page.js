import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// 只替代浏览器DOM、标签页存储、网络与定时器；真实面板脚本调用真实HTTP服务。
export async function openCodexPanel(t, { origin, token, selection, storage = new Map(), network = { offline: false, posts: 0 } }) {
  const elements = new Map(), timers = new Set(), received = [], previews = [], nodes = [];
  let closed = false;
  function element(tag='section') {
    const node = { tagName:tag.toUpperCase(),dataset:{},scrollTop:0,scrollLeft:0,children: [], value: '', disabled: false, textContent: '',
      querySelectorAll(selector){return this.children.flatMap(child=>[...(child.tagName===selector.toUpperCase()?[child]:[]),...child.querySelectorAll(selector)]);},
      append(...children) { for(const child of children)child.parentElement=this;this.children.push(...children); }, replaceChildren(...children) { this.children = [];this.append(...children); }, setAttribute() {}, focus() {} };
    Object.defineProperty(node, 'id', { set(value) { elements.set(value, node); }, get() { return [...elements].find(([, value]) => value === node)?.[0]; } });
    nodes.push(node);
    return node;
  }
  const fetchPage = async (path, options) => {
    if (network.offline) throw new Error('受控网络断开');
    if (options?.method === 'POST' && path === '/api/codex/requests') network.posts++;
    return fetch(new URL(path, origin), options);
  };
  const context = vm.createContext({ document: { createElement: element }, crypto: { randomUUID }, structuredClone,
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }, fetch: fetchPage,
    setTimeout: fn => { if (closed) return; const timer = setTimeout(() => { timers.delete(timer); fn(); }, 15); timers.add(timer); return timer; }, clearTimeout: timer => { clearTimeout(timer); timers.delete(timer); } });
  const source = await (await fetch(`${origin}/codex-panel.js`)).text();
  vm.runInContext((await(await fetch(`${origin}/disclosure-state.js`)).text()).replace(/export function /g,'function '),context);
  vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function initCodexPanel', 'function initCodexPanel') + '\nglobalThis.initialize = initCodexPanel;', context);
  context.initialize({ root: element(), getSelection: () => selection.value, acceptProject: project => { received.push(project); },
    previewCandidate: value=>previews.push(value), api: async (path,body) => { const response = await fetchPage(path, {method:body===undefined?'GET':'POST',headers: { 'Content-Type':'application/json','X-LayerScene-Token': token },body:body===undefined?undefined:JSON.stringify(body) }); if (!response.ok) throw new Error((await response.json()).error); return response.json(); } });
  const close = () => { closed = true; for (const timer of timers) clearTimeout(timer); timers.clear(); };
  t.after(close);
  return { elements, storage, network, received, previews, close,
    async submit(text) { elements.get('codex-instruction').value = text; const form = elements.get('codex-submit'); return form && findForm().onsubmit({ preventDefault() {} }); },
    click(id) { return elements.get(id).onclick(); },
  };
  function findForm() { return nodes.find(node => typeof node.onsubmit === 'function'); }
}
