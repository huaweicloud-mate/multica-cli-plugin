/**
 * multica-cli-plugin 统一出口
 *
 * 三件套：
 *  1. multica  —— Multica CLI 封装（agent / issue / comment / task / runtime，同步+异步+缓存+归一化）
 *  2. config   —— 连接配置（profile / workspace / server-url，CLI > env > 配置文件）
 *  3. gateway  —— Agent 能力网关（工具注册表 + 白名单 action + HTTP 暴露）
 */
export * from './multica.js';
export * from './config.js';
export * from './gateway.js';
