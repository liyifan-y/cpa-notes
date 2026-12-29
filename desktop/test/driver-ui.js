'use strict';
/**
 * UI 自动化验证驱动（在 Electron 主进程里运行）
 * 用法：electron . --driver=test/driver-ui.js
 * 环境变量：CPA_UI_OUT=截图输出目录, CPA_UI_IMG2=分录截图路径（截图 2）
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

  /* ---------- 1. 进入草稿本 ---------- */
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(350);
  check('草稿本欢迎页出现', await js("!!document.getElementById('wNewDraft')"));
  await shot('01-drafts-welcome');

  await js("document.getElementById('wNewDraft').click(); true");
  await sleep(450);
  check('新建草稿后自动聚焦第一行科目', await js("document.activeElement === document.querySelector('#draftSteps .line-editor [data-subject]')"));
  await shot('02-draft-new');

  /* ---------- 1.5 联想下拉：高亮后回车 = 只选中，不新增行 ---------- */
  await js(`(function () {
    var inp = document.querySelector('#draftSteps .line-editor [data-subject]');
    inp.focus(); inp.value = '递延所得'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(180);
  const acCount = await js("document.querySelectorAll('.ac-item').length");
  check('输入科目弹出联想候选', acCount >= 1, acCount);
  await js(`(function () {
    var inp = document.querySelector('#draftSteps .line-editor [data-subject]');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(80);
  const acSel = await js("(document.querySelector('.ac-item.sel') || { dataset: {} }).dataset.name || ''");
  await js(`(function () {
    var inp = document.querySelector('#draftSteps .line-editor [data-subject]');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return true;
  })()`);
  await sleep(150);
  const acRes = await js("({val: document.querySelector('#draftSteps .line-editor [data-subject]').value, lines: document.querySelectorAll('#draftSteps .line-editor').length, focusStill: document.activeElement === document.querySelector('#draftSteps .line-editor [data-subject]'), hidden: document.querySelector('.ac-list').classList.contains('hidden')})");
  check('联想高亮项回车 = 只选中，不跳行/不新增', !!acSel && acRes.val === acSel && acRes.lines === 2 && acRes.focusStill && acRes.hidden, { acSel: acSel, acRes: acRes });

  /* ---------- 2. 录入 + Tab 键盘流（借/贷 → 科目 → 备注 → 金额 → 下一行 借/贷） ---------- */
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var les = document.querySelectorAll('#draftSteps .line-editor');
    setv(les[0].querySelector('[data-subject]'), '资产减值损失');
    setv(les[0].querySelector('[data-amount]'), '10');
    return true;
  })()`);
  await sleep(120);
  // 科目 Tab → 备注（备注为空也要停进来）
  await js(`(function () {
    var inp = document.querySelector('#draftSteps .line-editor [data-subject]');
    inp.focus();
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return true;
  })()`);
  check('Tab：科目 → 备注（备注为空也停）', await js("document.activeElement === document.querySelector('#draftSteps .line-editor [data-lremark]')"));
  // 备注 Tab → 金额
  await js(`(function () { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return true; })()`);
  check('Tab：备注 → 金额', await js("document.activeElement === document.querySelector('#draftSteps .line-editor [data-amount]')"));
  // 金额 Tab → 下一行 借/贷
  await js(`(function () { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return true; })()`);
  check('Tab：金额 → 下一行 借/贷 标签', await js("document.activeElement === document.querySelectorAll('#draftSteps .line-editor')[1].querySelector('[data-dir]')"));
  // 借/贷 上按 Enter → 本行科目
  await js(`(function () { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
  check('借/贷 上回车 → 本行科目', await js("document.activeElement === document.querySelectorAll('#draftSteps .line-editor')[1].querySelector('[data-subject]')"));
  // 第二行：贷 管理费用（管理不善）10
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var le = document.querySelectorAll('#draftSteps .line-editor')[1];
    setv(le.querySelector('[data-subject]'), '管理费用');
    setv(le.querySelector('[data-lremark]'), '管理不善');
    setv(le.querySelector('[data-amount]'), '10');
    return true;
  })()`);
  await sleep(350);
  check('底部显示借贷平衡', (await js("document.getElementById('draftBalance').textContent")).indexOf('借贷平衡') >= 0);
  check('T 字账户生成', (await js("document.querySelectorAll('.tacct').length")) >= 2);
  // 有备注时：科目 Tab → 备注 → 金额；金额 Enter → 末行新增并聚焦新行 借/贷
  await js(`(function () {
    var le = document.querySelectorAll('#draftSteps .line-editor')[1];
    var subj = le.querySelector('[data-subject]'); subj.focus();
    subj.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    window.__t1 = document.activeElement === le.querySelector('[data-lremark]');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    window.__t2 = document.activeElement === le.querySelector('[data-amount]');
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return true;
  })()`);
  check('Tab：科目 → 备注 → 金额', await js('window.__t1 && window.__t2'));
  check('Enter 在末行自动新增一行并聚焦新行 借/贷', await js("document.querySelectorAll('#draftSteps .step-block:first-child .line-editor').length === 3 && document.activeElement === document.querySelectorAll('#draftSteps .line-editor')[2].querySelector('[data-dir]')"));
  // 新行方向：已有借+贷 → 默认借
  check('新行方向默认值合理', await js("document.querySelectorAll('#draftSteps .line-editor')[2].querySelector('[data-dir]').value === '借'"));
  await shot('03-draft-filled');

  /* ---------- 3. 增加一行 / 删除行 + 撤销 ---------- */
  await js("document.querySelector('#draftSteps .step-block [data-addline]').click(); true");
  await sleep(150);
  check('点「+ 增加一行」新增且聚焦新行 借/贷', await js("document.querySelectorAll('#draftSteps .step-block:first-child .line-editor').length === 4 && document.activeElement === document.querySelectorAll('#draftSteps .line-editor')[3].querySelector('[data-dir]')"));
  await js("document.querySelectorAll('#draftSteps .line-editor')[3].querySelector('[data-delline]').click(); true");
  await sleep(150);
  const afterDel = await js("({n: document.querySelectorAll('#draftSteps .step-block:first-child .line-editor').length, toast: document.getElementById('toast').className, act: document.getElementById('toastAct').textContent})");
  check('删除一行后出现「撤销」', afterDel.n === 3 && afterDel.toast.indexOf('show') >= 0 && afterDel.act === '撤销', afterDel);
  await js("document.getElementById('toastAct').click(); true");
  await sleep(150);
  check('点撤销后该行恢复', await js("document.querySelectorAll('#draftSteps .step-block:first-child .line-editor').length === 4"));
  await js("document.querySelectorAll('#draftSteps .line-editor')[3].querySelector('[data-delline]').click(); true");
  await sleep(150);

  /* ---------- 4. 粘贴文本 → 本地解析 ---------- */
  await js(`(function () {
    var dt = new DataTransfer();
    dt.setData('text/plain', '借：应收账款（货款）  12\\n    贷：银行存款  12');
    var ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.getElementById('draftRoot').dispatchEvent(ev);
    return true;
  })()`);
  check('粘贴「借：…贷：…」文字弹出解析预览', await waitFor("document.querySelectorAll('#recSteps .line-editor').length === 2", 5000));
  const parsed = await js(`(function () {
    var les = document.querySelectorAll('#recSteps .line-editor');
    return [les[0].querySelector('[data-dir]').value, les[0].querySelector('[data-subject]').value, les[0].querySelector('[data-lremark]').value, les[0].querySelector('[data-amount]').value,
            les[1].querySelector('[data-dir]').value, les[1].querySelector('[data-subject]').value, les[1].querySelector('[data-amount]').value];
  })()`);
  check('文本解析结果正确（含备注/金额）', JSON.stringify(parsed) === JSON.stringify(['借', '应收账款', '货款', '12', '贷', '银行存款', '12']), parsed);
  await shot('04-recognize-text-preview');
  await js("document.getElementById('recNew').click(); true");
  await sleep(400);
  check('插入为新步骤后草稿有 2 个步骤', await js("document.querySelectorAll('#draftSteps > .step-block').length === 2"));
  await shot('05-draft-after-text');

  /* ---------- 5. 粘贴截图 → 豆包识别 → 预览 → 插入 ---------- */
  await js(`(function () {
    var bin = atob("${img2B64}");
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var file = new File([arr], 'entry.png', { type: 'image/png' });
    var dt = new DataTransfer(); dt.items.add(file);
    var ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.getElementById('draftSteps').dispatchEvent(ev);
    return true;
  })()`);
  const gotPreview = await waitFor("document.querySelectorAll('#recSteps .line-editor').length >= 5", 45000);
  check('截图识别返回 5 行预览', gotPreview, await js("(document.getElementById('recErrMsg') || {}).textContent || ''"));
  if (gotPreview) {
    const rec = await js(`(function () {
      return Array.prototype.map.call(document.querySelectorAll('#recSteps .line-editor'), function (le) {
        return [le.querySelector('[data-dir]').value, le.querySelector('[data-subject]').value, le.querySelector('[data-lremark]').value, le.querySelector('[data-amount]').value];
      });
    })()`);
    check('识别第1行 = 借 原材料（残料入库）', JSON.stringify(rec[0]) === JSON.stringify(['借', '原材料', '残料入库', '']), rec[0]);
    check('识别第3行 = 借 管理费用（管理不善）', JSON.stringify(rec[2]) === JSON.stringify(['借', '管理费用', '管理不善', '']), rec[2]);
    check('识别第4行 = 借 营业外支出（非常损失）', JSON.stringify(rec[3]) === JSON.stringify(['借', '营业外支出', '非常损失', '']), rec[3]);
    check('识别第5行 = 贷 待处理财产损溢', JSON.stringify(rec[4]) === JSON.stringify(['贷', '待处理财产损溢', '', '']), rec[4]);
    await shot('06-recognize-image-preview');
    await js("document.getElementById('recNew').click(); true");
    await sleep(500);
    check('截图识别结果插入为新步骤（共 3 步）', await js("document.querySelectorAll('#draftSteps > .step-block').length === 3"));
    const draftLines = await js("({steps: document.querySelectorAll('#draftSteps > .step-block').length, lastLines: document.querySelectorAll('#draftSteps > .step-block')[2].querySelectorAll('.line-editor').length})");
    check('最后一步有 5 行', draftLines.lastLines === 5, draftLines);
    await shot('07-draft-after-image');
  }

  /* ---------- 6. 自动保存落盘检查 ---------- */
  await sleep(1200);
  const disk = store.loadData();
  const d0 = disk.data.drafts[0];
  check('数据已落盘：草稿 3 个步骤', d0 && d0.steps.length === 3, d0 && d0.steps.length);
  check('落盘数据保留行备注（管理不善）', JSON.stringify(d0).indexOf('管理不善') >= 0);
  const bkDir = path.join(path.dirname(store.dataFile()), 'backups');
  check('已生成轮转备份目录', fs.existsSync(bkDir) && fs.readdirSync(bkDir).length >= 1, fs.existsSync(bkDir) ? fs.readdirSync(bkDir) : []);

  /* ---------- 7. 存为笔记 → 详情展示备注 ---------- */
  await js("document.getElementById('draftToNote').click(); true");
  await sleep(300);
  check('「存为笔记」弹层出现', await js("!!document.getElementById('dtOk')"));
  await js("(function(){ var t=document.getElementById('dtScene'); t.value='固定资产/存货盘亏处理'; return true; })()");
  const dtTitle0 = await js("document.getElementById('dtTitle').value");
  await js("(function(){ var t=document.getElementById('dtTitle'); if (!t.value.trim()) t.value='存货盘亏处理'; return true; })()");
  await js("document.getElementById('dtOk').click(); true");
  await sleep(450);
  check('跳转到笔记详情', await waitFor("document.querySelector('.detail')", 4000));
  check('详情标题 = 笔记标题字段，场景描述另起一段', (await js("document.querySelector('.detail h2').textContent")) === '存货盘亏处理' && (await js("(document.querySelector('.detail .scene') || {}).textContent || ''")).indexOf('固定资产/存货盘亏处理') >= 0);
  const detail = await js("({remarks: Array.prototype.map.call(document.querySelectorAll('.detail .line-remark'), function (e) { return e.textContent; }), text: document.querySelector('.detail').textContent})");
  check('详情页显示行备注「管理不善」', detail.remarks.indexOf('管理不善') >= 0, detail.remarks);
  await shot('08-note-detail');

  /* ---------- 8. 搜索行备注命中 ---------- */
  await js("document.getElementById('backToList').click(); true");
  await sleep(300);
  await js(`(function(){ var s=document.getElementById('searchBox'); s.value='管理不善'; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return true; })()`);
  await sleep(300);
  check('搜索「管理不善」命中该笔记', await js("document.querySelectorAll('.note-card').length === 1"));
  const cardUi = await js("({t: document.querySelector('.note-card .nc-title').textContent, sc: (document.querySelector('.note-card .nc-scene') || {}).textContent, cat: document.querySelector('.note-card .nc-cat').textContent})");
  check('卡片：标题为主、场景为摘要、分类在下方', cardUi.t === '存货盘亏处理' && (cardUi.sc || '').indexOf('固定资产/存货盘亏处理') >= 0 && cardUi.cat === '未归类', cardUi);
  await js(`(function(){ var s=document.getElementById('searchBox'); s.value=''; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return true; })()`);
  await sleep(250);

  /* ---------- 9. 新建章节 + 笔记编辑器备注框 ---------- */
  await js("document.getElementById('addChapter').click(); true");
  await sleep(250);
  await js("(function(){ document.getElementById('ncName').value='易错题'; document.getElementById('ncOk').click(); return true; })()");
  await sleep(300);
  check('新建章节「易错题」出现在侧栏', (await js("document.getElementById('sidebar').textContent")).indexOf('易错题') >= 0);
  await shot('09-notes-list');

  await js("document.getElementById('btnNewNote').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  check('笔记编辑器每行有备注输入框', await js("document.querySelectorAll('#stepsArea .line-editor [data-lremark]').length >= 2"));
  await shot('10-note-editor');
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  /* ---------- 10. 数据面板 & 识别设置 ---------- */
  await js("document.getElementById('btnData').click(); true");
  await waitFor("document.querySelector('.snap-row') || document.querySelector('.kvline')", 4000);
  await sleep(250);
  await shot('11-data-panel');
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  await js("document.getElementById('btnSettings').click(); true");
  await waitFor("!!document.getElementById('aiKey')", 4000);
  await sleep(250);
  await shot('12-ai-settings');
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  /* ---------- 11. 重新加载后数据仍在 ---------- */
  win.webContents.reload();
  await new Promise(function (resolve) { win.webContents.once('did-finish-load', resolve); });
  await waitFor("document.querySelectorAll('.note-card').length === 1", 8000);
  check('重载后笔记仍在', await js("document.querySelectorAll('.note-card').length === 1"));
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(350);
  check('重载后草稿列表有 1 张草稿', await js("document.querySelectorAll('[data-draft]').length === 2"));
  await js("document.querySelector('[data-draft]:not([data-draft=\"all\"])').click(); true");
  await sleep(400);
  const reloadLines = await js("document.querySelectorAll('#draftSteps .line-editor').length");
  check('重载后草稿行数=9（3步：2+2+5，空行不保存）', reloadLines === 9, reloadLines);
  await shot('13-draft-after-reload');

  console.log(failed ? ('\nUI TEST FAILED: ' + failed + ' 项') : '\nUI TEST ALL PASSED');
  return failed ? 1 : 0;
};
