const origin = 'http://127.0.0.1:4325';
export async function localApi() {
  const response = await fetch(origin);
  if (!response.ok) throw new Error(`编辑器连接失败 ${response.status}`);
  const token = (await response.text()).match(/name="editor-token" content="([^"]+)"/)?.[1];
  if (!token) throw new Error('无法读取正常编辑器连接令牌');
  return async function call(path, body, extraHeaders = {}) {
    const response = await fetch(new URL(path, origin), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LayerScene-Token': token, ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
}
