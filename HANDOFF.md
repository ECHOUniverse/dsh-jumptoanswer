# 交接文档：DSH 桌面端「跳到最近回复顶部」按钮（插件方案）

## 1. 原始需求（用户原话）

> dsh desktop在如图聊天区域右下角会适时显示到达底部的跳转按钮，现在需要在这个基础上加入一个新功能：在相同的位置加入跳转到最近回复顶部按钮，显示为向上的箭头。dsh相关代码可以从github获取

## 2. 用户已确认的决策（2026-12-08，通过 ask_user_question）

| 维度 | 决定 |
| --- | --- |
| 跳转目标 | 助手回复的起点：最新一回合中助手部分的第一行；有过程/「已处理」折叠行就对齐它，否则对齐答案正文第一行 |
| 显示规则 | 目标行顶部滚出可见区域（在上方或下方都算）时才显示；在屏内隐藏；与「回到底部」按钮叠放 |
| 点击后行为 | 跳一次，并停止跟随底部 |
| 交付方式 | 作为 DSH 插件（不改动 DSH 源码） |
| 版本基线 | API 参考 GitHub 最新 master；实际运行版本是已安装的 0.2.3-alpha.2 |

## 3. 当前状态（重要）

- 本会话处于 **plan mode**；已用 `exit_plan_mode` 提交完整方案，用户**未批准也未给反馈**（dismissed 后自行回复）。
- 工作区 `/Volumes/WD-1T/00_Workspace/00_Active/01_coding-project/dsh-jumptoanswer` **为空**：尚未创建任何插件文件，未安装任何插件，未改动 DSH 源码与 profile 目录。
- 方案全文未落盘（只存在于上一会话的 `exit_plan_mode` 调用里），因此本文件第 5 节完整重述了规格。
- 下一会话的第一步：向用户确认是否按第 5 节实施（或按用户新反馈调整），不要直接开工。

## 4. 环境与读取宿主源码的方法

- 工作区（插件包根目录）：`/Volumes/WD-1T/00_Workspace/00_Active/01_coding-project/dsh-jumptoanswer`
- 已安装 DSH：0.2.3-alpha.2；宿主源码在 asar：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/`
- asar 读取限制：`tools.read` 可用；`grep` / `glob` / `ls` / `cat` 不可用（报 `Not a directory`）。脚本化读取用：
  `ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" -e "<node 脚本>" '<路径>'`（路径参数必须单引号）
- 临时只读克隆（可能已被清理）：`/tmp/dsh-src.NscblR/repo`（master `da0d9842537f4ce472691d53ad9467eaa5a0b0a8`）
- asar 内**没有** `dsh-client-ui-primitives` 与 `dsh-client-ui-slots` 包（已打包进宿主 bundle）→ 插件里不能 `require` 它们。
- 用户级工作规则见 `~/.dsh/AGENTS.md`（始终中文回复、子智能体执行、询问用 ask_user_question、长命令用 pty 终端、权限申请文案用中文等）。

## 5. 实施方案（待用户批准；以下事实均已在已安装版本源码中核实）

### 5.1 为什么只能用 `shell.overlay`

- 宿主**没有**向插件暴露任何聊天滚动 API（无 scroller、无 followingTail、无 scrollToRow）。
- `conversation.chat.aside` 是 `single` 槽位且已被会话面板占用（`dsh-client-ui-session-panel/src/client/index.ts:78`）：同优先级再注册会抛错，换优先级会**遮蔽**面板（ui-slots `register()` / `heads()` 语义）。不可用。
- 唯一可叠加的浮层槽位是 `shell.overlay`（`list`/`root`，声明于 `dsh-client-ui-layout/src/client/index.ts:107`）：`.overlayLayer { position:absolute; inset:0; z-index:20; pointer-events:none }`、`.overlayLayer > * { pointer-events:auto }`（`AppFrame.module.css:363-372`）。官方注释明确它是「放自己浮层」的叠加位，用新 `id` 即可。
- 宿主滚动采样会把程序化滚动判定为「读者移动」并在 500ms 内结算、释放跟随底部（`use-chat-viewport.ts:659` 的 `movedByReader`、`use-chat-reading.ts:159-169/243-259`、`use-scroll-follow.ts:90-95`）→ 「跳一次并停止跟随底部」无需任何宿主 API。

### 5.2 插件包结构（工作区根目录即包根）

```
dsh-jumptoanswer/
├── package.json        # 插件清单
├── cordis.patch.yml    # - insert: - id: dsh-jumptoanswer / name: '@local/dsh-jumptoanswer'
├── index.js            # export function apply() {}  （宿主侧无逻辑）
├── client.js           # window.__ModuleLoader__.load({ id:'@local/dsh-jumptoanswer', factory(require){...} })
├── locale/en.json      # {"meta":{"title":...,"description":...,"detail":"docs/DETAIL.md"}}
├── locale/zh.json      # 中文 meta（官方模板只带 en，需自建）
├── docs/DETAIL.md      # 依赖的宿主 DOM 属性/CSS 变量清单 + 升级回归清单
└── icon.svg            # ≤256 KiB，包内相对路径
```

`package.json` 关键字段：`name: '@local/dsh-jumptoanswer'`、`private: true`、`type: module`、`exports`（`.` / `./client` / `./locale/*.json` / `./icon`）、`files`（含 patch、locale、docs、icon）、`engines.dsh: '^0.2.3-alpha.2'`（以运行版本为下界、预发布后缀照抄；若安装报 `incompatible-version` 则按插件页显示的宿主版本调整）、`dsh.bundle.patch: './cordis.patch.yml'`、`dsh.client = { platform:'web', immediately:true, inject:['@deepseek-ai/dsh-client-ui-layout','@deepseek-ai/dsh-client-locale'] }`。

`client.js` 注册骨架（手写、无打包器，只用 `React.createElement`）：

```js
window.__ModuleLoader__.load({ id: '@local/dsh-jumptoanswer', factory(require) {
  const React = require('react'); const h = React.createElement
  return { inject: ['slots', 'locale'], apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'jumptoanswer: dictionaries')
    ctx.effect(() => installStyle(), 'jumptoanswer: styles')   // <style> 元素，卸载时移除
    return ctx.slots.inject('shell.overlay', () => ctx.slots.register(
      { name: 'shell.overlay', id: 'jumptoanswer.latest-reply', locale: NS, order: 10 },
      JumpToLatestReply))
  } }
} })
```

### 5.3 运行时算法（只读 DOM 查询 + 一次 `scrollTop` 写入）

**定位宿主聊天视图**（每次重算校验，失联则重新发现）

- 候选 `document.querySelectorAll('[data-conversation-scroll]')`，取含聊天列且**可见面积最大**者（主会话优先于嵌入视图）。
- `column = scroller.querySelector('[data-chat-flow][data-chat-motion]') ?? scroller.querySelector('[data-chat-flow]:not([data-step-process-content] *)')`（分组内容区也带 `data-chat-flow`，必须排除）。
- `list = column.parentElement`（宿主 `.scroll`）；`scroller = list.closest('[data-conversation-scroll]') ?? list`（与宿主 `attach()` 同规则，见 `use-chat-viewport.ts:117-121`）；`composer = scroller.querySelector('[data-composer-seat]')`；`root = list.parentElement`（宿主 `.root`，带 `data-chat-following-tail`）。
- 找不到聊天视图 → 隐藏按钮。

**目标行 = 最近回复顶部**（行属性见 `ChatNodeSeat.tsx:153-165`、`ChatGroupSeat.tsx:191-194`）

```
latestTurn = max(Number(row.dataset.chatTurn))            // column 内所有 [data-chat-flow-key]
rows       = column.querySelectorAll('[data-chat-turn="latestTurn"]')  // DOM 顺序，分组行先于成员
target     = rows.find(助手侧 && 可见)
助手侧      = kind ∈ {'turn-process','assistant-step'} 或 row.dataset.chatGroupKey !== undefined
可见        = !row.hidden && !row.closest('[hidden]') && rect.height > 0
```

无 `target`（最新回合还没有助手行、只有回声/错误行）→ 隐藏按钮。

**可见性**（可见带 = 滚动容器顶边 → 输入框顶边）

```
bandTop = scrollerRect.top;  bandBottom = composerRect?.top ?? scrollerRect.bottom
show = targetRect.top < bandTop - 4 || targetRect.top > bandBottom - 4
```

**位置与叠放**（与宿主 `.toBottom` 同一套几何；已推导宿主按钮右缘 ≡ 聊天列右缘）

```
right      = columnRect.right
baseBottom = (composerRect?.top ?? scrollerRect.bottom) - 16
stacked    = !root.hasAttribute('data-chat-following-tail')   // 宿主回到底部按钮可见
bottom     = stacked ? baseBottom - 34 - 8 : baseBottom
left/top   = 换算到 .overlayLayer 自身矩形内的 absolute 坐标
```

根容器 `position:absolute; pointer-events:none`，按钮 `pointer-events:auto`（覆盖层 `> *` 默认 auto，必须显式关掉）。

**点击**（镜像宿主 `align(row, 24)`，见 `use-chat-viewport.ts:954-980`；即时滚动，天然满足减少动效）

```
next = clamp(scroller.scrollTop + (targetRect.top - scrollerRect.top) - 24,
             0, scroller.scrollHeight - scroller.clientHeight)
scroller.scrollTop = next
```

不派发任何合成事件、不用 `scrollIntoView`、不写宿主状态；跟随底部由宿主采样自动释放。

**观察与重算**（在 `apply` 内用 `ctx.effect` 注册并返回清理函数）

- `scroll`（passive，挂当前 scroller）+ `ResizeObserver`（scroller / composer / column）+ `MutationObserver`（`root` 所在 frame，`childList+subtree+attributes`，属性过滤 `hidden`、`data-chat-turn`、`data-chat-flow-kind`、`data-chat-group-part`、`data-turn-process-hidden`、`style`）→ 统一 `requestAnimationFrame` 合并后 `measure()`。
- 状态只在 `(visible, left, top)` 变化时 `setState`。

### 5.4 样式与可访问性

- 34×34px、`border-radius:100px`、`color: var(--dsw-alias-label-primary)`、`background: var(--dsw-alias-button-floating-fill)`、`box-shadow: var(--dsw-elevation-panel)`、hover `--dsw-alias-button-floating-hover`、无边框、`cursor:pointer`（与宿主 `.toBottom` 一致，继承宿主主题）。
- 图标：内联 SVG 向上箭头，16px，`currentColor`，`aria-hidden="true"`（宿主 chevron 图标包不可 require）。
- `<button type="button" aria-label={t('control.latestReplyTop')} title=同>`；zh「跳到最近回复顶部」/ en "Jump to top of latest reply"。运行时词典内联在 `client.js`；`locale/*.json` 只放插件 meta。

### 5.5 边界情况

1. 最新回合无助手行 / 目标行全部隐藏或高度 0 → 隐藏。
2. 目标在屏内（含 4px 容差）→ 隐藏；跳转后立即隐藏。
3. 跟随底部且回复很长（目标在上方）→ 显示；点击后跳到顶部，宿主释放跟随。
4. 跳转落点距底部 ≤24px（极短回复）→ 宿主仍判为跟随底部，按钮随即隐藏；接受该行为。
5. 历史加载（prepend）与折叠动画 → 只读，不干预宿主补偿。
6. 会话切换 / 会话面板关闭 → 重新发现；无聊天视图 → 隐藏。
7. 输入框高度变化（多行草稿）、侧栏折叠、窗口缩放 → ResizeObserver 更新位置。
8. 多个聊天视图并存 → 取可见面积最大者。
9. 层级：`shell.overlay`(20) 高于输入框(9)，输入框向上弹出的菜单可能与按钮重叠；不做特殊处理。
10. 宿主「回到底部」按钮显隐逻辑（`!scroll.followingTail`）与跟随归属**完全不改**。

### 5.6 验证步骤（安装动作需用户批准）

1. `plugin_manager` 的 `install_bundle`（target = 包绝对目录）或「插件 → 添加插件」选本地目录；核对返回的 `application` 与 `warnings`；若提示需重启则完全退出并重开 DSH。
2. 新建会话发送长回复，逐条验收：跟随时回复顶部滚出屏幕出现上箭头；点击后跳到回复顶部且「回到底部」按钮出现（跟随被释放）；目标在屏内时按钮消失；切换会话/无回复时消失；窄窗口右对齐；原回到底部行为不变。
3. 桌面端截图留证（可选）。

## 6. 备选方案 B（未采用，供用户决策）

直接改 DSH 源码 `packages/client/ui-chat/src/client/chat/ChatView.tsx`（新增 `toTopSlot` + 复用内部 `scroll` API），最稳、最贴合宿主，但需要本地构建并替换 DSH 桌面端。用户已选择插件交付，故仅列为备选；若用户改主意需重做方案。

## 7. 风险与假设

- **依赖宿主 DOM 契约**：`data-conversation-scroll`、`data-composer-seat`、`data-chat-flow`、`data-chat-turn`、`data-chat-flow-kind`、`data-chat-group-key`、`data-chat-following-tail` 及 `--dsw-*` 主题变量。DSH 升级改名即失效 → 用 `engines.dsh` 锁版本范围，并在 `docs/DETAIL.md` 记录依赖与回归清单。
- **与官方插件规范有偏差**：规范要求「不要读别的插件 DOM 来估算位置、优先用已分配空间的槽位」；本方案别无选择（唯一已分配空间的浮层位 `conversation.chat.aside` 是单槽位且已被占用）。需在 DETAIL.md 说明原因。
- 假设宿主对程序化 `scrollTop` 写入的采样行为在后续版本保持不变（当前版本已核实）。
- `plugin_manager` 的变更类动作需用户明确请求与批准；plan mode 下不得执行。

## 8. 下一会话的动作清单

1. 读本文件 + `~/.dsh/AGENTS.md`；如需宿主细节，按第 4 节方法读 asar 源码。
2. 向用户确认：是否按第 5 节实施（上一会话的方案未获批准）；若仍在 plan mode，用 `exit_plan_mode` 重新提交（中文、仅此一个工具调用）。
3. 批准后：把实现交给子智能体（flash 模型，优先 opencode-go），任务说明需包含第 5 节全部规格、涉及文件与完成标准；主智能体复核 diff。
4. 本地静态自检（不安装）：`node --check client.js`、`node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"`、确认 `files` 覆盖所有运行时文件。
5. 向用户申请安装授权 → `plugin_manager install_bundle` → 按 5.6 验收 → 汇报。

## 9. 建议加载的技能

- `dsh-doc`（**必加载**）：DSH 插件/bundle 的清单、patch、locale、icon、`engines.dsh`、安装路径与验证规则；内含 `templates/decoration/*` 模板与 `references/ui-plugin.md`、`host-plugin.md`、`dsh-version.md`、`practices.md`。
- `code-review`（可选）：复核子智能体产出的实现 diff。
- 如需在桌面端做可视化验收，可考虑 `ego-browser`（仅当需要浏览器侧验证 Web GUI 时）；桌面端截图用 CUA 能力。

## 10. 关键参考路径

- 宿主包（asar 内）：`dsh-client-ui-chat/src/client/chat/{ChatView.tsx,ChatView.module.css,ChatFlow.tsx,ChatNodeSeat.tsx,ChatGroupSeat.tsx,use-chat-viewport.ts,use-chat-reading.ts,use-scroll-follow.ts,use-chat-scroll.ts}`、`dsh-client-ui-chat/src/client/contract/slots.ts`、`dsh-client-ui-chat/src/client/apply.ts`、`dsh-client-ui-conversation/src/client/skeleton/{ConversationContent.tsx,ConversationRoot.module.css}`、`dsh-client-ui-layout/src/client/{AppFrame.tsx,AppFrame.module.css,index.ts}`、`dsh-client-ui-session-panel/src/client/{index.ts,SessionPanel.module.css}`、`dsh-client-locale/README.md`。
- 官方插件文档技能：`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-doc`。
- 源码克隆（若仍在）：`/tmp/dsh-src.NscblR/repo`（`packages/client/ui-slots/src/client/index.ts` 为槽位注册/优先级语义来源）。

（本文件由 `/handoff` 生成于 2026-12-08；未包含任何密钥或凭据。）
