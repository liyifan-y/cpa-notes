'use strict';
/**
 * 第三组 UI 验证：侧栏章节 / 子分类拖动排序 + 练习模式（结构化录入 / 闪卡自评）
 * 用法：electron . --driver=test/driver-practice.js
 * 依赖外部预置数据文件 CPA_DESKTOP_DATA（含 3 章节 + 3 子分类 + 3 笔记）
 */
const fs = require('fs');
const path = require('path');

module.exports = async function ({ app, win, store }) {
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
  const nodeNames = function (sel) {
    return js('Array.prototype.map.call(document.querySelectorAll(' + JSON.stringify(sel) + '), function (n) { return n.textContent.replace(/[⠿▾▸+×]/g, "").replace(/[0-9]+$/, "").trim(); })');
  };
  let failed = 0;
  function check(name, cond, extra) {
    if (cond) console.log('  OK   ' + name);
    else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
  }

  await waitFor("!!document.querySelector('#sidebar .node[data-di]')", 8000);
  // 展开「存货」露出子分类
  await js("document.querySelector('#sidebar [data-toggle=\"ch1\"]').click(); true");
  await sleep(250);
  await shot('p01-sidebar-before');

  /* ---------- 1. 初始侧栏顺序 ---------- */
  const roots0 = await nodeNames('#sidebar .tree>ul>li>.node[data-di]');
  const kids0 = await nodeNames('#sidebar .tree>ul>li>ul>li>.node[data-di]');
  check('初始章节顺序：存货 / 固定资产 / 无形资产', JSON.stringify(roots0) === JSON.stringify(['存货', '固定资产', '无形资产']), roots0);
  check('初始子分类顺序：外购 / 自行建造 / 后续支出', JSON.stringify(kids0) === JSON.stringify(['外购', '自行建造', '后续支出']), kids0);

  // 合成 HTML5 拖拽：fromSel → targetSel，before=true 放到目标上半区
  const drag = function (fromSel, targetSel, before) {
    return js('(function () {' +
      '  var a = document.querySelector(' + JSON.stringify(fromSel) + '), b = document.querySelector(' + JSON.stringify(targetSel) + ');' +
      '  if (!a || !b) return "missing";' +
      '  var dt = new DataTransfer();' +
      '  var r = b.getBoundingClientRect();' +
      '  var y = ' + (before ? 'r.top + 2' : 'r.bottom - 2') + ';' +
      '  a.dispatchEvent(new DragEvent("dragstart", {bubbles:true, cancelable:true, dataTransfer:dt, clientY:0}));' +
      '  b.dispatchEvent(new DragEvent("dragover", {bubbles:true, cancelable:true, dataTransfer:dt, clientY:y}));' +
      '  b.dispatchEvent(new DragEvent("drop", {bubbles:true, cancelable:true, dataTransfer:dt, clientY:y}));' +
      '  a.dispatchEvent(new DragEvent("dragend", {bubbles:true, cancelable:true, dataTransfer:dt}));' +
      '  return "ok";' +
      '})()');
  };

  /* ---------- 2. 拖动顶级章节：无形资产 → 存货之前 ---------- */
  await drag('#sidebar .node[data-di="ch3"]', '#sidebar .node[data-di="ch1"]', true);
  await sleep(350);
  const roots1 = await nodeNames('#sidebar .tree>ul>li>.node[data-di]');
  check('拖动章节「无形资产」到「存货」前，顺序已更新', JSON.stringify(roots1) === JSON.stringify(['无形资产', '存货', '固定资产']), roots1);
  const d1 = await waitDisk(function (d) {
    var m = {}; d.data.userChapters.forEach(function (c) { m[c.id] = c.order; });
    return m.ch3 != null && m.ch1 != null && m.ch3 < m.ch1;
  });
  const order1 = d1.data.userChapters.filter(function (c) { return c.parentId === 'root'; })
    .sort(function (a, b) { return a.order - b.order; }).map(function (c) { return c.name; });
  check('落盘：章节 order 已持久化', JSON.stringify(order1) === JSON.stringify(['无形资产', '存货', '固定资产']), order1);

  /* ---------- 3. 跨级拖拽应被拒绝 ---------- */
  const beforeCross = await nodeNames('#sidebar .node[data-di]');
  await drag('#sidebar .node[data-di="kp3"]', '#sidebar .node[data-di="ch2"]', true);
  await sleep(250);
  const afterCross = await nodeNames('#sidebar .node[data-di]');
  check('子分类不能拖到章节层级（跨级拖拽被忽略）', JSON.stringify(beforeCross) === JSON.stringify(afterCross), afterCross);

  /* ---------- 4. 拖动子分类：后续支出 → 外购之前 ---------- */
  await drag('#sidebar .node[data-di="kp3"]', '#sidebar .node[data-di="kp1"]', true);
  await sleep(350);
  const kids1 = await nodeNames('#sidebar .tree>ul>li>ul>li>.node[data-di]');
  check('拖动子分类「后续支出」到「外购」前，顺序已更新', JSON.stringify(kids1) === JSON.stringify(['后续支出', '外购', '自行建造']), kids1);
  const d2 = await waitDisk(function (d) {
    var k = d.data.userChapters.filter(function (c) { return c.id === 'kp3'; })[0];
    return k && k.order != null && k.order < d.data.userChapters.filter(function (c) { return c.id === 'kp1'; })[0].order;
  });
  check('落盘：子分类 order 已持久化', d2.data.userChapters.filter(function (c) { return c.id === 'kp3'; })[0].order < d2.data.userChapters.filter(function (c) { return c.id === 'kp1'; })[0].order);
  await shot('p02-sidebar-after');

  /* ---------- 5. 练习模式：设置页 ---------- */
  await js("document.querySelector('#nav button[data-view=\"practice\"]').click(); true");
  await waitFor("!!document.getElementById('startPractice')", 4000);
  check('顶栏切换到练习模式，显示设置页', (await js("document.querySelector('#sidebar .sidebar-head').textContent")) === '练习模式');
  check('选题范围含章节 + 子分类两级选项', await js("document.querySelectorAll('#pChapter option').length === 7 && document.querySelectorAll('#pChapter option[data-ch]').length === 3"));
  check('空分录笔记不参与练习，当前范围计数为 2', (await js("document.getElementById('pCount').textContent")) === '2');
  await js("(function(){ var s=document.getElementById('pChapter'); s.value='kp1'; s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()");
  check('选择子分类「外购」后计数为 1', (await js("document.getElementById('pCount').textContent")) === '1');
  await js("(function(){ var s=document.getElementById('pChapter'); s.value='all'; s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()");
  await shot('p03-practice-setup');

  /* ---------- 6. 结构化录入判分（宽松科目匹配） ---------- */
  await js("(function(){ var s=document.getElementById('pChapter'); s.value='kp1'; s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()");
  await js("document.getElementById('startPractice').click(); true");
  await waitFor("!!document.getElementById('pqSubmitStep')", 4000);
  const qTitle = await js("document.querySelector('.quiz-q div[style*=\"font-weight:600\"]').textContent");
  check('题干显示笔记独立标题', qTitle === '外购原材料', qTitle);
  check('题干显示记忆提示语（闪卡设置项）不泄漏到结构化模式', (await js("document.querySelectorAll('.quiz-q .hint').length")) === 0);
  check('右侧显示 T 字账户', await js("!!document.querySelector('.quiz-stage .t-panel')"));

  const fillStep = function (rows) {
    return js('(function () {' +
      '  var lines = document.querySelectorAll("#stepLines .line-editor");' +
      '  while (lines.length < ' + rows.length + ') { document.getElementById("pqAddLine").click(); lines = document.querySelectorAll("#stepLines .line-editor"); }' +
      '  ' + JSON.stringify(rows) + '.forEach(function (r, i) {' +
      '    var le = lines[i];' +
      '    le.querySelector("[data-dir]").value = r[0];' +
      '    le.querySelector("[data-subject]").value = r[1];' +
      '    le.querySelector("[data-amount]").value = String(r[2]);' +
      '  });' +
      '  return true;' +
      '})()');
  };
  // 第 1 步：「银行」宽松匹配「银行存款」
  await fillStep([['借', '原材料', 100], ['借', '应交税费——应交增值税（进项税额）', 13], ['贷', '银行', 113]]);
  await js("document.getElementById('pqSubmitStep').click(); true");
  await sleep(250);
  const sr1 = await js("document.getElementById('stepResult').textContent");
  check('结构化判分：宽松科目匹配「银行」→「银行存款」，本步 100%（3/3）', sr1.indexOf('100%（3/3 行正确）') >= 0, sr1);
  check('判分表标记全对 ✓', (await js("document.querySelectorAll('#stepResult .pass').length")) === 3);
  await js("document.getElementById('pqNextStep').click(); true");
  await sleep(250);
  // 第 2 步
  await fillStep([['借', '库存商品', 100], ['贷', '原材料', 100]]);
  await js("document.getElementById('pqSubmitStep').click(); true");
  await sleep(250);
  check('第 2 步 100%（2/2）', (await js("document.getElementById('stepResult').textContent")).indexOf('100%（2/2 行正确）') >= 0);
  check('本题完成显示总分 100%', (await js("document.getElementById('stepResult').textContent")).indexOf('本题总分：100%') >= 0);
  await js("document.getElementById('pqMasterYes').click(); true");
  const dm = await waitDisk(function (d) {
    return d.data.notes.filter(function (n) { return n.id === 'n1'; })[0].mastered === true;
  });
  check('标记已掌握回写笔记并落盘', dm.data.notes.filter(function (n) { return n.id === 'n1'; })[0].mastered === true);
  await js("document.getElementById('pqNext').click(); true");
  await sleep(250);
  check('练习完成汇总页（100%）', (await js("document.getElementById('content').textContent")).indexOf('练习完成') >= 0 && (await js("document.querySelector('.quiz-setup div[style*=\"font-size:36px\"]').textContent")) === '100%');
  await shot('p04-practice-done');

  /* ---------- 7. 闪卡自评 ---------- */
  await js("document.getElementById('pqAgain').click(); true");
  await waitFor("!!document.getElementById('startPractice')", 4000);
  await js("(function(){ var s=document.getElementById('pChapter'); s.value='kp1'; s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()");
  await js("document.querySelector('.mode-card[data-mode=\"flash\"]').click(); true");
  await js("document.getElementById('startPractice').click(); true");
  await waitFor("!!document.getElementById('pqReveal')", 4000);
  check('闪卡模式先显示记忆提示语', (await js("document.querySelector('.quiz-q .hint').textContent")).indexOf('借原材料/进项税') >= 0);
  check('闪卡初始全部步骤未揭晓', (await js("document.querySelectorAll('.step-block').length")) === 2 && (await js("document.querySelectorAll('.entry-tbl').length")) === 0);
  await js("document.getElementById('pqReveal').click(); true");
  await sleep(200);
  check('揭晓第 1 步后出现分录表', (await js("document.querySelectorAll('.entry-tbl').length")) === 1);
  await js("document.getElementById('pqReveal').click(); true");
  await sleep(200);
  check('揭晓第 2 步后显示自评按钮', await js("!!document.getElementById('pqKnow') && !!document.getElementById('pqDontKnow')"));
  await shot('p05-flash-reveal');
  await js("(function(){ var n=document.querySelectorAll('#content .quiz-q')[0]; return true; })()");
  await js("document.getElementById('pqKnow').click(); true");
  await sleep(250);
  check('闪卡「会了」后进入完成页', (await js("document.getElementById('content').textContent")).indexOf('练习完成') >= 0);
  await js("document.getElementById('pqBack').click(); true");
  await sleep(250);
  check('「返回笔记库」回到笔记列表', await js("!!document.getElementById('btnNewNote') && document.querySelector('#nav button[data-view=\"notes\"]').classList.contains('active')"));

  /* ---------- 8. 刷新页面后顺序仍在（从磁盘重新加载） ---------- */
  await js("location.reload(); true");
  await sleep(1200);
  await waitFor("!!document.querySelector('#sidebar .node[data-di]')", 8000);
  await js("document.querySelector('#sidebar [data-toggle=\"ch1\"]').click(); true");
  await sleep(250);
  const roots2 = await nodeNames('#sidebar .tree>ul>li>.node[data-di]');
  const kids2 = await nodeNames('#sidebar .tree>ul>li>ul>li>.node[data-di]');
  check('重新加载后章节拖动顺序保持', JSON.stringify(roots2) === JSON.stringify(['无形资产', '存货', '固定资产']), roots2);
  check('重新加载后子分类拖动顺序保持', JSON.stringify(kids2) === JSON.stringify(['后续支出', '外购', '自行建造']), kids2);

  return failed ? 1 : 0;
};
