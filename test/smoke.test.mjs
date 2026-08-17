/**
 * 冒烟测试：验证 multica-cli-plugin 三件套可用（multica 封装 / config / gateway）
 * 通过 fake-multica.mjs 模拟真实 CLI，无需真实 Multica 环境。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(__dirname, 'fake-multica.mjs');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-plugin-'));

// 注入 fake CLI + 独立状态文件
process.env.MULTICA_BIN = `${process.execPath} ${FAKE}`;
process.env.FAKE_STATE_FILE = path.join(tmpDir, 'state.json');

const multica = await import('../src/multica.js');
const config = await import('../src/config.js');
const gateway = await import('../src/gateway.js');

test('config：加载并注入连接配置', () => {
  config.configureRuntime({ profile: 'demo', workspaceId: 'ws-1', serverUrl: 'https://demo.example.com' });
  const rt = config.getRuntime();
  assert.equal(rt.profile, 'demo');
  assert.equal(rt.workspaceId, 'ws-1');
  assert.ok(config.globalFlags().includes('--workspace-id'));
});

test('multica：agentList 返回工作区 Agent（带 model/runtime 字段）', () => {
  const agents = multica.agentList();
  assert.ok(agents.length >= 6);
  assert.ok(agents.some((a) => a.model));
  assert.ok(agents.some((a) => a.runtime_bound === true || a.runtime_bound === false));
});

test('multica：issue 创建/子任务/identifier 归一化', () => {
  const parent = multica.issueCreate({
    title: '[冒烟] 测试任务',
    description: '冒烟测试描述',
    status: 'todo',
  });
  assert.ok(parent.id);
  assert.ok(parent.key, 'identifier 应归一化为 key（VC-xxx）');
  assert.ok(parent.key.startsWith('VC-'));

  const child = multica.issueCreate({
    title: '[1/1] 冒烟 子任务（codex）',
    description: '子任务',
    status: 'todo',
    assignee: 'codex',
    parent: parent.id,
  });
  assert.ok(child.key);

  const kids = multica.issueChildren(parent.id);
  assert.ok(kids.total === 1 || kids.unstaged?.length === 1);
});

test('multica：异步 API + 缓存可用', async () => {
  const a = await multica.agentListAsync();
  assert.ok(a.length >= 6);
  const b = await multica.agentListAsync(); // 命中缓存
  assert.equal(a.length, b.length);
  const runtimes = await multica.runtimeListAsync();
  assert.ok(runtimes.some((r) => r.status === 'online' || r.status === 'offline'));
});

test('gateway：注册工具 + 白名单执行', async () => {
  gateway.registerTool({
    id: 'demo-ability',
    name: '演示能力',
    actions: {
      agents: {
        run: () => multica.agentList().map((a) => ({ id: a.id, name: a.name })),
      },
      hello: {
        run: ({ body }) => `你好，${body.name || '世界'}（共 ${multica.agentList().length} 个 Agent）`,
      },
    },
  });

  const result = await gateway.runAction('demo-ability', 'agents');
  assert.ok(Array.isArray(result.data));
  assert.ok(result.data[0].name);

  const hello = await gateway.runAction('demo-ability', 'hello', { body: { name: 'MCP' } });
  assert.ok(hello.data.includes('MCP'));

  const tools = gateway.listTools();
  assert.ok(tools.some((t) => t.id === 'demo-ability'));
  assert.ok(tools.find((t) => t.id === 'demo-ability').actions.some((a) => a.id === 'hello'));
});

test('gateway：HTTP 处理器（REST 约定）', async () => {
  const handler = gateway.createHttpHandler();
  const server = await new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const base = `http://localhost:${port}`;

  const toolsRes = await fetch(`${base}/api/cli/tools`);
  assert.equal(toolsRes.status, 200);
  const tools = await toolsRes.json();
  assert.ok(tools.tools.some((t) => t.id === 'demo-ability'));

  const helloRes = await fetch(`${base}/api/cli/tools/demo-ability/hello`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '小程序' }),
  });
  assert.equal(helloRes.status, 200);
  const hello = await helloRes.json();
  assert.ok(hello.data.includes('小程序'));

  const notFound = await fetch(`${base}/api/cli/tools/nope/foo`);
  assert.equal(notFound.status, 404);

  server.close();
});
