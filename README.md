# DSH DeepSeek 自定义插件集

面向 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness) 的开源 bundle 插件集合，按 dsh 的本地 bundle 规范组织为 monorepo：

```
packages/
  recent-sessions/       左侧栏“最近会话”面板
  token-daily-stats/     Token 用量统计（设置页）
  codex-theme/           Codex 外观：29 套 Codex 预设 + 三基色 + 对比度 + 字体（派生算法生成全部语义 token）
  minimal-plus/          极简+ · 执行效率守卫：自主规划、实时监护、Token 分析、项目记忆及安全止损
  claude-style-trajectory/  Claude 风格会话轨迹：Thinking / Editing 分组头与 Claude Code 风格工具行
```

## 插件

### 1) recent-sessions — `@local/recent-sessions`

左侧栏的“最近会话”折叠列表：

- 列表高度随侧栏自适应（约 35%，下方工作区约 65%）、可滚动、可展开/折叠；
- 显示会话状态图标与相对更新时间；当前会话高亮并自动滚动定位；
- 单击会话：打开会话，并在左侧“工作区”会话树中滚动定位（必要时自动展开工作区分组）；
- 拖拽会话行到任一输入框：在草稿光标处插入 DSH 原生会话引用 chip，可继续输入后发送；
- 悬停显示与宿主一致的信息卡（标题 / 工作区文件夹路径 / 相对时间 / 状态）；
- 右键菜单：新建会话（该工作区）、重命名会话、复制 Session ID、打开所在文件夹、归档会话。

细节见 [packages/recent-sessions/README.md](packages/recent-sessions/README.md)。

### 2) token-daily-stats — `@local/token-daily-stats`

设置页“Token 用量统计”分区：按天 + 按模型统计所有会话（含子代理）的 token 消耗。Host 半持久化到 `<DSH_HOME>/storages/`。

细节见 [packages/token-daily-stats/README.md](packages/token-daily-stats/README.md)。

### 3) codex-theme — `@local/dsh-codex-theme`

**Codex 外观主题**：把 Codex 桌面端的外观模型移植到 DSH。

- **29 套 Codex 主题预设**（Absolutely / Catppuccin / Everforest / GitHub / Gruvbox / Linear / Notion / One / Proof / Tokyo Night 等），预设表取自本机 Codex 构建，同名预设即同一组三基色；
- **三个基色 + 派生算法**：强调色 / 背景 / 前景一次编辑，其余 elevated 层、control 层、border 三档、次级文字、hover/active、diff、markdown、侧栏、菜单、tooltip、toast、滚动条等约 110 个 token 全部由 Codex 的派生算法算出，改一个颜色整套仍然协调；
- **对比度 0–100** 统一缩放边框、层次与次级文字强度（默认亮色 45 / 暗色 60）；
- **界面字体 / 代码字体**，写入 `--dsw-font-family` / `--ds-font-family-code`；
- 亮色与暗色**分别记忆**；模式复用 DSH 自己的 `ui-theme` 偏好，与「外观」页同步；
- 设置 → 外观 新增「Codex 外观」分区；配置存 `localStorage`，读取时校验并修复。

细节见 [packages/codex-theme/README.md](packages/codex-theme/README.md)。

### 4) minimal-plus — `@local/dsh-minimal-plus`

**极简+ · 执行效率守卫 v0.12.5** 是独立预设 `minimal-plus`，不改变内置极简模式。以 v0.11.0 为基础，仅增加历史预算自适应校准。

- 保留内置极简模式的核心：同一句极简人设、持久 Shell（Windows 为 pwsh）、`read_image`、自动压缩与 `/compact`；
- **自定义技能**：通过 DSH 原生目录发现用户和项目技能，输入 `/技能名 需求` 或由模型按需调用 `skill`；
- **系统提示层**：保留极简人设，守卫常驻五条执行规则，按任务补充开发或文档指导；
- **项目层**：`AGENTS.md` 保存项目摘要，`PROJECT_EXPERIENCE.md` 按项目记录执行经验，每轮最多选取 3 条相关经验，不写全局记忆；
- **规划和复用**：模型自主估时、分配生成预算，按历史样本校准，复用近期工作区环境能力，合并独立只读操作；
- **监护与统计**：`/delivery-monitor` 打开跟随主题的可拖动面板，`/delivery-status` 查看阶段耗时、Token、验证与经验，`/delivery-benefit` 区分插件开销、实际拦截及潜在收益；
- **交付守卫**：在 `minimal-plus` 内统一维护开发与文档规则、自动项目记忆、范围与批量操作检查、重复失败止损及 `/delivery-status`；不再安装单独的 `delivery-guard`；
- 内置 DSH 原生 `/init`：扫描项目生成面向 DSH 使用的 `AGENTS.md` 骨架，不依赖 Codex CLI；
- 不加入标准模式的 `read` / `write` / `edit` / `apply_patch`、文件搜索、Web、任务、待办、子代理等工具。

详见[使用说明](packages/minimal-plus/README.md)与[更新日志](packages/minimal-plus/CHANGELOG.md)。

### 5) claude-style-trajectory — `@local/dsh-claude-style-trajectory`

**Claude 风格会话轨迹**：把 DSH 的会话过程改为 Claude Code 的呈现方式，同时保留宿主原有的工具详情。

- **流程分组头**：显示 Claude 风格的三点指示、当前活动与耗时（如 `Thinking 1m 15s`、`Editing build_docx.js 2m 35s`，完成后 `Worked for 4m 22s` / `Thought for 4m 22s`）；
- **工具行**：Claude Code 风格的动词摘要（Searching / Reading / Creating / Editing / Running skill 等），保留文件摘要、差异统计与宿主工具详情；`+N/-N` 在折叠时也始终使用成功/错误色；
- **Shell 描述翻译**：启用内置“思考过程机器翻译”插件后，Bash/Pwsh 任务描述复用其提供方与目标语言翻译显示；
- **思考行**：进行中显示 `✻ Thinking... 12s`，完成后显示 `✻ Thought for 4s`；展开正文使用 DSH 默认 Markdown 字体渲染，不再由本插件接管，因此内置思考翻译插件可正常工作；
- 保留宿主原生文件链接、差异展开、终端/搜索结果卡片与折叠操作。插件自身不发送模型请求、不修改会话事件；翻译请求与 Session 缓存由内置翻译插件按自身规则处理。

细节见 [packages/claude-style-trajectory/README.md](packages/claude-style-trajectory/README.md)。

## dsh 插件规范 / 目录结构

每个插件包都是一个独立的 dsh bundle：

```
<package>/
  package.json         # 声明 dsh.bundle.patch 与 dsh.client
  cordis.patch.yml     # bundle 的 patch 层（insert 插件行）
  index.js             # Host 半（可为空实现）
  client.js            # Client 半（有 Web UI 时；window.__ModuleLoader__.load 模块）
  locale/en.json       # 插件管理展示用 title/description
  locale/zh.json
  icon.svg             # 插件图标（<=256KiB）
  README.md
```

`package.json` 关键字段：

```json
{
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "immediately": true }
  },
  "exports": { ".": "./index.js", "./client": "./client.js", "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" }
}
```

一个包可以导出多个子路径入口（例如 `minimal-plus` 的 `./guard` 与 `./init`），由 `cordis.patch.yml` 的不同行分别挂载。

## 安装（本地 bundle 安装）

dsh 的安装是**链接指向插件源码目录**（不是复制），所以请把仓库放在稳定目录，安装后不要随意移动/删除。

1. 在本机 dsh 中逐个安装包目录（等价于 `plugin_manager` 的 `install_bundle`，target = 包的绝对路径）：
   - `packages/recent-sessions`
   - `packages/token-daily-stats`
   - `packages/codex-theme`
   - `packages/minimal-plus`
   - `packages/claude-style-trajectory`
2. 安装会把 `@local/*` 写入目标 profile 的 `package.json`（`dependencies` 的 `link:` + `dsh.profile.bundles`）。
3. 插件的 Host 半只在 dsh 启动时加载，安装后**重启 dsh**。

### 依赖与兼容性

- 需与插件源码对应的 dsh 版本（客户端 slot 与 `@deepseek-ai/dsh-client-ui-primitives` 接口相关），跨大版本可能不显示或报错。
- “打开所在文件夹”使用 dsh 自带 `dsh-host-open-in-app` 的 `/open-in-app/apps` 与 `/open-in-app/open` 路由；标准 Web 配置默认包含。
- “归档会话”调用宿主 `uiWorkspace.archiveSession`；会话正在工作时可能被宿主拒绝。
- `claude-style-trajectory` 依赖 0.4.0-rc.1 的宿主 DOM 标记（如 `[data-chat-group-key]`），DSH 升级后可能需适配。
- `claude-style-trajectory` 的 Shell 描述翻译复用内置 `@deepseek-ai/dsh-experimental-cot-translation-bundle` 的 `cotTranslation` 服务；未启用该 bundle 时保留原文。

## 许可证

[MIT](LICENSE)
