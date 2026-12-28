'use strict';
/* 补充验证：焦点在空白处粘贴、窄窗布局、识别设置「测试连接」 */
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

  /* 1. 焦点在空白（body）时粘贴文字 */
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(300);
  await js("document.getElementById('wNewDraft').click(); true");
  await sleep(400);
  await js("(function(){ if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); document.getElementById('content').click(); return true; })()");
  check('焦点已不在输入框', await js("document.activeElement === document.body || document.activeElement === document.getElementById('content')"));
  await js(`(function () {
    var dt = new DataTransfer();
    dt.setData('text/plain', '借：管理费用（管理不善） 12\\n    贷：银行存款 12');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  check('空白处粘贴文字仍能弹出解析预览', await waitFor("document.querySelectorAll('#recSteps .line-editor').length === 2", 5000));
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  /* 2. 中等宽度布局（1240：右侧 T 字账户仍在，但录入区变窄，分录行应折成两行） */
  win.setContentSize(1240, 820);
  await sleep(600);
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
  await sleep(500);
  const geo = await js("(function(){ var r=document.querySelector('#draftSteps .line-editor').getBoundingClientRect(); var r2=document.querySelector('#draftSteps .line-editor [data-lremark]').getBoundingClientRect(); return {lineH: Math.round(r.height), remarkTop: Math.round(r2.top - r.top), w: Math.round(r.width)}; })()");
  check('窄录入区下分录行自动折成两行（高度 > 60）', geo.lineH > 60, geo);
  await shot('x01-narrow-draft');
  win.setContentSize(1360, 860);
  await sleep(500);

  /* 3. 识别设置：测试连接（真实调用一次模型） */
  await js("document.getElementById('btnSettings').click(); true");
  await waitFor("!!document.getElementById('aiTest')", 4000);
  await js("document.getElementById('aiTest').click(); true");
  await sleep(300);
  check('点「测试连接」按钮进入测试中状态', (await js("document.querySelector('#modalRoot #aiTest').textContent")).indexOf('测试中') >= 0 || (await js("document.getElementById('toastMsg').textContent")).indexOf('连接成功') >= 0);
  const connOk = await waitFor("document.getElementById('toastMsg').textContent.indexOf('连接成功') >= 0 || document.getElementById('toastMsg').textContent.indexOf('测试失败') >= 0 || document.getElementById('toastMsg').textContent.indexOf('超时') >= 0", 70000);
  const toastTxt = await js("document.getElementById('toastMsg').textContent");
  check('测试连接成功（豆包视觉可用）', connOk && toastTxt.indexOf('连接成功') >= 0, toastTxt);
  await shot('x02-ai-test-toast');
  await js("document.querySelector('#modalRoot [data-close]').click(); true");
  await sleep(200);

  console.log(failed ? ('\nMISC TEST FAILED: ' + failed + ' 项') : '\nMISC TEST ALL PASSED');
  return failed ? 1 : 0;
};
