# DSH DeepSeek 自定义插件集

面向 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness) 的开源 bundle 插件集合，按 dsh 的本地 bundle 规范组织为 monorepo：

```
packages/
  recent-sessions/       左侧栏“最近会话”面板
  token-daily-stats/     Token 用量统计（设置页）
  cross-review/          交叉复核模式：预设 + 复核工具 + 模型设置页（单一插件）
  dsh-bloom-color/       主题色（仅配色）：默认（DSH） + Bloom 15 套 + dsh-theme-palette 4 套 + 调色板切换器
  codex-theme/           Codex 外观：29 套 Codex 预设 + 三基色 + 对比度 + 字体（派生算法生成全部语义 token）
  minimal-plus/          极简+ · 执行效率守卫：自主规划、实时监护、Token 分析、项目记忆及安全止损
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

### 3) cross-review — `@local/dsh-cross-review`

「交叉复核模式」的**单一** bundle 包，同时提供：

- `cross-review` 主模式、`cross-review-internal` 内部只读预设；
- `cross_review` / `cross_review_arbitrate` 工具与执行守卫；
- **Settings → 交叉复核模式** 模型设置页（Host 路由 `/api/cross-review-config`）。

默认复核模型为 **Hy4 · WorkBuddy**，默认裁决模型为 **GPT-6.1 Sol · PackyCode1**，可在设置页改为当前 DSH 任意可用模型。

细节见 [packages/cross-review/README.md](packages/cross-review/README.md)。

### 4) dsh-bloom-color — `@local/dsh-bloom-color`

**主题色（仅配色）** bundle：把 [dsh-bloom-theme](https://github.com/webkubor/dsh-bloom-theme) 的主题色能力单独取出，并集成 [dsh-theme-palette](https://github.com/zuoyunlai/dsh-theme-palette) 的 4 套预设。

- 配色选择含「默认（DSH 原色）」，外加 19 套配色：Bloom 莫兰迪 15 套（OKLCH）+ dsh-theme-palette 4 套（黑白 / 暖砂 / 靛蓝 / 苔绿）；
- 覆盖宿主 `--dsw-alias-*` / `--dsw-specific-*` / `--dsw-static-*` 语义色 token，随宿主 `body[data-ds-dark-theme]` 自动明暗切换；
- 右下角调色板切换器（分「系统 / Bloom · 莫兰迪 / dsh-theme-palette」三组），选择存 `localStorage`；
- 纯前端配色：无遥测、无更新检测、无反馈/分享、无玻璃/星空/动效；Node 侧空实现、无网络请求。

细节见 [packages/dsh-bloom-color/README.md](packages/dsh-bloom-color/README.md)。

### 5) codex-theme — `@local/dsh-codex-theme`

**Codex 外观主题**：把 Codex 桌面端的外观模型移植到 DSH。

- **29 套 Codex 主题预设**（Absolutely / Catppuccin / Everforest / GitHub / Gruvbox / Linear / Notion / One / Proof / Tokyo Night 等），预设表取自本机 Codex 构建，同名预设即同一组三基色；
- **三个基色 + 派生算法**：强调色 / 背景 / 前景一次编辑，其余 elevated 层、control 层、border 三档、次级文字、hover/active、diff、markdown、侧栏、菜单、tooltip、toast、滚动条等约 110 个 token 全部由 Codex 的派生算法算出，改一个颜色整套仍然协调；
- **对比度 0–100** 统一缩放边框、层次与次级文字强度（默认亮色 45 / 暗色 60）；
- **界面字体 / 代码字体**，写入 `--dsw-font-family` / `--ds-font-family-code`；
- 亮色与暗色**分别记忆**；模式复用 DSH 自己的 `ui-theme` 偏好，与「外观」页同步；
- 设置 → 外观 新增「Codex 外观」分区；配置存 `localStorage`，读取时校验并修复。

细节见 [packages/codex-theme/README.md](packages/codex-theme/README.md)。

### 6) minimal-plus — `@local/dsh-minimal-plus`

**极简+ · 执行效率守卫 v0.13.0-beta.1** 是独立预设 `minimal-plus`，不改变内置极简模式。以「深思少步、一步到位」为原则，按依赖规划执行批次，局部失败优先保留有效成果。通过 `/delivery-review` 按需汇总本机近 7 或 30 天历史。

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

一个包可以导出多个子路径入口（例如 `cross-review` 的 `./preset`），由 `cordis.patch.yml` 的不同行分别挂载。

## 安装（本地 bundle 安装）

dsh 的安装是**链接指向插件源码目录**（不是复制），所以请把仓库放在稳定目录，安装后不要随意移动/删除。

1. 在本机 dsh 中逐个安装包目录（等价于 `plugin_manager` 的 `install_bundle`，target = 包的绝对路径）：
   - `packages/recent-sessions`
   - `packages/token-daily-stats`
   - `packages/cross-review`
2. 安装会把 `@local/*` 写入目标 profile 的 `package.json`（`dependencies` 的 `link:` + `dsh.profile.bundles`）。
3. `token-daily-stats`、`cross-review` 的 Host 半只在 dsh 启动时加载，安装后**重启 dsh**。

### 依赖与兼容性

- 需与插件源码对应的 dsh 版本（客户端 slot 与 `@deepseek-ai/dsh-client-ui-primitives` 接口相关），跨大版本可能不显示或报错。
- “打开所在文件夹”使用 dsh 自带 `dsh-host-open-in-app` 的 `/open-in-app/apps` 与 `/open-in-app/open` 路由；标准 Web 配置默认包含。
- “归档会话”调用宿主 `uiWorkspace.archiveSession`；会话正在工作时可能被宿主拒绝。
- 交叉复核模式的预设是 eager 加载，插件已尽量精简预设内的子插件以控制启动开销。

## 许可证

[MIT](LICENSE)
