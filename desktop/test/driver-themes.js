'use strict';
/* 验证：6 套配色切换 + 记住选择；笔记编辑器无「关联条目」；编辑器内粘贴截图直接识别 */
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

  /* 准备：草稿本里建一张有内容的草稿，方便看配色 */
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(300);
  await js("document.getElementById('wNewDraft').click(); true");
  await sleep(400);
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var les = document.querySelectorAll('#draftSteps .line-editor');
    setv(les[0].querySelector('[data-subject]'), '资产减值损失');
    setv(les[0].querySelector('[data-amount]'), '10');
    setv(les[1].querySelector('[data-subject]'), '管理费用');
    setv(les[1].querySelector('[data-lremark]'), '管理不善');
    setv(les[1].querySelector('[data-amount]'), '10');
    return true;
  })()`);
  await sleep(600);

  /* 1. 切换 6 套主题 */
  const themes = ['light', 'dark', 'monokai', 'onedark', 'solarized-light', 'solarized-dark'];
  for (const t of themes) {
    await js(`(function () { var sel = document.getElementById('themeSel'); sel.value = '${t}'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(400);
    const st = await js("({attr: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.body).backgroundColor, panel: getComputedStyle(document.querySelector('.topbar')).backgroundColor, saved: localStorage.getItem('cpa_theme')})");
    check('主题 ' + t + ' 生效并记住', st.attr === t && st.saved === t, st);
    await shot('theme-' + t);
  }

  /* 2. 重载后仍是上次选的主题（solarized-dark），然后切回浅色 */
  win.webContents.reload();
  await new Promise(function (r) { win.webContents.once('did-finish-load', r); });
  await sleep(900);
  check('重载后保持上次主题（solarized-dark）', (await js("document.documentElement.getAttribute('data-theme')")) === 'solarized-dark');
  check('重载后下拉框回显', (await js("document.getElementById('themeSel').value")) === 'solarized-dark');
  await js(`(function () { var sel = document.getElementById('themeSel'); sel.value = 'light'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300);
  check('切回浅色 Light+', (await js("document.documentElement.getAttribute('data-theme')")) === 'light' && (await js("localStorage.getItem('cpa_theme')")) === 'light');

  /* 3. 笔记编辑器：没有「关联条目」；粘贴截图 → 直接识别录入 */
  await js("document.querySelector('#nav button[data-view=\"notes\"]').click(); true");
  await sleep(300);
  await js("document.getElementById('btnNewNote').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  const ed1 = await js("({related: !!document.getElementById('eRelated'), hasRemarkInput: document.querySelectorAll('#stepsArea .line-editor [data-lremark]').length, text: document.querySelector('#modalRoot .modal-body').textContent})");
  check('编辑器已删除「关联条目」', ed1.related === false && ed1.text.indexOf('关联条目') < 0);
  check('编辑器分录行带备注框', ed1.hasRemarkInput >= 2, ed1.hasRemarkInput);

  await js(`(function () {
    var bin = atob("${img2B64}");
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var file = new File([arr], 'entry.png', { type: 'image/png' });
    var dt = new DataTransfer(); dt.items.add(file);
    var modal = document.querySelector('#modalRoot .modal');
    modal.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  const edRec = await waitFor("document.querySelectorAll('#modalRoot2 #recSteps .line-editor').length >= 5", 45000);
  check('编辑器里 Ctrl+V 粘贴截图 → 直接弹出识别预览（第二层）', edRec);
  if (edRec) {
    await shot('editor-paste-recognize');
    await js("document.querySelector('#modalRoot2 .close-x').click(); true");
    await sleep(250);
    check('取消识别预览后编辑器仍在且分录区没被改', await js("!!document.getElementById('saveNote') && document.querySelectorAll('#stepsArea .line-editor').length === 2 && !document.querySelector('#modalRoot2').innerHTML.trim()"));
  }
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  console.log(failed ? ('\nTHEMES TEST FAILED: ' + failed + ' 项') : '\nTHEMES TEST ALL PASSED');
  return failed ? 1 : 0;
};
