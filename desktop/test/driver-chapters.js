'use strict';
/* 验证：章节 + 一级子分类（新建/折叠/筛选/归属/落盘）+ 卡片场景优先展示 */
const fs = require('fs');
const path = require('path');

module.exports = async function ({ win, store }) {
  const outDir = process.env.CPA_UI_OUT;
  fs.mkdirSync(outDir, { recursive: true });
  const js = function (code) { return win.webContents.executeJavaScript(code, true); };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const shot = async function (name) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG());
  };
  const waitFor = async function (expr, timeout) {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeout || 15000)) {
      if (await js('!!(' + expr + ')')) return true;
      await sleep(120);
    }
    return false;
  };
  const waitDisk = async function (pred, timeout) {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeout || 5000)) {
      const d = store.loadData();
      if (pred(d)) return d;
      await sleep(150);
    }
    return store.loadData();
  };
  let failed = 0;
  function check(name, cond, extra) {
    if (cond) console.log('  OK   ' + name);
    else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
  }

  await waitFor("!!document.getElementById('addChapter')", 8000);

  /* ---------- 1. 新建顶级章节「存货」 ---------- */
  await js("document.getElementById('addChapter').click(); true");
  await sleep(250);
  const m1 = await js("({opts: Array.prototype.map.call(document.querySelectorAll('#ncParent option'), function (o) { return o.value + '|' + o.textContent; }), sel: document.getElementById('ncParent').value})");
  check('新建弹层：默认选「顶级章节」', m1.sel === 'root' && m1.opts.length === 1 && m1.opts[0].indexOf('顶级章节') >= 0, m1);
  await js("(function(){ document.getElementById('ncName').value='存货'; document.getElementById('ncOk').click(); return true; })()");
  await sleep(350);
  const rootId = await js("(function(){ var n=document.querySelector('#sidebar .node[data-ch]:not([data-ch=\"all\"])'); return n ? n.dataset.ch : ''; })()");
  check('创建顶级章节「存货」并自动选中', !!rootId && (await js("(function(){ var n=document.querySelector('#sidebar .node[data-ch]:not([data-ch=\"all\"])'); return n.classList.contains('active'); })()")), rootId);

  /* ---------- 2. 在「存货」下新建子分类「外购」 ---------- */
  await js("document.getElementById('addChapter').click(); true");
  await sleep(250);
  const m2 = await js("({sel: document.getElementById('ncParent').value, opts: Array.prototype.map.call(document.querySelectorAll('#ncParent option'), function (o) { return o.value + '|' + o.textContent; })})");
  check('已选中章节时，弹层默认「作为「存货」的子分类」', m2.sel === rootId && m2.opts.some(function (s) { return s === rootId + '|作为「存货」的子分类'; }), m2);
  await js("(function(){ document.getElementById('ncName').value='外购'; document.getElementById('ncOk').click(); return true; })()");
  await sleep(350);
  const subId = await js("(function(){ var n=document.querySelector('#sidebar .node[data-kp]'); return n ? n.dataset.kp : ''; })()");
  check('子分类「外购」出现在章节下面且处于选中态', !!subId && (await js("(function(){ var n=document.querySelector('#sidebar .node[data-kp]'); return n.classList.contains('active') && n.textContent.indexOf('外购') >= 0 && n.dataset.ch === '" + rootId + "'; })()")), subId);

  /* ---------- 3. 折叠 / 展开 ---------- */
  await js("document.querySelector('#sidebar [data-toggle]').click(); true");
  await sleep(250);
  check('点三角折叠后子分类隐藏', await js("!document.querySelector('#sidebar .node[data-kp]')"));
  await js("document.querySelector('#sidebar [data-toggle]').click(); true");
  await sleep(250);
  check('再点三角展开子分类回来', await js("!!document.querySelector('#sidebar .node[data-kp]')"));

  /* ---------- 4. 在子分类下新建笔记（+ 号）→ 编辑器归属自动带入「存货 → 外购」 ---------- */
  await js("document.querySelector('#sidebar .node[data-kp] .node-add').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  check('子分类 + 新建：归属显示「存货 → 外购」', (await js("document.getElementById('chLabel').textContent")) === '存货 → 外购');
  // 下拉里应是 分组：存货（章）+ 子分类 外购
  const opts = await js("({groups: Array.prototype.map.call(document.querySelectorAll('#eChapter optgroup'), function (g) { return g.label; }), kpOpts: Array.prototype.map.call(document.querySelectorAll('#eChapter option[data-ch]'), function (o) { return o.textContent.trim(); })})");
  check('归属下拉已分两级（optgroup + 子分类缩进项）', opts.groups.indexOf('存货') >= 0 && opts.kpOpts.indexOf('└ 外购') >= 0, opts);
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    setv(document.getElementById('eTitle'), '外购原材料入账（含运费与装卸费）');
    var sc = document.getElementById('eScenario');
    sc.value = '外购一批原材料，价款 100 万元、增值税 13 万元，另付运输费 2 万元、装卸费 0.5 万元，款项以银行存款支付，材料已验收入库。';
    sc.dispatchEvent(new Event('input', { bubbles: true }));
    var les = document.querySelectorAll('#stepsArea .line-editor');
    setv(les[0].querySelector('[data-subject]'), '原材料'); setv(les[0].querySelector('[data-amount]'), '102.5');
    setv(les[1].querySelector('[data-subject]'), '银行存款'); setv(les[1].querySelector('[data-amount]'), '115.5');
    return true;
  })()`);
  await js("document.getElementById('saveNote').click(); true");
  await sleep(500);
  check('保存后进入详情', await waitFor("!!document.querySelector('.detail')", 4000));
  check('详情标题 = 独立「标题」字段（不是场景/分类）', (await js("document.querySelector('.detail h2').textContent")) === '外购原材料入账（含运费与装卸费）');
  check('详情里分类「存货 → 外购」在 meta 中次要展示', (await js("document.querySelector('.detail .meta .cat-badge').textContent")) === '存货 → 外购');
  const d1 = await waitDisk(function (d) { return d.data.notes.length >= 1; });
  const n1 = d1.data.notes[0];
  const chapterNode = d1.data.userChapters.filter(function (c) { return c.id === rootId; })[0];
  const subNode = d1.data.userChapters.filter(function (c) { return c.id === subId; })[0];
  check('落盘：章节 parentId=root，子分类 parentId=章节 id', chapterNode && chapterNode.parentId === 'root' && subNode && subNode.parentId === rootId, { chapterNode: chapterNode, subNode: subNode });
  check('落盘：笔记 chapterId=章节、kpId=子分类', n1 && n1.chapterId === rootId && n1.kpId === subId, n1 && { chapterId: n1.chapterId, kpId: n1.kpId });
  check('落盘：笔记 title 字段已保存、scenario 仍保留完整场景', n1 && n1.title === '外购原材料入账（含运费与装卸费）' && String(n1.scenario || '').indexOf('外购一批原材料') === 0, n1 && { title: n1.title, scenario: n1.scenario });

  /* ---------- 5. 回到列表：卡片「场景优先、分类次要」 ---------- */
  await js("document.getElementById('backToList').click(); true");
  await sleep(350);
  const card1 = await js(`(function () {
    var c = document.querySelector('.note-card');
    var kids = Array.prototype.map.call(c.children, function (x) { return x.className; });
    return {
      title: c.querySelector('.nc-title').textContent,
      scene: (c.querySelector('.nc-scene') || {}).textContent || '',
      cat: c.querySelector('.nc-cat').textContent,
      order: kids,
      titleWeight: getComputedStyle(c.querySelector('.nc-title')).fontWeight,
      sceneSize: parseFloat(getComputedStyle(c.querySelector('.nc-scene')).fontSize),
      catSize: parseFloat(getComputedStyle(c.querySelector('.nc-cat')).fontSize),
      titleSize: parseFloat(getComputedStyle(c.querySelector('.nc-title')).fontSize)
    };
  })()`);
  check('卡片标题 = 独立「标题」字段', card1.title === '外购原材料入账（含运费与装卸费）', card1.title);
  check('卡片摘要 = 场景描述（次要小字号）', card1.scene.indexOf('外购一批原材料') === 0 && card1.sceneSize < card1.titleSize, card1);
  check('卡片分类 = 「存货 · 外购」且次要（更小字号）', card1.cat === '存货 · 外购' && card1.catSize < card1.titleSize, card1);
  check('卡片结构顺序：标题 → 场景摘要 → 分类 → 页脚', JSON.stringify(card1.order) === JSON.stringify(['nc-head', 'nc-scene', 'nc-sub', 'nc-foot']), card1.order);

  /* ---------- 6. 章节 + 号下再建一条（直属章节，无子分类） ---------- */
  await js("(function(){ var n=document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"] .node-add'); n.click(); return true; })()");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  check('章节 + 新建：归属显示「存货」（不带子分类）', (await js("document.getElementById('chLabel').textContent")) === '存货');
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    setv(document.getElementById('eTitle'), '存货跌价准备的计提与转回');
    setv(document.getElementById('eScenario'), '期末存货成本 100 万元，可变现净值 92 万元，计提跌价准备；下期回升至 96 万元。');
    return true;
  })()`);
  await js("document.getElementById('saveNote').click(); true");
  await waitFor("!!document.querySelector('.detail')", 4000);
  await js("document.getElementById('backToList').click(); true");
  await sleep(350);

  /* ---------- 7. 筛选与计数 ---------- */
  await js("document.querySelector('#sidebar .node[data-ch=\"all\"]').click(); true");
  await sleep(300);
  const allCards = await js("Array.prototype.map.call(document.querySelectorAll('.note-card'), function (c) { return { t: c.querySelector('.nc-title').textContent, cat: c.querySelector('.nc-cat').textContent }; })");
  check('全部笔记 2 张，标题为各自「标题」字段、分类分别「存货 · 外购」「存货」', allCards.length === 2 && allCards.some(function (c) { return c.t === '外购原材料入账（含运费与装卸费）' && c.cat === '存货 · 外购'; }) && allCards.some(function (c) { return c.t === '存货跌价准备的计提与转回' && c.cat === '存货'; }), allCards);
  await js("document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"]').click(); true");
  await sleep(300);
  check('点章节「存货」：显示它和子分类下的全部 2 张', (await js("document.querySelectorAll('.note-card').length")) === 2);
  const counts = await js("({root: document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"] .cnt').textContent, sub: document.querySelector('#sidebar .node[data-kp] .cnt').textContent})");
  check('计数：章节=2，子分类=1', counts.root === '2' && counts.sub === '1', counts);
  await js("document.querySelector('#sidebar .node[data-kp]').click(); true");
  await sleep(300);
  check('点子分类「外购」：只剩 1 张', (await js("document.querySelectorAll('.note-card').length")) === 1 && (await js("document.querySelector('.note-card .nc-cat').textContent")) === '存货 · 外购');
  await shot('ch01-subcategory-cards');

  /* ---------- 8. 搜索场景仍生效（先切回全部笔记）；重载后数据还在 ---------- */
  await js("document.querySelector('#sidebar .node[data-ch=\"all\"]').click(); true");
  await sleep(300);
  await js("(function(){ var s=document.getElementById('searchBox'); s.value='跌价准备'; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return true; })()");
  await sleep(300);
  check('搜索「跌价准备」（命中标题）恰好 1 张', (await js("document.querySelectorAll('.note-card').length")) === 1 && (await js("document.querySelector('.note-card .nc-title').textContent")) === '存货跌价准备的计提与转回');

  win.webContents.reload();
  await new Promise(function (r) { win.webContents.once('did-finish-load', r); });
  await sleep(900);
  check('重载后侧栏仍有章节（默认收起）', await js("!!document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"]') && !!document.querySelector('#sidebar [data-toggle]') && !document.querySelector('#sidebar .node[data-kp]')"));
  await js("document.querySelector('#sidebar [data-toggle]').click(); true");
  await sleep(300);
  check('展开后子分类仍在', await js("!!document.querySelector('#sidebar .node[data-kp]')"));
  check('重载后全部笔记 2 张且卡片标题仍是「标题」字段', await js("document.querySelectorAll('.note-card').length === 2 && Array.prototype.map.call(document.querySelectorAll('.note-card .nc-title'), function (x) { return x.textContent; }).indexOf('外购原材料入账（含运费与装卸费）') >= 0"));

  /* ---------- 9. 删除子分类 / 删除章节（笔记保留） ---------- */
  await js("document.getElementById('addChapter').click(); true");
  await sleep(250);
  await js("(function(){ var p=document.getElementById('ncParent'); p.value='" + rootId + "'; p.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('ncName').value='临时分类'; document.getElementById('ncOk').click(); return true; })()");
  await sleep(350);
  const tmpSubId = await js("(function(){ var n=Array.prototype.filter.call(document.querySelectorAll('#sidebar .node[data-kp]'), function(x){return x.textContent.indexOf('临时分类')>=0;})[0]; return n ? n.dataset.kp : ''; })()");
  check('准备：新建子分类「临时分类」可选', !!tmpSubId, tmpSubId);
  check('章节/子分类节点都有新建 + 与删除 × 按钮', await js("!!document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"] .node-del') && !!document.querySelector('#sidebar .node[data-kp=\"" + tmpSubId + "\"] .node-del')"));
  await js("document.querySelector('#sidebar .node[data-kp=\"" + tmpSubId + "\"] .node-del').click(); true");
  await sleep(250);
  const delDialog1 = await js("document.getElementById('confirmOk') ? (document.querySelector('#modalRoot').textContent || '') : ''");
  check('删除子分类：弹确认框且说明笔记保留', delDialog1.indexOf('临时分类') >= 0 && delDialog1.indexOf('没有笔记') >= 0, delDialog1);
  await js("document.getElementById('confirmOk').click(); true");
  await sleep(350);
  check('确认后子分类从侧栏消失', await js("!Array.prototype.some.call(document.querySelectorAll('#sidebar .node[data-kp]'), function(x){return x.textContent.indexOf('临时分类')>=0;})"));
  const dAfterSub = await waitDisk(function (d) { return !d.data.userChapters.some(function (c) { return c.id === tmpSubId; }); });
  check('子分类删除已落盘', !dAfterSub.data.userChapters.some(function (c) { return c.id === tmpSubId; }));

  await js("document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"] .node-del').click(); true");
  await sleep(250);
  const delDialog2 = await js("document.getElementById('confirmOk') ? (document.querySelector('#modalRoot').textContent || '') : ''");
  check('删除章节：确认框说明子分类一并删除、笔记移到未归类', delDialog2.indexOf('存货') >= 0 && delDialog2.indexOf('2 条笔记') >= 0 && delDialog2.indexOf('未归类') >= 0, delDialog2);
  await js("document.getElementById('confirmOk').click(); true");
  await sleep(400);
  check('确认后章节与子分类都从侧栏消失，筛选回到全部', await js("!document.querySelector('#sidebar .node[data-ch=\"" + rootId + "\"]') && !document.querySelector('#sidebar .node[data-kp]') && !!document.querySelector('#sidebar .node[data-ch=\"all\"].active')"));
  check('笔记没被删：仍有 2 张卡片且分类显示「未归类」', await js("document.querySelectorAll('.note-card').length === 2 && Array.prototype.every.call(document.querySelectorAll('.note-card .nc-cat'), function (x) { return x.textContent === '未归类'; })"));
  const dAfterCh = await waitDisk(function (d) { return !d.data.userChapters.some(function (c) { return c.id === rootId || c.id === subId; }); });
  check('落盘：章节及其子分类都删了，2 条笔记 chapterId/kpId 清空', !dAfterCh.data.userChapters.some(function (c) { return c.id === rootId || c.id === subId || c.parentId === rootId; }) && dAfterCh.data.notes.length === 2 && dAfterCh.data.notes.every(function (n) { return n.chapterId === '' && n.kpId === ''; }), { chapters: dAfterCh.data.userChapters.map(function (c) { return c.name; }), notes: dAfterCh.data.notes.map(function (n) { return { c: n.chapterId, k: n.kpId }; }) });

  console.log(failed ? ('\nCHAPTERS TEST FAILED: ' + failed + ' 项') : '\nCHAPTERS TEST ALL PASSED');
  return failed ? 1 : 0;
};
