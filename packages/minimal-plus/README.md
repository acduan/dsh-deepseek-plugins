# 极简+ · 执行效率守卫 v0.12.6

极简+ 是独立的 DSH Agent 预设。它保留持久 Shell、`read_image` 和 `/compact`，支持自定义技能、项目记忆、任务估时和重复失败提醒。不会替换内置极简预设，也不修改默认模型或推理强度。

## 开始使用

在 DSH 插件页添加本地 `packages/minimal-plus` 目录。完全退出并重启 DSH，新建会话选择「极简+ · 执行效率守卫」。本地安装使用目录链接，更新后无需重复安装。

| 命令 | 用途 |
| --- | --- |
| `/init` | 在工作区创建 `AGENTS.md` 指南骨架。已有文件默认保留；确认覆盖时才使用 `/init --force`。 |
| `/delivery-monitor` | 打开当前会话的实时面板，不额外请求模型。 |

监护面板显示阶段和风险提示，以及已用时间、预计用时、工具调用与失败、交付证据、输出和总 Token。标题栏可拖动，折叠或页面不可见时暂停刷新，按 Esc 关闭。预算使用率不是完成率，核验提示不替代实际验收。

## 技能和记忆

极简+ 由守卫将极简身份和执行规则合为唯一的 `complete` 系统提示段。不要同时开启 `persona.complete`。项目指令和技能目录仍由 DSH 单独加载；目录中每项描述最多 80 字符，不截断技能正文。运行 `node --test test/composition.test.mjs` 可离线对比常驻字符数，不含工具、项目上下文及用户消息，也不代表首轮 Token 用量。

Windows 持久 PowerShell 使用 `-NoLogo -NoProfile -NonInteractive`，不会加载个人配置或等待交互输入。请使用显式参数代替 `Read-Host`。Bash 沿用 DSH 原生启动方式。两端遇到命令过长时会提示分段执行，不自动改写或重试命令。

将带 `name` 和 `description` 的 `SKILL.md` 放入用户或项目的 `.dsh/skills/<技能名>/`。输入 `/技能名 需求` 指定技能，也可由模型按需选择。

可写主会话可以维护 `AGENTS.md` 的自动标记区及 `PROJECT_EXPERIENCE.md`。手写规则放在标记区外；如不希望自动写入，在 `cordis.patch.yml` 的 `focus-guard` 配置中设置 `autoMemory: false`。

## 边界和维护

插件检查常见越界写入、批量操作和重复失败，不是完整沙箱。仍应使用 DSH 权限预设限制操作范围。历史预算按同模型同类任务校准，不代表账单或硬性限额。

在插件目录运行 `node --test`。比对安装包内置预设时，用 Electron 的 Node 模式运行 `test/composition.test.mjs`，并设置 `DSH_INSTALL_DIR` 指向 `@deepseek-ai/dsh`。

[配置与使用细节](docs/DETAIL.md) · [更新日志](CHANGELOG.md)
