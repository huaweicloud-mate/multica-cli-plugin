/**
 * 示例：把自己的 Agent 能力封装成「工具」
 *
 * 这是本插件的核心用法——你不需要懂 Multica CLI 细节，
 * 只需注册一个工具，把动作映射到 multica.js 的封装函数即可。
 * 之后 gateway 会把它暴露成 REST API，供前端 / 小程序 / 其他服务调用。
 */
import { configureRuntime, registerTool, agentList, issueCreate } from '../src/index.js';

// 第一步：加载连接配置（multica.config.json / 环境变量 / 命令行）
configureRuntime({});

// 第二步：注册你的 Agent 能力（一个工具 = 一组白名单动作）
registerTool({
  id: 'code-review',
  name: '代码评审',
  description: '把代码评审任务派发给指定 Agent，并支持「立即/暂不」执行',
  parent: null, // 可留空；若挂在某工具下填其 id，即变成二级菜单

  actions: {
    /** 列出可派的 Agent */
    agents: {
      method: 'GET',
      run: () =>
        agentList().map((a) => ({
          id: a.id,
          name: a.name,
          model: a.model || '',
          online: !!a.runtime_bound, // runtime 绑定即视为可派（真实项目请配合 runtimeList 判断在线）
        })),
    },

    /** 发起一次代码评审：创建 issue 并分配给 Agent */
    'start-review': {
      method: 'POST',
      run: ({ body }) => {
        if (!body.title) throw Object.assign(new Error('缺少 title'), { status: 400 });
        if (!body.agent) throw Object.assign(new Error('缺少 agent'), { status: 400 });

        const issue = issueCreate({
          title: `[评审] ${body.title}`,
          description: [
            '## 评审任务',
            '',
            body.description || '（无补充说明）',
            '',
            '## 产出要求',
            '',
            '1. 工作目录隔离：产出写入你自己的独立目录；',
            '2. 把评审结论完整粘贴到本 Issue 评论；',
            '3. 完成后把状态置为 in_review。',
          ].join('\n'),
          assignee: body.agent,
          // backlog = 暂不执行（入队等待激活）；todo = 立即执行
          status: body.executeNow === false ? 'backlog' : 'todo',
          allowDuplicate: !!body.allowDuplicate,
        });

        return { issueKey: issue.key, issueId: issue.id, status: issue.status };
      },
    },
  },
});

console.log('能力已注册：code-review（代码评审）。启动服务见 examples/server.js');
