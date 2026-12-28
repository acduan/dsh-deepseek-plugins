# @local/recent-sessions · 最新会话与搜索

左侧栏“最新会话/最近会话”面板与 `Ctrl+F` 会话搜索的统一插件（一个 package、一个 bundle、一个 `shell.overlay` 会话列表与搜索注册）。

## 最近会话列表

- 左侧栏顶部可折叠、可滚动的最近会话列表；当前会话高亮，状态点与相对时间。
- 单击打开会话；拖到输入框插入宿主原生会话引用；悬停信息卡与右键菜单（新建会话、重命名、复制 Session ID、打开所在文件夹、归档）。
- “最新会话”标题栏右侧新增搜索按钮，点击等同于在对话中按 `Ctrl+F`。

## Ctrl+F 会话搜索

### 当前会话（默认标签）

搜索当前会话已加载的消息与记录，结果按以下快捷标签筛选（带命中数；数据只分三类，另保留“全部”视图）：

| 标签 | 搜索内容 |
|---|---|
| 全部 | 用户、轨迹、交付产物 |
| 用户 | 用户消息与 steering |
| 轨迹 | 过程的全部记录：思考、过程性说明、上下文/系统注入、工具调用与普通工具结果、命令、错误与重试等 |
| 交付产物 | 每轮最终交付结论、`present` 交付结果，以及本轮 `deliverables` 中的交付文件与已生成文件路径 |

- 选择结果后按 `Enter` 或点击即关闭搜索层、滚动到对应消息/回合尾部并保留高亮；折叠区会被展开，思考命中会展开思考正文，工具命中会尝试展开单个工具结果面板。
- 高亮保留到下一次搜索或切换页面；`Esc`、遮罩或关闭按钮关闭。
- 只搜索当前已加载的对话窗口；更早历史可在“全部会话”的全文索引中搜索并打开。

### 全部会话

- 空查询显示“新建会话”“打开文件夹”与最近会话。
- 输入后本地匹配会话标题/路径/工作区，并调用宿主 `session.searchStream` 搜索标题、用户提示、助手正文、思考与工具记录；点击结果打开会话。
- 输入框为 combobox/listbox 语义，`↑/↓` 选择、`Enter` 定位/打开；索引建立中与失败时显示状态并可重试。

### 快捷键

- `Ctrl+F`（macOS `⌘F`）在对话页面打开搜索层，无论输入焦点在对话、编辑器或正文中都可再次聚焦；但焦点在代码查看器内时让位给“文件内查找”，终端内不抢占。快捷键以只读固定动作 `session.find` 出现在“快捷键”参考中。
- 没有占用 `Ctrl+O`（DSH 已将其用于“添加工作区”）。

## 安装与兼容

dsh 的本地安装为链接本目录；放在稳定目录后通过本地 bundle 安装（target = 本目录绝对路径）。安装会在 profile 的 `package.json` 注册 `@local/recent-sessions`。

- 目标版本 DSH `0.4.0-rc.1`。
- 使用宿主 Client 服务：`slots`、`locale`、`contextMenus`、`sessions`、`workspaces`、`shortcuts`、`layout`、`uiWorkspace`、`uiConversation`。
- 搜索当前会话依赖宿主对话 DOM 标记（`data-conversation-session`、`data-chat-node-key`、`hidden="until-found"` 的 `beforematch` 事件、`[data-variant="think"]`、`[data-disclosure-row]`、`[data-tool="present"]`、`[data-presented-files-row]`）；宿主升级后若标记变化，标题/正文作为稳健回退仍可搜索，但“定位并展开/高亮”可能降级为提示。
- “打开文件夹”沿用宿主的目录选择与会话权限；无权限或用户取消不改变当前会话。
- `session-search` 原独立包已合并进本包，不再需要单独安装。

## 文件

```
package.json         插件包声明
cordis.patch.yml     bundle 插入行
index.js             Host 半（空实现）
client.js            Client 半（最近会话列表 + 合并的搜索层）
locale/{zh,en}.json  插件管理展示元数据
icon.svg             图标
test/                纯逻辑、搜索分类与注册测试
```
