# desktop/ · 会计分录笔记 桌面版源码

Electron 33 绿色便携版，包含「笔记库 + 草稿本 + 练习模式」三个模块。

## 目录

```
desktop/
  main.js            主进程：窗口、菜单、IPC、关闭前落盘
  preload.js         contextBridge 暴露 window.cpaAPI
  lib/data.js        数据仓库（原子写、轮转备份、配置、AI 配置）
  lib/recognize.js   豆包视觉模型识别（OpenAI 兼容 chat/completions）
  lib/preset-subjects.json   由 build/extract-presets.js 抽取的 153 个科目
  renderer/
    index.html / style.css / app.js
    preset.js        从 ../index.html 抽取的拼音映射 + 预置科目
  build/
    icon.svg / icon.ico / icon-256.png   应用图标
    extract-presets.js  从网页版 index.html 抽取拼音与科目
    pack.js           打包到 ../桌面版/会计分录笔记/
    make-shortcut.js  用 shell.writeShortcutLink 建桌面快捷方式
  test/
    run-tests.js      数据层 & 识别后处理离线单测
    live-recognize.js 用真实图片联调识别
    driver-ui.js / driver-modes.js / driver-misc.js / driver-close.js / driver-packaged.js / driver-themes.js / driver-chapters.js
    driver-practice.js / fixture-practice.js   侧栏拖动排序 + 练习模式 UI 验证与数据夹具
    driver-subjects.js   自定义科目（联想新增 / 改类型 / 改名 / 删除 / 颜色标记）+ 弹层点遮罩不关闭
    fixtures/amounts-steps.png  多步骤+金额+明细括号的识别测试图
```

## 常用命令

```bash
# 单测（数据层 + 识别后处理；不需要 Electron）
node test/run-tests.js

# 开发运行（注意本机若设置了 ELECTRON_RUN_AS_NODE 需先去掉）
env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS -u NODE_EXTRA_CA_CERTS ./node_modules/electron/dist/electron.exe .

# 重新抽取拼音/科目（改了网页版 index.html 的预置数据后才需要）
node build/extract-presets.js

# 打包绿色版 → ../桌面版/会计分录笔记/
node build/pack.js

# 联调识别
node test/live-recognize.js test/fixtures/amounts-steps.png

# UI 自动化（driver 跑在 Electron 主进程里）
CPA_UI_IMG2=<分录截图.png> CPA_UI_OUT=<截图输出目录> \
CPA_DESKTOP_USERDATA=<临时 userData> CPA_DESKTOP_DATA=<临时数据文件> \
./node_modules/electron/dist/electron.exe . --driver=test/driver-ui.js
```

## 注意

- `node_modules/electron/dist` 是从本机 Electron 缓存 zip 手工解压的（npm 走 GitHub 下载很慢，所以没有走完 postinstall）；`path.txt` 已写好。
  如果要重装，可 `$env:ELECTRON_SKIP_BINARY_DOWNLOAD=1; npm i` 后再解压缓存 zip 到 `node_modules/electron/dist`。
- 测试用环境变量：`CPA_DESKTOP_USERDATA` 改 userData 目录、`CPA_DESKTOP_DATA` 改数据文件路径；正常启动时不设置。
- 打包后默认数据路径按 exe 位置推算：`<exe>/../../桌面版数据/CPA笔记数据.json`。
- 渲染层有 3 层弹层（`#modalRoot` / `#modalRoot2` / `#modalRoot3`），用于「笔记编辑器里再开识别预览 / 确认框」的叠加。
- 数据行结构：`{ dir, subject, remark, amount }`（`remark` 可选，旧数据没有也兼容）。
- 笔记结构：`title`（独立标题，卡片/详情主展示）、`scenario`（场景描述，卡片摘要）、`chapterId` + `kpId`（章节 + 子分类）；`userChapters` 里顶级章节 `parentId: 'root'`，子分类 `parentId: 所属章节 id`，`order` 记录侧栏拖动后的顺序（`rebuildChapters()` 按 order 排序）。旧笔记没有 `title` 时显示「（未命名笔记）」，不拿 `scenario` 顶替。
- 练习模式：`S.view = 'practice'`；`PQ` 状态机支持 structured（结构化判分：`looseMatch` + `numEq`）与 flash（闪卡逐步揭晓）；只练有分录的笔记，掌握状态通过 `saveNote()` 回写。
- 科目：`element`（资产/负债/所有者权益/成本/损益）+ `isContra`（备抵）合起来就是「科目类型」；自定义科目用 `userAdded: true` / `custom: true` 标记（旧数据只有 `userAdded` 也认）。联想末尾 `＋ 新增自定义科目` → `showSubjectCard(name, {create:true})`；详情页点科目名同样进 `showSubjectCard` 可改类型，自定义科目可改名（`renameSubjectRefs` 同步笔记/草稿引用）或删除。自定义科目在主色之外用 `--custom / --custom-soft / --custom-border` 暖色变量 + `.custom-tag`「自定义」标签区分（6 套主题均有定义）。
- 弹层关闭：`onModalClick` 只响应 `[data-close]`（右上角 × 及 取消/关闭/保存 按钮），点击 `.modal-mask` 遮罩**不关闭**弹层（防误触丢内容）。
- 键盘流：Tab 借/贷 → 科目 → 备注 → 金额 → 下一行借/贷；Enter 在输入框上换下一行、在 借/贷 上跳到本科目；科目联想高亮时 Enter 只选中（`stopPropagation`）。
- 配色：`style.css` 顶部 6 套变量块（`:root` = Light+，`[data-theme="dark|monokai|onedark|solarized-light|solarized-dark"]`），`index.html` 头部内联脚本先读 `localStorage.cpa_theme` 再加载 CSS，`app.js` 的 `initTheme()/applyTheme()` 绑定下拉框。所有颜色都用 CSS 变量，新增样式不要再写死颜色。
