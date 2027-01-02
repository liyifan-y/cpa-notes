'use strict';
/**
 * 第四组 UI 验证：自定义科目（联想新增 / 类型修改 / 改名 / 删除 / 彩色标记）+ 弹层点遮罩不关闭
 * 用法：electron . --driver=test/driver-subjects.js（用 CPA_DESKTOP_DATA 指向全新的隔离数据文件）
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
  const setv = function (sel, v) {
    return js('(function(){ var el=document.querySelector(' + JSON.stringify(sel) + '); el.value=' + JSON.stringify(v) + '; el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true})); return true; })()');
  };
  const maskClick = function (rootSel) {
    return js('(function(){ var m=document.querySelector(' + JSON.stringify(rootSel + ' .modal-mask') + '); if(!m) return "no-mask"; m.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true})); return "ok"; })()');
  };
  let failed = 0;
  function check(name, cond, extra) {
    if (cond) console.log('  OK   ' + name);
    else { failed++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
  }
  const NAME = '投资性房地产累计折旧（摊销）';
  const NAME2 = '投房累计折旧（摊销）';

  await waitFor("!!document.getElementById('btnNewNote')", 8000);

  /* ---------- 1. 打开编辑笔记弹层：点遮罩不关闭，点 × 才关闭 ---------- */
  await js("document.getElementById('btnNewNote').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  check('新建笔记弹层已打开', await js("!!document.getElementById('saveNote')"));
  await maskClick('#modalRoot');
  await sleep(200);
  check('编辑笔记弹层：点击外部遮罩不会关闭', await js("!!document.getElementById('saveNote')"));
  await shot('s01-mask-click-keeps-editor');

  /* ---------- 2. 科目联想末尾出现「＋ 新增自定义科目」 ---------- */
  await setv('#eTitle', '投资性房地产转换（成本模式）');
  await js('(function(){ var inp=document.querySelectorAll("#stepsArea .line-editor [data-subject]")[0]; inp.value=' + JSON.stringify(NAME) + '; inp.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
  await sleep(200);
  const ac1 = await js("(function(){ var w=document.querySelectorAll('#stepsArea .ac-wrap')[0]; var l=w.querySelector('.ac-list'); var add=l.querySelector('.ac-add'); return {vis: !l.classList.contains('hidden'), addText: add ? add.textContent : '', items: l.querySelectorAll('.ac-item').length, lastAdd: l.querySelector('.ac-item:last-child') === add}; })()");
  check('联想不再只剩空结果：末尾出现「＋ 新增自定义科目」', ac1.vis && ac1.addText.indexOf('新增自定义科目') >= 0 && ac1.addText.indexOf(NAME) >= 0 && ac1.lastAdd, ac1);
  await shot('s02-ac-create-option');

  /* ---------- 3. 点新增 → 弹出自定义科目设置（预填名称、可选类型） ---------- */
  await js("(function(){ var add=document.querySelector('#stepsArea .ac-add'); add.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true})); return true; })()");
  await waitFor("!!document.querySelector('#modalRoot2 #scType')", 4000);
  const creator = await js("(function(){ var r=document.getElementById('modalRoot2'); return {head: r.querySelector('.modal-head h3').textContent, name: r.querySelector('#scName').value, types: Array.prototype.map.call(r.querySelectorAll('#scType option'), function(o){return o.value;}), del: !!r.querySelector('#scDelete'), save: r.querySelector('#scSave').textContent}; })()");
  check('弹出「新增自定义科目」弹层并预填名称', creator.head === '新增自定义科目' && creator.name === NAME, creator);
  check('类型下拉含 资产 / 资产备抵 / 负债 / 所有者权益 / 成本 / 损益', JSON.stringify(creator.types) === JSON.stringify(['资产', '资产备抵', '负债', '负债备抵', '所有者权益', '所有者权益备抵', '成本', '损益']), creator.types);
  check('新建弹层没有「删除」按钮，按钮文字为「新增科目」', creator.del === false && creator.save === '新增科目', creator);
  await maskClick('#modalRoot2');
  await sleep(200);
  check('新增科目弹层：点击外部遮罩不会关闭', await js("!!document.querySelector('#modalRoot2 #scType')"));

  // 选「资产备抵」并保存
  await js("(function(){ var s=document.querySelector('#modalRoot2 #scType'); s.value='资产备抵'; s.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('#modalRoot2 #scSave').click(); return true; })()");
  await waitFor("!document.querySelector('#modalRoot2').innerHTML.trim()", 4000);
  const afterCreate = await js("(function(){ var inp=document.querySelectorAll('#stepsArea .line-editor [data-subject]')[0]; var l=inp.closest('.ac-wrap').querySelector('.ac-list'); return {val: inp.value, custom: inp.classList.contains('is-custom-subject'), listHidden: l.classList.contains('hidden')}; })()");
  check('新增后科目名自动填回分录行，并用自定义样式标出', afterCreate.val === NAME && afterCreate.custom && afterCreate.listHidden, afterCreate);
  await shot('s03-custom-subject-filled');

  // 填金额、第二行科目，保存笔记
  await js('(function(){ var les=document.querySelectorAll("#stepsArea .line-editor"); function setv(el,v){ el.value=v; el.dispatchEvent(new Event("input",{bubbles:true})); } setv(les[0].querySelector("[data-amount]"), "10"); setv(les[1].querySelector("[data-subject]"), "银行存款"); setv(les[1].querySelector("[data-amount]"), "10"); return true; })()');
  await sleep(200);
  await js("document.getElementById('saveNote').click(); true");
  await waitFor("!!document.querySelector('.detail')", 4000);

  /* ---------- 4. 详情页：自定义科目彩色 +「自定义」标签 + 类型「资产·备抵」 ---------- */
  const detail1 = await js("(function(){ var s=document.querySelector('.detail .subj.is-custom'); var tag=document.querySelector('.detail .custom-tag'); var badge=document.querySelector('.detail .line-subj, .detail .subj-badge'); var bank=document.querySelector('.detail .subj[data-subj=\"银行存款\"]'); return {exists: !!s, text: s ? s.textContent : '', hasTag: !!tag, tagText: tag ? tag.textContent : '', customColor: s ? getComputedStyle(s).color : '', bankCustom: bank ? bank.classList.contains('is-custom') : null, badges: Array.prototype.map.call(document.querySelectorAll('.detail .subj-badge'), function(b){return b.textContent;})}; })()");
  check('详情页：自定义科目带 is-custom 样式与「自定义」标签', detail1.exists && detail1.text === NAME && detail1.hasTag && detail1.tagText === '自定义', detail1);
  check('详情页：自定义科目类型标签显示「资产·备抵」，预置科目不变', detail1.badges.indexOf('资产·备抵') >= 0 && detail1.bankCustom === false && detail1.badges.indexOf('资产') >= 0, detail1.badges);
  const d1 = await waitDisk(function (d) { return d.data.subjects.length === 154 && !!d.data.subjects.filter(function (s) { return s.name === NAME; })[0]; });
  const sub1 = d1.data.subjects.filter(function (s) { return s.name === NAME; })[0];
  check('落盘：新增科目 资产备抵 / 余额贷 / 自定义标记', !!sub1 && sub1.element === '资产' && sub1.isContra === true && sub1.balance === '贷' && sub1.userAdded === true && sub1.custom === true, sub1);
  check('落盘：笔记分录行使用该自定义科目名称', d1.data.notes.length === 1 && d1.data.notes[0].steps[0].lines[0].subject === NAME, d1.data.notes[0] && d1.data.notes[0].steps[0].lines[0]);
  await shot('s04-detail-custom-subject');

  /* ---------- 5. 后续写分录时可直接联想使用（带自定义标记） ---------- */
  await js("document.getElementById('btnEdit').click(); true");
  await waitFor("!!document.getElementById('saveNote')", 4000);
  await js('(function(){ var inp=document.querySelectorAll("#stepsArea .line-editor [data-subject]")[0]; inp.value="投资性房地产累计"; inp.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
  await sleep(200);
  const ac2 = await js("(function(){ var l=document.querySelectorAll('#stepsArea .ac-list')[0]; var it=l.querySelector('.ac-item.is-custom'); return {found: !!it, name: it ? it.dataset.name : '', tag: it && it.querySelector('.custom-tag') ? it.querySelector('.custom-tag').textContent : '', badge: it && it.querySelector('.subj-badge') ? it.querySelector('.subj-badge').textContent : ''}; })()");
  check('再次写分录：联想候选里有该自定义科目（带「自定义」标签和「资产·备抵」）', ac2.found && ac2.name === NAME && ac2.tag === '自定义' && ac2.badge === '资产·备抵', ac2);
  await shot('s05-ac-custom-item');
  await js("(function(){ var it=document.querySelectorAll('#stepsArea .ac-list')[0].querySelector('.ac-item.is-custom'); it.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true})); return true; })()");
  await sleep(150);
  check('点选联想项后回填科目名', (await js("document.querySelectorAll('#stepsArea .line-editor [data-subject]')[0].value")) === NAME);
  // 精确命中已有科目时，联想里不再出现「新增自定义科目」
  await js('(function(){ var inp=document.querySelectorAll("#stepsArea .line-editor [data-subject]")[0]; inp.dispatchEvent(new Event("input",{bubbles:true})); return true; })()');
  await sleep(150);
  check('输入精确科目名时不再提示「新增自定义科目」', await js("!document.querySelectorAll('#stepsArea .ac-list')[0].querySelector('.ac-add') || document.querySelectorAll('#stepsArea .ac-list')[0].classList.contains('hidden')"));
  await js("document.querySelector('#modalRoot .close-x').click(); true");
  await sleep(250);
  check('点弹层右上角 × 可以关闭编辑弹层', await js("!document.querySelector('#modalRoot').innerHTML.trim()"));

  /* ---------- 6. 点详情里的科目名 → 科目卡片可改类型 / 改名 ---------- */
  await js("document.querySelector('.detail .subj.is-custom').click(); true");
  await waitFor("!!document.querySelector('#modalRoot #scType')", 4000);
  const card1 = await js("(function(){ var r=document.getElementById('modalRoot'); return {head: r.querySelector('.modal-head h3').textContent, editableName: !!r.querySelector('#scName'), nameVal: r.querySelector('#scName') ? r.querySelector('#scName').value : '', type: r.querySelector('#scType').value, del: !!r.querySelector('#scDelete')}; })()");
  check('科目卡片：自定义科目可改名、类型为「资产备抵」、可删除', card1.head === '科目卡片' && card1.editableName && card1.nameVal === NAME && card1.type === '资产备抵' && card1.del, card1);
  await shot('s07-subject-card');
  await maskClick('#modalRoot');
  await sleep(200);
  check('科目卡片：点击外部遮罩不会关闭', await js("!!document.querySelector('#modalRoot #scType')"));
  // 改成「资产」保存
  await js("(function(){ var s=document.querySelector('#modalRoot #scType'); s.value='资产'; s.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('#modalRoot #scSave').click(); return true; })()");
  await sleep(400);
  const afterType1 = await js("(function(){ var badges=Array.prototype.map.call(document.querySelectorAll('.detail .subj-badge'), function(b){return b.textContent;}); return {closed: !document.querySelector('#modalRoot').innerHTML.trim(), badges: badges}; })()");
  check('改类型为「资产」保存：标签变为「资产」，卡片关闭', afterType1.closed && afterType1.badges.indexOf('资产·备抵') < 0, afterType1);
  const d2 = await waitDisk(function (d) { var x = d.data.subjects.filter(function (s) { return s.name === NAME; })[0]; return x && x.isContra === false; });
  check('落盘：类型改为资产（isContra=false, 余额借）', d2.data.subjects.filter(function (s) { return s.name === NAME; })[0].balance === '借');
  // 改回「资产备抵」并改名为简短名称
  await js("document.querySelector('.detail .subj.is-custom').click(); true");
  await waitFor("!!document.querySelector('#modalRoot #scType')", 4000);
  await js("(function(){ var s=document.querySelector('#modalRoot #scType'); s.value='资产备抵'; s.dispatchEvent(new Event('change',{bubbles:true})); var n=document.querySelector('#modalRoot #scName'); n.value=" + JSON.stringify(NAME2) + "; document.querySelector('#modalRoot #scSave').click(); return true; })()");
  await sleep(400);
  const d3 = await waitDisk(function (d) { return !!d.data.subjects.filter(function (s) { return s.name === NAME2; })[0]; });
  const sub3 = d3.data.subjects.filter(function (s) { return s.name === NAME2; })[0];
  check('改名 + 改回资产备抵：科目落盘、分录内引用同步改名', !!sub3 && sub3.isContra === true && d3.data.notes[0].steps[0].lines[0].subject === NAME2, sub3 && { isContra: sub3.isContra, line: d3.data.notes[0].steps[0].lines[0].subject });
  check('详情页同步显示新名称与「资产·备抵」', (await js("document.querySelector('.detail .subj.is-custom').textContent")) === NAME2 && (await js("document.querySelector('.detail .subj.is-custom + .subj-badge').textContent")) === '资产·备抵');

  /* ---------- 7. 预置科目也可改类型（只能改类型，不能改名/删除） ---------- */
  await js("document.querySelector('.detail .subj[data-subj=\"银行存款\"]').click(); true");
  await waitFor("!!document.querySelector('#modalRoot #scType')", 4000);
  const card2 = await js("(function(){ var r=document.getElementById('modalRoot'); return {nameInput: !!r.querySelector('#scName'), readonly: r.querySelector('.sc-readonly') ? r.querySelector('.sc-readonly').textContent : '', type: r.querySelector('#scType').value, del: !!r.querySelector('#scDelete')}; })()");
  check('预置科目卡片：名称只读、无删除按钮、类型默认「资产」', card2.nameInput === false && card2.readonly === '银行存款' && card2.type === '资产' && card2.del === false, card2);
  await js("(function(){ var s=document.querySelector('#modalRoot #scType'); s.value='资产备抵'; s.dispatchEvent(new Event('change',{bubbles:true})); var bal=document.querySelector('#modalRoot #scBal'); if (bal) window.__balPreview = bal.textContent; document.querySelector('#modalRoot #scSave').click(); return true; })()");
  await sleep(400);
  const afterBank = await js("(function(){ var b=document.querySelector('.detail .subj[data-subj=\"银行存款\"] + .subj-badge'); var tag=document.querySelector('.detail .subj[data-subj=\"银行存款\"] + .subj-badge + .custom-tag'); return {badge: b ? b.textContent : '', customTag: !!tag}; })()");
  check('预置科目改类型为资产备抵生效，且不会被标成自定义', afterBank.badge === '资产·备抵' && afterBank.customTag === false, afterBank);

  /* ---------- 8. 刷新页面：自定义科目与类型修改都保留 ---------- */
  await js("location.reload(); true");
  await sleep(1200);
  await waitFor("!!document.querySelector('.note-card')", 8000);
  await js("document.querySelector('.note-card').click(); true");
  await waitFor("!!document.querySelector('.detail')", 4000);
  const afterReload = await js("(function(){ var c=document.querySelector('.detail .subj.is-custom'); var bankBadge=document.querySelector('.detail .subj[data-subj=\"银行存款\"] + .subj-badge'); return {custom: c ? c.textContent : '', customBadge: c ? c.nextElementSibling.textContent : '', bankBadge: bankBadge ? bankBadge.textContent : ''}; })()");
  check('刷新重载后：自定义科目名称 / 类型 / 预置科目改动都保持', afterReload.custom === NAME2 && afterReload.customBadge === '资产·备抵' && afterReload.bankBadge === '资产·备抵', afterReload);

  /* ---------- 9. 删除自定义科目（先确认；点遮罩不关闭确认框） ---------- */
  await js("document.querySelector('.detail .subj.is-custom').click(); true");
  await waitFor("!!document.querySelector('#modalRoot #scDelete')", 4000);
  await js("document.getElementById('scDelete').click(); true");
  await waitFor("!!document.querySelector('#modalRoot2 #confirmOk')", 4000);
  check('删除自定义科目先弹出确认框', await js("!!document.querySelector('#modalRoot2 #confirmOk')"));
  await maskClick('#modalRoot2');
  await sleep(200);
  check('确认框：点击外部遮罩不会关闭', await js("!!document.querySelector('#modalRoot2 #confirmOk')"));
  await js("document.querySelector('#modalRoot2 #confirmOk').click(); true");
  await sleep(450);
  const d4 = await waitDisk(function (d) { return d.data.subjects.length === 153; });
  check('确认后自定义科目从科目库删除并落盘', d4.data.subjects.length === 153 && !d4.data.subjects.filter(function (s) { return s.name === NAME2; })[0]);
  check('卡片与确认框都已关闭', await js("!document.querySelector('#modalRoot').innerHTML.trim() && !document.querySelector('#modalRoot2').innerHTML.trim()"));
  const afterDel = await js("(function(){ var s=Array.prototype.filter.call(document.querySelectorAll('.detail .subj'), function(x){ return x.textContent === " + JSON.stringify(NAME2) + "; })[0]; return {exists: !!s, custom: s ? s.classList.contains('is-custom') : null, tags: document.querySelectorAll('.detail .custom-tag').length}; })()");
  check('已写入分录的科目名保留，但不再有自定义颜色/标签', afterDel.exists && afterDel.custom === false && afterDel.tags === 0, afterDel);
  await shot('s06-after-delete-custom');

  /* ---------- 10. 点一个科目库里没有的科目名 → 直接弹出新增自定义科目 ---------- */
  await js("(function(){ var s=Array.prototype.filter.call(document.querySelectorAll('.detail .subj'), function(x){ return x.textContent === " + JSON.stringify(NAME2) + "; })[0]; s.click(); return true; })()");
  await waitFor("!!document.querySelector('#modalRoot #scName')", 4000);
  check('点系统里没有的科目名 → 弹出新增自定义科目（预填名称）', (await js("document.querySelector('#modalRoot .modal-head h3').textContent")) === '新增自定义科目' && (await js("document.querySelector('#modalRoot #scName').value")) === NAME2);
  await js("document.querySelector('#modalRoot .close-x').click(); true");
  await sleep(200);
  check('点右上角 × 关闭新增弹层', await js("!document.querySelector('#modalRoot').innerHTML.trim()"));

  /* ---------- 11. 其他弹层（新建章节）点遮罩也不关闭 ---------- */
  await js("document.getElementById('addChapter').click(); true");
  await waitFor("!!document.getElementById('ncName')", 4000);
  await maskClick('#modalRoot');
  await sleep(200);
  check('新建章节弹层：点击外部遮罩不会关闭', await js("!!document.getElementById('ncName')"));
  await js("document.querySelector('#modalRoot .close-x').click(); true");
  await sleep(200);
  check('新建章节弹层：点 × 关闭', await js("!document.querySelector('#modalRoot').innerHTML.trim()"));

  return failed ? 1 : 0;
};
