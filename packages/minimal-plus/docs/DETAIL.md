# 极简+ · 专注守卫

独立于内置「极简模式」的预设（id `minimal-plus`）。动手方式仍是持久 Shell + `read_image`；新增的是三层执行纪律，而不是更多工具。

## 三层结构

1. **系统提示层**：`persona.prefix` 只保留极简身份。`focus-guard:protocol` 常驻系统提示，要求先想清再动手、必要验证通过即交付、只做被要求的改动、不越界读取、结尾只说结果。两者都属于系统提示；规则不依赖关键词触发，不代表工具层能强制执行全部行为。
2. **项目层（软）**：`agent-instructions` 从项目根到当前目录自动加载 `AGENTS.md` / `CLAUDE.md` / `AGENTS.local.md` / `CLAUDE.local.md`。本包 `docs/AGENTS.md` 是一份可直接复制到项目根的模板。
3. **硬约束层**：`focus-guard` 检查工具输入和结果：
   - **改动范围**：写工具的目标路径，或 Shell 命令中带写入意图的路径，必须落在会话工作区（或 `allowPaths`）内，且不得命中 `protectedPaths`（默认 `.git`、`.env`）。
   - **验证次数**：不限制成功次数。同一 Agent 的相同验证命令在 120 秒内连续失败两次后暂停；成功后清零。Office 原生工具如可用，共享引擎失败计数。
   - **交付**：按用户请求关键词追加开发或文档提示，检测常见整盘扫描和无条件 SQL 清理。`/delivery-status` 查看当前 Agent 工具统计、记忆状态和可用的会话输出 Token 计数。
   - **项目记忆**：可写主会话检测到支持的代码变更后，在根目录 `AGENTS.md` 的 `delivery-guard:begin/end` 标记间维护清单类型和成功的白名单命令。人工指令放在标记外。

## 守卫边界

- 除部分整盘扫描外不阻断读取；规则不是文件沙箱或数据库权限控制。
- Shell 写入识别基于 PowerShell / bash 常见写命令与重定向的正则；无法静态解析的写法（例如变量拼接路径、脚本内部写入）不会命中，属于有意 fail-open，避免误伤。
- 项目记忆不读取历史会话；文件冲突不强制覆盖。
- 验证计数只在当前进程内按会话隔离，不持久化；重启 DSH 后清零。

## DSH 原生 `/init`

`/init [目录] [--force]` 扫描会话工作区并生成 `AGENTS.md` 骨架，**不调用 Codex CLI**。

- 通过 `ctx.fs` 只读扫描顶层目录、`package.json` 的 scripts、README 首句，据此推断技术栈、安装/验证命令和目录清单；
- 生成内容包含「DSH 使用约定」段：推荐预设、技能按需加载、常用 DSH 命令、权限预设，以及**关键禁区必须同步到 focus-guard 的 protectedPaths**；
- 默认不覆盖已有 `AGENTS.md`，确认覆盖用 `/init --force`；
- 拒绝在工作区外生成；扫描限制在顶层 300 个条目、单文件 64 KiB 以内；
- 生成的是骨架，不是决策：所有「待补充」项、禁区和完成标准仍需人工审核。

## 配置

在 `cordis.patch.yml` 的 `focus-guard` 行里修改：

| 字段 | 默认 | 含义 |
| --- | --- | --- |
| `logOnly` | `false` | 只观察，不拦截也不自动写记忆 |
| `failureLimit` | `2` | 同一验证命令的失败阈值，取代 `maxVerifyRuns` |
| `autoMemory` | `true` | 在极简+ 开发轮次后自动维护项目记忆 |
| `allowPaths` | `[]` | 额外允许写入的路径（相对工作区或绝对路径） |
| `protectedPaths` | `['.git', '.env']` | 永不许写入的路径 |
| `workspace` | 会话工作目录 | 显式指定时优先作为范围检查根目录，不改变项目记忆归属 |
| `guardShellWrites` | `true` | 是否检查 Shell 命令中的越界写入 |
| `verifyPatterns` | 内置清单 | 覆盖验证命令识别正则 |

## 安装与切换

在插件页添加本地目录，或用 `plugin_manager install_bundle` 安装 `E:\ai_workspace\dsh-plugins\packages\minimal-plus`。新建会话在模式选择器选择「极简+ · 专注守卫」；已有会话保留创建时的预设。

本地安装是链接到源码目录，请勿移动或删除 `E:\ai_workspace\dsh-plugins`。
