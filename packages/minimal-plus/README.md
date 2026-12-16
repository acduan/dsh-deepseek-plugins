# @local/dsh-minimal-plus — 极简+

DSH（DeepSeek Harness）的**独立增强预设**。内置「极简模式」保持原样；本包新增一个
「极简+」（preset id `minimal-plus`），在新建任务 / 新会话的模式选择器里排在五个内置
预设之后。

## 与内置「极简模式」的关系

| | 极简模式（内置） | 极简+（本包） |
|---|---|---|
| 人设 | `You are a helpful software engineer assistant.` | 同一句；`includeRuntimeContext: false` |
| 持久 Shell | 有（Windows 为 pwsh，无状态型 bash） | 与内置相同 |
| `read_image` | 有；不提供 read / write / edit | 与内置相同 |
| 自动压缩 + `/compact` | 有 | 与内置相同 |
| 技能（Skills） | 无 | **标准按需技能**：`skill` 工具 + `/name` 调用 |
| 计划模式 `/plan` | 无 | **有**：进入 / `/plan off` / 计划评审 |
| 提问工具 `ask_user_question` | 无 | **有**（`/grill-me` 与需求澄清用） |
| Computer Use | 无 | **有**：`cua_run_code`（程序式 CUA） |

没有加入标准模式里的 `read` / `write` / `edit` / `apply_patch`、文件搜索、Web、任务、待办、
子代理、插件管理等工具——极简+ 仍然只有 Shell + `read_image` 两种动手方式。

## 新增能力怎么用

- **技能**：沿用 DSH 标准技能机制。会话提示里只发布名称 + 摘要的目录；完整
  `SKILL.md` 只有在你输入 `/grill-me` 这类显式调用、或模型判断任务匹配后调用
  `skill` 工具时才加载。发现根为：
  - 项目：`<项目根>/.dsh/skills`、`<项目根>/.agents/skills`；
  - 用户：`~/.dsh/skills`、`~/.agents/skills`（即本机 `C:\Users\Administrator\.dsh\skills`）；
  - 随 DSH 安装的 `dsh-doc`（及升级技能），以及本包提供的 `computer-use`。

  例如本机已安装的 `grill-me` 就在 `~/.dsh/skills/grill-me`，无需复制进本仓库。
- **`/plan`**：在输入框键入 `/plan`（可跟一条消息）进入计划模式；agent 先探索、给出
  计划并通过 `exit_plan_mode` 请求评审，批准后才执行。`/plan off` 手动退出。
- **Computer Use**：宿主 `ui-cua` 已启用时，`cua-windows` / `cua-macos` 提供方会为
  「不是 `ptc`」的预设自动注册 `cua_run_code`（程序里可用全局 `cua` 对象）；本预设
  因此直接可用。首次操作某个应用会走宿主的应用授权；系统键鼠输入仍受
  「自动电脑操作」设置里的开关约束。规则以 `computer-use` 技能按需加载：输入
  `/computer-use` 或让模型调用 `skill` 工具即可。`cua-windows` 的 `agentPreset`
  仍指向内置 `ptc`，所以 `ptc` 模式拿到的是原生 `cua` 工具而不是 `cua_run_code`。

## 为什么不用 `complete: true`

内置极简模式的人设带 `complete: true`，会独占整段系统提示词。`/plan` 的
`plan:policy` 与 CUA 的操作指引都是条件性系统段；`complete` 会把它们压掉。
极简+ 保留同一句人设和 `includeRuntimeContext: false`，只去掉 `complete`，因此
`/plan` 与 Computer Use 在需要时能注入指引，平时不增加提示词。

## 安装（本地 bundle）

1. 在 DSH 插件页添加本地目录 `E:\ai_workspace\dsh-plugins\packages\minimal-plus`，
   等价于 `plugin_manager` 的 `install_bundle`（target = 该绝对路径）。本地安装是
   `link:` 到源码目录，请保持在 `E:\ai_workspace\dsh-plugins` 不要移动。
2. 安装后 `dsh.profile.bundles` 会多出 `@local/dsh-minimal-plus`。它只插入
   `preset-minimal-plus` 一行，**不覆盖**内置 `preset-minimal`。
3. 新建会话，在模式选择器选择 **极简+**。已有会话保留创建时的预设。

命令行（Desktop 内置运行时，可在 DSH 关闭或开启时使用；HMR 会热重载）：

```powershell
$dsh = 'D:\Users\Administrator\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'
& $dsh plugin --profile desktop add 'link:E:\ai_workspace\dsh-plugins\packages\minimal-plus'
```

## 文件

```
package.json         dsh.bundle.patch + 本地包声明（engines.dsh: ^0.3.0-rc.2）
cordis.patch.yml     仅 insert preset-minimal-plus；不含任何内置行覆盖
index.js             Host 半：把宿主 dsh-cua 包的 computer-use 规则注册为本预设作用域的按需技能
locale/{zh,en}.json  插件管理展示元数据（标题：极简+ / Minimal+）
icon.svg             原创图标（36×36）
test/                composition.test.mjs + plugin.test.mjs
README.md
```

## 依赖与兼容性

- 面向本机运行的 DSH `0.3.0-rc.2`（`engines.dsh: ^0.3.0-rc.2`）。行内使用的插件包
  （`dsh-skill-filesystem`、`dsh-tool-skill`、`dsh-tool-ask-user`、`dsh-plan-mode`、
  `dsh-cua`、`dsh-terminal*` 等）全部由 DSH 安装自带，本包没有 npm 依赖、没有安装脚本。
- `skill-filesystem.customSkillDirs` 的 `!!js` 通过 Desktop 发布的
  `ctx.get('profileContext').installAnchor` 解析随包技能；不依赖 `DSH_INSTALL_DIR`
  环境变量，也不从本包自己的目录解析。
- `index.js` 的 `computer-use` 规则从宿主 `@deepseek-ai/dsh-cua/assets/computer-use.md`
  读取，随宿主升级自动更新；读取失败只记警告，不影响预设其他部分。
- 升级 DSH 大版本后先运行 `node --test`；若行名或配置 schema 变化，按测试报错调整。

## 测试

```powershell
cd E:\ai_workspace\dsh-plugins\packages\minimal-plus
node --test
```

普通 Node 无法穿越 `app.asar`，涉及安装目录的断言会跳过；用 DSH 内置的 Electron
运行时跑完整校验：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& 'D:\Users\Administrator\AppData\Local\Programs\DeepSeek Harness\DeepSeek Harness.exe' --test
```

## 许可证

[MIT](../../LICENSE)
