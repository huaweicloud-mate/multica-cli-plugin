# multica-cli-plugin

> 把任意 Agent 能力封装成可编程 API 的公共底座 —— **基于 Multica CLI，Node 零依赖**。

一句话：**装了 Multica CLI 的人，几行代码就能把自己的 Agent 能力暴露成 REST 接口**，供网页、小程序、机器人、其他服务调用；从此不必守在电脑前。

```
你的 Agent（在 Multica 里）
        │
   multica CLI（本机）
        │
multica-cli-plugin ──▶ 能力工具注册表 ──▶ HTTP/REST
        │                                  │
        │                             网页 / 小程序 / 机器人 / 任意客户端
   （在你的程序里调用封装 API）
```

## 为什么有这个库

Multica 的 Agent 能力很强大，但都藏在 CLI 里：每个想用的人都要装 CLI、配连接、手写 spawn、解析表格输出、处理 `identifier` 之类的坑。

这个库把「**连 Multica、调 CLI、归一化输出、暴露为 HTTP**」全部封装好：

- **同步 + 异步两套 API**：CLI 脚本用同步，HTTP 服务用异步（配合 `Promise.all` 并行，不卡）；
- **真实 API 适配**：`identifier`（VC-xxx）归一化为 `key`、`issue children` 的 `--output json` 与 `{stages,total,unstaged}` 结构、负责人 id→name 映射——全部内置；
- **连接配置三通道**：CLI 参数 > 环境变量 > `multica.config.json`，自动注入每条命令的全局 flag；
- **能力网关**：工具注册表 + 白名单 action，注册即暴露 REST，前端菜单数据自动生成。

## 安装与准备

```bash
# 1. 安装 multica CLI（已有可跳过）
curl -fsSL https://raw.githubusercontent.com/multica-ai/multica/main/scripts/install.sh | bash   # macOS/Linux
# Windows PowerShell: irm https://raw.githubusercontent.com/multica-ai/multica/main/scripts/install.ps1 | iex

# 2. 登录（一条命令，或自托管）
multica setup self-host --server-url https://your-multica.example.com --app-url https://your-multica.example.com

# 3. 连接配置（三选一，见下文「config」）：
#    a) 项目根放 multica.config.json：
#       { "profile": "", "workspaceId": "", "serverUrl": "https://your-multica.example.com" }
#    b) 环境变量 MULTICA_PROFILE / MULTICA_WORKSPACE_ID / MULTICA_SERVER_URL
#    c) 代码里 configureRuntime({ profile, workspaceId, serverUrl })
#    （token 不写配置文件，用 multica setup/login 登录管理）
```

```bash
# 使用本库（本地 clone 或 npm link）
git clone https://github.com/huaweicloud-mate/multica-cli-plugin.git
cd multica-cli-plugin && npm test   # 6 个冒烟测试（用 fake CLI，无需真实环境）
```

## 30 秒上手：暴露你的第一个能力

```js
// ability.js
import { configureRuntime, registerTool, agentList, issueCreate } from 'multica-cli-plugin';

configureRuntime({}); // 读 multica.config.json / 环境变量

registerTool({
  id: 'code-review',
  name: '代码评审',
  actions: {
    agents: {
      run: () => agentList().map((a) => ({ id: a.id, name: a.name, model: a.model })),
    },
    'start-review': {
      run: ({ body }) => {
        const issue = issueCreate({
          title: `[评审] ${body.title}`,
          assignee: body.agent,                      // 交给哪个 Agent（按名称）
          status: body.executeNow === false ? 'backlog' : 'todo', // 暂不/立即执行
        });
        return { issueKey: issue.key, issueId: issue.id };
      },
    },
  },
});
```

```js
// server.js —— 暴露为 REST（前端/小程序直接调）
import { configureRuntime, startServer } from 'multica-cli-plugin';
import './ability.js';

configureRuntime({});
await startServer(8787);
// GET  http://localhost:8787/api/cli/tools                          → 能力列表（菜单用）
// POST http://localhost:8787/api/cli/tools/code-review/start-review → 派发评审
```

> 无框架、零依赖：`startServer` 用 Node 原生 `http`。也可以只取 `createHttpHandler()` 挂到任意框架（Express/Fastify 的中间件）。

## 核心 API 速查

### `multica`（CLI 封装）

| 能力 | 同步 | 异步（HTTP 用，可并行） |
| --- | --- | --- |
| 通用执行 | `run(args)` / `runJson(args)` | `runAsync` / `runJsonAsync` |
| Agent | `agentList()` | `agentListAsync()`（缓存 30s） |
| Runtime | `runtimeList()` | `runtimeListAsync()`（缓存 30s） |
| Issue | `issueCreate` / `issueGet` / `issueList` / `issueStatus` / `issueAssign` / `issueDelete` / `issueChildren` | 同名 `*Async`（children/get/list） |
| 评论 | `issueCommentAdd` / `issueCommentList` | `issueCommentAddAsync` / `issueCommentListAsync` |
| Metadata | `issueMetadataSet` | `issueMetadataSetAsync` |
| 任务/执行 | `agentTasks` / `issueRuns` | `agentTasksAsync` / `issueRunsAsync` |

- 所有 issue 对象统一为 `{ id, key, identifier, ... }`（`key` = 真实 API 的 `identifier`）；
- `cachedCall(key, ttl, loader)`：低频数据 TTL 缓存；
- 错误统一 `MulticaError`，含完整 CLI stderr。

### `config`（连接配置）

```
configureRuntime({ profile, workspaceId, serverUrl, multicaBin, config })
getRuntime() → 当前生效配置
globalFlags() → 注入到每条命令的全局 flag（内部自动用）
```
优先级：CLI 参数 > 环境变量（`MULTICA_PROFILE` 等）> `multica.config.json` > `~/.multica-cli-plugin.json`。

### `gateway`（能力网关）

```
registerTool({ id, name, description, parent, actions: { name: { method, run(ctx) } } })
listTools() / getTool(id)
runAction(toolId, action, { params, query, body })
createHttpHandler() → (req,res) 回调（Node http 兼容）
startServer(port)
```
`ctx` 约定：`params`=URL 路径参数、`query`=查询串、`body`=请求体；action 抛 `{ status }` 错误自动映射 HTTP 状态码。

## 真实 Multica API 约定（已内置适配，了解一下有助排查）

| 项 | 说明 |
| --- | --- |
| 编号字段 | 真实 CLI 用 `identifier`（如 `VC-234`），**没有 `key`**；本库统一为 `key` |
| `issue children` | 必须 `--output json`，返回 `{ stages, total, unstaged }`（默认是表格！） |
| `issue list` | 返回 `{ has_more, issues }` |
| children 负责人 | 只有 `assignee_id`，无名字；配合 `agentList` 做 id→name 映射 |
| **分配即执行** | 非 `backlog` 的 issue 分配给 Agent 会**立即入队执行**；要「暂不执行」用 `backlog` |

## 场景联想（你可以怎么用）

1. **团队共享工具台**：把能力部署到一台公网服务器 → 全团队浏览器访问（配合前端，参考仓库 `huaweicloud-mate/VectorDev` 的控制台）；
2. **小程序 / 手机端**：REST 天然可被微信小程序 / 企业微信机器人消费 → **离线办公**：在手机上发起任务、看进展、审核，Agent 在电脑上干活；
3. **自动化流水线**：CI 里调 `start-review` 把代码评审自动派给 Agent；
4. **自定义 Agent 能力**：每个成员的 Agent 都是「插件」，注册成工具后对外统一暴露。

## 测试

```bash
npm test   # node --test，用 fake-multica.mjs 模拟 CLI，无需真实环境
```

## 设计要点

- **安全**：gateway 只执行**注册过的白名单 action**，不执行任意命令；凭证/密钥留在服务端，不进前端；
- **零依赖**：只用 Node 内置模块（`child_process` / `http` / `fs`），随处可跑；
- **可扩展**：工具注册表驱动，新增能力 = 新增一个 `registerTool`；前端菜单数据自动生成。

## License

MIT
