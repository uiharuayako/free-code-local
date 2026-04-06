# 公司内网 Ubuntu 22.04 部署审计、编译与 vLLM 接入指南

- 复核日期：2026-04-03
- 代码快照：当前工作区 `claude-code-source-snapshot` `2.1.87`
- 适用环境：不能直连外网、但可访问内网 `apt` / `npm` 源、以及内网模型网关的 Ubuntu 22.04 x86_64
- 目标：在尽量不影响“主模型请求 -> 内网 vLLM”的前提下，收敛和钝化软件内置的外部联网能力

---

## 1. 执行摘要

### 1.1 结论

本次复核后，可以给出以下结论：

1. **当前代码中的主遥测链路基本已经被做成空实现或默认关闭**，包括 analytics sink、Datadog、第一方事件日志、OTel 事件等。
2. **已确认的内置自动外联点已经进一步收敛**：当前代码中与 Anthropic / OpenAI 官方端点相关的关键内置 URL，已经大面积改为无效本地 sink `http://127.0.0.1:9/...`，本次又补上了 `MCP 官方注册表` 的残留真实 URL。
3. **对接内网 vLLM 不需要走 `CLAUDE_CODE_USE_OPENAI=1`**。这条路径实际上是给 ChatGPT Codex 专用适配器准备的，不是通用 OpenAI-compatible 适配层。
4. **对接 vLLM 的推荐方式**是继续使用 Anthropic-compatible 路径，把 `ANTHROPIC_BASE_URL` 指向你的内网网关，把 `--model` 或 `ANTHROPIC_MODEL` 设为 `glm-4.7`。
5. **编译验证已通过**：`bun run build`、`bun run compile`、`./cli --help`、`./dist/cli --help` 在当前工作区均成功执行。

### 1.2 安全边界说明

本次处理达成的是：

- **内置、自动、第一方默认外联路径** 最大程度钝化；
- **主模型请求** 保留给你显式配置的内网 `vLLM` 端点；
- **用户主动输入的 URL / 用户主动开启的联网功能** 仍然属于软件设计能力的一部分，例如：
  - 手工添加远程 MCP Server
  - WebFetch / Web Search
  - Remote Control / Chrome / 远程桥接
  - 浏览器帮助链接 / GitHub 链接

因此，如果你的目标是“审计级信息安全”，**最终仍建议同时配合网络侧白名单**：

- 只允许访问：
  - 内网 `apt` 源
  - 内网 `npm` 源
  - 内网 `vLLM` / 模型网关
- 拒绝所有其他对外出站访问

这是最稳妥的闭环方案。

---

## 2. 本次代码复核方法

本次复核采用了三类方法：

### 2.1 全局静态搜索

重点搜索：

- 直接 URL：
  - `https://`
  - `wss://`
  - `api.anthropic.com`
  - `claude.ai`
  - `openai.com`
  - `chatgpt.com`
- 真实发网请求调用：
  - `axios.get/post/put/delete/request`
  - `fetch(`
  - `new WebSocket(`
  - `new EventSource(`

### 2.2 关键模块人工审阅

重点审阅了以下模块：

- 遥测与埋点：
  - `src/services/analytics/index.ts`
  - `src/services/analytics/firstPartyEventLogger.ts`
  - `src/services/analytics/growthbook.ts`
  - `src/services/analytics/firstPartyEventLoggingExporter.ts`
  - `src/utils/telemetry/events.ts`
  - `src/utils/telemetry/bigqueryExporter.ts`
- 外联与能力发现：
  - `src/services/mcp/officialRegistry.ts`
  - `src/tools/WebFetchTool/utils.ts`
  - `src/services/api/metricsOptOut.ts`
  - `src/services/api/bootstrap.ts`
  - `src/components/Feedback.tsx`
  - `src/components/FeedbackSurvey/submitTranscriptShare.ts`
- Airgap / OAuth / 端点基础设施：
  - `src/utils/airgap.ts`
  - `src/constants/oauth.ts`
  - `src/constants/codex-oauth.ts`
  - `src/services/api/codex-fetch-adapter.ts`
  - `src/services/oauth/codex-client.ts`
- 模型接入相关：
  - `src/services/api/client.ts`
  - `src/utils/model/model.ts`
  - `src/utils/model/providers.ts`

### 2.3 构建与产物验证

已实际执行：

```bash
bun --version
bun run build
bun run compile
./cli --help
./dist/cli --help
```

结果均成功。

---

## 3. 审计结论

## 3.1 已确认为 no-op / 默认关闭的遥测能力

当前工作区中，以下模块已经是空实现或默认关闭状态：

- `src/services/analytics/index.ts`
  - `logEvent()` / `logEventAsync()` 等为空实现
- `src/services/analytics/firstPartyEventLogger.ts`
  - `is1PEventLoggingEnabled()` 恒为 `false`
- `src/utils/telemetry/events.ts`
  - `logOTelEvent()` 为空实现
- `src/utils/env.ts`
  - `hasInternetAccess()` 已直接返回 `false`

### 结论

**当前版本的主遥测链路不是主要风险来源。**

---

## 3.2 已被钝化为无效 localhost sink 的关键外部端点

本仓库已经引入统一的 airgap 钝化基础设施：

- 文件：`src/utils/airgap.ts`
- 当前策略：
  - `isAirgapHardeningEnabled()` -> `true`
  - `shouldBlockBundledExternalNetworking()` -> `true`
  - `getDisabledExternalUrl(...)` -> 映射到 `http://127.0.0.1:9/...`

这意味着只要代码通过该工具函数生成端点，请求就不会到达真实外网服务。

### 当前已确认钝化的重点路径

| 模块 | 当前状态 |
| --- | --- |
| `src/constants/oauth.ts` | Anthropic / Claude.ai OAuth 与相关 API 已改为 `127.0.0.1:9` |
| `src/constants/codex-oauth.ts` | OpenAI Codex OAuth 已改为 `127.0.0.1:9` |
| `src/services/api/codex-fetch-adapter.ts` | Codex backend URL 已改为 `127.0.0.1:9` |
| `src/components/Feedback.tsx` | 用户反馈提交 URL 已改为 `127.0.0.1:9` |
| `src/components/FeedbackSurvey/submitTranscriptShare.ts` | transcript 分享 URL 已改为 `127.0.0.1:9` |
| `src/tools/WebFetchTool/utils.ts` | 域名预检 URL 已改为 `127.0.0.1:9`，airgap 下直接阻断 |
| `src/services/api/metricsOptOut.ts` | metrics opt-out 查询 URL 已改为 `127.0.0.1:9` |
| `src/utils/releaseNotes.ts` | changelog 拉取 URL 已改为 `127.0.0.1:9` |
| `src/utils/autoUpdater.ts` | release 检查已改为 `127.0.0.1:9` |
| `src/utils/plugins/officialMarketplaceGcs.ts` | 官方 marketplace 拉取已改为 `127.0.0.1:9` |
| `src/utils/nativeInstaller/download.ts` | native installer 下载源已改为 `127.0.0.1:9` |
| `src/services/analytics/growthbook.ts` | GrowthBook remote base URL 已改为 `127.0.0.1:9` |
| `src/services/analytics/firstPartyEventLoggingExporter.ts` | 第一方事件导出默认 base URL 为 `127.0.0.1:9` |

---

## 3.3 本次新增修复

本次补上了一处仍保留真实 URL 的运行时路径：

- 文件：`src/services/mcp/officialRegistry.ts`
- 原问题：直接请求 `https://api.anthropic.com/mcp-registry/...`
- 当前修复：改为 `getDisabledExternalUrl('mcp-registry/...')`

### 影响

即使未来有调用链误入该逻辑，它也只会打到本地无效 sink，而不会去真实 Anthropic 服务。

---

## 3.4 与内网 vLLM 并存时仍需注意的点

### 3.4.1 主模型请求不会被本次钝化误伤

主模型请求走的是 `@anthropic-ai/sdk` 客户端：

- 文件：`src/services/api/client.ts`

该 SDK **支持从环境变量读取 `ANTHROPIC_BASE_URL`**。本地实际检查了已安装 SDK 源码，确认：

- `baseURL` 默认读取 `process.env.ANTHROPIC_BASE_URL`
- 默认 Anthropic 基址才是 `https://api.anthropic.com`

因此，**主模型请求可以正常指向你的内网网关**，不会被 `127.0.0.1:9` 这一套第一方能力钝化逻辑干扰。

### 3.4.2 `bootstrap` 已避免误访问官方 Anthropic

- 文件：`src/services/api/bootstrap.ts`

该文件当前已经有保护逻辑：

- 当 `getAPIProvider() !== 'firstParty'` 时跳过
- 当 `ANTHROPIC_BASE_URL` 不是官方 Anthropic host 时跳过

因此，在你把：

```bash
export ANTHROPIC_BASE_URL=http://<你的内网网关>:8000
```

指向内网 vLLM 后，bootstrap 不会误访问官方 Anthropic。

### 3.4.3 剩余“外部 URL 字符串”主要是文档/帮助链接

复扫后仍能看到一些 `https://...` 字符串，但大部分属于：

- 注释
- 帮助文案
- 用户点击后才会打开浏览器的文档链接

它们**不是自动出网链路**。  
如果你需要“二进制中完全不出现任何外部 URL 文本”，可以继续做第二轮“UI 文案清洗”，但这不属于本次“自动联网风险”主范围。

---

## 4. 风险分级结论

### 4.1 低风险

- 主遥测模块（当前已 no-op）
- GrowthBook（当前 base URL 已钝化，且前置开关默认关闭）
- release notes / auto update / marketplace / native installer（当前已钝化）

### 4.2 中风险

以下功能本质上是“联网能力”，但不是静默自动外联，通常需要用户显式触发或额外配置：

- WebFetch / WebSearch
- 手工添加远程 MCP server
- Remote Control / Chrome / 远程桥接
- 插件市场 / GitHub / 浏览器帮助链接

### 4.3 高风险

如果公司策略要求“只能访问内网模型服务”，以下能力应明确禁用或不用：

- `/login`、Claude.ai OAuth、Codex OAuth
- 远程 MCP / claude.ai 连接器
- WebFetch / WebSearch
- Chrome 集成
- Remote Control / remote setup
- 插件市场同步

**建议的控制方式不是只靠代码，而是代码 + 网络 ACL 双保险。**

---

## 5. 在公司内网 Ubuntu 22.04 x86_64 的完整编译指南

## 5.1 前提条件

你需要准备：

1. Ubuntu 22.04 x86_64
2. 内网 `apt` 源可用
3. 内网 `npm` 源可用
4. 已将本仓库源码传入内网
5. 已准备好 `Bun 1.3.11`

### 关于 Bun

本项目的构建脚本依赖 Bun：

- `packageManager: bun@1.3.11`
- 构建命令是 `bun run ...`

因此 **不建议尝试只用 Node.js / npm 替代 Bun 完整构建**。

推荐做法：

- 优先通过公司内网制品库分发 `bun` 二进制
- 或由运维提前把 `bun 1.3.11` 制作成内网 apt 包 / 内网制品

---

## 5.2 建议安装的系统依赖

在 Ubuntu 22.04 上，建议先安装基础构建依赖：

```bash
sudo apt update
sudo apt install -y \
  build-essential \
  python3 \
  make \
  g++ \
  pkg-config \
  git \
  ca-certificates \
  unzip \
  zip \
  xz-utils
```

如果你的内网 npm 镜像没有完整缓存某些原生依赖的预编译产物，可能还需要补更多系统库；但通常先从上面这组开始即可。

---

## 5.3 配置内网 npm 源

建议在源码目录下放 `.npmrc`：

```ini
registry=https://<你的内网-npm-源>/
strict-ssl=false
```

如果你们内网镜像证书完整可信，可以把 `strict-ssl=false` 去掉。

`bun install` 会读取 npm 兼容配置，因此这样处理通常足够。

---

## 5.4 安装依赖

在仓库根目录执行：

```bash
bun install
```

如果公司策略不允许直接联网，而 `bun install` 仍尝试访问公网，通常是以下问题之一：

1. `.npmrc` 没指向内网镜像
2. 某些 tarball 没被镜像缓存
3. 内网镜像未同步 Bun 需要的依赖版本

建议先在可联网环境把本仓库依赖版本镜像完整，再在内网执行。

---

## 5.5 构建

### 标准构建

```bash
bun run build
```

产物：

- `./cli`

### 编译型产物

```bash
bun run compile
```

产物：

- `./dist/cli`

### 可选开发构建

```bash
bun run build:dev
```

---

## 5.6 本次实际验证结果

本工作区已实际验证：

```bash
bun --version
```

输出：

```text
1.3.11
```

实际执行结果：

- `bun run build` -> 成功，生成 `./cli`
- `bun run compile` -> 成功，生成 `./dist/cli`
- `./cli --help` -> 成功
- `./dist/cli --help` -> 成功

---

## 6. 内网运行的推荐安全基线

推荐至少使用以下环境变量：

```bash
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
export ANTHROPIC_BASE_URL=http://<内网-vllm或模型网关>:8000
export ANTHROPIC_API_KEY=<你的内网网关要求的值或任意非空占位值>
```

如果你的网关要求 `Authorization: Bearer ...`，可再设置：

```bash
export ANTHROPIC_CUSTOM_HEADERS=$'Authorization: Bearer <token>'
```

### 推荐额外运行参数

```bash
./dist/cli --bare --model glm-4.7
```

`--bare` 的好处：

- 跳过大量非核心能力
- 降低自动发现、插件、IDE、远程桥接等附带逻辑
- 更适合内网最小化运行

---

## 7. vLLM 18.0 + GLM-4.7 接入指南

## 7.1 正确接入方式

**不要使用：**

```bash
export CLAUDE_CODE_USE_OPENAI=1
```

原因：

- 这条路径走的是 `src/services/api/codex-fetch-adapter.ts`
- 实际面向的是 ChatGPT Codex / OpenAI OAuth
- 不是通用 OpenAI-compatible provider 适配层
- 已经被本次 airgap 钝化到 `127.0.0.1:9`

### 正确方式

继续使用 Anthropic-compatible 路径：

```bash
export ANTHROPIC_BASE_URL=http://<内网-vllm地址>:8000
export ANTHROPIC_API_KEY=dummy
export ANTHROPIC_MODEL=glm-4.7
./dist/cli --bare --model glm-4.7
```

---

## 7.2 `ANTHROPIC_BASE_URL` 应该怎么填

一般应填写**服务根地址**，不要额外手工拼 `/v1/messages`，例如：

```bash
export ANTHROPIC_BASE_URL=http://10.10.10.50:8000
```

因为 Anthropic SDK 会基于 `baseURL` 再访问：

- `/v1/messages`

### 关键前提

你的内网 vLLM / 网关需要提供 **Anthropic-compatible Messages API**。  
也就是说，至少要能处理类似下面这样的请求：

```bash
curl -sS http://10.10.10.50:8000/v1/messages \
  -H 'content-type: application/json' \
  -H 'anthropic-version: 2023-06-01' \
  -H 'x-api-key: dummy' \
  -d '{
    "model": "glm-4.7",
    "max_tokens": 128,
    "messages": [{"role":"user","content":"ping"}]
  }'
```

如果你的 vLLM 只暴露：

- `/v1/chat/completions`

而**没有** Anthropic-compatible `/v1/messages`，那就需要：

- 在 vLLM 前面加一层协议转换网关
- 或者自行扩展适配层

当前这套 CLI **不适合直接复用 OpenAI-compatible `/chat/completions` 来替代 Anthropic messages**。

---

## 7.3 `glm-4.7` 是否需要改代码

### 结论

**通常不需要改代码。**

原因：

- `src/utils/model/model.ts` 中的 `parseUserSpecifiedModel()` 对未知自定义模型名是透传的
- 也就是说，`glm-4.7` 这类模型字符串可以直接作为模型名传下去

因此你可以直接：

```bash
./dist/cli --bare --model glm-4.7
```

或者：

```bash
export ANTHROPIC_MODEL=glm-4.7
./dist/cli --bare
```

---

## 7.4 建议补齐默认模型映射

这个 CLI 内部不只会在主对话里使用模型名，还可能在一些辅助路径里取：

- “默认 Sonnet”
- “默认 Opus”
- “默认 Haiku”
- “small fast model”

如果你的内网只有一个模型 `glm-4.7`，建议统一映射，避免内部某些辅助路径去请求不存在的默认模型：

```bash
export ANTHROPIC_MODEL=glm-4.7
export ANTHROPIC_SMALL_FAST_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_SONNET_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_OPUS_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_HAIKU_MODEL=glm-4.7
```

这样做的好处是：

- `--model sonnet` 也能落到 `glm-4.7`
- `--model opus` 也能落到 `glm-4.7`
- 某些内部辅助调用若取 small fast model，也会落到 `glm-4.7`

---

## 7.5 推荐启动脚本

可在内网机器上保存为 `run-intranet.sh`：

```bash
#!/usr/bin/env bash
set -euo pipefail

export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

export ANTHROPIC_BASE_URL=http://10.10.10.50:8000
export ANTHROPIC_API_KEY=dummy

export ANTHROPIC_MODEL=glm-4.7
export ANTHROPIC_SMALL_FAST_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_SONNET_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_OPUS_MODEL=glm-4.7
export ANTHROPIC_DEFAULT_HAIKU_MODEL=glm-4.7

exec ./dist/cli --bare --model glm-4.7
```

如果你的网关要求 Bearer Token，可改为：

```bash
export ANTHROPIC_CUSTOM_HEADERS=$'Authorization: Bearer <token>'
```

并保留：

```bash
export ANTHROPIC_API_KEY=dummy
```

用于满足 SDK 参数要求。

---

## 8. 推荐禁用或避免使用的功能

在公司内网环境，建议明确禁用或不使用以下功能：

- `/login`
- Claude.ai / Codex OAuth
- `--chrome`
- Remote Control
- WebFetch / WebSearch
- 远程 MCP server
- 插件市场浏览与同步
- 任何需要打开外部浏览器帮助链接的流程

### 推荐命令习惯

优先使用：

```bash
./dist/cli --bare --model glm-4.7
```

避免主动触发联网附加能力。

---

## 9. 最终验证记录

## 9.1 代码侧验证

本次再次全局搜索后，`src/` 下针对以下高风险官方端点的定向搜索已经**无匹配结果**：

- `https://api.anthropic.com`
- `https://chatgpt.com/backend-api/codex/responses`
- `https://auth.openai.com/oauth/...`

结合代码审阅，可以认为**源码中的真实硬编码运行时外部端点已经清空**。  
剩余外部 URL 文本主要是：

- 注释
- 文档字符串
- 用户主动点击的外部帮助链接

### 特别说明

`src/services/mcp/officialRegistry.ts` 原先仍有真实 Anthropic MCP registry URL，现已改为本地 sink。  
另外，两处仅存在于注释中的 Codex 官方端点说明也已清理，避免静态审计误报。

---

## 9.2 构建侧验证

实际执行成功：

```bash
bun run build
bun run compile
./cli --help
./dist/cli --help
```

因此当前代码快照可以正常构建并产出可执行文件。

---

## 10. 最终结论

如果你的目标是：

- 在公司内网 Ubuntu 22.04 x86 机器上编译
- 不允许软件静默访问外网
- 只允许它访问内网 `vLLM` 模型服务

那么当前这份代码快照在本次修复后，已经可以作为一个**可落地的内网构建版本**使用，建议按以下原则部署：

1. 使用内网 `apt` / `npm` 源完成构建
2. 使用 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`
3. 使用 `ANTHROPIC_BASE_URL=http://<内网-vllm>:<port>`
4. 使用 `--bare`
5. 把默认模型与 small-fast 模型统一映射到 `glm-4.7`
6. 在网络侧只放行内网模型网关，不放行任何公网域名

在这个前提下，软件的主功能可以保留，而默认外联风险已显著收敛。
