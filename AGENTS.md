# AGENTS.md

给后续会话的工作笔记。先读 [README.md](README.md)：那里说了功能、安装与验收源。

## 一句话

`cortico-world-rssnews` 是 Cortico World 扩展（world id `rssnews`），给 Coopanion 加 RSS / Atom 订阅：
多源、每源独立节奏、新消息以事件递进对话，外加「立即拉取」「关键词索引」「按编号读全文」三个工具；
`worlds.rssnews.lowCost` 打开时只给编号与标题，正文靠 `rssnews_read` 补读。

**id 为什么不是 `rss`**：更早发布的 `Leaning708/cortico-world-rss` 已占用 `rss`，同 id 两个包不能同时安装。
工具名（`rssnews_*`）、事件名（`rssnews.*`）、配置段（`worlds.rssnews`）、数据子目录都跟着 id 走，
连工具名都换前缀，是因为那个包也有 `rss_read`，同装时会撞名。

## 结构

| 文件 | 职责 |
|---|---|
| `src/definition.ts` | `WorldDefinition`：默认配置、`create`、自描述（工具 / 事件 / 一句话）。 |
| `src/index.ts` | 包入口，默认导出定义。 |
| `src/config.ts` | `worlds.rssnews` 配置段、默认值与配置组（只放**新源默认值**这类全局旋钮）。 |
| `src/migrate.ts` | 旧 id 的配置迁移：`worlds.rss` → `worlds.rssnews`，只迁一次。 |
| `src/world.ts` | 世界本体：定时 tick、拉取与去重、两个工具、`webUi` 声明与 `invoke` 数据面。 |
| `src/feed.ts` / `src/xml.ts` | RSS 2.0 / Atom / RDF 解析，自带 XML 解析器（无运行时依赖）。 |
| `src/http.ts` | fetch 包装：超时、体积上限、ETag/304、HTML 误判。 |
| `src/store.ts` | `feeds.json` + `archive.json` 的读写、去重键、消息存档分页。 |
| `src/schedule.ts` | 「现在该拉谁」：间隔、定时时刻、时区、下一次时间、降频后的有效间隔。 |
| `src/search.ts` | 关键词匹配（标题/正文/时间）与分页。 |
| `src/filter.ts` | 每源白名单/黑名单：关键词解析、模式互斥、是否放过一条。 |
| `src/model-text.ts` | 给模型的文字：事件正文（新消息 / 摘要 / 停用）、三个工具的回执、环境提示词里的源清单。 |
| `src/strings.ts` | 页面文案（中/英）。 |
| `src/webui/client.ts` | 浏览器端三个页签，构建成 `dist/webui.js`。 |

## 别重新验证的事实

- 契约 `cortico.api = 6`，与 Coopanion 0.2.20 一致；工具名必须带 `<短名>_` 前缀，所以是 `rssnews_fetch` / `rssnews_index` / `rssnews_read`。
- **`webUi().panels` 就是页签**：宿主把没有 `slot` 的面板渲染成世界页的标签页（`webui-pages/host.ts` 的 `tabbed()`）。
  顺序即显示顺序：`feeds`、`messages`、`keywords`。
- 面板数据面是 `invoke(panel, method, args)`，第一个参数永远是面板 id。写测试时最容易错的就是这里。
- 事件用 `rssnews.new_items`，`senderKey` 是源的 id；默认 `debounce`，配置 `wakeOnNewItems` 时 `flush`。
- 定时靠 15 秒一拍自检（`TICK_MS`），不维护「下一次时间」表；`nextRunAt()` 只给界面显示用。
- 同一分钟只拉一次：定时那一轮把 `lastSlot = "YYYY-MM-DD HH:MM"` 记进订阅记录。
- **索引工具不写去重记录**：`rssnews_index` 拉到的条目只进存档，定时推送仍认为它们是新的。
- 12 秒内重复调用 `rssnews_fetch` 复用上次结果，45 秒内重复索引复用上次下载（翻页时用）。
- 首轮 304 不会走解析；`ETag` / `Last-Modified` 存在订阅记录里。
- 一次拉取最多往存档写 30 条；存档总量受 `worlds.rssnews.archiveLimit` 约束。
- **编号（`seq`）由 `FeedStore.pushArchive` 分配**：只增不减、清档不回收，`nextSeq` 存在 `archive.json` 顶层；
  老档没编号时 `assignMissingSeq()` 按 `publishedAt` 从旧到新补一次并落盘。
  事件 / `rssnews_fetch` / `rssnews_index` / 消息页签用的都是这个号，改编号逻辑要四处一起看。
- **低消耗模式（`worlds.rssnews.lowCost`）只改「递什么」**：`renderItem({compact})`、`renderFetchDigest({lowCost})`、
  `renderIndexDigest({lowCost})` 三处；正文一直在存档里，`rssnews_read` 两种模式下都能读。
- `rssnews_read` 一次最多 10 条（`READ_LIMIT`），超出的在回执里点名；`parseSeq()` 只认 ASCII 数字与全角 `＃`，
  不认中文数字。
- **关键词过滤只在 `ingest` 里生效**：`passed = fresh.filter(passesFilter)`，被丢的只是 `markSeen`，
  既不进存档也不推事件；`rssnews_index` 走自己的 `indexFetch`，故意不过滤。`asFeedInput()` 必须带上
  `filterMode` / `filterKeywords`，否则界面上的保存会被悄悄丢掉（踩过一次）。
- **降频靠 `effectiveIntervalMinutes(feed)`**：失败 ≥ `throttleAfterFailures` 时 `max(60, 间隔×4)`；
  `dueReason` / `nextRunAt` 都用它，用户填的 `intervalMinutes` 不变。
- **自动停用只在第一次到达阈值时推事件**：`handleFailures` 开头 `if (!feed.enabled) return`，
  否则手动 pull 一个已停用的源会反复推 `rssnews.feed_disabled`。
- **每日摘要的槽在 `archive.json` 的 `state` 段**（`lastDigestSlot` / `lastDigestAt`），
  `maybeDigest()` 在 `tick()` 末尾跑：靠「本地 HH:MM === digestTime 且槽不是今天」判断，
  没消息也记槽（避免同一分钟重算），但不推空摘要。
- **静默时段只改投递口径**：`pushEvent` 在静默期用 `piggyback`（不唤醒），事件照常产生；
  `passesFilter` 与摘要不受影响。跨午夜用 `from > to` 的两个区间判断。

## 踩过的坑

- **改设置不能带 url**：`asFeedInput()` 只有在真的填了地址时才写 `url`，否则 `store.update` 会拿空串校验失败。
- **模板路径不能用 `packageDir`**：装配层给的 `packageDir` 是 **bot 包**（`build/cortico/bots/<bot>`），
  不是扩展包；拿它拼 `src/ENV_PROMPT.md` 会读到不存在的 bot 模板，挂载时直接
  `ENOENT ... bots/<bot>/src/ENV_PROMPT.md`。`resolveEnvPromptPath()` 先用 `import.meta.url` 旁边的文件，
  只有打包跑测试（URL 指向产物）时才退回包目录。
- **改工具 / 事件 / 提示词之后必须 `npm run gen:describe`**，否则 `checkDescribe` 报不一致。
- **改了 `src/webui/client.ts` 必须 `npm run build`**：`dist/webui.js` 是构建产物，不构建就是旧页签。
- 沙箱里 `npm install` 不能跑生命周期脚本（spawn EPERM）：用 `npm install --ignore-scripts --cache .npm-cache`。
  esbuild 的二进制来自 `@esbuild/win32-x64`，跳过脚本照样能用。
- 沙箱里 `vitest` 可能起不来（同样是 spawn）：`npm run test:local` 走 esbuild + `scripts/vitest-shim.ts`，
  那个兼容层只实现本项目用到的断言（`toThrow` / `toEqual` / `not` / `rejects` 等），加新断言时记得补。
- `test:local` 打包时要 `--external:jsdom`：jsdom 是 CJS，打进 ESM 产物后它的动态 `require('node:fs')` 会炸。
- **面板里不要用全局 `document`**：用 `ctx.root.ownerDocument`（测试宿主是 jsdom 文档，没有全局 document）。
- `tests/helpers/mock-panel-host.ts` 故意只实现面板用到的 `WebUi` 成员；面板一旦用了没实现的成员会直接炸出来。
- **表格与日志的空态语义不一样，别记反**（真实实现在 `web/client/ui/data.ts` 与 `ui/log.ts`）：
  - `table.clear(empty)` 会插一行 `td.placeholder`，而**`addRow` 不会撤掉它**。所以只有行数为 0 时才传 `empty`：
    `table.clear(rows.length ? undefined : S.empty)`。之前记成「addRow 会撤掉」并据此写代码，
    结果有源时表格里同时出现空态和真实行，一直没人发现。
  - `log.append()` 会自己摘掉空态；`clear()` 之后会**重建**构造时给的 `o.empty`。所以面板若自己 append 空态文案，
    构造 `ui.log()` 时就不要传 `empty`，否则无行时会出现两条。
  - `tests/helpers/mock-panel-host.ts` 的 table / log 都按上面两条真实语义实现，改它们前先对一遍真实源码。
- 依赖只装在本包内，不要动 Coopanion 的软件目录。

## 本地验证

```bash
npm run typecheck           # Node 侧 + 浏览器侧
npm run test:local          # 沙箱里能跑的那条
npm run build               # dist/webui.js
npm run gen:describe        # describe.json
$env:RSS_E2E='1'; npm run test:local   # 真实源（联网，约 1 分钟）
```

只有 `RSS_E2E=1` 时 `tests/real-feed.test.ts` 才登记用例；默认源是阮一峰博客的 `atom.xml`，
用 `RSS_E2E_URL` 换成自己的源。关键词从首条标题里现取，所以用例不绑定任何站点。
**仓库里不要写自己家里/自建的源地址**：本地验收走 `RSS_E2E_URL` 传，别落进代码。

## 用 Coopanion 自己那份框架验一遍

沙箱里 `tsx` 起不来（esbuild 的同步 worker 要 spawn），所以探针改成 esbuild 打包 + 别名指向安装目录里的框架源码：

```powershell
$loc = Get-Content -Raw "$env:LOCALAPPDATA\Coopanion\data-location.json" | ConvertFrom-Json; $app = Join-Path $loc.program "resources\app\build\cortico\src"
node_modules\.bin\esbuild.cmd scratch/probe-app-framework.ts --bundle --platform=node --format=esm `
  --alias:cortico=$app --alias:cortico-app=$app `
  --external:electron --external:koffi --external:sherpa-onnx-node --outfile=scratch/.probe.mjs
node scratch/.probe.mjs
```

它做的事：用 Coopanion 的 `parseExtensionManifest` 读我们的 manifest、用它的 `dryMountWorld` 干装载、
用它的 `checkDescribe` 比对 `describe.json`。只读那个目录，不写、不装任何东西。

