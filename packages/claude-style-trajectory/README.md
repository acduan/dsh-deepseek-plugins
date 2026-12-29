# @local/dsh-claude-style-trajectory

Claude风格会话轨迹（Claude-style session trajectory）将 DSH 的会话过程改为 Claude Code 的呈现方式，同时保留宿主原有的工具详情。

## 呈现

- **流程分组头**：显示 Claude 风格的三点指示、当前活动和耗时，例如 `Thinking 1m 15s`、`Editing build_docx.js 2m 35s`。活动变化时标题随当前工具切换，计时持续更新；完成后显示 `Worked for 4m 22s`，纯思考分组显示 `Thought for 4m 22s`。
- **工具行**：
  - 每个工具行是圆角描边卡片，正文使用主文字色。
  - 搜索：`Searching …` / `Searched …`，失败时保留 `Searching … Failed`。
  - 读写与编辑：`Reading` / `Read`、`Creating` / `Created`、`Editing` / `Edited`，后面保留文件摘要和宿主本来的差异统计。
  - 技能：`Running skill …` / `Ran skill …`。
  - Shell 任务：隐藏通用的 `Bash` / `Pwsh` 标题，只显示模型给出的任务描述；没有描述时回退为 `Running command` / `Ran command`。
  - 差异统计：`+N` / `-N` 在折叠、未悬停时也始终使用 DSH 的成功/错误色显示。
  - 失败或中断的行追加 `Failed` / `Stopped`。
- **Shell 描述翻译**：启用 DSH 内置的“思考过程机器翻译”插件后，Bash/Pwsh 任务描述会复用该插件的提供方与目标语言（`auto` 跟随界面语言）翻译后显示。只为当前可见的 Shell 行发起请求，滚动到可见后再补译；翻译未启用、失败或目标语言为英文时保留原文，不影响展开卡片和命令输出。
- **代码保护**：默认跳过识别出的纯命令、代码和路径。混合描述中的反引号代码、文件路径、URL、函数调用和常见命令及参数会在本地替换为占位符，译后还原。例如 `Run npm test to verify changes` 可显示为“运行 npm test 验证更改”。占位符缺失、重复或出现未知编号时保留原文。识别基于规则，不能保证覆盖所有语法；此处理仅用于 Shell 描述，不改变思考正文翻译。
- **思考行**：进行中显示 `✻ Thinking... 12s`，完成后显示 `✻ Thought for 4s`。展开后的思考正文不再由本插件接管，使用 DSH 默认的 Markdown 渲染与字体；启用内置思考翻译插件时由该插件显示译文和原文切换。
- **保留的宿主能力**：文件链接、差异展开、终端/搜索结果卡片、图片、工具输入输出、折叠与键盘操作均由 DSH 原实现提供，本插件不重写它们。

## 使用

安装 `@local/dsh-claude-style-trajectory` 后无需配置。插件自身只增强界面标题和流程分组头，不发送模型请求，也不修改会话事件。Shell 描述翻译依赖已启用的内置翻译插件；本插件不会自动启用它。翻译请求由内置翻译插件发出，它会按自身规则使用 Session 缓存（可能向 Session 追加 `plugin:translator/*` 记录），这与直接使用该插件的思考翻译行为一致。

要翻译 Shell 描述，请在 DSH 插件管理中启用 `@deepseek-ai/dsh-experimental-cot-translation-bundle`，并在其设置中选择提供方和目标语言（默认 Bing，目标语言 `auto` 跟随界面语言）。工具描述与思考正文共用该翻译插件的设置。

## 耗时与数据

- 分组耗时从该组第一个节点开始，到当前时刻或该组最后一个已记录节点结束。
- 思考耗时优先取自当前会话已加载的步骤时间：从 `step/start` 到助手消息完成时间（`finalNode.time` / 节点 `time`），避免把后续工具执行时间算入思考时长。
- 历史分组若缺少开始或结束时间，则不显示无法确定的耗时；实时分组在拿不到开始时间时从本插件首次看到该分组时计时。
- 思考正文直接使用宿主默认渲染，因此内置“思考过程机器翻译”插件的正文插槽可以正常显示；本插件不再遮挡该翻译插件。

## 实现说明与兼容性

- 流程分组头、工具行与折叠思考行的 Claude 化外观，通过在 `shell.overlay` 注册一个只输出样式、不占可见空间的增强器实现。增强器读取当前会话的 Chat / Conversation 快照，并给宿主已有 DOM 临时写入 `data-ccx-*` 属性和 `aria-label`；卸载时恢复原 `aria-label`、工具标题文字并移除这些属性。
- Shell 描述翻译复用配置文件里内置翻译插件提供的 `cotTranslation` Remote 服务：先读取 `limits` 得到当前提供方、目标语言和长度上限，再调用 `translate`。该依赖是可选的；翻译服务不可用时增强器保持宿主原文。翻译结果只保存在当前页面的内存缓存中，宿主翻译插件会按其 Session 缓存规则持久化。
- 差异统计通过给 `+N` / `-N` 的文本节点添加 `data-ccx-diff-added` / `data-ccx-diff-removed` 标记并用主题 token 着色实现。
- 依赖的 0.4.0-rc.1 宿主标记：
  - 流程分组：`[data-chat-group-key]`、`[data-step-process]`、按钮的 `aria-expanded`；分组数据来自 `views.grouped('chat')` 的 `groupSource`。
  - 工具行：`[data-tool]`、`[data-state]`、`[data-disclosure-row]`、`[data-shimmer-decoration]`、`[data-shimmer]`。
  - 思考行：`[data-variant="think"]`、`[data-state]`、`[data-expanded]`、`[data-disclosure-row]`、`[data-chat-node-key]`、`[data-conversation-session]`；思考正文插槽 `conversation.chat.reasoning.body` 不再由本插件注册。
- 若 DSH 升级后这些标记变化，Claude 化的分组标题/工具标题可能失效，需要适配。
- 插件不接管全局快捷键，展开/收起沿用宿主原有的点击和键盘操作。

## 文件

```
package.json         插件包声明
cordis.patch.yml     bundle 插入行
index.js             Host 半（空实现）
client.js            Client 半（流程分组头、工具行增强器、差异配色与描述翻译）
locale/{zh,en}.json  插件管理展示元数据
icon.svg             原创 Claude 风格星形图标
test/                分组标签、耗时、工具动词、翻译与注册校验
```
