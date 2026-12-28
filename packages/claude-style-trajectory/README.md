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
  - 失败或中断的行追加 `Failed` / `Stopped`。
- **思考行**：进行中显示 `✻ Thinking... 12s`，完成后显示 `✻ Thought for 4s`；展开后仍是带竖线的灰色斜体思考正文。
- **保留的宿主能力**：文件链接、差异展开、终端/搜索结果卡片、图片、工具输入输出、折叠与键盘操作均由 DSH 原实现提供，本插件不重写它们。

## 使用

安装 `@local/dsh-claude-style-trajectory` 后无需配置。插件只修改界面上行标题和流程分组头的显示，不发送模型请求、不写入会话日志，也不修改会话事件。

## 耗时与数据

- 分组耗时从该组第一个节点开始，到当前时刻或该组最后一个已记录节点结束。
- 思考耗时优先取自当前会话已加载的步骤时间：从 `step/start` 到助手消息完成时间（`finalNode.time` / 节点 `time`），避免把后续工具执行时间算入思考时长。
- 历史分组若缺少开始或结束时间，则不显示无法确定的耗时；实时分组在拿不到开始时间时从本插件首次看到该分组时计时。
- 展开后的思考正文使用宿主传入的展示文本；实验性“思考翻译”插件同样占用思考正文插槽，本插件以更低优先级接管，因此在启用本插件时翻译工具栏不会显示；停用本插件即可恢复。

## 实现说明与兼容性

- 展开后的思考正文通过宿主支持的 `conversation.chat.reasoning.body` 插槽替换。
- 流程分组头、工具行与折叠思考行的 Claude 化外观，通过在 `shell.overlay` 注册一个只输出样式、不占可见空间的增强器实现。增强器读取当前会话的 Chat / Conversation 快照，并给宿主已有 DOM 临时写入 `data-ccx-*` 属性和 `aria-label`；卸载时恢复原 `aria-label`、工具标题文字并移除这些属性。
- 依赖的 0.4.0-rc.1 宿主标记：
  - 流程分组：`[data-chat-group-key]`、`[data-step-process]`、按钮的 `aria-expanded`；分组数据来自 `views.grouped('chat')` 的 `groupSource`。
  - 工具行：`[data-tool]`、`[data-state]`、`[data-disclosure-row]`、`[data-shimmer-decoration]`、`[data-shimmer]`。
  - 思考行：`[data-variant="think"]`、`[data-state]`、`[data-expanded]`、`[data-disclosure-row]`、`[data-chat-node-key]`、`[data-conversation-session]`。
- 若 DSH 升级后这些标记变化，展开的思考正文仍可用，但 Claude 化的分组标题/工具标题可能失效，需要适配。
- 插件不接管全局快捷键，展开/收起沿用宿主原有的点击和键盘操作。

## 文件

```
package.json         插件包声明
cordis.patch.yml     bundle 插入行
index.js             Host 半（空实现）
client.js            Client 半（思考正文、流程分组头、工具行增强器）
locale/{zh,en}.json  插件管理展示元数据
icon.svg             原创 Claude 风格星形图标
test/                分组标签、耗时、工具动词与注册校验
```
