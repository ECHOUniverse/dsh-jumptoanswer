# 跳到最近回复顶部（Jump to latest reply）— 维护者文档

> 本文件是**维护者文档**，不打进插件包（不在 `package.json` 的 `files` 里）。
> 使用者看到的功能说明在 `locale/*.json` 的 `meta.description`，插件详情页是 `docs/DETAIL.md`（仅一行特性图）。

在聊天区右下角增加一个**向上箭头**按钮，位置与宿主自带的「回到底部」按钮同一体系。
当最近一条助手回复的顶部滚出可视区域时按钮出现，点击后把视口拉回该回复顶部，并停止跟随底部。

## 功能

- **目标行**：最新一回合（`data-chat-turn` 最大值）里第一条「助手侧」且可见的行。
  助手侧 = 行类型为 `turn-process` / `assistant-step`，或该行是分组行（带 `data-chat-group-key`）。
  可见 = 自身与祖先都没有 `hidden`，且行高大于 0。
  因此「已处理 / 过程」折叠行会被优先选中，否则落在助手正文的第一行。
- **显示条件**：目标行顶边落到可视带之外才显示；落在带内（含 4px 容差）时隐藏。
  可视带 = 滚动容器顶边 → 输入框顶边。
- **位置**：右缘与聊天列右缘对齐；底边落在输入框顶边上方 16px。
  宿主「回到底部」按钮可见时（聊天根节点上没有 `data-chat-following-tail`），
  本按钮向上让位 34px（自身高度）+ 8px（间距）。
- **点击行为**：把 `scrollTop` 写到「目标行顶边 − 容器顶边 − 24px」处，并夹取到
  `[0, scrollHeight − clientHeight]`。只写这一次滚动位置，不派发合成事件、
  不使用 `scrollIntoView`、不写宿主状态。宿主自己会把这次程序化滚动判定为读者移动，
  并在 500ms 内释放跟随底部。

## 用法

安装本插件包（`plugin_manager install_bundle`，目标为本目录），重启或让宿主重新组合配置后生效。
无需任何配置项；界面文案随宿主语言切换（`zh` / `en`）。

## 实现约定（评审后确定）

- **组件无状态**：按钮只渲染一次，显隐与位置由插件直接写自身元素的内联样式。
  不使用 `React.useState` / 函数式更新器 —— 宿主的 React 垫片不会把上一个状态传给函数式更新器，
  在其中读 `previous.visible` 会让槽位条目崩溃并被宿主永久退役（`data-slot-error`）。
- **样式是组件内的 React 元素**（`h('style', …)`），不写 `document.head`；条目卸载时样式随之移除。
- **图标取宿主图标精灵**：箭头引用宿主图标精灵 `#dsw-icon-chevron-up-outline-regular`，
  与宿主「回到底部」按钮用的 `#dsw-icon-chevron-down-outline-regular` 属于同一套
  （线宽 1px、`vector-effect: non-scaling-stroke`、无 `stroke-linecap`、无填充），
  因此两枚按钮的线宽、端点与张角完全一致。
  精灵尚未注入时退回到同一份几何（`viewBox="1 1 14 14"`）的内联路径，外观相同。
  图标组件保持无状态：不引入 `React.useState` / `useEffect`。
- **测试缝只在 Node 下暴露**：`globalThis.__jumptoanswerInternals` 仅在 `typeof window === 'undefined'` 时挂载，
  浏览器页面里不存在这个全局。纯函数签名不带可选参数（`tolerance` / `offset` 已内联为常量）。
- **重发现**：每次重算都校验 `root` / `column` / `scroller` 仍连接、且 `column.parentElement === list`；
  任一不成立就重新发现聊天视图。
- **属性观察**：`MutationObserver` 的 `attributeFilter` 含 `data-chat-following-tail`
  （宿主「回到底部」按钮的显隐决定本按钮是否上移 42px）。
- **纯函数**：`pickTargetRow` / `isTargetOutOfBand` / `computeBottomOffset` / `computeScrollTop`
  由 `tests/logic.test.js` 覆盖（`node --test tests/logic.test.js`）。
  注意：Node v24/v26 下 `node --test tests/`（目录参数）会报 `Cannot find module '<abs>/tests'`，要传文件或 glob。

## 依赖的宿主 DOM 属性

| 属性 | 用途 |
| --- | --- |
| `[data-conversation-scroll]` | 聊天滚动容器；同时用于挑选当前可见的主会话视图 |
| `[data-chat-flow]` | 聊天列；同时用于排除分组内容区 |
| `[data-chat-motion]` | 聊天列的首选选择器（宿主在折叠动画期间才带上它） |
| `[data-step-process-content]` | 分组内容区标记，需从聊天列选择中排除 |
| `[data-chat-flow-key]` | 行的稳定标识，用于求最新回合 |
| `[data-chat-turn]` | 回合序号 |
| `[data-chat-flow-kind]` | 行类型：`user` / `turn-process` / `context` / `assistant-step` / `turn-tail` |
| `[data-chat-group-key]` | 分组行标记（分组行没有 `data-chat-flow-kind`） |
| `[data-chat-group-part]` | 行在分组内的位置：`reasoning` / `response` |
| `[data-turn-process-hidden]` | 过程行折叠状态 |
| `[data-chat-following-tail]` | 聊天根节点上的跟随标记；缺失时宿主「回到底部」按钮可见 |
| `[data-composer-seat]` | 输入框区，用于确定可视带下沿与按钮纵向位置 |
| `hidden` | 行/祖先的隐藏状态（IDL 值可能是 `"until-found"`，按真值处理） |

宿主升级若改名或移除以上任一属性，按钮会停止出现或位置偏移。

## 依赖的宿主 CSS 变量

| 变量 | 用途 |
| --- | --- |
| `--dsw-alias-label-primary` | 箭头颜色 |
| `--dsw-alias-button-floating-fill` | 按钮底色 |
| `--dsw-alias-button-floating-hover` | 悬停底色 |
| `--dsw-elevation-panel` | 按钮阴影 |
| `--dsw-alias-border-l3` | 阴影描边色（`--dsw-elevation-stroke-color`） |

按钮外形用 `corner-shape: round` 对齐宿主按钮（两者计算值同为 `superellipse(1)`），
配合既有的 `border-radius: 100px` 与 34×34 尺寸。
宿主图标精灵若改名（`dsw-icon-chevron-up-outline-regular`）或改变线宽，需同步本插件的
`ICON_ID` 与内联回退路径。

## 为什么用 `shell.overlay`，而不是已分配空间的槽位

官方插件规范建议优先使用「已分配空间」的槽位（例如 `conversation.composer.dock`），
并明确反对读取别的插件或宿主的 DOM 来估算位置。本插件是规范里的例外，理由如下：

1. **宿主没有暴露任何聊天滚动 API。** 没有 scroller、没有 followingTail 状态、
   没有 `scrollToRow` 之类的入口；插件唯一能拿到的滚动对象就是 DOM 里的滚动容器本身。
   而本按钮的核心行为（读出「最新回复顶部在不在视野里」）本质上就是一次几何测量，
   无论落在哪个槽位都要读 DOM。
2. **唯一已分配空间的浮层位已被占用。** `conversation.chat.aside` 是 `single` 槽位，
   已被会话面板占用（`dsh-client-ui-session-panel`）。同优先级再注册会抛错，
   改优先级则会**遮蔽**面板而不是叠加。
3. **`shell.overlay` 就是宿主为此保留的叠加位。** 它是 `list` 类型的根作用域槽位，
   官方注释写明「这是给你自己的全窗口浮层surface的加法位：新 `id` 与既有条目并列」，
   并由 `.overlayLayer` 提供 `pointer-events: none` 的点击穿透层。
   本插件以独立 `id` 注册，属于纯叠加，不替换宿主任何条目。

因此本插件的选择是：**用 `shell.overlay` 承载浮层，位置完全由宿主自身的
DOM 契约与 CSS 变量推导，不读取任何其它插件的 DOM。**

## 升级回归清单

宿主升级后请逐条核对：

- [ ] `[data-conversation-scroll]` 仍标记聊天滚动容器，且 `scrollTop` / `scrollHeight` / `clientHeight` 可读。
- [ ] `[data-chat-flow]` 仍标记聊天列，且分组内容区仍带 `[data-step-process-content]`（否则会选错列）。
- [ ] 行仍带 `data-chat-turn`（回合）与 `data-chat-flow-kind`（类型），分组行仍带 `data-chat-group-key`。
- [ ] `data-chat-following-tail` 仍在「跟随底部」时出现、在脱离尾部时消失（决定是否叠放）。
- [ ] `[data-composer-seat]` 仍标记输入框区。
- [ ] `shell.overlay` 槽位仍存在、仍为 `list` 类型、仍可注册新 `id`（宿主面板插件列表里应能看到本插件的条目）。
- [ ] 宿主「回到底部」按钮仍在输入框上方 16px、右缘与聊天列右缘对齐（本插件的参照基准）。
- [ ] `--dsw-alias-*` 与 `--dsw-elevation-panel` 变量名未变。
- [ ] 宿主图标精灵仍包含 #dsw-icon-chevron-up-outline-regular，且宿主「回到底部」仍用 #dsw-icon-chevron-down-outline-regular
- [ ] 宿主「回到底部」按钮的 corner-shape 仍为 round（本插件按钮外形与之对齐）
- [ ] 宿主对程序化 `scrollTop` 写入仍判定为读者移动，并在 500ms 内释放跟随底部。

## 已知边界

- 最新回合还没有助手行（只有用户回声或错误行）时，按钮不出现。
- 目标行全部隐藏或高度为 0 时，按钮不出现。
- 跳转落点距底部 ≤24px（极短回复）时，宿主仍判为跟随底部，按钮随即隐藏 —— 这是宿主的行为，插件不干预。
- 历史加载（prepend）与折叠动画期间只做测量，不补偿宿主的滚动位置。
- 会话切换或聊天视图被移除后，插件会重新发现聊天视图；找不到就隐藏按钮。
- 多个聊天视图并存时，取可见面积最大的那个。

## 与 HANDOFF 规格的偏差

| 规格原文 | 实际做法 | 原因 |
| --- | --- | --- |
| §5.2 / §7：`docs/DETAIL.md` 记录宿主 DOM 契约、回归清单与槽位取舍理由 | `docs/DETAIL.md`（及 `docs/DETAIL.zh.md`）只保留一行特性图；这些内容移到本文件；功能/用法/限制写进 `meta.description` | DSH 官方插件约定要求详情页只能是一行特性图（用户 2026-12-09 确认） |
| §5.2：`ctx.effect(() => installStyle(), 'jumptoanswer: styles')` 注入 `<style>` 到 `document.head` | 样式作为组件内的 React 元素渲染 | 官方约定要求不写组件之外的 DOM |
| §5.3：换算到 `.overlayLayer` 自身矩形 | 以插件自身根元素（`position:absolute; inset:0`）为坐标原点 | 根元素铺满 overlay 层，等价；且不依赖宿主内部类名 |
