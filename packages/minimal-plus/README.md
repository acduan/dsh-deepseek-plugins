# @local/dsh-minimal-plus — 极简+ · 专注守卫

DSH（DeepSeek Harness）的**独立增强预设**（id `minimal-plus`）。内置「极简模式」保持原样；本包推倒重来，把「极简+」从「加工具」改为「加纪律」：

- 保留极简的人设、持久 Shell（Windows 为 pwsh）与 `read_image`；
- 人设里加入五条全局执行约束（软约束）；
- 自动加载项目 `AGENTS.md`，并附带可复制的模板（项目层）；
- 用 `tools/pre-execute` 加两道硬守卫：改动范围 + 验证次数上限。

## 三层结构

| 层 | 载体 | 管什么 | 强制力 |
| --- | --- | --- | --- |
| 人设 | `persona` 前缀 | 先想清再动手、一次验证即交付、只做被要求的改动、不越界读取、结尾只说结果 | 软（模型遵循） |
| 项目 | `agent-instructions` + `docs/AGENTS.md` 模板 | 项目命令、目录职责、禁区、完成标准 | 软（每次会话自动加载） |
| 命令 | `command-init` 的 `/init` | 按项目实际内容生成 DSH 版 `AGENTS.md` 骨架 | 直接生成文件，需人工审核 |
| 硬守卫 | `focus-guard`（`index.js`） | 越界写入拦截、验证命令每会话次数上限 | 硬（工具层 `tools/pre-execute`） |

分工：插件硬执行的（越界写、测试超次）不在人设里重复；插件管不了的（读边界、语义范围、输出风格）才写人设；项目特有的命令和禁区放 `AGENTS.md`。

## 硬守卫怎么工作

按 DSH `0.3.0-rc.4` 的真实事件签名实现：

```js
'tools/pre-execute'(exec, next) => Promise<PreToolDecision>
// 拒绝：return { kind: 'deny', reason }
// 放行：return next()
```

**没有** `payload.deny()` 这种写法——那是旧预览版的接口。本包按当前版本返回决策对象。

- **改动范围**：写工具的目标路径，以及 Shell 命令中带写入意图的路径（PowerShell cmdlet、`cp/mv/rm/mkdir`、重定向、`git apply/checkout/...` 等），必须落在会话工作区或 `allowPaths` 内，且不得命中 `protectedPaths`（默认 `.git`、`.env`）。工作区优先取会话工作目录，其次取工具 host 的 cwd，最后取配置里的 `workspace`。
- **验证次数**：命中测试/构建/检查命令即计数（默认每会话 2 次），超出后拒绝调用并提示「停止重复测试，直接交付当前结果，并说明尚未验证的部分」。
- **范围**：只管「写」和「验证次数」，不管读取。内部异常时放行并记日志（fail-open），避免守卫 bug 卡死任务。
- **识别边界**：Shell 写入靠正则识别；变量拼接路径或脚本内部写入不会命中，属有意 fail-open。

配置项（`cordis.patch.yml` 的 `focus-guard` 行）：`logOnly`、`maxVerifyRuns`、`allowPaths`、`protectedPaths`、`workspace`、`guardShellWrites`、`verifyPatterns`。升级后建议先把 `logOnly` 设为 `true`，观察控制台 `[focus-guard]` 日志，确认字段与计数正常后再改回 `false`。

## DSH 原生 `/init`

`/init [目录] [--force]`：扫描会话工作区，生成面向 **DSH 使用**的 `AGENTS.md` 骨架，不依赖 Codex CLI。

- 用 `ctx.fs` 扫描顶层目录、`package.json` scripts 与 README 首句，推断技术栈、安装/验证命令和目录清单；
- 写入「DSH 使用约定」段：推荐预设、技能按需加载、`/compact`/`/goal` 等常用命令、权限预设，以及关键禁区必须同步到 `focus-guard.protectedPaths`；
- 默认不覆盖已有文件；`--force` 才覆盖；拒绝在工作区外生成；
- 扫描限制：顶层 300 条目、单文件 64 KiB；生成的是骨架，所有「待补充」项仍需人工审核。

## 与内置「极简模式」的关系

| | 极简模式（内置） | 极简+ · 专注守卫（本包） |
| --- | --- | --- |
| 人设 | `You are a helpful software engineer assistant.` + `complete: true` | 同一句 + 五条执行约束；`complete: false` 以便 `agent-instructions` 生效 |
| 持久 Shell | 有（Windows 为 pwsh） | 相同 |
| `read_image` | 有；不提供 read / write / edit | 相同 |
| 自动压缩 + `/compact` | 有 | 相同 |
| `AGENTS.md` 自动加载 | 无 | 有 |
| 硬守卫 | 无 | 有 |
| 技能 / `/plan` / Computer Use | 无 | 无（已从旧版移除） |

动手方式仍只有 Shell + `read_image`；没有 `read`/`write`/`edit`/`apply_patch`、文件搜索、Web、任务、待办、子代理、插件管理等工具。

## 安装

1. 在 DSH 插件页添加本地目录 `E:\ai_workspace\dsh-plugins\packages\minimal-plus`（等价于 `plugin_manager install_bundle`，target 为该绝对路径）。本地安装是 `link:` 到源码目录，请勿移动。
2. 命令行（Desktop 内置运行时，HMR 会热重载）：

   ```powershell
   $dsh = 'D:\Users\Administrator\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'
   & $dsh plugin --profile desktop add 'link:E:\ai_workspace\dsh-plugins\packages\minimal-plus'
   ```

3. 新建会话，在模式选择器选「极简+ · 专注守卫」。已有会话保留创建时的预设。
4. 重新装配（已安装时 `install_bundle` 不会重载）：

   ```json
   { "action": "set_plugin", "target": "preset-minimal-plus", "enabled": true }
   ```

## 文件

```
package.json          dsh.bundle.patch + engines.dsh: ^0.3.0-rc.4
cordis.patch.yml      仅 insert preset-minimal-plus，包含 persona / tool-fs /
                      agent-instructions / focus-guard / command-init / compaction / persistent-shell
index.js              Host 半：tools/pre-execute 双守卫
init.js               Host 半：DSH 原生 /init 命令
locale/{zh,en}.json   插件管理展示元数据（含 detail 文档）
docs/DETAIL.md        插件详情文档
docs/AGENTS.md        可复制到项目根的 AGENTS.md 模板
icon.svg              原创图标（36×36，盾牌 + 加号）
test/                 composition.test.mjs + plugin.test.mjs + init.test.mjs
README.md
```

## 依赖与兼容性

- 面向 DSH `0.3.0-rc.4`（`engines.dsh: ^0.3.0-rc.4`）。行内插件包全部由 DSH 安装自带，本包没有 npm 依赖、没有安装脚本。
- `focus-guard` 通过 `ctx.get('workingDirectory')` 读取会话工作目录；该服务缺失时回退到工具 host cwd 或配置 `workspace`。
- DSH 大版本升级后先跑 `node --test`；若事件签名或行名变化，按测试报错调整。

## 测试

```powershell
cd E:\ai_workspace\dsh-plugins\packages\minimal-plus
node --test
```

## 许可证

[MIT](../../LICENSE)
