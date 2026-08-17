/**
 * 示例：把注册好的能力暴露为 HTTP 服务（REST）
 *
 * 运行：
 *   node examples/server.js
 *
 * 之后任意 HTTP 客户端（网页 / 小程序 / 企业微信机器人 / 其他服务）即可调用：
 *   GET  http://localhost:8787/api/cli/tools
 *   POST http://localhost:8787/api/cli/tools/code-review/start-review
 *        body: { "title": "评审订单模块", "agent": "张三", "executeNow": false }
 */
import { configureRuntime, startServer } from '../src/index.js';
import './agent-ability.js'; // 注册你的能力（工具）

// 加载连接配置（multica.config.json 或环境变量）
configureRuntime({});

const PORT = Number(process.env.PORT || 8787);
const server = await startServer(PORT);
console.log(`Agent 能力服务已启动：http://localhost:${PORT}`);
console.log(`工具列表：http://localhost:${PORT}/api/cli/tools`);

// Ctrl+C 优雅退出
process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
