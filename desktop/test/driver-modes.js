'use strict';
/**
 * 第二组 UI 验证：笔记编辑器保存/校验、识别结果三种插入方式、编辑器内识别截图、设置保存
 * 用法：electron . --driver=test/driver-modes.js
 */
const fs = require('fs');
const path = require('path');

module.exports = async function ({ app, win, store }) {
  const outDir = process.env.CPA_UI_OUT;
  const img2Path = process.env.CPA_UI_IMG2;
  fs.mkdirSync(outDir, { recursive: true });
  const img2B64 = fs.readFileSync(img2Path).toString('base64');

  const js = function (code) { return win.webContents.executeJavaScript(code, true); };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const shot = async function (name) {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG());
  };
  const waitFor = async function (expr, timeout) {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeout || 15000)) {
      const v = await js('!!(' + expr + ')');
      if (v) return true;
      await sleep(120);
    }
    return false;
  };
  let failed = 0;
  function check(name, cond, extra) {
    if (cond) console.log('  OK   ' + name);
    else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
  }
  const waitDisk = async function (pred, timeout) {
    const t0 = Date.now();
    while (Date.now() - t0 < (timeout || 4000)) {
      const d = store.loadData();
      if (pred(d)) return d;
      await sleep(150);
    }
    return store.loadData();
  };
  const setv = function (sel, v) {
    return js('(function(){ var el=document.querySelector(' + JSON.stringify(sel) + '); el.value=' + JSON.stringify(v) + '; el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true})); return true; })()');
  };

  /* ---------- 1. 新建章节 + 新建笔记（校验、保存、备注） ---------- */
  await waitFor("!!document.getElementById('addChapter')", 8000);
  await js("document.getElementById('addChapter').click(); true");
  await sleep(200);
  await js("(function(){ document.getElementById('ncName').value='存货'; document.getElementById('ncOk').click(); return true; })()");
  await sleep(250);
  // 选中章节后新建 → 归属章节自动带入“存货”
  await js("document.querySelector('#sidebar [data-ch]').click(); true"); // 第一个 data-ch 是 all
  await js("(function(){ var ns=document.querySelectorAll('#sidebar .node[data-ch]'); ns[1].click(); return true; })()");
  await sleep(250);
  await js("document.getElementById('btnNewNote').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  check('新建笔记：归属章节自动带入当前选中的「存货」', (await js("document.getElementById('chLabel').textContent")) === '存货');
  await setv('#eTitle', '存货盘亏转销');
  await setv('#eScenario', '存货盘亏：管理不善导致');
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var les = document.querySelectorAll('#stepsArea .line-editor');
    setv(les[0].querySelector('[data-subject]'), '管理费用');
    setv(les[0].querySelector('[data-lremark]'), '管理不善');
    setv(les[0].querySelector('[data-amount]'), '12');
    setv(les[1].querySelector('[data-subject]'), '银行存款');
    setv(les[1].querySelector('[data-amount]'), '12');
    return true;
  })()`);
  await js("document.getElementById('saveNote').click(); true");
  await sleep(400);
  check('保存后进入详情且显示备注', await waitFor("!!document.querySelector('.detail')", 4000) && (await js("Array.prototype.map.call(document.querySelectorAll('.line-remark'), function(e){return e.textContent;}).join('|')")).indexOf('管理不善') >= 0);
  check('详情标题 = 独立「标题」字段，分类在 meta 里次要展示', (await js("document.querySelector('.detail h2').textContent")) === '存货盘亏转销' && (await js("document.querySelector('.detail .meta .cat-badge').textContent")) === '存货');
  const disk1 = await waitDisk(function (d) { return d.data.notes.length === 1; });
  const note0Id = disk1.data.notes[0] ? disk1.data.notes[0].id : '';
  check('笔记落盘：章节=ch、行备注=管理不善、金额=12', disk1.data.notes.length === 1 && disk1.data.notes[0].chapterId === disk1.data.userChapters[0].id && disk1.data.notes[0].steps[0].lines[0].remark === '管理不善' && disk1.data.notes[0].steps[0].lines[0].amount === 12, disk1.data.notes[0]);
  await shot('m01-note-detail');

  /* ---------- 2. 编辑器校验：填金额不填科目 → 提示 ---------- */
  await js("document.getElementById('backToList').click(); true");
  await sleep(300);
  await js("document.getElementById('btnNewNote').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  await js(`(function () {
    var les = document.querySelectorAll('#stepsArea .line-editor');
    les[0].querySelector('[data-amount]').value = '5';
    return true;
  })()`);
  await js("document.getElementById('saveNote').click(); true");
  await sleep(250);
  const v1 = await js("({toast: document.getElementById('toastMsg').textContent, open: !!document.getElementById('saveNote')})");
  check('填金额不填科目：提示错误且不关闭编辑器', v1.open === true && v1.toast.indexOf('没填科目') >= 0, v1);
  // 修正金额为空后，用编辑器里的「识别截图」插入分录
  await js("(function(){ var les=document.querySelectorAll('#stepsArea .line-editor'); les[0].querySelector('[data-amount]').value=''; return true; })()");
  // 阻止原生文件对话框，模拟选中图片
  await js("document.getElementById('fileImage').click = function(){}; true");
  await js("document.getElementById('eRecognize').click(); true");
  await sleep(150);
  await js(`(function () {
    var bin = atob("${img2B64}");
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var file = new File([arr], 'entry.png', { type: 'image/png' });
    var dt = new DataTransfer(); dt.items.add(file);
    var inp = document.getElementById('fileImage');
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const inEditorPreview = await waitFor("document.querySelectorAll('#recSteps .line-editor').length >= 5", 45000);
  check('编辑器内识别截图：预览出现在第二层弹层', inEditorPreview && (await js("document.querySelectorAll('#modalRoot2 .line-editor').length >= 5")));
  await shot('m02-editor-recognize-layer2');
  if (inEditorPreview) {
    await js("document.querySelector('#modalRoot2 #recNew').click(); true");
    await sleep(400);
    check('插入后回到编辑器，分录步骤区新增 5 行', await js("document.querySelectorAll('#stepsArea .line-editor').length === 7 && !!document.getElementById('saveNote')"));
    await setv('#eTitle', '存货盘亏（截图识别录入）');
    await setv('#eScenario', '存货盘亏：批准后转销，含残料入库与保险赔款');
    await js("document.getElementById('saveNote').click(); true");
    await sleep(450);
    check('保存识别录入的笔记并进入详情', await waitFor("!!document.querySelector('.detail')", 4000));
    const disk2 = await waitDisk(function (d) { return d.data.notes.length === 2; });
    const n2 = disk2.data.notes.filter(function (n) { return n.id !== note0Id; })[0];
    check('落盘：1 步 5 行，含 4 个备注', n2 && n2.steps.length === 1 && n2.steps[0].lines.length === 5 && n2.steps[0].lines.filter(function (l) { return l.remark; }).length === 4, n2 && { steps: n2.steps.length, lines: n2.steps[0] && n2.steps[0].lines.length });
    await shot('m03-note-from-recognize');
  }
  await js("document.getElementById('backToList').click(); true");
  await sleep(250);

  /* ---------- 3. 草稿：追加到当前步骤 / 替换全部分录 ---------- */
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(300);
  await js("document.getElementById('wNewDraft').click(); true");
  await sleep(350);
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var les = document.querySelectorAll('#draftSteps .line-editor');
    setv(les[0].querySelector('[data-subject]'), '银行存款');
    setv(les[0].querySelector('[data-amount]'), '100');
    setv(les[1].querySelector('[data-subject]'), '主营业务收入');
    setv(les[1].querySelector('[data-amount]'), '100');
    return true;
  })()`);
  await sleep(300);
  await js(`(function () {
    var dt = new DataTransfer();
    dt.setData('text/plain', '借：管理费用（办公费） 5\\n贷：库存现金 5');
    document.getElementById('draftRoot').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor("document.querySelectorAll('#recSteps .line-editor').length === 2", 5000);
  await js("document.getElementById('recAppend').click(); true");
  await sleep(400);
  check('「追加到当前步骤」：原步骤变 4 行', await js("document.querySelectorAll('#draftSteps > .step-block').length === 1 && document.querySelectorAll('#draftSteps .line-editor').length === 4"));
  await shot('m04-draft-appended');
  await js(`(function () {
    var dt = new DataTransfer();
    dt.setData('text/plain', '借：管理费用（办公费） 5\\n贷：库存现金 5');
    document.getElementById('draftRoot').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor("document.querySelectorAll('#recSteps .line-editor').length === 2", 5000);
  await js("document.getElementById('recReplace').click(); true");
  await sleep(250);
  check('「替换全部分录」先弹确认', await js("!!document.getElementById('confirmOk')"));
  await js("document.getElementById('confirmOk').click(); true");
  await sleep(400);
  const rep = await js("({blocks: document.querySelectorAll('#draftSteps > .step-block').length, lines: document.querySelectorAll('#draftSteps .line-editor').length, first: document.querySelector('#draftSteps .line-editor [data-subject]').value})");
  check('替换后只剩识别结果（1 步 2 行）', rep.blocks === 1 && rep.lines === 2 && rep.first === '管理费用', rep);

  /* ---------- 4. 分割线：设置保存 & 数据文件写入 ---------- */
  await js("document.getElementById('btnSettings').click(); true");
  await waitFor("!!document.getElementById('aiKey')", 4000);
  await js("(function(){ document.getElementById('aiModel').value='test-model-x'; document.getElementById('aiSave').click(); return true; })()");
  await sleep(350);
  await js("document.getElementById('btnSettings').click(); true");
  await waitFor("!!document.getElementById('aiKey')", 4000);
  check('识别设置：模型名保存后回显', (await js("document.getElementById('aiModel').value")) === 'test-model-x');
  await js("(function(){ document.getElementById('aiModel').value='doubao-seed-2-2-turbo-261215'; document.getElementById('aiSave').click(); return true; })()");
  await sleep(350);

  console.log(failed ? ('\nUI MODES TEST FAILED: ' + failed + ' 项') : '\nUI MODES TEST ALL PASSED');
  return failed ? 1 : 0;
};
