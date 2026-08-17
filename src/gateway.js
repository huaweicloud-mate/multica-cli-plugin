/**
 * Agent 能力网关（Gateway）
 *
 * 把「Multica 封装能力」暴露成 HTTP API 的公共基座：
 *  - 工具（tool）= 一个 Agent 能力，注册一组白名单 action；
 *  - action 是显式编写的 handler（内部调用 multica.js 封装），不执行任意命令；
 *  - 前端/小程序等任意 HTTP 客户端通过 REST 消费，无需接触 CLI。
 *
 * 用法：
 *   const { registerTool, listTools, runAction, createHttpHandler } = require('multica-cli-plugin');
 *   registerTool({
 *     id: 'my-ability',
 *     name: '我的能力',
 *     actions: {
 *       hello: { run: ({ body }) => `你好，${body.name || '世界'}` },
 *     },
 *   });
 *
 * REST 约定：
 *   GET  /api/cli/tools                  → 工具列表（供菜单渲染）
 *   POST /api/cli/tools/:toolId/:action  → 执行（body = 参数对象）
 *   POST /api/cli/tools/:toolId/:action/:param → 执行（:param 作为 params.parentId）
 */
import http from 'node:http';

const tools = new Map();

/**
 * 注册一个工具
 * @param {{id:string, name:string, description?:string, parent?:string, actions:Object<string,{method?:string, run:(ctx)=>any}>}} tool
 */
export function registerTool(tool) {
  if (!tool?.id || !tool?.name) throw new Error('registerTool 需要 id 与 name');
  if (!tool.actions || typeof tool.actions !== 'object') throw new Error(`工具 ${tool.id} 缺少 actions`);
  tools.set(tool.id, tool);
}

/** 列出工具（供前端/小程序菜单渲染；parent 表示二级菜单） */
export function listTools() {
  return [...tools.values()].map(({ id, name, description, parent, actions }) => ({
    id,
    name,
    description: description || '',
    parent: parent || null,
    actions: Object.entries(actions).map(([action, def]) => ({
      id: action,
      method: def.method || 'GET',
    })),
  }));
}

export function getTool(id) {
  return tools.get(id) || null;
}

/** 白名单执行一个工具 action */
export async function runAction(toolId, action, ctx = {}) {
  const tool = tools.get(toolId);
  if (!tool) {
    const err = new Error(`未知工具：${toolId}`);
    err.status = 404;
    throw err;
  }
  const def = tool.actions[action];
  if (!def) {
    const err = new Error(`工具「${tool.name}」无此动作：${action}`);
    err.status = 404;
    throw err;
  }
  if (typeof def.run !== 'function') {
    const err = new Error(`动作 ${toolId}.${action} 未实现 run()`);
    err.status = 500;
    throw err;
  }
  const result = await def.run({
    params: ctx.params || {},
    query: ctx.query || {},
    body: ctx.body || {},
  });
  return { tool: toolId, action, data: result };
}

/**
 * 生成一个标准 HTTP 请求处理器（兼容 Node http.Server 的 (req, res) 回调）。
 * 可直接作为 createServer(createHttpHandler()) 的处理器，或挂到任意框架路由。
 */
export function createHttpHandler() {
  const sendJson = (res, code, data) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(data));
  };
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }));
        }
      });
      req.on('error', reject);
    });

  return async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      return res.end();
    }
    try {
      if (p === '/api/cli/tools' && req.method === 'GET') {
        return sendJson(res, 200, { tools: listTools() });
      }
      const actionMatch = p.match(/^\/api\/cli\/tools\/([^/]+)\/([^/]+)(?:\/(.+))?$/);
      if (actionMatch && (req.method === 'GET' || req.method === 'POST')) {
        const [, toolId, action, rest] = actionMatch;
        const body = req.method === 'POST' ? await readBody(req) : {};
        const result = await runAction(toolId, action, {
          params: rest ? { parentId: decodeURIComponent(rest) } : {},
          query: Object.fromEntries(url.searchParams),
          body,
        });
        return sendJson(res, 200, result);
      }
      sendJson(res, 404, { error: `未找到端点：${req.method} ${p}` });
    } catch (e) {
      sendJson(res, e.status || 500, { error: e.message });
    }
  };
}

/** 便捷：启动一个独立 HTTP 服务（默认 8787） */
export function startServer(port = 8787) {
  return new Promise((resolve) => {
    const server = http.createServer(createHttpHandler());
    server.listen(port, () => resolve(server));
  });
}
