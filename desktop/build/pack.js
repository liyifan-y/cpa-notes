'use strict';
/**
 * 打包绿色便携版：
 *   node build/pack.js
 * 产物：<项目>/桌面版/会计分录笔记/  （双击 会计分录笔记.exe 即可运行）
 * 数据目录：<项目>/桌面版数据/CPA笔记数据.json（首次启动自动创建）
 */
const fs = require('fs');
const path = require('path');

const desktopDir = path.resolve(__dirname, '..');
const projectDir = path.resolve(desktopDir, '..');
const distSrc = path.join(desktopDir, 'node_modules', 'electron', 'dist');
const outDir = path.join(projectDir, '桌面版', '会计分录笔记');
const appName = '会计分录笔记';

function rmrf(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function copyDir(src, dst, filter) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name), d = path.join(dst, name);
    if (filter && !filter(s, name)) continue;
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d, filter);
    else fs.copyFileSync(s, d);
  }
}
// 只补缺失文件（应用正在运行时用：被占用的运行时文件不覆盖，只把缺的补齐）
function copyDirMissing(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name), d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDirMissing(s, d);
    else if (!fs.existsSync(d)) fs.copyFileSync(s, d);
  }
}

if (!fs.existsSync(path.join(distSrc, 'electron.exe'))) {
  console.error('未找到 Electron 运行时：' + distSrc);
  process.exit(1);
}

const exeName = appName + '.exe';
let inPlace = false; // 增量更新模式（旧版本还在运行，文件被占用）
if (fs.existsSync(outDir)) {
  try { rmrf(outDir); }
  catch (e) {
    inPlace = true;
    console.warn('检测到已有版本正在运行（文件被占用），改为增量更新：保留运行时，刷新应用代码与说明。');
  }
}
fs.mkdirSync(outDir, { recursive: true });

// 1) 复制 Electron 运行时
if (!inPlace) {
  for (const name of fs.readdirSync(distSrc)) {
    if (name === 'resources') continue;
    const s = path.join(distSrc, name), d = path.join(outDir, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
  // 精简语言包：只留中英文（不影响功能，节省体积）
  const locDir = path.join(outDir, 'locales');
  if (fs.existsSync(locDir)) {
    for (const f of fs.readdirSync(locDir)) {
      if (!/^(zh-CN|en-US)\.pak$/.test(f)) fs.rmSync(path.join(locDir, f));
    }
  }
  // 2) 重命名 exe
  fs.renameSync(path.join(outDir, 'electron.exe'), path.join(outDir, exeName));
} else {
  for (const name of fs.readdirSync(distSrc)) {
    if (name === 'resources') continue;
    const s = path.join(distSrc, name);
    const st = fs.statSync(s);
    if (name === 'electron.exe') {
      if (!fs.existsSync(path.join(outDir, exeName))) fs.copyFileSync(s, path.join(outDir, exeName));
      continue;
    }
    if (st.isDirectory()) copyDirMissing(s, path.join(outDir, name));
    else if (!fs.existsSync(path.join(outDir, name))) fs.copyFileSync(s, path.join(outDir, name));
  }
  if (fs.existsSync(path.join(outDir, 'electron.exe'))) { try { rmrf(path.join(outDir, 'electron.exe')); } catch (e) {} }
  for (const f of ['zh-CN.pak', 'en-US.pak']) {
    const d = path.join(outDir, 'locales', f);
    if (!fs.existsSync(d)) {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(path.join(distSrc, 'locales', f), d);
    }
  }
}

// 3) 组装 resources/app（整目录重建；若被占用则退回逐文件覆盖）
const resDir = path.join(outDir, 'resources');
fs.mkdirSync(resDir, { recursive: true });
try { rmrf(path.join(resDir, 'default_app.asar')); } catch (e) {}
const appDir = path.join(resDir, 'app');
try { rmrf(appDir); }
catch (e) { console.warn('resources/app 无法整体清理，将逐文件覆盖：' + e.message); }
fs.mkdirSync(path.join(appDir, 'renderer'), { recursive: true });
fs.mkdirSync(path.join(appDir, 'lib'), { recursive: true });
fs.mkdirSync(path.join(appDir, 'build'), { recursive: true });
['main.js', 'preload.js', 'package.json'].forEach(function (f) { fs.copyFileSync(path.join(desktopDir, f), path.join(appDir, f)); });
['data.js', 'recognize.js', 'preset-subjects.json'].forEach(function (f) { fs.copyFileSync(path.join(desktopDir, 'lib', f), path.join(appDir, 'lib', f)); });
['index.html', 'app.js', 'style.css', 'preset.js'].forEach(function (f) { fs.copyFileSync(path.join(desktopDir, 'renderer', f), path.join(appDir, 'renderer', f)); });
['icon.ico', 'icon-256.png'].forEach(function (f) { fs.copyFileSync(path.join(desktopDir, 'build', f), path.join(appDir, 'build', f)); });

// 4) 使用说明
const readme = [
  '会计分录笔记 · 桌面版（笔记库 + 草稿本 + 练习模式）',
  '==============================================',
  '',
  '【怎么打开】',
  '双击本文件夹里的「会计分录笔记.exe」即可（也可以点桌面的「会计分录笔记」快捷方式）。',
  '',
  '【数据存在哪】',
  '数据文件：' + path.join(projectDir, '桌面版数据', 'CPA笔记数据.json') + '（首次启动自动创建，已内置 153 个常用科目）',
  '自动备份：同目录下 backups 文件夹，最多保留最近 15 份；顶部「数据文件」按钮里可以立即备份 / 恢复 / 切换数据文件。',
  '每次改动 0.5 秒内自动保存，先写临时文件再整体替换，不会写坏原文件。',
  '',
  '【笔记库】',
  '和网页版（实例库 / 科目速查）完全独立：这里只放你自己的笔记。',
  '· 左侧「+ 新建章节」建顶级章节，或在弹层里选「作为某章节的子分类」在章节下再建一层子分类；点章节前的三角展开/收起子分类；把鼠标移到章节或子分类上，左侧出现 ⠿ 可拖动调整顺序（章节之间、同一章节下的子分类之间各自排序），右侧会出现 ＋（在它下面新建笔记）和 ×（删除分类，不删笔记：删子分类时笔记归回章节，删章节时笔记移到「未归类」）。',
  '· 每条笔记有独立的「标题」字段（编辑器最上方、草稿「存为笔记」时填写，草稿标题会自动带入）：卡片上主要展示标题，场景描述作摘要显示在下面，所属分类（如 存货 · 外购存货）以灰色小标签再放在下面；详情页大标题也是标题。',
  '· 编辑器「归属章节」下拉里按章节分组，可选到具体子分类。',
  '· 分录每一行 = 借/贷 + 科目 + 备注 + 金额。备注会显示在科目后面的灰色括号里（如 管理费用（管理不善）），也参与搜索。',
  '· 点分录里的科目名可弹出科目卡片（可修改科目类型：资产 / 资产备抵 / 负债 / 负债备抵 / 所有者权益 / 所有者权益备抵 / 成本 / 损益；自定义科目还能改名、删除）；详情里点掌握状态徽标可切换；右上角可导出/导入 JSON 备份。',
  '',
  '【自定义科目（科目库里没有的科目）】',
  '· 在草稿本 / 笔记编辑器的科目框输入名称，联想下拉末尾会出现「＋ 新增自定义科目「xxx」」，点它（或按 ↓ 选中后回车）→ 填名称、选类型（如 资产备抵）→ 保存，之后写分录就能直接联想使用。',
  '· 自定义科目用暖色标出：科目名暖色加粗 + 暖色「自定义」标签，联想列表和录入框也有暖色标记；系统预置科目保持原样。',
  '· 在笔记详情页点科目名打开科目卡片可随时改类型；自己新增的科目还能改名（分录引用同步更新）或删除。',
  '',
  '【弹层关闭】',
  '· 编辑笔记、科目卡片、识别预览、确认框等弹层，点外面灰色遮罩不会关闭；请点右上角 ×，或弹层里的 取消 / 关闭 / 保存 按钮。',
  '',
  '【草稿本】',
  '· 新草稿打开后光标就在第一行科目上；输入科目会弹出联想（支持拼音首字母，如 glfy → 管理费用）；候选高亮时按回车 = 只选中，不会跳行。',
  '· 键盘流（每行 4 个格子都会经过）：Tab = 借/贷 → 科目 → 备注 → 金额 → 下一行 借/贷（末行自动新增）；Enter = 在科目/备注/金额 上直接换到下一行 借/贷，在 借/贷 上确认方向并跳到本行科目；在 借/贷 上用 ↑/↓ 切换 借↔贷；Shift+Tab 反向。',
  '· 新行方向自动配好：只有借方时新行默认「贷」，反之默认「借」；新增的行/步骤光标先落在 借/贷 标签上，选好方向再 Tab 到科目。',
  '· 底部实时显示借贷合计与差额方向；删除一行/步骤后 5 秒内可点「撤销」。',
  '· 存为笔记：把整张草稿带步骤、科目、备注、金额一起存进笔记库（草稿本身保留）。',
  '',
  '【练习模式】',
  '· 只练笔记库里已有分录的笔记，可按章节 / 子分类、标签、掌握度选题，随机出题。',
  '· 结构化录入：逐行填写借/贷 + 科目 + 金额，逐步判分（科目宽松匹配、金额 ±0.01），右侧 T 字账户同步累计。',
  '· 闪卡自评：先显示记忆提示语（可关），心里作答后逐步揭晓答案，最后自评「会了 / 不会」。',
  '· 两种模式都可标记掌握状态，自动回写到对应笔记。',
  '',
  '【不用手敲：三种录入方式】',
  '1) 点「📷 识别截图」（草稿本右上角 / 新建笔记的分录区）→ 选一张分录截图 → 识别结果先弹出来给你改 → 选「插入为新步骤 / 追加到当前步骤 / 替换全部分录」。',
  '2) 直接 Ctrl+V 粘贴截图：草稿本里、或新建/编辑笔记的弹层里都可以（草稿本也可把图片拖进窗口），效果同上；识别弹层里还能再粘贴一张图替换。',
  '3) 复制「借：管理费用（管理不善） 12 / 贷：银行存款 12」这类文字，在草稿本或笔记编辑器空白处 Ctrl+V → 本地直接解析成分录行（不联网）。',
  '识别默认用火山方舟豆包视觉模型（读取系统环境变量 ARK_API_KEY）；也可点右上角「识别设置」自己填写 API Key / Base URL / 模型名（换任意 OpenAI 兼容且支持图片的模型都行），并有「测试连接」。',
  '识别需要联网；没网、没 Key 或额度不足时会给出中文提示，并可改用粘贴文字的方式。',
  '',
  '【配色主题】',
  '顶栏最右侧下拉框可切换 6 套 VSCode 风格配色：浅色 Light+（默认）、深色 Dark+、Monokai、One Dark、Solarized 浅、Solarized 深；选完立即生效，下次打开自动记住。',
  '',
  '【快捷键】',
  'Ctrl+C / Ctrl+V / Ctrl+A 等常规编辑快捷键可用；视图菜单里有缩放、重新加载、开发者工具。',
  '',
  '【文件说明】',
  '本文件夹可整个拷走（绿色版）；数据文件在「桌面版数据」文件夹，重装/重新打包不会动它。',
].join('\r\n');
fs.writeFileSync(path.join(outDir, '使用说明.txt'), '\ufeff' + readme, 'utf8');

// 统计体积
let total = 0, files = 0;
(function walk(d) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n), st = fs.statSync(p);
    if (st.isDirectory()) walk(p); else { total += st.size; files++; }
  }
})(outDir);
console.log('打包完成：' + outDir);
console.log('文件数 ' + files + '，体积 ' + (total / 1024 / 1024).toFixed(1) + ' MB');
console.log('可执行文件：' + path.join(outDir, exeName));
