'use strict';
/* 验证：输入后立刻关窗（在 450ms 防抖内关闭），内容仍能落盘 */
module.exports = async function ({ win }) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await sleep(1200);
  await js("document.querySelector('#nav button[data-view=\"drafts\"]').click(); true");
  await sleep(300);
  await js("document.getElementById('wNewDraft').click(); true");
  await sleep(400);
  await js(`(function () {
    function setv(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
    var les = document.querySelectorAll('#draftSteps .line-editor');
    setv(les[0].querySelector('[data-subject]'), '管理费用');
    setv(les[0].querySelector('[data-lremark]'), '管理不善');
    setv(les[0].querySelector('[data-amount]'), '12');
    setv(les[1].querySelector('[data-subject]'), '银行存款');
    setv(les[1].querySelector('[data-amount]'), '12');
    return true;
  })()`);
  await sleep(80); // 故意不等防抖保存
  win.close();
  await sleep(5000);
  return 0;
};
