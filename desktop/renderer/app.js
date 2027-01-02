(function () {
  'use strict';

  /* ============================================================
   * 状态与基础工具
   * ============================================================ */
  var MODAL_ROOTS = ['modalRoot', 'modalRoot2', 'modalRoot3'];

  var S = {
    notes: [],          // 我的笔记（lib = my）
    subjects: [],
    userChapters: [],   // 我的章节 / 子分类（顶级 parentId='root'；子分类 parentId=所属章节 id）
    chapters: [],       // 派生：章节树（含 children 子分类）
    chapterIndex: {},   // id -> name（章节与子分类都在内）
    expanded: {},       // 章节展开状态：id -> true
    drafts: [],
    draftId: null,
    view: 'notes',      // notes | drafts
    filter: { chapterId: 'all', kpId: 'all', tag: 'all', mastered: 'all', q: '' },
    selectedNoteId: null,
    editingId: null,
    newTarget: null,
    meta: { filePath: '', savedAt: 0 }
  };

  function uid(prefix) { return (prefix || 'n') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtClock(ts) { var d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtFull(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function fmtSize(n) { if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'; return (n / 1024 / 1024).toFixed(1) + ' MB'; }
  function baseNameOf(p) { return String(p || '').replace(/\\/g, '/').split('/').pop(); }

  /* ---- Toast（支持「撤销」按钮） ---- */
  var toastTimer = null;
  function toast(msg, isErr) {
    var t = document.getElementById('toast');
    var act = document.getElementById('toastAct');
    document.getElementById('toastMsg').textContent = msg;
    act.classList.add('hidden'); act.onclick = null;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2600);
  }
  function toastAction(msg, label, fn, ms) {
    var t = document.getElementById('toast');
    var act = document.getElementById('toastAct');
    document.getElementById('toastMsg').textContent = msg;
    act.textContent = label; act.classList.remove('hidden');
    act.onclick = function () {
      t.className = 'toast'; act.classList.add('hidden'); act.onclick = null;
      clearTimeout(toastTimer);
      if (fn) fn();
    };
    t.className = 'toast show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; act.classList.add('hidden'); }, ms || 5000);
  }

  /* ---- 科目相关 ---- */
  function normSubject(s) { return String(s || '').replace(/\s+/g, '').replace(/[——\-–]/g, ''); }
  function findSubjectExact(name) {
    if (!name) return null;
    var key = normSubject(name);
    for (var i = 0; i < S.subjects.length; i++) {
      if (normSubject(S.subjects[i].name) === key) return S.subjects[i];
    }
    return null;
  }
  function findSubject(name) {
    var hit = findSubjectExact(name);
    if (hit) return hit;
    var main = String(name || '').split(/[——(（]/)[0].trim();
    if (main && main !== name) return findSubjectExact(main);
    return null;
  }
  // 自定义科目（用户自己新增的，或录入手写科目时自动补进来的）——用不同颜色 +「自定义」标签区分
  function isCustomSubject(s) { return !!(s && (s.userAdded || s.custom)); }
  // 科目类型 = 要素类别 + 是否备抵：资产 / 资产备抵 / 负债 / 负债备抵 / 所有者权益 / 所有者权益备抵 / 成本 / 损益
  var SUBJECT_TYPES = [
    { key: '资产', element: '资产', isContra: false },
    { key: '资产备抵', element: '资产', isContra: true },
    { key: '负债', element: '负债', isContra: false },
    { key: '负债备抵', element: '负债', isContra: true },
    { key: '所有者权益', element: '所有者权益', isContra: false },
    { key: '所有者权益备抵', element: '所有者权益', isContra: true },
    { key: '成本', element: '成本', isContra: false },
    { key: '损益', element: '损益', isContra: false }
  ];
  function subjectTypeKey(s) {
    if (!s) return '资产';
    var k = s.isContra ? (s.element + '备抵') : s.element;
    for (var i = 0; i < SUBJECT_TYPES.length; i++) { if (SUBJECT_TYPES[i].key === k) return k; }
    return s.element || '资产';
  }
  function subjectTypeByKey(k) {
    for (var i = 0; i < SUBJECT_TYPES.length; i++) { if (SUBJECT_TYPES[i].key === k) return SUBJECT_TYPES[i]; }
    return SUBJECT_TYPES[0];
  }
  function defaultBalanceFor(element, isContra) {
    if (element === '资产' || element === '成本') return isContra ? '贷' : '借';
    if (element === '负债' || element === '所有者权益') return isContra ? '借' : '贷';
    return '';
  }
  function elClass(element) {
    return { '资产': 'el-asset', '负债': 'el-liab', '所有者权益': 'el-equity', '成本': 'el-cost', '损益': 'el-pl' }[element] || '';
  }
  function subjectBadgeHtml(name) {
    var sub = findSubject(name);
    if (!sub) return '';
    var cls = elClass(sub.element);
    var label = sub.isContra ? (sub.element + '·备抵') : sub.element;
    var bcls = sub.isContra ? 'el-contra' : cls;
    return '<span class="subj-badge ' + bcls + '" data-subj="' + esc(name) + '">' + esc(label) + '</span>' +
      (isCustomSubject(sub) ? '<span class="custom-tag" data-subj="' + esc(name) + '" title="你自定义的科目，点击可修改类型 / 名称">自定义</span>' : '');
  }
  function subjectClickableHtml(name) {
    var sub = findSubject(name);
    var cust = isCustomSubject(sub);
    return '<span class="subj' + (cust ? ' is-custom' : '') + '" data-subj="' + esc(name) + '"' + (cust ? ' title="自定义科目，点击可修改类型 / 名称"' : '') + '>' + esc(name) + '</span>' + subjectBadgeHtml(name);
  }
  function allTags() {
    var set = {};
    S.notes.forEach(function (n) { (n.tags || []).forEach(function (t) { set[t] = 1; }); });
    return Object.keys(set).sort();
  }
  function chapterName(id) {
    if (!id) return '';
    if (S.chapterIndex && S.chapterIndex[id]) return S.chapterIndex[id];
    return '';
  }
  // 章节树：顶级章节（parentId 为空/'root'）+ 一级子分类（parentId = 所属章节 id）
  // 顺序取 userChapters 的 order 字段（缺省时按数组位置），支持侧栏拖拽重排
  function rebuildChapters() {
    var rank = {};
    S.userChapters.forEach(function (c, i) { rank[c.id] = (c.order == null ? i : c.order); });
    var roots = [], byId = {};
    S.userChapters.forEach(function (c) {
      if (!c.parentId || c.parentId === 'root') {
        var node = { id: c.id, name: c.name, rank: rank[c.id], children: [] };
        roots.push(node); byId[c.id] = node;
      }
    });
    S.userChapters.forEach(function (c) {
      if (c.parentId && c.parentId !== 'root') {
        var parent = byId[c.parentId];
        if (parent) parent.children.push({ id: c.id, name: c.name, rank: rank[c.id] });
        else {
          // 父章节丢失时兜底成顶级章节，避免子分类「消失」
          var orphan = { id: c.id, name: c.name, rank: rank[c.id], children: [] };
          roots.push(orphan); byId[c.id] = orphan;
        }
      }
    });
    function byRank(a, b) { return a.rank - b.rank; }
    roots.sort(byRank);
    S.chapters = roots;
    S.chapters.forEach(function (ch) { ch.children.sort(byRank); });
    S.chapterIndex = {};
    S.chapters.forEach(function (ch) {
      S.chapterIndex[ch.id] = ch.name;
      (ch.children || []).forEach(function (kp) { S.chapterIndex[kp.id] = kp.name; });
    });
  }
  /* ---- 侧栏拖动排序 ---- */
  function chapterById(id) {
    return S.userChapters.filter(function (c) { return c.id === id; })[0] || null;
  }
  function chapterScopeOf(c) { return (!c.parentId || c.parentId === 'root') ? 'root' : c.parentId; }
  function canReorderChapter(dragId, targetId) {
    if (!dragId || !targetId || dragId === targetId) return false;
    var a = chapterById(dragId), b = chapterById(targetId);
    return !!(a && b && chapterScopeOf(a) === chapterScopeOf(b));
  }
  // 将 dragId 移到 targetId 的前面（after=false）或后面（after=true），仅限同级
  function reorderChapter(dragId, targetId, after, toEnd) {
    if (!canReorderChapter(dragId, targetId)) return false;
    var from = -1;
    S.userChapters.forEach(function (c, i) { if (c.id === dragId) from = i; });
    if (from < 0) return false;
    var item = S.userChapters.splice(from, 1)[0];
    var to = -1;
    S.userChapters.forEach(function (c, i) { if (c.id === targetId) to = i; });
    if (to < 0) return false;
    var pos = toEnd ? to + 1 : to + (after ? 1 : 0);
    S.userChapters.splice(pos, 0, item);
    S.userChapters.forEach(function (c, i) { c.order = i; });
    rebuildChapters();
    markDirty();
    return true;
  }
  function clearDragMarks(tree) {
    tree.querySelectorAll('.dragging,.drop-before,.drop-after').forEach(function (el) {
      el.classList.remove('dragging', 'drop-before', 'drop-after');
    });
  }
  function bindTreeDrag(tree) {
    var dragId = null;
    tree.addEventListener('dragstart', function (e) {
      var node = e.target.closest ? e.target.closest('.node[data-di]') : null;
      if (!node) { e.preventDefault(); return; }
      dragId = node.dataset.di;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) { /* ignore */ }
      node.classList.add('dragging');
    });
    tree.addEventListener('dragover', function (e) {
      if (!dragId) return;
      var node = e.target.closest ? e.target.closest('.node[data-di]') : null;
      tree.querySelectorAll('.drop-before,.drop-after').forEach(function (el) {
        el.classList.remove('drop-before', 'drop-after');
      });
      if (!node || node.dataset.di === dragId || !canReorderChapter(dragId, node.dataset.di)) {
        e.dataTransfer.dropEffect = 'none';
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      var rect = node.getBoundingClientRect();
      node.classList.add(e.clientY > rect.top + rect.height / 2 ? 'drop-after' : 'drop-before');
    });
    tree.addEventListener('drop', function (e) {
      if (!dragId) return;
      var node = e.target.closest ? e.target.closest('.node[data-di]') : null;
      var after = !!(node && node.classList.contains('drop-after'));
      var id = dragId;
      dragId = null;
      clearDragMarks(tree);
      if (node && canReorderChapter(id, node.dataset.di)) {
        e.preventDefault();
        if (reorderChapter(id, node.dataset.di, after)) {
          toast('已调整目录顺序');
          renderNotesView();
        }
      }
    });
    tree.addEventListener('dragend', function () { dragId = null; clearDragMarks(tree); });
  }
  // 笔记的所属分类展示文本：章节 +（子分类）
  function chapterPath(n, sep) {
    if (!n || !n.chapterId) return '未归类';
    var s = chapterName(n.chapterId) || '未归类';
    if (n.kpId) { var k = chapterName(n.kpId); if (k) s += (sep || ' · ') + k; }
    return s;
  }

  /* ============================================================
   * 弹层（最多三层叠加：编辑器里再开识别预览 / 确认框）
   * ============================================================ */
  function openModal(html) {
    for (var i = 0; i < MODAL_ROOTS.length; i++) {
      var el = document.getElementById(MODAL_ROOTS[i]);
      if (!el.innerHTML.trim()) { el.innerHTML = html; return i; }
    }
    var last = document.getElementById(MODAL_ROOTS[MODAL_ROOTS.length - 1]);
    last.innerHTML = html;
    return MODAL_ROOTS.length - 1;
  }
  function closeModalAt(i) {
    var el = document.getElementById(MODAL_ROOTS[i] || MODAL_ROOTS[0]);
    if (el) el.innerHTML = '';
  }
  function onModalClick(e) {
    var root = e.currentTarget;
    var idx = MODAL_ROOTS.indexOf(root.id);
    if (e.target.dataset && e.target.dataset.close !== undefined) { closeModalAt(idx); return; }
    // 点弹层外的遮罩不关闭：必须点右上角 ×，或弹层里的 取消 / 关闭 / 保存 等按钮
    if (e.target.closest && e.target.closest('.ac-list')) return;
    var subjEl = e.target.closest ? e.target.closest('[data-subj]') : null;
    if (subjEl) { showSubjectCard(subjEl.dataset.subj); return; }
  }
  function confirmBox(msg, onOk) {
    var layer = openModal('<div class="modal-mask"><div class="modal" style="max-width:440px"><div class="modal-head"><h3>请确认</h3><button class="close-x" data-close>×</button></div><div class="modal-body" style="padding:18px 22px;white-space:pre-wrap;line-height:1.7">' + esc(msg) +
      '</div><div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="confirmOk">确定</button></div></div></div>');
    var root = document.getElementById(MODAL_ROOTS[layer]);
    root.querySelector('#confirmOk').addEventListener('click', function () { closeModalAt(layer); onOk(); });
  }
  // 科目卡片 / 自定义科目编辑：可改类型（资产 / 资产备抵 / 负债…）；自定义科目可改名、删除
  // 传 opts.create=true 或名称在科目库中不存在时 = 新建自定义科目（带姓名预填）
  function showSubjectCard(name, opts) {
    opts = opts || {};
    var s = opts.create ? null : (findSubject(name) || null);
    var isNew = !s;
    var custom = !isNew && isCustomSubject(s);
    var canEditName = isNew || custom;
    var curType = s ? subjectTypeKey(s) : '资产';
    var typeBadge = s ? '<span class="subj-badge ' + (s.isContra ? 'el-contra' : elClass(s.element)) + '">' + esc(s.isContra ? (s.element + '·备抵') : s.element) + '</span>' : '';
    var html = '<div class="modal-mask"><div class="modal subject-card" style="max-width:500px"><div class="modal-head"><h3>' + (isNew ? '新增自定义科目' : '科目卡片') + '</h3><button class="close-x" data-close>×</button></div><div class="modal-body">';
    if (isNew) {
      html += '<div class="hintline" style="font-size:12.5px;color:var(--muted);line-height:1.7;margin-bottom:12px">科目库里还没有这个科目。填好名称和类型保存后，之后写分录时输入名称或拼音首字母就能直接联想使用；自定义科目会用橙色「自定义」标签标出来。</div>';
    } else {
      html += '<div class="sc-name">' + esc(s.name) + typeBadge + (custom ? '<span class="custom-tag">自定义</span>' : '') + '</div>';
    }
    html += '<div class="form-row"><label>科目名称' + (canEditName ? '' : '（系统预置科目，名称不可改）') + '</label>' +
      (canEditName
        ? '<input type="text" id="scName" value="' + esc(isNew ? (opts.prefill != null ? opts.prefill : name) || '' : s.name) + '" placeholder="例如：投资性房地产累计折旧（摊销）" autocomplete="off">'
        : '<div class="sc-readonly">' + esc(s.name) + '</div>') + '</div>';
    html += '<div class="form-row"><label>科目类型</label><select id="scType">' +
      SUBJECT_TYPES.map(function (t) { return '<option value="' + esc(t.key) + '"' + (t.key === curType ? ' selected' : '') + '>' + esc(t.key) + '</option>'; }).join('') +
      '</select><div class="hintline">备抵科目（如累计折旧、各项减值准备、累计摊销）请选「资产备抵」「负债备抵」等带「备抵」的类型；保存后分录里的类型标签会跟着变。</div></div>';
    if (!isNew) {
      if (s.report) html += '<div class="kv"><span class="k">报表归属</span><span class="v">' + esc(s.report) + '</span></div>';
      html += '<div class="kv"><span class="k">正常余额方向</span><span class="v" id="scBal">' + esc(s.balance || '—') + '</span></div>';
      if (s.isContra) html += '<div class="kv"><span class="k">备抵科目</span><span class="v">是' + (s.contraOf ? ' → 备抵「' + esc(s.contraOf) + '」' : '') + '</span></div>';
      if (s.note && !(custom && String(s.note).indexOf('用户录入') >= 0)) html += '<div class="kv"><span class="k">报表列示</span><span class="v">' + esc(s.note) + '</span></div>';
      if (s.usage) html += '<div class="kv"><span class="k">用途</span><span class="v">' + esc(s.usage) + '</span></div>';
      if (s.trap) html += '<div class="kv"><span class="k">易错</span><span class="v" style="color:var(--warn)">' + esc(s.trap) + '</span></div>';
    }
    html += '</div><div class="modal-foot">' +
      (custom ? '<button class="btn danger" id="scDelete" style="margin-right:auto">删除自定义科目</button>' : '') +
      '<button class="btn" data-close>' + (isNew ? '取消' : '关闭') + '</button>' +
      '<button class="btn primary" id="scSave">' + (isNew ? '新增科目' : '保存修改') + '</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    var nameInp = root.querySelector('#scName');
    var typeSel = root.querySelector('#scType');
    if (nameInp) { setTimeout(function () { nameInp.focus(); if (isNew) nameInp.select(); }, 30); }
    typeSel.addEventListener('change', function () {
      var bal = root.querySelector('#scBal');
      if (!bal) return;
      var tp = subjectTypeByKey(typeSel.value);
      var b = defaultBalanceFor(tp.element, tp.isContra);
      if (b) bal.textContent = b;
    });
    function finish(nm) {
      closeModalAt(layer);
      if (!opts.noRefresh) renderAfterSubjectChange();
      if (opts.onSaved) opts.onSaved(nm);
    }
    root.querySelector('#scSave').addEventListener('click', function () {
      var nm = nameInp ? nameInp.value.trim() : (s ? s.name : '');
      if (!nm) { toast('请输入科目名称', true); if (nameInp) nameInp.focus(); return; }
      var tp = subjectTypeByKey(typeSel.value);
      var dup = findSubjectExact(nm);
      if (dup && (!s || dup !== s)) { toast('科目「' + nm + '」已存在', true); if (nameInp) nameInp.focus(); return; }
      if (isNew) {
        var ns = {
          name: nm, report: '', element: tp.element, isContra: tp.isContra, contraOf: null,
          balance: defaultBalanceFor(tp.element, tp.isContra) || '借', note: '', usage: '', trap: '',
          py: window.toPinyinInitials(nm), userAdded: true, custom: true
        };
        S.subjects.push(ns);
        markDirty();
        toast('已新增自定义科目「' + nm + '」');
        finish(nm);
        return;
      }
      var oldName = s.name;
      var changedType = (s.element !== tp.element || !!s.isContra !== tp.isContra);
      s.element = tp.element;
      s.isContra = tp.isContra;
      if (changedType) {
        var b = defaultBalanceFor(tp.element, tp.isContra);
        if (b) s.balance = b;
      }
      if (nm !== oldName) {
        s.name = nm;
        s.py = window.toPinyinInitials(nm);
        renameSubjectRefs(oldName, nm);
      }
      markDirty();
      toast('已保存科目「' + nm + '」');
      finish(nm);
    });
    var delBtn = root.querySelector('#scDelete');
    if (delBtn && s) {
      delBtn.addEventListener('click', function () {
        confirmBox('删除自定义科目「' + s.name + '」？\n\n已经写进分录里的科目名称会保留，但不再显示类型标签和自定义颜色；之后仍可重新新增同名科目。', function () {
          closeModalAt(layer);
          S.subjects = S.subjects.filter(function (x) { return x !== s; });
          markDirty();
          toast('已删除自定义科目「' + s.name + '」');
          renderAfterSubjectChange();
        });
      });
    }
  }
  function renameSubjectRefs(oldName, newName) {
    function walk(steps) {
      (steps || []).forEach(function (st) {
        (st.lines || []).forEach(function (l) { if (l.subject === oldName) l.subject = newName; });
      });
    }
    S.notes.forEach(function (n) { walk(n.steps); });
    S.drafts.forEach(function (d) { walk(d.steps); });
    S.subjects.forEach(function (x) { if (x.contraOf === oldName) x.contraOf = newName; });
  }
  // 科目被新增 / 修改后刷新当前页面（有其它弹层开着时不打扰，避免冲掉正在编辑的内容）
  function renderAfterSubjectChange() {
    if (anyModalOpen()) return;
    if (S.view === 'notes') renderNotesView();
    else if (S.view === 'practice') { if (PQ) renderPracticeStage(); else renderPracticeView(); }
  }

  /* ============================================================
   * 持久化（主进程负责落盘）
   * ============================================================ */
  var saveTimer = null, dirty = false, saving = null;

  function buildPayload() {
    return { notes: S.notes, subjects: S.subjects, userChapters: S.userChapters, drafts: S.drafts };
  }
  function updateDataBadge(state) {
    var dot = document.getElementById('fileDot'), txt = document.getElementById('fileTxt');
    if (!dot || !txt) return;
    dot.className = 'file-dot ' + (state || 'saved');
    var name = baseNameOf(S.meta.filePath) || '数据文件';
    if (state === 'pending') txt.textContent = name + ' · 保存中…';
    else if (state === 'error') txt.textContent = name + ' · 保存失败';
    else if (state === 'saved') {
      txt.textContent = name + (S.meta.savedAt ? ' · ' + fmtClock(S.meta.savedAt) + ' 已保存' : ' · 已连接');
    } else txt.textContent = '加载中…';
  }
  function markDirty() {
    dirty = true;
    updateDataBadge('pending');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; flushSave(); }, 450);
  }
  async function flushSave() {
    if (saving) { try { await saving; } catch (e) { /* ignore */ } if (dirty) return flushSave(); return; }
    if (!dirty) return;
    dirty = false;
    var payload = buildPayload();
    saving = (async function () {
      try {
        var res = await window.cpaAPI.saveData(payload);
        if (!res || res.ok === false) {
          updateDataBadge('error'); dirty = true;
          toast('保存失败：' + ((res && res.message) || '未知错误'), true);
        } else {
          S.meta.savedAt = res.savedAt;
          if (res.filePath) S.meta.filePath = res.filePath;
          updateDataBadge('saved');
          if (res.notice) toast(res.notice);
        }
      } catch (e) {
        updateDataBadge('error'); dirty = true;
        toast('保存失败：' + (e && e.message ? e.message : e), true);
      } finally {
        saving = null;
        if (dirty && !saveTimer) { saveTimer = setTimeout(function () { saveTimer = null; flushSave(); }, 900); }
      }
    })();
    return saving;
  }

  /* ============================================================
   * 分录行编辑器 / 步骤块 / 键盘流
   * ============================================================ */
  function lineEditorHtml(l) {
    l = l || {};
    var dir = l.dir === '贷' ? '贷' : '借';
    return '<div class="line-editor">' +
      '<select data-dir title="借方 / 贷方" class="' + (dir === '借' ? 'dir-debit' : 'dir-credit') + '"><option' + (dir === '借' ? ' selected' : '') + '>借</option><option' + (dir === '贷' ? ' selected' : '') + '>贷</option></select>' +
      '<div class="ac-wrap"><input type="text" data-subject placeholder="科目（支持联想/拼音）" value="' + esc(l.subject || '') + '" autocomplete="off"></div>' +
      '<input type="text" data-lremark placeholder="备注（可选，如：管理不善）" value="' + esc(l.remark || '') + '" autocomplete="off" title="这一行分录的备注/原因说明">' +
      '<input type="text" data-amount placeholder="金额（万元）" value="' + (l.amount == null ? '' : esc(l.amount)) + '" autocomplete="off">' +
      '<button type="button" class="btn sm danger" data-delline title="删除这一行">×</button></div>';
  }
  function newDraftLines() {
    return [{ dir: '借', subject: '', remark: '', amount: '' }, { dir: '贷', subject: '', remark: '', amount: '' }];
  }
  function stepBlockHtml(st) {
    st = st || {};
    var lines = (st.lines && st.lines.length) ? st.lines : newDraftLines();
    var h = '<div class="step-block"><div class="row2">' +
      '<input type="text" placeholder="步骤标题（可选，如：固定资产转入清理）" value="' + esc(st.title || '') + '" data-stitle>' +
      '<button type="button" class="btn danger sm" data-delstep>删除此步骤</button></div>';
    lines.forEach(function (l) { h += lineEditorHtml(l); });
    h += '<button type="button" class="btn sm" data-addline>+ 增加一行</button></div>';
    return h;
  }
  function refreshDirColor(el) {
    if (!el || !el.matches || !el.matches('select[data-dir]')) return;
    el.classList.toggle('dir-debit', el.value === '借');
    el.classList.toggle('dir-credit', el.value === '贷');
  }
  function collectSteps(container) {
    var steps = [];
    container.querySelectorAll(':scope > .step-block').forEach(function (sb) {
      var titleEl = sb.querySelector('[data-stitle]');
      var title = titleEl ? titleEl.value.trim() : '';
      var lines = [];
      sb.querySelectorAll('.line-editor').forEach(function (le) {
        var subj = le.querySelector('[data-subject]').value.trim();
        var remarkEl = le.querySelector('[data-lremark]');
        var remark = remarkEl ? remarkEl.value.trim() : '';
        var amtRaw = le.querySelector('[data-amount]').value.trim();
        if (!subj && amtRaw === '') return; // 全空行忽略；只有备注没科目也忽略
        var amt = amtRaw === '' ? null : parseFloat(amtRaw);
        if (amtRaw !== '' && isNaN(amt)) amt = null;
        lines.push({ dir: le.querySelector('[data-dir]').value, subject: subj, remark: remark, amount: amt });
      });
      if (lines.length || title) steps.push({ title: title, lines: lines });
    });
    return steps;
  }

  /* ---- 焦点与新增 ---- */
  function prevLineEl(le) {
    var p = le.previousElementSibling;
    while (p && !p.classList.contains('line-editor')) p = p.previousElementSibling;
    return p;
  }
  function focusDirOf(le) { var i = le && le.querySelector('[data-dir]'); if (i) i.focus(); }
  function focusSubjectOf(le) { var i = le && le.querySelector('[data-subject]'); if (i) i.focus(); }
  function focusRemarkOf(le) { var i = le && le.querySelector('[data-lremark]'); if (i) i.focus(); }
  function focusAmountOf(le) { var i = le && le.querySelector('[data-amount]'); if (i) i.focus(); }
  function guessNextDir(block) {
    var hasDebit = false, hasCredit = false;
    block.querySelectorAll('.line-editor').forEach(function (le) {
      if (le.querySelector('[data-dir]').value === '借') hasDebit = true; else hasCredit = true;
    });
    if (hasDebit && !hasCredit) return '贷';
    if (hasCredit && !hasDebit) return '借';
    return '借';
  }
  function appendLineToBlock(block) {
    var addBtn = block.querySelector('[data-addline]');
    var html = lineEditorHtml({ dir: guessNextDir(block), subject: '', remark: '', amount: '' });
    if (addBtn) addBtn.insertAdjacentHTML('beforebegin', html); else block.insertAdjacentHTML('beforeend', html);
    var all = block.querySelectorAll('.line-editor');
    return all[all.length - 1];
  }
  function nextLineOrNew(le) {
    var sib = le.nextElementSibling;
    while (sib && !sib.classList.contains('line-editor')) sib = sib.nextElementSibling;
    if (sib) return sib;
    var block = le.closest('.step-block');
    return appendLineToBlock(block || le.parentElement);
  }
  // 键盘流（每行 4 个格子都参与，借/贷 也能用键盘选）：
  //   Tab：借/贷 → 科目 → 备注 → 金额 → 下一行 借/贷（末行自动新增）；Shift+Tab 反向
  //   Enter：在 科目/备注/金额 上 = 换到下一行 借/贷（末行自动新增）；在 借/贷 上 = 确认方向并跳到本行科目
  //   借/贷 上用 ↑/↓（或空格）切换 借 ↔ 贷
  function bindLineKeys(scope) {
    if (!scope || scope._lineKeysBound) return;
    scope._lineKeysBound = true;
    scope.addEventListener('keydown', function (e) {
      var t = e.target;
      var le = t.closest ? t.closest('.line-editor') : null;
      if (!le || !t.matches) return;
      var inDir = t.matches('select[data-dir]');
      var inSubject = t.matches('[data-subject]');
      var inRemark = t.matches('[data-lremark]');
      var inAmount = t.matches('[data-amount]');
      if (!inDir && !inSubject && !inRemark && !inAmount) return;
      if (inDir) {
        if (e.key === 'Enter') { e.preventDefault(); focusSubjectOf(le); }
        return; // 其余按键（Tab / 方向键 / 空格）交给浏览器原生 select 行为
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        focusDirOf(nextLineOrNew(le));
        return;
      }
      if (e.key === 'Tab') {
        if (e.shiftKey) {
          if (inAmount) { e.preventDefault(); focusRemarkOf(le); }
          else if (inRemark) { e.preventDefault(); focusSubjectOf(le); }
          else { var prev = prevLineEl(le); if (prev) { e.preventDefault(); focusAmountOf(prev); } }
        } else {
          if (inSubject) { e.preventDefault(); focusRemarkOf(le); }
          else if (inRemark) { e.preventDefault(); focusAmountOf(le); }
          else { e.preventDefault(); focusDirOf(nextLineOrNew(le)); }
        }
      }
    });
  }

  /* ---- 步骤区通用接线（笔记编辑器 / 识别预览用；草稿本有撤销逻辑单独处理） ---- */
  function wireStepArea(scope) {
    scope.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.dataset) return;
      if (t.dataset.delstep !== undefined) {
        var sb = t.closest('.step-block');
        var container = sb.parentElement;
        if (container.querySelectorAll(':scope > .step-block').length <= 1) { toast('至少保留一个步骤', true); return; }
        sb.remove(); return;
      }
      if (t.dataset.addline !== undefined) {
        var block = t.closest('.step-block');
        var le = appendLineToBlock(block);
        focusDirOf(le); return;
      }
      if (t.dataset.delline !== undefined) {
        var blk = t.closest('.step-block');
        if (blk.querySelectorAll('.line-editor').length <= 1) { toast('每步至少保留一行', true); return; }
        t.closest('.line-editor').remove(); return;
      }
    });
    scope.addEventListener('change', function (e) { refreshDirColor(e.target); });
  }
  function insertStepsInto(container, steps, insertMode) {
    if (!steps || !steps.length) return;
    if (insertMode === 'replace') { container.innerHTML = steps.map(stepBlockHtml).join(''); return; }
    if (insertMode === 'append') {
      var blocks = container.querySelectorAll(':scope > .step-block');
      var last = blocks[blocks.length - 1];
      if (last) {
        var first = steps[0];
        var titleInput = last.querySelector('[data-stitle]');
        if (first.title && titleInput && !titleInput.value.trim()) titleInput.value = first.title;
        var addBtn = last.querySelector('[data-addline]');
        (first.lines || []).forEach(function (l) {
          var html = lineEditorHtml(l);
          if (addBtn) addBtn.insertAdjacentHTML('beforebegin', html); else last.insertAdjacentHTML('beforeend', html);
        });
        steps.slice(1).forEach(function (st) { container.insertAdjacentHTML('beforeend', stepBlockHtml(st)); });
        return;
      }
    }
    container.insertAdjacentHTML('beforeend', steps.map(stepBlockHtml).join(''));
  }
  function focusAfterInsert(container) {
    var blocks = container.querySelectorAll(':scope > .step-block');
    if (!blocks.length) return;
    var les = blocks[blocks.length - 1].querySelectorAll('.line-editor');
    if (les.length) focusSubjectOf(les[les.length - 1]);
  }

  /* ============================================================
   * 科目联想（attachAC）
   * ============================================================ */
  function bindSubjectAutocomplete(scope) {
    scope.querySelectorAll('[data-subject]').forEach(function (inp) { if (!inp._acbound) { inp._acbound = true; attachAC(inp); } });
    if (scope._acBound) return;
    scope._acBound = true;
    scope.addEventListener('focusin', function (e) {
      var inp = e.target.closest ? e.target.closest('[data-subject]') : null;
      if (inp && !inp._acbound) { inp._acbound = true; attachAC(inp); }
    });
  }
  function attachAC(inp) {
    var wrap = inp.closest('.ac-wrap'); if (!wrap) return;
    var list = document.createElement('div'); list.className = 'ac-list hidden'; wrap.appendChild(list);
    var activeIdx = -1;
    function items() { return list.querySelectorAll('.ac-item'); }
    // 输入的是自定义科目时，输入框用暖色边框/底色标出来
    function syncCustom() {
      var s = findSubjectExact(inp.value.trim());
      var c = isCustomSubject(s);
      inp.classList.toggle('is-custom-subject', c);
      if (c) inp.title = '自定义科目（' + (s.isContra ? (s.element + '·备抵') : s.element) + '）';
      else inp.removeAttribute('title');
    }
    function openCreator(prefill) {
      list.classList.add('hidden'); activeIdx = -1;
      showSubjectCard(prefill || '', {
        create: true, prefill: prefill || '', noRefresh: true,
        onSaved: function (nm) { inp.value = nm; syncCustom(); inp.focus(); list.classList.add('hidden'); activeIdx = -1; }
      });
    }
    function setActive(idx) {
      var all = items();
      if (!all.length) { activeIdx = -1; return; }
      if (idx < 0) idx = all.length - 1; else if (idx >= all.length) idx = 0;
      activeIdx = idx;
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('sel', i === idx);
      var node = all[activeIdx];
      if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
    }
    function pickActive() {
      var all = items();
      if (activeIdx < 0 || activeIdx >= all.length) return false;
      var it = all[activeIdx];
      if (it.dataset.add !== undefined) { openCreator(inp.value.trim()); return true; }
      inp.value = it.dataset.name;
      list.classList.add('hidden');
      activeIdx = -1;
      syncCustom();
      return true;
    }
    function upd() {
      syncCustom();
      var raw = inp.value.trim();
      var q = raw.toLowerCase();
      if (!q) { list.classList.add('hidden'); activeIdx = -1; return; }
      var qpy = window.toPinyinInitials(q);
      var hits = S.subjects.filter(function (s) {
        return s.name.toLowerCase().indexOf(q) >= 0 || (s.py || '').indexOf(q) >= 0 || (s.py || '').indexOf(qpy) >= 0;
      });
      hits.sort(function (a, b) {
        var ae = normSubject(a.name) === normSubject(raw) ? 0 : 1;
        var be = normSubject(b.name) === normSubject(raw) ? 0 : 1;
        return ae - be;
      });
      hits = hits.slice(0, 10);
      var exact = !!findSubjectExact(raw);
      var html = hits.map(function (s) {
        return '<div class="ac-item' + (isCustomSubject(s) ? ' is-custom' : '') + '" data-name="' + esc(s.name) + '"><span>' + esc(s.name) + subjectBadgeHtml(s.name) + '</span><span class="muted">' + esc(s.py || '') + '</span></div>';
      }).join('');
      // 输入的名称在科目库里不存在（或只是模糊命中）→ 末尾给一个「新增自定义科目」入口
      if (!exact) {
        html += '<div class="ac-item ac-add" data-add="1"><span>＋ 新增自定义科目「' + esc(raw) + '」</span><span class="muted">设置类型后即可使用</span></div>';
      }
      if (!html) { list.classList.add('hidden'); activeIdx = -1; return; }
      list.innerHTML = html;
      activeIdx = -1;
      list.classList.remove('hidden');
    }
    inp.addEventListener('input', upd);
    inp.addEventListener('focus', upd);
    inp.addEventListener('blur', syncCustom);
    list.addEventListener('mousedown', function (e) {
      // mousedown 而不是 click：避免焦点先丢导致后续 Tab 流断开
      var it = e.target.closest('.ac-item'); if (!it) return;
      e.preventDefault();
      if (it.dataset.add !== undefined) { openCreator(inp.value.trim()); return; }
      inp.value = it.dataset.name; list.classList.add('hidden'); activeIdx = -1;
      syncCustom();
      inp.focus();
    });
    inp.addEventListener('keydown', function (e) {
      if (list.classList.contains('hidden')) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setActive(activeIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setActive(activeIdx - 1); }
      else if (e.key === 'Escape') { e.preventDefault(); list.classList.add('hidden'); activeIdx = -1; }
      else if (e.key === 'Enter') {
        // 有高亮候选项时：回车 = 只选中它，不再继续跳下一行
        if (activeIdx >= 0) { e.preventDefault(); e.stopPropagation(); pickActive(); }
      }
      else if (e.key === 'Tab') { if (activeIdx >= 0) { pickActive(); } }
    }, true);
  }

  /* ============================================================
   * T 字账户（草稿右侧实时视图）
   * ============================================================ */
  var TP = { subject: '' };
  function fmtAmt(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (isNaN(n)) return '—';
    var s = (Math.round(n * 100) / 100).toFixed(2);
    if (s.slice(-2) === '00') s = s.slice(0, -3);
    else if (s.slice(-1) === '0') s = s.slice(0, -1);
    return s;
  }
  function parentSubject(name) {
    var s = String(name == null ? '' : name).trim();
    var i = s.indexOf('——');
    if (i > 0) s = s.substring(0, i);
    else { var j = s.indexOf('—'); if (j > 0) s = s.substring(0, j); }
    return s.trim();
  }
  function buildTAccounts(steps, throughCount) {
    var list = steps || [];
    var n = throughCount == null ? list.length : Math.max(0, Math.min(throughCount, list.length));
    var map = {}, order = [];
    for (var i = 0; i < n; i++) {
      var st = list[i] || {};
      (st.lines || []).forEach(function (l) {
        var subj = parentSubject(l.subject);
        if (!subj) return;
        var amt = typeof l.amount === 'number' ? l.amount : parseFloat(l.amount);
        if (isNaN(amt)) return;
        if (!map[subj]) { map[subj] = { subject: subj, debits: [], credits: [], debitSum: 0, creditSum: 0 }; order.push(subj); }
        var acc = map[subj], item = { step: i + 1, amount: amt };
        if (l.dir === '借') { acc.debits.push(item); acc.debitSum += amt; }
        else { acc.credits.push(item); acc.creditSum += amt; }
      });
    }
    return order.map(function (k) {
      var a = map[k];
      a.diff = Math.round((a.debitSum - a.creditSum) * 100) / 100;
      a.side = a.diff > 0 ? '借' : (a.diff < 0 ? '贷' : '平');
      a.balance = Math.abs(a.diff);
      return a;
    });
  }
  function tAcctHtml(a) {
    function rows(arr) {
      if (!arr.length) return '<div class="t-row t-row-empty">—</div>';
      return arr.map(function (x) { return '<div class="t-row"><span class="t-step">' + x.step + '</span><span class="t-amt">' + fmtAmt(x.amount) + '</span></div>'; }).join('');
    }
    var balCls = a.side === '借' ? 'bal-debit' : (a.side === '贷' ? 'bal-credit' : 'bal-even');
    var balTxt = a.side === '平' ? '余额 0（平）' : '余额 ' + fmtAmt(a.balance) + '（' + a.side + '方）';
    return '<div class="tacct"><div class="t-name">' + esc(a.subject) + '</div><div class="t-hline"></div>' +
      '<div class="t-cols"><div class="t-side"><div class="t-th">借</div>' + rows(a.debits) + '</div><div class="t-vline"></div>' +
      '<div class="t-side"><div class="t-th">贷</div>' + rows(a.credits) + '</div></div>' +
      '<div class="t-foot">合计　借 ' + fmtAmt(a.debitSum) + '　/　贷 ' + fmtAmt(a.creditSum) + '</div>' +
      '<div class="t-bal ' + balCls + '">' + balTxt + '</div></div>';
  }
  function renderTBody(steps, throughCount, filter) {
    var accounts = buildTAccounts(steps, throughCount);
    if (filter) accounts = accounts.filter(function (a) { return a.subject === filter; });
    if (!accounts.length) return '<div class="t-empty">' + (filter ? '该科目在当前步骤内还没有金额' : '填写科目和金额后，这里自动生成 T 字账户') + '</div>';
    return accounts.map(tAcctHtml).join('');
  }
  function tPanelHtml(o) {
    o = o || {};
    var steps = o.steps || [];
    var through = o.throughCount == null ? steps.length : o.throughCount;
    var names = buildTAccounts(steps, through).map(function (a) { return a.subject; });
    if (TP.subject && names.indexOf(TP.subject) < 0) TP.subject = '';
    var filterOpts = '<option value="">全部科目</option>' + names.map(function (s) {
      return '<option value="' + esc(s) + '"' + (s === TP.subject ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');
    var throughSel = '';
    if (o.showThrough) {
      var max = o.throughMax == null ? steps.length : o.throughMax;
      var cur = String(o.throughValue == null ? 'all' : o.throughValue);
      throughSel = '<select id="tThrough"><option value="all"' + (cur === 'all' ? ' selected' : '') + '>全部步骤</option>';
      for (var i = 1; i <= max; i++) throughSel += '<option value="' + i + '"' + (cur === String(i) ? ' selected' : '') + '>截至第 ' + i + ' 步</option>';
      throughSel += '</select>';
    }
    return '<div class="t-panel"><div class="t-panel-head"><span class="t-panel-title">T 字账户</span>' + throughSel +
      '<select id="tFilter" title="只看某个科目">' + filterOpts + '</select></div>' +
      (o.note ? '<div class="t-note">' + esc(o.note) + '</div>' : '') +
      '<div id="tBody">' + renderTBody(steps, through, TP.subject) + '</div></div>';
  }
  function refreshTBody(steps, throughCount) {
    var body = document.getElementById('tBody');
    if (!body) return;
    var arr = steps || [];
    var th = document.getElementById('tThrough');
    if (th) {
      var max = arr.length, cur = th.value;
      var h = '<option value="all">全部步骤</option>';
      for (var i = 1; i <= max; i++) h += '<option value="' + i + '">截至第 ' + i + ' 步</option>';
      th.innerHTML = h;
      var keepTh = (cur !== 'all' && parseInt(cur, 10) >= 1 && parseInt(cur, 10) <= max) ? cur : 'all';
      th.value = keepTh;
      throughCount = keepTh === 'all' ? max : parseInt(keepTh, 10);
    }
    var names = buildTAccounts(arr, throughCount).map(function (a) { return a.subject; });
    var sel = document.getElementById('tFilter');
    if (sel) {
      var keep = sel.value;
      if (names.indexOf(keep) < 0) keep = '';
      TP.subject = keep;
      sel.innerHTML = '<option value="">全部科目</option>' + names.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
      sel.value = keep;
    } else if (names.indexOf(TP.subject) < 0) TP.subject = '';
    body.innerHTML = renderTBody(arr, throughCount, TP.subject);
  }
  function bindTPanel(getSteps, getThrough) {
    var panel = document.querySelector('.t-panel');
    if (!panel || panel._tBound) return;
    panel._tBound = true;
    var head = panel.querySelector('.t-panel-head');
    if (!head) return;
    head.addEventListener('change', function (e) {
      if (e.target.id === 'tFilter') { TP.subject = e.target.value; refreshTBody(getSteps(), getThrough()); }
      else if (e.target.id === 'tThrough') { refreshTBody(getSteps(), getThrough()); }
    });
  }

  /* ============================================================
   * 笔记库
   * ============================================================ */
  function noteById(id) { return S.notes.filter(function (x) { return x.id === id; })[0]; }
  function filteredNotes() {
    var f = S.filter, q = (f.q || '').trim().toLowerCase();
    return S.notes.filter(function (n) {
      if (f.chapterId !== 'all') {
        if (f.kpId && f.kpId !== 'all') { if (n.kpId !== f.kpId) return false; }
        else if (n.chapterId !== f.chapterId) return false;
      }
      if (f.tag !== 'all' && (n.tags || []).indexOf(f.tag) < 0) return false;
      if (f.mastered !== 'all' && (!!n.mastered) !== (f.mastered === 'yes')) return false;
      if (q) {
        var hay = ((n.title || '') + ' ' + (n.scenario || '') + ' ' + (n.remark || '') + ' ' + (n.steps || []).map(function (st) {
          return (st.title || '') + ' ' + (st.lines || []).map(function (l) { return (l.subject || '') + ' ' + (l.remark || ''); }).join(' ');
        }).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0 && window.toPinyinInitials(hay).indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function countNotesIn(chapterId) {
    return S.notes.filter(function (n) { return chapterId === 'all' || n.chapterId === chapterId; }).length;
  }
  function countNotesInKp(kpId) {
    return S.notes.filter(function (n) { return n.kpId === kpId; }).length;
  }
  function renderNotesView() {
    var sb = document.getElementById('sidebar');
    var tree = '<div class="sidebar-head" title="拖动条目左侧的 ⠿ 可调整章节 / 子分类顺序">我的章节<span class="mini" id="addChapter">+ 新建章节</span></div><div class="sidebar-body"><div class="tree"><ul>';
    tree += '<li><div class="node all' + (S.filter.chapterId === 'all' ? ' active' : '') + '" data-ch="all"><span class="caret"></span>全部笔记<span class="cnt">' + S.notes.length + '</span><span class="node-add" data-newnote="1" title="新建一条不归章节的笔记">+</span></div></li>';
    S.chapters.forEach(function (ch) {
      var kids = ch.children || [];
      var isOpen = !!S.expanded[ch.id];
      var chActive = S.filter.chapterId === ch.id && (!S.filter.kpId || S.filter.kpId === 'all');
      tree += '<li><div class="node' + (chActive ? ' active' : '') + '" data-ch="' + ch.id + '" data-di="' + ch.id + '" draggable="true">' +
        '<span class="drag-handle" title="拖动调整顺序">⠿</span>' +
        '<span class="caret' + (kids.length ? ' has-kids' : '') + '"' + (kids.length ? ' data-toggle="' + ch.id + '" title="展开 / 收起子分类"' : '') + '>' + (kids.length ? (isOpen ? '▾' : '▸') : '') + '</span>' +
        esc(ch.name) + '<span class="cnt">' + countNotesIn(ch.id) + '</span>' +
        '<span class="node-add" data-newnote="1" title="在「' + esc(ch.name) + '」下新建笔记">+</span>' +
        '<span class="node-del" data-delchapter="1" title="删除章节">×</span></div>';
      if (kids.length && isOpen) {
        tree += '<ul>';
        kids.forEach(function (kp) {
          tree += '<li><div class="node' + (S.filter.kpId === kp.id ? ' active' : '') + '" data-ch="' + ch.id + '" data-kp="' + kp.id + '" data-di="' + kp.id + '" draggable="true">' +
            '<span class="drag-handle" title="拖动调整顺序">⠿</span>' +
            '<span class="caret"></span>' + esc(kp.name) + '<span class="cnt">' + countNotesInKp(kp.id) + '</span>' +
            '<span class="node-add" data-newnote="1" title="在「' + esc(kp.name) + '」下新建笔记">+</span>' +
            '<span class="node-del" data-delchapter="1" title="删除子分类">×</span></div></li>';
        });
        tree += '</ul>';
      }
      tree += '</li>';
    });
    tree += '</ul>' + (S.chapters.length ? '' : '<div class="muted" style="font-size:12px;padding:10px 8px;line-height:1.8">还没有章节。点上方「+ 新建章节」建一个（如"易错题""我的总结"），再把鼠标移到章节上点 ＋ 新建笔记；章节建好后可在「+ 新建章节」里选“作为某章节的子分类”，给它加一层子分类。</div>') + '</div></div>';
    sb.innerHTML = tree;
    bindTreeDrag(sb.querySelector('.tree'));
    sb.querySelector('.tree').addEventListener('click', function (e) {
      var delBtn = e.target.closest('[data-delchapter]');
      if (delBtn) {
        e.stopPropagation();
        var dnode = delBtn.closest('.node');
        askDeleteChapter(dnode ? (dnode.dataset.ch || '') : '', dnode ? (dnode.dataset.kp || '') : '');
        return;
      }
      var addBtn = e.target.closest('[data-newnote]');
      if (addBtn) {
        e.stopPropagation();
        var nd = addBtn.closest('.node');
        S.newTarget = { chapterId: nd.dataset.ch === 'all' ? '' : nd.dataset.ch, kpId: nd.dataset.kp || '' };
        S.editingId = null; openNoteEditor(); return;
      }
      var toggle = e.target.closest('[data-toggle]');
      if (toggle) {
        var tid = toggle.dataset.toggle;
        S.expanded[tid] = !S.expanded[tid];
        renderNotesView(); return;
      }
      var node = e.target.closest('.node'); if (!node) return;
      var chId = node.dataset.ch || 'all';
      S.filter.chapterId = chId;
      S.filter.kpId = node.dataset.kp || 'all';
      if (chId !== 'all') S.expanded[chId] = true; // 选中章节自动展开，露出子分类
      S.selectedNoteId = null;
      renderNotesView();
    });
    document.getElementById('addChapter').addEventListener('click', showAddChapter);

    var c = document.getElementById('content');
    if (S.selectedNoteId) { c.innerHTML = renderNoteDetail(S.selectedNoteId); bindDetailEvents(); return; }

    var tags = allTags();
    var html = '<div class="filterbar">' +
      '<input placeholder="搜索场景 / 备注 / 科目（支持拼音首字母）" value="' + esc(S.filter.q) + '" id="searchBox">' +
      '<select id="fMastered"><option value="all">掌握状态：全部</option><option value="no"' + (S.filter.mastered === 'no' ? ' selected' : '') + '>未掌握</option><option value="yes"' + (S.filter.mastered === 'yes' ? ' selected' : '') + '>已掌握</option></select>' +
      '<button class="btn primary sm" id="btnNewNote">+ 新建笔记</button></div>';
    if (tags.length) {
      html += '<div class="tagchips" style="margin-bottom:12px"><span class="chip' + (S.filter.tag === 'all' ? ' active' : '') + '" data-tag="all">全部</span>';
      tags.forEach(function (t) { html += '<span class="chip' + (S.filter.tag === t ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</span>'; });
      html += '</div>';
    }
    var list = filteredNotes();
    html += '<div class="grid">';
    list.forEach(function (n) { html += renderNoteCard(n); });
    html += '</div>';
    if (!list.length) {
      if (!S.notes.length && !S.chapters.length) {
        html += '<div class="empty">笔记库还是空的。<br><br>先点左上「+ 新建章节」建一个章节（例如“易错题”“我的总结”），<br>再把鼠标移到章节上点右侧的 ＋ 新建笔记；也可以先在「草稿本」里随手写，写顺了点「存为笔记」带过来。</div>';
      } else {
        html += '<div class="empty">没有符合条件的笔记</div>';
      }
    }
    c.innerHTML = html;
    var sb2 = document.getElementById('searchBox');
    if (sb2) {
      sb2.addEventListener('input', function () { S.filter.q = sb2.value; });
      sb2.addEventListener('keydown', function (e) { if (e.key === 'Enter') renderNotesView(); });
    }
    document.getElementById('fMastered').addEventListener('change', function (e) { S.filter.mastered = e.target.value; renderNotesView(); });
    document.getElementById('btnNewNote').addEventListener('click', function () {
      S.newTarget = {
        chapterId: S.filter.chapterId === 'all' ? '' : S.filter.chapterId,
        kpId: (S.filter.kpId && S.filter.kpId !== 'all') ? S.filter.kpId : ''
      };
      S.editingId = null; openNoteEditor();
    });
    c.querySelectorAll('.chip[data-tag]').forEach(function (el) {
      el.addEventListener('click', function () { S.filter.tag = el.dataset.tag; renderNotesView(); });
    });
    c.querySelectorAll('.note-card').forEach(function (el) {
      el.addEventListener('click', function () { S.selectedNoteId = el.dataset.id; renderNotesView(); });
    });
  }
  // 笔记显示标题：独立「标题」字段；旧笔记没有标题时，用场景描述首行截断兜底（不落盘，仅展示）
  function noteTitleInfo(n) {
    var t = (n && n.title ? String(n.title) : '').trim();
    if (t) return { text: t, derived: false };
    var sc = String((n && n.scenario) || '').trim();
    if (sc) {
      var first = sc.split(/\r?\n/)[0].trim();
      var short = first.length > 26 ? first.slice(0, 26) + '…' : first;
      return { text: short, derived: true };
    }
    return { text: (n && n.steps && n.steps.length) ? '（未命名笔记）' : '（空笔记，待补充）', derived: false };
  }
  // 笔记卡片：标题作为首要展示，场景描述作摘要，所属分类次要展示（小标签）
  function renderNoteCard(n) {
    var cat = chapterPath(n, ' · ');
    var title = (n.title || '').trim();
    var ti = noteTitleInfo(n);
    var tags = (n.tags || []).slice(0, 4).map(function (t) { return '<span class="badge b-tag">' + esc(t) + '</span>'; }).join(' ');
    return '<div class="note-card" data-id="' + n.id + '">' +
      '<div class="nc-head"><span class="nc-title' + (title ? '' : ' is-empty') + '" title="' + esc(ti.text) + '">' + esc(ti.text) + '</span>' +
      '<span class="badge ' + (n.mastered ? 'b-mastered' : 'b-unmastered') + '">' + (n.mastered ? '已掌握' : '未掌握') + '</span></div>' +
      ((n.scenario && !ti.derived) ? '<div class="nc-scene" title="' + esc(n.scenario) + '">' + esc(n.scenario) + '</div>' : '') +
      '<div class="nc-sub"><span class="nc-cat' + (n.chapterId ? '' : ' is-none') + '" title="所属分类">' + esc(cat) + '</span></div>' +
      '<div class="nc-foot"><span>' + tags + '</span><span class="muted">' + (n.steps ? n.steps.length : 0) + '步</span></div></div>';
  }
  function renderNoteDetail(id) {
    var n = noteById(id);
    if (!n) return '<div class="empty">笔记不存在</div>';
    var chName = chapterPath(n, ' → ');
    var title = (n.title || '').trim();
    var ti = noteTitleInfo(n);
    var tags = (n.tags || []).map(function (t) { return '<span class="badge b-tag">' + esc(t) + '</span>'; }).join(' ');
    var h = '<div class="detail"><button class="btn sm" id="backToList">← 返回列表</button><div style="height:8px"></div>';
    h += '<h2' + (title ? '' : ' class="is-empty"') + '>' + esc(ti.text) + '</h2>';
    h += '<div class="meta"><span class="cat-badge" title="所属分类">' + esc(chName) + '</span><span>' + tags + '</span>' +
      '<span class="badge ' + (n.mastered ? 'b-mastered' : 'b-unmastered') + '" id="toggleMaster" style="cursor:pointer" title="点击切换掌握状态">' + (n.mastered ? '已掌握' : '未掌握') + '（点击切换）</span></div>';
    h += '<div class="section"><h4>场景描述</h4><div class="scene">' + (n.scenario ? esc(n.scenario) : '<span class="muted">（暂未填写）</span>') + '</div></div>';
    if (n.memoryHint) h += '<div class="section"><div class="hint">💡 ' + esc(n.memoryHint) + '</div></div>';
    h += '<div class="section"><h4>分录</h4>';
    if (!(n.steps || []).length) h += '<div class="muted" style="padding:10px 0">暂无分录，点下方「编辑」补充。</div>';
    (n.steps || []).forEach(function (st, i) {
      h += '<div class="step-block"><div class="step-title">步骤 ' + (i + 1) + (st.title ? '：' + esc(st.title) : '') + '</div>';
      h += '<table class="entry-tbl"><thead><tr><th style="width:70px">借/贷</th><th>科目 / 备注</th><th style="width:120px">金额（万元）</th></tr></thead><tbody>';
      (st.lines || []).forEach(function (l) {
        h += '<tr><td class="' + (l.dir === '借' ? 'dir-debit' : 'dir-credit') + '">' + esc(l.dir) + '</td><td>' +
          subjectClickableHtml(l.subject) + (l.remark ? '<span class="line-remark">' + esc(l.remark) + '</span>' : '') +
          '</td><td class="amt">' + (l.amount == null ? '' : esc(l.amount)) + '</td></tr>';
      });
      h += '</tbody></table></div>';
    });
    h += '</div>';
    if (n.remark) h += '<div class="section"><h4>备注 / 易错点</h4><div class="remark">' + esc(n.remark) + '</div></div>';
    if (n.image) h += '<div class="section"><h4>附图</h4><img src="' + n.image + '" alt="笔记图片"></div>';
    h += '<div class="actions"><button class="btn primary" id="btnEdit">编辑</button>' +
      '<button class="btn danger" id="btnDel">删除</button></div>';
    h += '</div>';
    return h;
  }
  function bindDetailEvents() {
    var back = document.getElementById('backToList');
    if (back) back.addEventListener('click', function () { S.selectedNoteId = null; renderNotesView(); });
    document.getElementById('toggleMaster').addEventListener('click', function () {
      var n = noteById(S.selectedNoteId); if (!n) return;
      n.mastered = !n.mastered; saveNote(n); renderNotesView();
    });
    document.getElementById('btnEdit').addEventListener('click', function () { S.editingId = S.selectedNoteId; S.newTarget = null; openNoteEditor(); });
    document.getElementById('btnDel').addEventListener('click', function () {
      confirmBox('确认删除这条笔记？此操作不可撤销。', function () {
        S.notes = S.notes.filter(function (x) { return x.id !== S.selectedNoteId; });
        S.selectedNoteId = null; markDirty(); toast('已删除'); renderNotesView();
      });
    });
    document.querySelectorAll('[data-goto]').forEach(function (a) {
      a.addEventListener('click', function () { S.selectedNoteId = a.dataset.goto; renderNotesView(); });
    });
  }
  function saveNote(n) {
    var idx = S.notes.findIndex(function (x) { return x.id === n.id; });
    if (idx >= 0) S.notes[idx] = n; else S.notes.push(n);
    markDirty();
  }
  function addSubjectAuto(name) {
    var s = { name: name, report: '', element: '资产', isContra: false, contraOf: null, balance: '借', note: '', usage: '', trap: '', py: window.toPinyinInitials(name), userAdded: true, custom: true };
    S.subjects.push(s);
    markDirty();
    return s;
  }

  /* ---- 新建章节 / 子分类 ---- */
  function showAddChapter() {
    var curCh = S.filter.chapterId !== 'all' && chapterName(S.filter.chapterId) ? S.filter.chapterId : '';
    var parentOpts = '<option value="root"' + (curCh ? '' : ' selected') + '>顶级章节（与已有章节同级）</option>';
    S.chapters.forEach(function (ch) {
      parentOpts += '<option value="' + ch.id + '"' + (curCh === ch.id ? ' selected' : '') + '>作为「' + esc(ch.name) + '」的子分类</option>';
    });
    var html = '<div class="modal-mask"><div class="modal" style="max-width:470px"><div class="modal-head"><h3>新建章节 / 子分类</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      '<div class="form-row"><label>归属</label><select id="ncParent">' + parentOpts + '</select>' +
      '<div class="hintline">' + (S.chapters.length ? '选「顶级章节」= 新建一个章节；选「作为某章节的子分类」= 在那个章节下面缩进一层建子分类，笔记可以挂到子分类下。' : '还没有章节，先建一个顶级章节；以后可以在同一个入口里往章节下面加子分类。') + '</div></div>' +
      '<div class="form-row"><label>名称</label><input type="text" id="ncName" placeholder="例如：易错题、外购固定资产、我的总结…"></div>' +
      '</div><div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="ncOk">创建</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    var input = root.querySelector('#ncName');
    setTimeout(function () { input.focus(); }, 30);
    function ok() {
      var name = input.value.trim(); if (!name) { toast('请输入名称', true); return; }
      var parentId = root.querySelector('#ncParent').value;
      var node = { id: uid('ch'), name: name, parentId: parentId, user: true, lib: 'my', order: S.userChapters.length };
      S.userChapters.push(node);
      rebuildChapters();
      closeModalAt(layer);
      S.selectedNoteId = null;
      if (parentId === 'root') {
        S.expanded[node.id] = true;
        S.filter.chapterId = node.id; S.filter.kpId = 'all';
        toast('已创建章节');
      } else {
        S.expanded[parentId] = true;
        S.filter.chapterId = parentId; S.filter.kpId = node.id;
        toast('已创建子分类');
      }
      markDirty(); renderNotesView();
    }
    root.querySelector('#ncOk').addEventListener('click', ok);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') ok(); });
  }

  /* ---- 删除章节 / 子分类（笔记不删，保留在上一级） ---- */
  function askDeleteChapter(chId, kpId) {
    if (!chId) return;
    if (kpId) {
      var sub = S.userChapters.filter(function (c) { return c.id === kpId; })[0];
      if (!sub) return;
      var pName = chapterName(chId) || '上一级';
      var subCnt = S.notes.filter(function (n) { return n.kpId === kpId; }).length;
      var msgSub = '删除子分类「' + sub.name + '」？\n\n' +
        (subCnt ? '它下面的 ' + subCnt + ' 条笔记会保留，归回所属章节「' + pName + '」下（不再属于子分类）。' : '该子分类下没有笔记。');
      confirmBox(msgSub, function () {
        S.notes.forEach(function (n) { if (n.kpId === kpId) n.kpId = ''; });
        S.userChapters = S.userChapters.filter(function (c) { return c.id !== kpId; });
        rebuildChapters();
        if (S.filter.kpId === kpId) S.filter.kpId = 'all';
        delete S.expanded[kpId];
        markDirty(); toast('已删除子分类「' + sub.name + '」'); renderNotesView();
      });
      return;
    }
    var ch = S.chapters.filter(function (c) { return c.id === chId; })[0];
    if (!ch) return;
    var kidIds = (ch.children || []).map(function (k) { return k.id; });
    var chCnt = S.notes.filter(function (n) { return n.chapterId === chId; }).length;
    var msgCh = '删除章节「' + ch.name + '」？\n\n' +
      (kidIds.length ? '它下面的 ' + kidIds.length + ' 个子分类会一并删除。' : '') +
      (chCnt ? chCnt + ' 条笔记会保留并移到「未归类」，仍可在“全部笔记”里看到。' : '该章节下没有笔记。');
    confirmBox(msgCh, function () {
      S.notes.forEach(function (n) { if (n.chapterId === chId) { n.chapterId = ''; n.kpId = ''; } });
      S.userChapters = S.userChapters.filter(function (c) { return c.id !== chId && kidIds.indexOf(c.id) < 0; });
      rebuildChapters();
      if (S.filter.chapterId === chId) { S.filter.chapterId = 'all'; S.filter.kpId = 'all'; }
      delete S.expanded[chId];
      markDirty(); toast('已删除章节「' + ch.name + '」'); renderNotesView();
    });
  }

  /* ============================================================
   * 笔记编辑器（弹层）
   * ============================================================ */
  function openNoteEditor() {
    var target = S.newTarget || { chapterId: '', kpId: '' };
    var editing = S.editingId ? noteById(S.editingId) : null;
    var n = editing || { title: '', scenario: '', steps: [], chapterId: target.chapterId || '', kpId: target.kpId || '', tags: [], memoryHint: '', remark: '', relatedIds: [], image: null, mastered: false };
    var chapterOpts = '<option value="">（不归类，仅“全部笔记”可见）</option>';
    S.chapters.forEach(function (ch) {
      chapterOpts += '<optgroup label="' + esc(ch.name) + '">' +
        '<option value="' + ch.id + '"' + (n.chapterId === ch.id && !n.kpId ? ' selected' : '') + '>' + esc(ch.name) + '（章）</option>';
      (ch.children || []).forEach(function (kp) {
        chapterOpts += '<option value="' + kp.id + '" data-ch="' + ch.id + '"' + (n.kpId === kp.id ? ' selected' : '') + '>　└ ' + esc(kp.name) + '</option>';
      });
      chapterOpts += '</optgroup>';
    });
    var chLabel = n.chapterId ? (chapterName(n.chapterId) + (n.kpId ? ' → ' + chapterName(n.kpId) : '')) : '未归类';
    var steps = (n.steps && n.steps.length) ? n.steps : [{}];
    var stepsHtml = steps.map(stepBlockHtml).join('');
    var html = '<div class="modal-mask"><div class="modal wide"><div class="modal-head"><h3>' + (S.editingId ? '编辑笔记' : '新建笔记') + '</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      '<div class="form-row"><label>标题（笔记列表卡片上主要展示的就是它）</label><input type="text" id="eTitle" placeholder="例如：外购原材料入账（含运费与装卸费）" value="' + esc(n.title || '') + '"></div>' +
      '<div class="form-row"><label>归属章节（已按当前导航自动带入）</label><div class="chapter-view"><span id="chLabel">' + esc(chLabel) + '</span><a class="mini" id="chgChapter">更改</a></div><select id="eChapter" style="display:none">' + chapterOpts + '</select></div>' +
      '<div class="form-row"><label>标签（逗号分隔，如：易错,常考,多步骤）</label><input type="text" id="eTags" value="' + esc((n.tags || []).join(',')) + '"></div>' +
      '<div class="form-row"><label>场景描述（不含答案，可先留空）</label><textarea id="eScenario" placeholder="这道分录对应的题目 / 业务情境">' + esc(n.scenario || '') + '</textarea></div>' +
      '<div class="form-row"><label>记忆提示语</label><input type="text" id="eHint" value="' + esc(n.memoryHint || '') + '"></div>' +
      '<div class="form-row"><label>分录（每行 = 借/贷 + 科目 + 备注 + 金额）</label>' +
      '<div id="stepsArea">' + stepsHtml + '</div>' +
      '<div class="steps-toolbar"><button type="button" class="btn" id="addStep">+ 增加步骤</button><button type="button" class="btn" id="eRecognize" title="选择一张分录截图，自动识别成下面的分录行">📷 识别截图录入</button><span class="muted" style="font-size:12px">也可直接 Ctrl+V 粘贴截图 / 分录文字，识别后先给你核对再插入</span></div>' +
      '<div class="muted" style="font-size:12px;margin-top:6px">快捷键：Tab 借/贷 → 科目 → 备注 → 金额 → 下一行 · Enter 换行 · ↑↓ 切换借/贷</div>' +
      '<div class="muted" style="font-size:12px;margin-top:4px">科目库里没有的科目：在科目框输入名称，点联想末尾「＋ 新增自定义科目」设置类型（资产 / 资产备抵等）；保存后点分录里的科目名可随时改类型、改名。</div></div>' +
      '<div class="form-row"><label>备注 / 易错点（整条笔记的说明，可编号列点）</label><textarea id="eRemark">' + esc(n.remark || '') + '</textarea></div>' +
      '<div class="form-row"><label>附图（点右侧选择文件；粘贴截图会直接识别成分录）</label><input type="file" id="eImage" accept="image/*" style="font-size:12px"> <span id="imgStat" class="muted"></span>' +
      '<span id="imgRecWrap" class="hidden"> · <a id="imgRecognize" style="color:var(--primary);cursor:pointer;text-decoration:underline">识别这张图录入分录</a></span>' +
      '<div id="imgPreview">' + (n.image ? '<img src="' + n.image + '" style="max-height:120px">' : '') + '</div></div>' +
      '<div class="form-row"><label><input type="checkbox" id="eMastered"' + (n.mastered ? ' checked' : '') + '> 标记为已掌握</label></div>' +
      '</div><div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="saveNote">保存</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    var modal = root.querySelector('.modal');
    var imgData = n.image || null;

    function setImage(data, text) {
      imgData = data;
      modal.querySelector('#imgStat').textContent = text || '已选图片';
      modal.querySelector('#imgRecWrap').classList.remove('hidden');
      var prev = modal.querySelector('#imgPreview');
      if (prev) prev.innerHTML = data ? '<img src="' + data + '" style="max-height:120px">' : '';
    }
    var imgInput = modal.querySelector('#eImage');
    if (imgInput) imgInput.addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var r = new FileReader(); r.onload = function () { setImage(r.result, '已选图片'); }; r.readAsDataURL(f);
    });
    // 在编辑器里粘贴截图 → 直接走识别录入分录；粘贴「借：… 贷：…」文字 → 本地解析成行
    modal.addEventListener('paste', function (e) {
      var cd = e.clipboardData; if (!cd) return;
      var items = cd.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image') === 0) {
          var f = items[i].getAsFile(); if (!f) continue;
          e.preventDefault();
          readFileAsDataUrl(f, recognizeIntoEditor);
          return;
        }
      }
      var t = e.target;
      var editable = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (editable) return; // 输入框内粘贴文字：保持默认行为
      var text = cd.getData ? cd.getData('text/plain') : '';
      if (text && text.trim()) {
        var parsed = parseEntryText(text);
        if (parsed && parsed.length) {
          e.preventDefault();
          openRecognizePreview({
            steps: parsed, source: 'text', mode: 'note',
            onInsert: function (steps2, insertMode) {
              var area = document.getElementById('stepsArea');
              if (!area) return;
              insertStepsInto(area, steps2, insertMode);
              focusAfterInsert(area);
            }
          });
        }
      }
    });

    wireStepArea(modal);
    bindSubjectAutocomplete(modal);
    bindLineKeys(modal);

    function recognizeIntoEditor(dataUrl) {
      openRecognizePreview({
        imageDataUrl: dataUrl, mode: 'note',
        onInsert: function (steps2, insertMode) {
          var area = document.getElementById('stepsArea');
          if (!area) return;
          insertStepsInto(area, steps2, insertMode);
          focusAfterInsert(area);
        }
      });
    }
    modal.querySelector('#eRecognize').addEventListener('click', function () {
      pickImage(function (dataUrl) { recognizeIntoEditor(dataUrl); });
    });
    modal.querySelector('#imgRecognize').addEventListener('click', function () {
      if (imgData) recognizeIntoEditor(imgData);
    });
    modal.querySelector('#addStep').addEventListener('click', function () {
      var area = modal.querySelector('#stepsArea');
      area.insertAdjacentHTML('beforeend', stepBlockHtml({ title: '', lines: newDraftLines() }));
      var blocks = area.querySelectorAll(':scope > .step-block');
      focusDirOf(blocks[blocks.length - 1].querySelector('.line-editor'));
    });

    var chg = modal.querySelector('#chgChapter');
    if (chg) chg.addEventListener('click', function () {
      var s = modal.querySelector('#eChapter');
      s.style.display = ''; s.focus();
      chg.style.display = 'none';
      s.addEventListener('change', function () {
        var o = s.selectedOptions[0];
        var txt = '未归类';
        if (o && o.value) txt = o.dataset.ch ? (chapterName(o.dataset.ch) + ' → ' + o.textContent.replace(/^　└\s*/, '').trim()) : o.textContent.trim();
        modal.querySelector('#chLabel').textContent = txt;
      });
    });

    modal.querySelector('#saveNote').addEventListener('click', function () {
      var chapterSel = modal.querySelector('#eChapter');
      var selOpt = chapterSel.selectedOptions[0];
      var chId = chapterSel.value, kpId = '';
      if (selOpt && selOpt.dataset.ch) { kpId = chapterSel.value; chId = selOpt.dataset.ch; }
      var steps2 = [];
      var ok = true, errMsg = '';
      modal.querySelectorAll('#stepsArea > .step-block').forEach(function (sb) {
        var titleEl = sb.querySelector('[data-stitle]');
        var title = titleEl ? titleEl.value.trim() : '';
        var lines = [];
        sb.querySelectorAll('.line-editor').forEach(function (le) {
          var dir = le.querySelector('[data-dir]').value;
          var subj = le.querySelector('[data-subject]').value.trim();
          var remarkEl = le.querySelector('[data-lremark]');
          var remark = remarkEl ? remarkEl.value.trim() : '';
          var amtRaw = le.querySelector('[data-amount]').value.trim();
          if (!subj) {
            if (amtRaw !== '' || remark !== '') { ok = false; errMsg = '有分录行填了金额或备注但没填科目，请补上科目或删掉该行'; }
            return;
          }
          var amtNum = amtRaw === '' ? null : parseFloat(amtRaw);
          if (amtRaw !== '' && isNaN(amtNum)) { ok = false; errMsg = '金额格式错误：' + amtRaw; return; }
          lines.push({ dir: dir, subject: subj, remark: remark, amount: amtNum });
          if (!findSubjectExact(subj)) addSubjectAuto(subj);
        });
        if (lines.length) steps2.push({ title: title, lines: lines });
      });
      if (!ok) { toast(errMsg || '请检查分录填写', true); return; }
      var scenario = modal.querySelector('#eScenario').value.trim();
      var tags = modal.querySelector('#eTags').value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
      var note = {
        id: S.editingId || uid('u'),
        source: S.editingId ? (n.source || 'user') : 'user',
        lib: 'my',
        title: modal.querySelector('#eTitle').value.trim(),
        chapterId: chId,
        kpId: kpId || '',
        tags: tags,
        scenario: scenario,
        memoryHint: modal.querySelector('#eHint').value.trim(),
        steps: steps2,
        remark: modal.querySelector('#eRemark').value,
        relatedIds: [],
        image: imgData,
        mastered: modal.querySelector('#eMastered').checked,
        updatedAt: Date.now()
      };
      if (!S.editingId) note.createdAt = Date.now();
      saveNote(note);
      S.editingId = null; S.selectedNoteId = note.id; S.newTarget = null;
      closeModalAt(layer);
      toast(steps2.length ? '已保存' : '已保存空笔记，之后可继续补充');
      renderNotesView();
    });
  }

  /* ============================================================
   * 草稿本
   * ============================================================ */
  var draftFlush = null;
  var draftPasteHandler = null;

  function draftSum(d) {
    var debit = 0, credit = 0;
    (d.steps || []).forEach(function (st) {
      (st.lines || []).forEach(function (l) {
        var v = typeof l.amount === 'number' ? l.amount : parseFloat(l.amount);
        if (isNaN(v)) return;
        if (l.dir === '借') debit += v; else credit += v;
      });
    });
    return { debit: debit, credit: credit, diff: Math.round((debit - credit) * 100) / 100 };
  }
  function curDraft() { return S.drafts.filter(function (d) { return d.id === S.draftId; })[0]; }
  function syncDraftNode(d) {
    var node = document.querySelector('[data-draft="' + d.id + '"]');
    if (!node) return;
    var s = draftSum(d);
    node.innerHTML = '<span class="caret"></span>' + esc(d.title || '未命名草稿') +
      (s.diff === 0 && s.debit > 0 ? '<span class="draft-ok">平</span>' : '<span class="draft-no">差</span>');
  }
  function newDraftSteps() { return [{ title: '', lines: newDraftLines() }]; }
  function balanceHtml(s) {
    var has = s.debit > 0 || s.credit > 0;
    var balanced = s.diff === 0 && s.debit > 0;
    var tail;
    if (!has) tail = '填写金额后自动校验借贷平衡';
    else if (balanced) tail = '✔ 借贷平衡';
    else tail = '差额 ' + Math.abs(s.diff).toFixed(2) + '（' + (s.diff > 0 ? '借方多' : '贷方多') + '）';
    return '<span>借方合计 <b>' + s.debit.toFixed(2) + '</b></span><span>贷方合计 <b>' + s.credit.toFixed(2) + '</b></span><span class="bal-diff">' + tail + '</span>';
  }
  function renderDraftsView() {
    draftFlush = null;
    draftPasteHandler = null;
    var sb = document.getElementById('sidebar');
    var list = S.drafts.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    var tree = '<div class="sidebar-head">草稿本<span class="mini" id="newDraft">+ 新建草稿</span></div><div class="sidebar-body"><div class="tree"><ul>';
    tree += '<li><div class="node all' + (S.draftId ? '' : ' active') + '" data-draft="all">草稿说明<span class="cnt">' + list.length + '</span></div></li>';
    list.forEach(function (d) {
      var s = draftSum(d);
      var flag = s.diff === 0 && s.debit > 0 ? '<span class="draft-ok">平</span>' : '<span class="draft-no">差</span>';
      tree += '<li><div class="node' + (S.draftId === d.id ? ' active' : '') + '" data-draft="' + d.id + '"><span class="caret"></span>' + esc(d.title || '未命名草稿') + flag + '</div></li>';
    });
    tree += '</ul></div></div>';
    sb.innerHTML = tree;
    sb.querySelector('.tree').addEventListener('click', function (e) {
      var node = e.target.closest('[data-draft]'); if (!node) return;
      if (draftFlush) { try { draftFlush(); } catch (err) { /* ignore */ } }
      if (node.dataset.draft === 'all') { S.draftId = null; renderDraftsView(); return; }
      S.draftId = node.dataset.draft; renderDraftsView();
    });
    document.getElementById('newDraft').addEventListener('click', createDraft);

    var c = document.getElementById('content');
    var d = curDraft();
    if (!d) { c.innerHTML = draftWelcomeHtml(); bindDraftWelcome(); return; }
    c.innerHTML = draftEditorHtml(d);
    bindDraftEditor(d);
  }
  function draftWelcomeHtml() {
    return '<div class="draft-wrap"><h2 style="margin:0 0 6px">草稿本</h2>' +
      '<div class="muted" style="margin-bottom:18px">做题时在这里随手写分录草稿：只有「步骤 / 借·贷 / 科目 / 备注 / 金额」，不涉及场景、标签，也不计入练习和掌握度。输入即自动保存。</div>' +
      '<div class="draft-tiles">' +
      '<div class="draft-tile"><b>＋ 新建草稿</b><span>一张空白草稿纸，可多步骤、多行；新行方向会自动配好</span></div>' +
      '<div class="draft-tile"><b>⌨ 键盘流录入</b><span>Tab 借/贷→科目→备注→金额→下一行；Enter 换行；↑↓ 选借/贷，手不离键盘</span></div>' +
      '<div class="draft-tile"><b>📷 截图识别录入</b><span>点「识别截图」或直接粘贴/拖入分录截图，识别成行再核对插入</span></div>' +
      '<div class="draft-tile"><b>📋 文本粘贴录入</b><span>复制的「借：… 贷：…」文字，在空白处 Ctrl+V 直接变成分录行</span></div>' +
      '<div class="draft-tile"><b>借贷平衡提示</b><span>底部实时显示合计与差额方向，平了才标「平」</span></div>' +
      '<div class="draft-tile"><b>一键存为笔记</b><span>草稿写顺了，可直接存到笔记库（备注一起带过去）</span></div>' +
      '</div>' +
      '<div style="margin-top:22px"><button class="btn primary" id="wNewDraft">+ 新建草稿</button></div></div>';
  }
  function bindDraftWelcome() {
    var b = document.getElementById('wNewDraft'); if (b) b.addEventListener('click', createDraft);
  }
  function createDraft() {
    if (draftFlush) { try { draftFlush(); } catch (e) { /* ignore */ } }
    var d = { id: uid('dft'), title: '草稿 ' + (S.drafts.length + 1), steps: newDraftSteps(), createdAt: Date.now(), updatedAt: Date.now() };
    S.drafts.push(d);
    S.draftId = d.id; markDirty(); renderDraftsView();
    var first = document.querySelector('#draftSteps .line-editor [data-subject]');
    if (first) first.focus();
  }
  function draftEditorHtml(d) {
    var s = draftSum(d);
    var steps = (d.steps && d.steps.length) ? d.steps : [{}];
    var stepsHtml = steps.map(stepBlockHtml).join('');
    var has = s.debit > 0 || s.credit > 0;
    var balanced = s.diff === 0 && s.debit > 0;
    var main = '<div class="draft-head"><input type="text" id="draftTitle" class="draft-title" value="' + esc(d.title || '') + '" placeholder="草稿名称">' +
      '<span class="draft-saved" id="draftSaved"></span><span style="flex:1"></span>' +
      '<button class="btn sm" id="draftRecognize" title="选择一张分录截图（也可以直接 Ctrl+V 粘贴或拖进来），自动识别成下面的分录行">📷 识别截图</button>' +
      '<button class="btn sm" id="draftToNote" title="把这张草稿存成笔记库的一条笔记">存为笔记</button>' +
      '<button class="btn sm danger" id="draftDel">删除草稿</button></div>' +
      '<div id="draftSteps">' + stepsHtml + '</div>' +
      '<button type="button" class="btn" id="draftAddStep">+ 增加步骤</button>' +
      '<div class="draft-balance ' + (balanced ? 'ok' : (has ? 'no' : 'neutral')) + '" id="draftBalance">' + balanceHtml(s) + '</div>' +
      '<div class="draft-hint"><span class="kbd">Tab</span> 借/贷 → 科目 → 备注 → 金额 → 下一行（末行自动新增）　<span class="kbd">Enter</span> 直接换到下一行 借/贷　<span class="kbd">Shift</span>+<span class="kbd">Tab</span> 返回；借/贷 用 <span class="kbd">↑</span><span class="kbd">↓</span> 切换<br>' +
      '可直接 <b>Ctrl+V 粘贴截图</b> 或把截图拖进来识别；在空白处粘贴「借：… 贷：…」文字也会自动变成分录行。草稿不会进入练习，也不会改变掌握状态。</div>';
    return '<div class="draft-wrap" id="draftRoot"><div class="drop-veil">松开鼠标，识别这张截图并录入分录</div><div class="work-layout">' +
      '<div class="work-main">' + main + '</div>' +
      '<div class="work-side">' + tPanelHtml({ steps: d.steps || [], throughCount: (d.steps || []).length, showThrough: true, throughMax: (d.steps || []).length, note: '按录入实时累计，可切换「截至第 N 步」' }) + '</div>' +
      '</div></div>';
  }
  function bindDraftEditor(d) {
    var scope = document.getElementById('draftRoot');
    if (!scope) return;
    var stepsWrap = document.getElementById('draftSteps');
    bindSubjectAutocomplete(scope);
    bindLineKeys(scope);
    var saveTimer = null;

    function collect() { return collectSteps(stepsWrap); }
    function refreshBalance() {
      var stepsNow = collect();
      var s0 = draftSum({ steps: stepsNow });
      var el = document.getElementById('draftBalance');
      if (el) {
        var ok = s0.diff === 0 && s0.debit > 0;
        var has = s0.debit > 0 || s0.credit > 0;
        el.className = 'draft-balance ' + (ok ? 'ok' : (has ? 'no' : 'neutral'));
        el.innerHTML = balanceHtml(s0);
      }
      refreshTBody(stepsNow);
    }
    function save() {
      var cur = curDraft();
      if (!cur || cur.id !== d.id) return; // 已切到别的草稿，别把旧内容写进去
      var t = document.getElementById('draftTitle');
      cur.title = t ? t.value.trim() : cur.title;
      cur.steps = collect();
      cur.updatedAt = Date.now();
      markDirty();
      syncDraftNode(cur);
      var st = document.getElementById('draftSaved');
      if (st) { var n = new Date(); st.textContent = '已自动保存 ' + pad2(n.getHours()) + ':' + pad2(n.getMinutes()) + ':' + pad2(n.getSeconds()); }
    }
    function debouncedSave() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 450); refreshBalance(); }
    draftFlush = function () { clearTimeout(saveTimer); save(); };

    scope.addEventListener('input', function () { debouncedSave(); });
    scope.addEventListener('change', function (e) { refreshDirColor(e.target); debouncedSave(); });

    scope.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.dataset) return;
      if (t.dataset.delstep !== undefined) {
        var blocks = stepsWrap.querySelectorAll(':scope > .step-block');
        if (blocks.length <= 1) { toast('至少保留一个步骤', true); return; }
        var blk = t.closest('.step-block');
        var idx = Array.prototype.indexOf.call(stepsWrap.children, blk);
        var html = blk.outerHTML;
        blk.remove();
        debouncedSave();
        toastAction('已删除该步骤', '撤销', function () {
          var tmp = document.createElement('div'); tmp.innerHTML = html;
          var node = tmp.firstElementChild;
          var ref = stepsWrap.children[idx] || null;
          stepsWrap.insertBefore(node, ref);
          debouncedSave();
        });
        return;
      }
      if (t.dataset.addline !== undefined) {
        var block = t.closest('.step-block');
        var newLe = appendLineToBlock(block);
        focusDirOf(newLe);
        debouncedSave();
        return;
      }
      if (t.dataset.delline !== undefined) {
        var blk2 = t.closest('.step-block');
        var les = blk2.querySelectorAll('.line-editor');
        if (les.length <= 1) { toast('每步至少保留一行', true); return; }
        var leEl = t.closest('.line-editor');
        var idx2 = Array.prototype.indexOf.call(les, leEl);
        var html2 = leEl.outerHTML;
        leEl.remove();
        debouncedSave();
        toastAction('已删除一行', '撤销', function () {
          var tmp2 = document.createElement('div'); tmp2.innerHTML = html2;
          var node2 = tmp2.firstElementChild;
          var list = blk2.querySelectorAll('.line-editor');
          var ref2 = list[idx2] || blk2.querySelector('[data-addline]') || null;
          blk2.insertBefore(node2, ref2);
          debouncedSave();
        });
        return;
      }
    });

    function recognizeIntoDraft(dataUrl) {
      openRecognizePreview({
        imageDataUrl: dataUrl, mode: 'draft',
        onInsert: function (steps2, insertMode) {
          insertStepsInto(stepsWrap, steps2, insertMode);
          focusAfterInsert(stepsWrap);
          clearTimeout(saveTimer);
          save();
          refreshBalance();
        }
      });
    }
    // 粘贴：图片 → 识别；非输入框处的「借：… 贷：…」文本 → 本地解析成行
    // （挂在 document 上统一分发：焦点在页面空白处时也能生效）
    draftPasteHandler = function (e) {
      var cd = e.clipboardData; if (!cd) return;
      var items = cd.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image') === 0) {
          var f = items[i].getAsFile(); if (!f) continue;
          e.preventDefault();
          readFileAsDataUrl(f, recognizeIntoDraft);
          return;
        }
      }
      var t = e.target;
      var editable = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (editable) return;
      var text = cd.getData ? cd.getData('text/plain') : '';
      if (text && text.trim()) {
        var parsed = parseEntryText(text);
        if (parsed && parsed.length) {
          e.preventDefault();
          openRecognizePreview({
            steps: parsed, source: 'text', mode: 'draft',
            onInsert: function (steps2, insertMode) {
              insertStepsInto(stepsWrap, steps2, insertMode);
              focusAfterInsert(stepsWrap);
              clearTimeout(saveTimer);
              save();
              refreshBalance();
            }
          });
        }
      }
    };

    // 拖拽图片进来识别
    var dragDepth = 0;
    scope.addEventListener('dragenter', function (e) {
      if (!hasImageFile(e.dataTransfer)) return;
      e.preventDefault(); dragDepth++; scope.classList.add('dragging');
    });
    scope.addEventListener('dragover', function (e) { if (hasImageFile(e.dataTransfer)) e.preventDefault(); });
    scope.addEventListener('dragleave', function (e) {
      if (!hasImageFile(e.dataTransfer)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) scope.classList.remove('dragging');
    });
    scope.addEventListener('drop', function (e) {
      if (!hasImageFile(e.dataTransfer)) return;
      e.preventDefault(); dragDepth = 0; scope.classList.remove('dragging');
      var f = e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return;
      readFileAsDataUrl(f, recognizeIntoDraft);
    });

    document.getElementById('draftAddStep').addEventListener('click', function () {
      stepsWrap.insertAdjacentHTML('beforeend', stepBlockHtml({ title: '', lines: newDraftLines() }));
      debouncedSave();
      var blocks = stepsWrap.querySelectorAll(':scope > .step-block');
      focusDirOf(blocks[blocks.length - 1].querySelector('.line-editor'));
    });
    document.getElementById('draftRecognize').addEventListener('click', function () {
      pickImage(recognizeIntoDraft);
    });
    document.getElementById('draftToNote').addEventListener('click', function () {
      clearTimeout(saveTimer); save(); openDraftToNoteModal(d);
    });
    document.getElementById('draftDel').addEventListener('click', function () {
      confirmBox('删除这张草稿？删除后不可恢复。', function () {
        S.drafts = S.drafts.filter(function (x) { return x.id !== d.id; });
        S.draftId = null; markDirty(); toast('已删除草稿'); renderDraftsView();
      });
    });
    bindTPanel(function () { return collect(); }, function () { return null; });
  }

  function openDraftToNoteModal(d) {
    var steps = (d.steps || []).filter(function (s) { return (s.lines || []).length; });
    if (!steps.length) { toast('草稿里还没有分录，先写点内容', true); return; }
    var chOpts = '<option value="">（不归类，仅“全部笔记”可见）</option>';
    S.chapters.forEach(function (ch) {
      chOpts += '<optgroup label="' + esc(ch.name) + '">' +
        '<option value="' + ch.id + '">' + esc(ch.name) + '（章）</option>';
      (ch.children || []).forEach(function (kp) {
        chOpts += '<option value="' + kp.id + '" data-ch="' + ch.id + '">　└ ' + esc(kp.name) + '</option>';
      });
      chOpts += '</optgroup>';
    });
    // 草稿标题是用户改过的（不是默认的「草稿 N」）才带入笔记标题
    var draftTitle = String(d.title || '').trim();
    if (/^草稿\s*\d*$/.test(draftTitle)) draftTitle = '';
    var html = '<div class="modal-mask"><div class="modal" style="max-width:460px"><div class="modal-head"><h3>存为笔记</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      '<div class="form-row"><label>标题（笔记卡片上主要展示的就是它）</label><input type="text" id="dtTitle" placeholder="例如：存货盘亏的账务处理" value="' + esc(draftTitle) + '"></div>' +
      '<div class="form-row"><label>场景描述（可后补）</label><textarea id="dtScene" placeholder="这条分录对应的题目 / 业务情境"></textarea></div>' +
      '<div class="form-row"><label>归属章节</label><select id="dtChapter">' + chOpts + '</select></div>' +
      '<div class="muted" style="font-size:12px">将保留步骤、借贷方向、科目、备注与金额；草稿本身仍保留。</div>' +
      '</div><div class="modal-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="dtOk">创建笔记</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    root.querySelector('#dtOk').addEventListener('click', function () {
      var title = root.querySelector('#dtTitle').value.trim();
      var scene = root.querySelector('#dtScene').value.trim();
      var dtSel = root.querySelector('#dtChapter');
      var dtOpt = dtSel.selectedOptions[0];
      var chId = dtSel.value, kpId = '';
      if (dtOpt && dtOpt.dataset.ch) { kpId = dtSel.value; chId = dtOpt.dataset.ch; }
      var note = {
        id: uid('u'), source: 'user', lib: 'my', title: title, chapterId: chId, kpId: kpId || '',
        tags: [], scenario: scene, memoryHint: '', remark: '',
        steps: steps.map(function (s) { return { title: s.title || '', lines: (s.lines || []).map(function (l) { return { dir: l.dir, subject: l.subject, remark: l.remark || '', amount: l.amount }; }) }; }),
        relatedIds: [], image: null, mastered: false, createdAt: Date.now(), updatedAt: Date.now()
      };
      steps.forEach(function (s) { (s.lines || []).forEach(function (l) { if (l.subject && !findSubjectExact(l.subject)) addSubjectAuto(l.subject); }); });
      saveNote(note);
      S.view = 'notes'; S.selectedNoteId = note.id;
      S.filter = { chapterId: 'all', kpId: 'all', tag: 'all', mastered: 'all', q: '' };
      closeModalAt(layer);
      renderNavActive();
      toast('已存为笔记');
      render();
    });
  }

  /* ============================================================
   * 文本粘贴解析（本地规则，不联网）
   * ============================================================ */
  function parseEntryText(text) {
    var raw = String(text || '').replace(/\r/g, '');
    if (!/[借贷]/.test(raw)) return null;
    var lines = raw.split('\n');
    var steps = [];
    var curStep = null, curDir = null, curStepHasLines = false;
    function ensureStep() {
      if (!curStep) { curStep = { title: '', lines: [] }; steps.push(curStep); curStepHasLines = false; }
      return curStep;
    }
    function newStep(title) {
      curStep = { title: title || '', lines: [] };
      steps.push(curStep); curStepHasLines = false;
    }
    function pushLine(dir, subject, remark, amount) {
      ensureStep().lines.push({ dir: dir, subject: subject, remark: remark, amount: amount });
      curStepHasLines = true;
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/\u3000/g, ' ').trim();
      if (!line) continue;
      if (/^(合计|小计|总计)/.test(line)) continue;
      var marker = '';
      var mMark = line.match(/^(?:第[一二三四五六七八九十\d]+步[：:、.\s]*|[一二三四五六七八九十]+[、.]\s*|[（(][一二三四五六七八九十\d]+[）)]\s*|\d+[、.．]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/);
      var rest = line;
      if (mMark) { marker = mMark[0].trim(); rest = line.slice(mMark[0].length).trim(); }
      var mDir = rest.match(/^(借方?|贷方?|Dr\.?|Cr\.?)\s*[：:]\s*/i);
      if (!mDir) {
        // 没有方向前缀：带编号且不含数字的短行视为步骤标题；其余按上一方向续行
        if (marker && !/\d/.test(rest.replace(/[（(][^（）()]*[）)]/g, ''))) {
          if (curStepHasLines) { newStep(rest); curDir = null; }
          else if (curStep) { curStep.title = rest; }
          continue;
        }
        if (!curDir) continue;
        if (curStepHasLines && !/\d/.test(rest) && rest.length <= 24 && /[：:]$/.test(rest) === false && !/[（(]/.test(rest)) {
          // 无编号的纯文字短行：当作新步骤标题（如单独一行“后续计量”）
          newStep(rest); curDir = null; continue;
        }
      }
      var dir = mDir ? (/^(贷|cr)/i.test(mDir[1]) ? '贷' : '借') : curDir;
      if (mDir) { rest = rest.slice(mDir[0].length); curDir = dir; }
      if (!dir) continue;
      var work = rest.trim();
      var remark = '', amount = null;
      for (var guard = 0; guard < 3; guard++) {
        var changed = false;
        var mAmt = work.match(/(?:^|\s)([¥￥]?\s*[0-9][0-9,，]*(?:\.[0-9]+)?)\s*(?:万元|元|万)?\s*$/);
        if (mAmt && amount === null) {
          var cand = parseFloat(mAmt[1].replace(/[¥￥,，\s]/g, ''));
          var before = work.slice(0, mAmt.index).trim();
          if (!isNaN(cand) && before) { amount = cand; work = before; changed = true; }
        }
        if (!changed && !remark) {
          var mParen = work.match(/[（(]([^（）()]+)[）)]\s*$/);
          if (mParen) { remark = mParen[1].trim(); work = work.slice(0, mParen.index).trim(); changed = true; }
        }
        if (!changed) break;
      }
      var subject = work.replace(/[：:，,;；。]+$/g, '').trim().replace(/等$/, '');
      if (!subject) continue;
      pushLine(dir, subject, remark, amount);
    }
    var out = steps.filter(function (s) { return s.lines && s.lines.length; });
    if (!out.length) return null;
    out.forEach(function (s) { s.title = (s.title || '').replace(/^[（(\d]+[）).、．\s]*/, '').trim(); });
    return out;
  }

  /* ============================================================
   * 识别结果后处理：括号归属 / “等”字清理
   * ============================================================ */
  function refineRecognizedSteps(steps) {
    return (steps || []).map(function (st) {
      var lines = (st.lines || []).map(function (l) {
        var dir = l.dir === '贷' ? '贷' : '借';
        var subj = String(l.subject || '').trim();
        var remark = String(l.remark || '').trim().replace(/^[（(]/, '').replace(/[）)]$/, '');
        var amount = l.amount;
        if (amount === '' || amount === undefined) amount = null;
        if (typeof amount === 'string') {
          var n = parseFloat(String(amount).replace(/[,，\s¥￥]/g, ''));
          amount = isNaN(n) ? null : n;
        }
        if (!remark) {
          var m = subj.match(/^(.*?)[（(]([^（）()]+)[）)]$/);
          if (m) {
            var base = m[1].trim(), inner = m[2].trim();
            var baseNoDeng = base.replace(/等$/, '');
            var isDetail = /——|—/.test(base);
            if (!isDetail && !findSubject(subj)) {
              if (findSubject(base)) { subj = base; remark = inner; }
              else if (findSubject(baseNoDeng)) { subj = baseNoDeng; remark = inner; }
            }
          }
        }
        if (/等$/.test(subj) && findSubject(subj.slice(0, -1))) subj = subj.slice(0, -1);
        return { dir: dir, subject: subj, remark: remark, amount: amount };
      }).filter(function (l) { return l.subject; });
      return { title: String(st.title || '').trim(), lines: lines };
    }).filter(function (st) { return st.lines.length; });
  }

  /* ============================================================
   * 截图识别：入口、压缩、预览弹层
   * ============================================================ */
  var pendingImageCb = null;
  function initFilePicker() {
    var inp = document.getElementById('fileImage');
    inp.addEventListener('change', function (e) {
      var f = e.target.files[0]; var cb = pendingImageCb; pendingImageCb = null;
      e.target.value = '';
      if (!f || !cb) return;
      readFileAsDataUrl(f, cb);
    });
  }
  function pickImage(cb) {
    pendingImageCb = cb;
    var inp = document.getElementById('fileImage');
    inp.value = '';
    inp.click();
  }
  function readFileAsDataUrl(file, cb) {
    var r = new FileReader();
    r.onload = function () { cb(r.result); };
    r.onerror = function () { toast('读取图片失败', true); };
    r.readAsDataURL(file);
  }
  function hasImageFile(dt) {
    if (!dt) return false;
    if (dt.items && dt.items.length) {
      for (var i = 0; i < dt.items.length; i++) {
        var it = dt.items[i];
        if (it.kind === 'file' && (!it.type || it.type.indexOf('image') === 0)) return true;
      }
      return false;
    }
    if (dt.files && dt.files.length) return dt.files[0].type.indexOf('image') === 0;
    return false;
  }
  function compressImage(dataUrl) {
    return new Promise(function (resolve) {
      try {
        if (!dataUrl) return resolve(dataUrl);
        if (dataUrl.length < 350 * 1024) return resolve(dataUrl); // 小图原样，文字更清晰
        var img = new Image();
        img.onload = function () {
          var maxSide = 1600;
          var w = img.naturalWidth, h = img.naturalHeight;
          if (Math.max(w, h) > maxSide) { var k = maxSide / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', 0.9));
        };
        img.onerror = function () { resolve(dataUrl); };
        img.src = dataUrl;
      } catch (e) { resolve(dataUrl); }
    });
  }
  function recLoadingHtml(img, text) {
    return '<div class="modal-mask"><div class="modal" style="max-width:540px"><div class="modal-head"><h3>识别分录截图</h3><button class="close-x" data-close>×</button></div><div class="modal-body"><div class="rec-loading">' +
      (img ? '<img class="rec-thumb" src="' + img + '" alt="">' : '') +
      '<div class="spinner"></div><div>' + esc(text) + '</div><div class="muted" style="font-size:12px">通常 2～10 秒；弹层里可直接再粘贴一张截图替换</div>' +
      '</div></div></div></div>';
  }
  async function openRecognizePreview(opts) {
    opts = opts || {};
    var layer = openModal(recLoadingHtml(opts.imageDataUrl || '', opts.source === 'text' ? '正在整理文本…' : '正在识别分录截图…'));
    var root = document.getElementById(MODAL_ROOTS[layer]);
    root.addEventListener('paste', function (e) {
      var cd = e.clipboardData; if (!cd) return;
      var items = cd.items || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image') === 0) {
          var f = items[i].getAsFile(); if (!f) continue;
          e.preventDefault();
          readFileAsDataUrl(f, function (dataUrl) {
            closeModalAt(layer);
            openRecognizePreview({ imageDataUrl: dataUrl, mode: opts.mode, onInsert: opts.onInsert });
          });
          return;
        }
      }
    });
    if (opts.steps) {
      renderRecognizeResult(layer, refineRecognizedSteps(opts.steps), { source: 'text' }, opts);
      return;
    }
    var dataUrl = await compressImage(opts.imageDataUrl);
    var res = null;
    try { res = await window.cpaAPI.recognize(dataUrl); }
    catch (e) { res = { ok: false, message: '识别调用失败：' + (e && e.message ? e.message : e) }; }
    var curRoot = document.getElementById(MODAL_ROOTS[layer]);
    if (!curRoot.innerHTML.trim()) return; // 用户已关闭弹层
    if (!res || !res.ok) { renderRecognizeError(layer, res || { message: '未知错误' }, opts); return; }
    var steps = refineRecognizedSteps(res.steps || []);
    if (!steps.length) { renderRecognizeError(layer, { message: '识别结果里没有可用的分录行，请换一张更清晰的截图重试。' }, opts); return; }
    renderRecognizeResult(layer, steps, { source: 'ai', meta: res.meta || {} }, opts);
  }
  function renderRecognizeError(layer, res, opts) {
    var root = document.getElementById(MODAL_ROOTS[layer]);
    root.innerHTML = '<div class="modal-mask"><div class="modal" style="max-width:580px"><div class="modal-head"><h3>识别分录截图</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      (opts.imageDataUrl ? '<div style="text-align:center;margin-bottom:12px"><img class="rec-thumb" src="' + opts.imageDataUrl + '" alt=""></div>' : '') +
      '<div class="rec-error" id="recErrMsg">' + esc(res.message || '识别失败') + '</div>' +
      '<div class="rec-paste-tip">也可以把分录文字直接复制下来，在草稿本空白处 Ctrl+V：不用联网也能解析成「借/贷 + 科目 + 备注 + 金额」分录行。</div>' +
      '</div><div class="modal-foot">' +
      '<button class="btn" id="recClose">关闭</button>' +
      '<button class="btn" id="recOpenSetting">识别设置</button>' +
      (opts.imageDataUrl ? '<button class="btn primary" id="recRetry">重试</button>' : '') +
      '</div></div></div></div>';
    root.querySelector('#recClose').addEventListener('click', function () { closeModalAt(layer); });
    root.querySelector('#recOpenSetting').addEventListener('click', function () { openAiSettings(); });
    var rt = root.querySelector('#recRetry');
    if (rt) rt.addEventListener('click', function () {
      closeModalAt(layer);
      openRecognizePreview({ imageDataUrl: opts.imageDataUrl, mode: opts.mode, onInsert: opts.onInsert });
    });
  }
  function renderRecognizeResult(layer, steps, info, opts) {
    var root = document.getElementById(MODAL_ROOTS[layer]);
    var lineCount = 0; steps.forEach(function (s) { lineCount += s.lines.length; });
    var metaHtml;
    if (info.source === 'text') metaHtml = '<div class="rec-meta">已把你粘贴的文字解析为 <b>' + steps.length + '</b> 个步骤 / <b>' + lineCount + '</b> 行，请核对后插入；每一行都可以直接修改。</div>';
    else metaHtml = '<div class="rec-meta">识别出 <b>' + steps.length + '</b> 个步骤 / <b>' + lineCount + '</b> 行' +
      (info.meta && info.meta.ms ? ' · 用时 ' + (info.meta.ms / 1000).toFixed(1) + 's' : '') +
      (info.meta && info.meta.model ? ' · 模型 ' + esc(info.meta.model) : '') +
      '。识别可能有误（金额单位同原文），<b>请核对后再插入</b>。</div>';
    var html = '<div class="modal-mask"><div class="modal wide"><div class="modal-head"><h3>识别结果 · 核对后录入</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      metaHtml +
      '<div id="recSteps">' + steps.map(stepBlockHtml).join('') + '</div>' +
      '<div class="steps-toolbar"><button type="button" class="btn" id="recAddStep">+ 增加步骤</button><span class="muted" style="font-size:12px">Tab 借/贷 → 科目 → 备注 → 金额 · Enter 换行</span></div>' +
      '<div class="rec-paste-tip">还可以在这个弹层里直接 Ctrl+V 粘贴另一张截图，重新识别。</div>' +
      '</div><div class="modal-foot">' +
      '<button class="btn" data-close>取消</button>' +
      '<button class="btn" id="recReplace" title="清空当前分录区，只保留识别结果">替换全部分录</button>' +
      '<button class="btn" id="recAppend" title="把识别结果并入当前最后一步（第一步的标题并入）">追加到当前步骤</button>' +
      '<button class="btn primary" id="recNew" title="把识别结果作为新的步骤加到末尾">插入为新步骤</button>' +
      '</div></div></div></div>';
    root.innerHTML = html;
    var modal = root.querySelector('.modal');
    wireStepArea(modal);
    bindSubjectAutocomplete(modal);
    bindLineKeys(modal);
    root.querySelector('#recAddStep').addEventListener('click', function () {
      var area = root.querySelector('#recSteps');
      area.insertAdjacentHTML('beforeend', stepBlockHtml({ title: '', lines: newDraftLines() }));
      var blocks = area.querySelectorAll(':scope > .step-block');
      focusDirOf(blocks[blocks.length - 1].querySelector('.line-editor'));
    });
    function finish(mode) {
      var area = root.querySelector('#recSteps');
      var out = collectSteps(area);
      if (!out.length) { toast('没有可插入的分录行', true); return; }
      opts.onInsert(out, mode);
      closeModalAt(layer);
    }
    root.querySelector('#recNew').addEventListener('click', function () { finish('new'); });
    root.querySelector('#recAppend').addEventListener('click', function () { finish('append'); });
    root.querySelector('#recReplace').addEventListener('click', function () {
      confirmBox('替换会清空当前分录区里的全部分录，只保留识别结果。确定替换？', function () { finish('replace'); });
    });
  }
  function makeTestImage() {
    var c = document.createElement('canvas'); c.width = 380; c.height = 104;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 380, 104);
    ctx.fillStyle = '#000';
    ctx.font = '22px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText('借：管理费用（管理不善）  100', 14, 40);
    ctx.fillText('贷：银行存款  100', 14, 78);
    return c.toDataURL('image/png');
  }

  /* ============================================================
   * 识别设置
   * ============================================================ */
  async function openAiSettings() {
    var ai = await window.cpaAPI.getAiConfig();
    var srcTxt = ai.keySource === 'config' ? '已保存在本应用设置中' : (ai.keySource === 'env' ? '来自系统环境变量 ARK_API_KEY' : '尚未配置');
    var keyPh = ai.hasKey ? ('当前：' + ai.keyMasked + '（' + srcTxt + '）— 留空保持不变') : '粘贴 API Key，例如 ark-xxxxxxxx';
    var html = '<div class="modal-mask"><div class="modal" style="max-width:580px"><div class="modal-head"><h3>截图识别设置</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      '<div class="rec-meta">截图识别默认调用火山方舟（豆包视觉模型）。也可换成任意「OpenAI 兼容 + 支持图片输入」的接口：改下面的地址和模型名即可。</div>' +
      '<div class="form-row"><label>API Key</label><input type="password" id="aiKey" placeholder="' + esc(keyPh) + '" autocomplete="off">' +
      '<div class="hintline">' + (ai.hasKey ? '当前使用：' + esc(ai.keyMasked) + '（' + srcTxt + '）' : '未检测到 Key：可在此填写，或设置系统环境变量 ARK_API_KEY 后重启应用') + '</div></div>' +
      '<div class="form-row"><label>Base URL</label><input type="text" id="aiBase" value="' + esc(ai.baseUrl) + '"><div class="hintline">默认 https://ark.cn-beijing.volces.com/api/v3 ，程序会自动拼接 /chat/completions；也可直接填完整的 …/chat/completions 地址。</div></div>' +
      '<div class="form-row"><label>模型名</label><input type="text" id="aiModel" value="' + esc(ai.model) + '"><div class="hintline">默认 doubao-seed-2-2-turbo-261215（支持图片、速度快）。换其他模型时请确认其支持图片输入。</div></div>' +
      (ai.keySource === 'config' ? '<div><button class="btn sm danger" id="aiClearKey">清除已保存的 Key</button></div>' : '') +
      '</div><div class="modal-foot"><button class="btn" data-close>取消</button>' +
      (ai.hasKey ? '<button class="btn" id="aiTest">测试连接</button>' : '') +
      '<button class="btn primary" id="aiSave">保存</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    function gatherPatch() {
      var patch = { baseUrl: root.querySelector('#aiBase').value.trim(), model: root.querySelector('#aiModel').value.trim() };
      var key = root.querySelector('#aiKey').value.trim();
      if (key) patch.apiKey = key;
      return patch;
    }
    root.querySelector('#aiSave').addEventListener('click', async function () {
      var r = await window.cpaAPI.setAiConfig(gatherPatch());
      if (r && r.ok) { toast('识别设置已保存'); closeModalAt(layer); } else toast('保存失败', true);
    });
    var ck = root.querySelector('#aiClearKey');
    if (ck) ck.addEventListener('click', async function () {
      var r = await window.cpaAPI.setAiConfig({ clearKey: true });
      if (r && r.ok) { toast('已清除保存的 Key'); closeModalAt(layer); }
    });
    var tb = root.querySelector('#aiTest');
    if (tb) tb.addEventListener('click', async function () {
      await window.cpaAPI.setAiConfig(gatherPatch()); // 先暂存，便于用新值测试
      tb.disabled = true; var old = tb.textContent; tb.textContent = '测试中…';
      var res = await window.cpaAPI.recognize(makeTestImage());
      tb.disabled = false; tb.textContent = old;
      if (res && res.ok) toast('连接成功，识别正常' + (res.meta && res.meta.ms ? '（' + (res.meta.ms / 1000).toFixed(1) + 's）' : ''));
      else toast('测试失败：' + ((res && res.message) || '未知错误'), true);
    });
  }

  /* ============================================================
   * 数据面板 / 导出导入
   * ============================================================ */
  async function openDataPanel() {
    var bres = await window.cpaAPI.listBackups();
    var backups = (bres && bres.backups) || [];
    var info = await window.cpaAPI.info();
    var snaps = backups.slice(0, 8).map(function (b) {
      return '<div class="snap-row"><span class="snap-time">' + fmtFull(b.at) + ' · ' + esc(b.name) + '</span><span class="muted">' + fmtSize(b.size) + '</span><button class="btn sm" data-restore="' + esc(b.name) + '">恢复</button></div>';
    }).join('') || '<div class="muted" style="font-size:12.5px;padding:6px 0">还没有备份（数据改动后会自动生成）</div>';
    var html = '<div class="modal-mask"><div class="modal" style="max-width:680px"><div class="modal-head"><h3>数据文件与备份</h3><button class="close-x" data-close>×</button></div><div class="modal-body">' +
      '<div class="kvline"><span class="k">数据文件</span><span class="v mono">' + esc(S.meta.filePath || (info && info.dataFile) || '') + '</span></div>' +
      '<div class="kvline"><span class="k">最近保存</span><span class="v">' + (S.meta.savedAt ? fmtFull(S.meta.savedAt) : '—') + '</span></div>' +
      '<div class="kvline"><span class="k">数据量</span><span class="v">笔记 ' + S.notes.length + ' 条 · 草稿 ' + S.drafts.length + ' 张 · 章节 ' + S.chapters.length + ' 个 · 科目 ' + S.subjects.length + ' 个</span></div>' +
      '<div class="kvline" style="border-bottom:none"><span class="k">保存机制</span><span class="v muted" style="font-size:12.5px">改动后 0.5 秒内自动保存（先写临时文件再整体替换）；写入前自动生成轮转备份，最多保留 15 份；也可在顶栏导出/导入备份。</span></div>' +
      '<div class="panel-actions"><button class="btn" id="dpOpenFolder">打开所在文件夹</button><button class="btn" id="dpBackupNow">立即备份</button><button class="btn" id="dpSwitch">切换数据文件…</button></div>' +
      '<div class="section-sep"></div><div style="font-weight:600;font-size:13px;margin-bottom:4px">最近备份（最多显示 8 条）</div>' + snaps +
      '</div><div class="modal-foot"><button class="btn primary" data-close>关闭</button></div></div></div>';
    var layer = openModal(html);
    var root = document.getElementById(MODAL_ROOTS[layer]);
    root.querySelector('#dpOpenFolder').addEventListener('click', function () { window.cpaAPI.openDataFolder(); });
    root.querySelector('#dpBackupNow').addEventListener('click', async function () {
      var r = await window.cpaAPI.backupNow();
      if (r && r.ok) { toast('已备份：' + r.name); closeModalAt(layer); openDataPanel(); } else toast('备份失败', true);
    });
    root.querySelector('#dpSwitch').addEventListener('click', async function () {
      var r = await window.cpaAPI.chooseDataFile();
      if (!r || r.canceled) return;
      if (r.ok) {
        applyLoaded(r);
        S.selectedNoteId = null; S.draftId = null;
        closeModalAt(layer);
        render();
        toast('已切换数据文件');
      } else toast(r.message || '切换失败', true);
    });
    root.querySelectorAll('[data-restore]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.dataset.restore;
        confirmBox('恢复到备份「' + name + '」？当前数据会先自动另存一份备份，可再恢复回来。', async function () {
          var r = await window.cpaAPI.restoreBackup(name);
          if (r && r.ok) {
            applyLoaded(r);
            S.selectedNoteId = null; S.draftId = null;
            closeModalAt(layer); render();
            toast('已恢复：' + name);
          } else toast((r && r.message) || '恢复失败', true);
        });
      });
    });
  }
  async function exportBackup() {
    await flushSave();
    var payload = { app: 'cpa-notes', schema: 3, version: 1, profile: 'desktop', exportedAt: new Date().toISOString(), notes: S.notes, subjects: S.subjects, userChapters: S.userChapters, drafts: S.drafts };
    var r = await window.cpaAPI.exportBackup(JSON.stringify(payload, null, 2));
    if (r && r.ok) toast('已导出备份：' + baseNameOf(r.path));
    else if (r && !r.canceled) toast(r.message || '导出失败', true);
  }
  async function importBackup() {
    var r = await window.cpaAPI.importBackup();
    if (!r || r.canceled) return;
    if (!r.ok) { toast(r.message || '导入失败', true); return; }
    var d = r.data || {};
    var nn = (d.notes || []).length, nd = (d.drafts || []).length;
    confirmBox('从「' + r.name + '」导入：' + nn + ' 条笔记、' + nd + ' 张草稿。同 ID 会覆盖当前内容（科目按名称合并），是否继续？', function () {
      var map = {}; S.notes.forEach(function (n) { map[n.id] = n; }); (d.notes || []).forEach(function (n) { map[n.id] = n; }); S.notes = Object.keys(map).map(function (k) { return map[k]; });
      var smap = {}; S.subjects.forEach(function (s) { smap[s.name] = s; }); (d.subjects || []).forEach(function (s) { if (!s.py) s.py = window.toPinyinInitials(s.name); smap[s.name] = s; }); S.subjects = Object.keys(smap).map(function (k) { return smap[k]; });
      var cmap = {}; S.userChapters.forEach(function (c) { cmap[c.id] = c; }); (d.userChapters || []).forEach(function (c) { if (!c.lib) c.lib = 'my'; cmap[c.id] = c; }); S.userChapters = Object.keys(cmap).map(function (k) { return cmap[k]; });
      var dmap = {}; S.drafts.forEach(function (x) { dmap[x.id] = x; }); (d.drafts || []).forEach(function (x) { dmap[x.id] = x; }); S.drafts = Object.keys(dmap).map(function (k) { return dmap[k]; });
      rebuildChapters(); markDirty(); S.selectedNoteId = null; S.draftId = null; render(); toast('导入完成');
    });
  }

  /* ============================================================
   * 练习模式（结构化录入判分 + 闪卡自评，掌握状态回写笔记）
   * ============================================================ */
  function looseMatch(input, answer) {
    var a = normSubject(input), b = normSubject(answer);
    if (!a || !b) return false;
    if (a === b) return true;
    return b.indexOf(a) >= 0 || a.indexOf(b) >= 0;
  }
  function numEq(a, b) {
    var x = parseFloat(a), y = parseFloat(b);
    if (isNaN(x) || isNaN(y)) return false;
    return Math.abs(x - y) <= 0.01;
  }
  var PQ = null;       // 练习状态机
  var PQ_mode = 'structured';
  function practiceScope() {
    var f = S.filter;
    return S.notes.filter(function (n) {
      if (f.chapterId !== 'all') {
        if (f.kpId && f.kpId !== 'all') { if (n.kpId !== f.kpId) return false; }
        else if (n.chapterId !== f.chapterId) return false;
      }
      if (f.tag !== 'all' && (n.tags || []).indexOf(f.tag) < 0) return false;
      if (f.mastered !== 'all' && (!!n.mastered) !== (f.mastered === 'yes')) return false;
      // 尚未填写分录的空笔记不参与练习
      if (!(n.steps || []).some(function (st) { return st.lines && st.lines.length; })) return false;
      return true;
    }).map(function (n) { return n.id; });
  }
  function renderPracticeView() {
    var sb = document.getElementById('sidebar');
    sb.innerHTML = '<div class="sidebar-head">练习模式</div><div class="sidebar-body" style="padding:14px">' +
      '<div class="muted" style="font-size:12px;line-height:1.9">题目按所选范围随机出题。<br><br>' +
      '结构化录入：逐行填写借/贷 + 科目 + 金额，逐步判分。<br><br>' +
      '闪卡自评：看题心里作答，逐步揭晓答案，自评会/不会。<br><br>' +
      '判分：科目宽松匹配（「银行」可判对「银行存款」），金额允许 ±0.01。<br><br>' +
      '答完可标记掌握状态，自动回写到笔记。</div></div>';
    if (PQ) { renderPracticeStage(); return; }
    var ids = practiceScope();
    var tags = allTags();
    var chOpts = '<option value="all">全部章节</option>';
    S.chapters.forEach(function (ch) {
      chOpts += '<option value="' + ch.id + '"' + (S.filter.chapterId === ch.id ? ' selected' : '') + '>' + esc(ch.name) + '</option>';
      (ch.children || []).forEach(function (kp) {
        chOpts += '<option value="' + kp.id + '" data-ch="' + ch.id + '"' + (S.filter.kpId === kp.id ? ' selected' : '') + '>　└ ' + esc(kp.name) + '</option>';
      });
    });
    var html = '<div class="quiz-setup"><h2>练习模式</h2>';
    html += '<div class="mode-cards">' +
      '<div class="mode-card' + (PQ_mode === 'structured' ? ' selected' : '') + '" data-mode="structured"><div class="mc-icon">✎</div><div><b>结构化录入</b></div><div class="muted" style="font-size:12px">逐行填写借/贷 + 科目 + 金额，逐步判分</div></div>' +
      '<div class="mode-card' + (PQ_mode === 'flash' ? ' selected' : '') + '" data-mode="flash"><div class="mc-icon">▤</div><div><b>闪卡自评</b></div><div class="muted" style="font-size:12px">看题心里作答，逐步揭晓答案，自评会/不会</div></div></div>';
    html += '<div class="form-row"><label>选题范围</label><select id="pChapter">' + chOpts + '</select></div>';
    html += '<div class="row2"><div class="form-row"><label>标签</label><select id="pTag"><option value="all">全部</option>' +
      tags.map(function (t) { return '<option' + (S.filter.tag === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-row"><label>掌握度</label><select id="pMastered"><option value="all">全部</option>' +
      '<option value="no"' + (S.filter.mastered === 'no' ? ' selected' : '') + '>仅未掌握</option>' +
      '<option value="yes"' + (S.filter.mastered === 'yes' ? ' selected' : '') + '>仅已掌握</option></select></div></div>';
    html += '<div class="form-row"><label><input type="checkbox" id="pHint" checked> 闪卡先显示记忆提示语</label></div>';
    html += '<div><span class="muted">当前范围共 <b id="pCount">' + ids.length + '</b> 条可练习笔记</span></div>';
    html += '<div style="margin-top:14px;text-align:right"><button class="btn primary" id="startPractice">开始练习</button></div></div>';
    var c = document.getElementById('content');
    c.innerHTML = html;
    var sel = document.getElementById('pChapter');
    function refreshCount() {
      var opt = sel.selectedOptions[0];
      if (opt && opt.dataset.ch) { S.filter.chapterId = opt.dataset.ch; S.filter.kpId = opt.value; }
      else { S.filter.chapterId = sel.value; S.filter.kpId = 'all'; }
      S.filter.tag = document.getElementById('pTag').value;
      S.filter.mastered = document.getElementById('pMastered').value;
      document.getElementById('pCount').textContent = practiceScope().length;
    }
    ['pChapter', 'pTag', 'pMastered'].forEach(function (id) { document.getElementById(id).addEventListener('change', refreshCount); });
    c.querySelectorAll('.mode-card').forEach(function (mc) {
      mc.addEventListener('click', function () {
        c.querySelectorAll('.mode-card').forEach(function (x) { x.classList.remove('selected'); });
        mc.classList.add('selected'); PQ_mode = mc.dataset.mode;
      });
    });
    document.getElementById('startPractice').addEventListener('click', function () {
      refreshCount();
      var list = practiceScope();
      if (!list.length) { toast('该范围没有可练习的笔记', true); return; }
      list = list.slice().sort(function () { return Math.random() - 0.5; });
      PQ = { mode: PQ_mode, ids: list, idx: 0, stepIdx: 0, showHintFirst: document.getElementById('pHint').checked, revealed: 0, doneThrough: 0, results: [] };
      renderPracticeStage();
    });
  }
  function curNote() { return PQ ? noteById(PQ.ids[PQ.idx]) : null; }
  function renderPracticeStage() {
    var c = document.getElementById('content');
    var n = curNote();
    if (!n) { PQ = null; renderPracticeView(); return; }
    var total = PQ.ids.length;
    var html = '<div class="quiz-progress"><span>第 <b>' + (PQ.idx + 1) + '</b> / ' + total + ' 题</span><span>模式：' +
      (PQ.mode === 'structured' ? '结构化录入' : '闪卡自评') + '</span><button class="btn sm" id="pqExit">退出练习</button></div>';
    html += '<div class="quiz-q"><div class="muted" style="font-size:12px;margin-bottom:4px">' + esc(chapterPath(n)) + '</div>' +
      '<div style="font-size:15px;font-weight:600;color:var(--primary-dark);margin-bottom:4px">' + esc(noteTitleInfo(n).text) + '</div>' +
      (n.scenario ? '<div class="muted" style="font-size:13px;white-space:pre-wrap">' + esc(n.scenario) + '</div>' : '');
    if (PQ.mode === 'flash' && PQ.showHintFirst && n.memoryHint) html += '<div class="hint" style="margin-top:10px">提示：' + esc(n.memoryHint) + '</div>';
    html += '</div>';
    if (PQ.mode === 'structured') html += renderStructuredStep(n);
    else html += renderFlashStep(n);
    var through = PQ.mode === 'structured' ? (PQ.doneThrough || 0) : (PQ.revealed || 0);
    var note = PQ.mode === 'structured' ? '已提交的步骤计入，本步提交后自动累计' : '已揭晓的步骤计入';
    c.innerHTML = '<div class="quiz-stage work-layout"><div class="work-main">' + html + '</div>' +
      '<div class="work-side">' + tPanelHtml({ steps: n.steps, throughCount: through, note: note }) + '</div></div>';
    var ex = document.getElementById('pqExit');
    if (ex) ex.addEventListener('click', function () { PQ = null; renderPracticeView(); });
    bindLineKeys(document.querySelector('.quiz-stage'));
    if (PQ.mode === 'structured') bindStructured(n); else bindFlash(n);
    bindTPanel(function () { var nn = curNote(); return nn ? nn.steps : []; },
      function () { return PQ ? (PQ.mode === 'structured' ? (PQ.doneThrough || 0) : (PQ.revealed || 0)) : 0; });
  }
  function renderStructuredStep(n) {
    var si = PQ.stepIdx, st = n.steps[si];
    var html = '<div class="quiz-q"><div style="font-weight:600;color:var(--primary-dark);margin-bottom:8px">步骤 ' + (si + 1) + ' / ' + n.steps.length + (st.title ? '：' + esc(st.title) : '') + '</div>';
    html += '<div id="stepLines">' + lineEditorHtml({ dir: '借', subject: '', remark: '', amount: '' }) + '</div>';
    html += '<button class="btn sm" id="pqAddLine">+ 增加一行</button>';
    html += '<div id="stepResult" style="margin-top:10px"></div>';
    html += '<div style="margin-top:12px"><button class="btn primary" id="pqSubmitStep">提交本步</button> <button class="btn" id="pqShowAnswer">看答案</button></div>';
    html += '<div class="muted" style="font-size:12px;margin-top:8px">Tab：借/贷 → 科目 → 备注 → 金额 → 下一行</div></div>';
    return html;
  }
  function bindStructured(n) {
    var scope = document.querySelector('.quiz-stage');
    bindSubjectAutocomplete(scope);
    document.getElementById('pqAddLine').addEventListener('click', function () {
      document.getElementById('stepLines').insertAdjacentHTML('beforeend', lineEditorHtml({ dir: '借', subject: '', remark: '', amount: '' }));
      bindSubjectAutocomplete(document.getElementById('stepLines'));
    });
    document.getElementById('pqShowAnswer').addEventListener('click', function () {
      document.getElementById('stepResult').innerHTML = '<div style="color:var(--warn)">正确答案：</div>' + renderStepTable(n.steps[PQ.stepIdx]);
    });
    document.getElementById('pqSubmitStep').addEventListener('click', function () {
      var st = n.steps[PQ.stepIdx];
      var userLines = [];
      document.querySelectorAll('#stepLines .line-editor').forEach(function (le) {
        var dir = le.querySelector('[data-dir]').value;
        var subj = le.querySelector('[data-subject]').value.trim();
        var amt = le.querySelector('[data-amount]').value.trim();
        if (subj) userLines.push({ dir: dir, subject: subj, amount: amt === '' ? null : parseFloat(amt) });
      });
      var res = gradeStep(st, userLines);
      PQ.results.push({ noteId: n.id, stepIdx: PQ.stepIdx, score: res.score, matched: res.matched, total: res.total });
      PQ.doneThrough = PQ.stepIdx + 1;
      refreshTBody(n.steps, PQ.doneThrough);
      var sr = document.getElementById('stepResult');
      sr.innerHTML = '<div style="font-weight:600;margin-bottom:6px">本步得分：' + Math.round(res.score * 100) + '%（' + res.matched + '/' + res.total + ' 行正确）</div>';
      sr.innerHTML += renderGradedStep(st, userLines, res);
      if (PQ.stepIdx < n.steps.length - 1) {
        sr.innerHTML += '<div style="margin-top:10px"><button class="btn primary" id="pqNextStep">下一步</button></div>';
        document.getElementById('pqNextStep').addEventListener('click', function () { PQ.stepIdx++; renderPracticeStage(); });
      } else {
        var noteRes = PQ.results.filter(function (r) { return r.noteId === n.id; });
        var avg = noteRes.reduce(function (a, b) { return a + b.score; }, 0) / noteRes.length;
        sr.innerHTML += '<div style="margin-top:14px;padding-top:10px;border-top:1px dashed var(--border)"><b>本题总分：' + Math.round(avg * 100) + '%</b></div>';
        sr.innerHTML += avg >= 0.9 ? '<div class="pass" style="margin-top:4px">全部正确！可标记为已掌握</div>' : '<div class="fail" style="margin-top:4px">存在错误，建议复习后重练</div>';
        sr.innerHTML += '<div style="margin-top:10px;display:flex;gap:8px"><button class="btn primary" id="pqMasterYes">标记已掌握</button><button class="btn" id="pqMasterNo">标记未掌握</button><button class="btn" id="pqNext">下一题 →</button></div>';
        document.getElementById('pqMasterYes').addEventListener('click', function () { n.mastered = true; saveNote(n); toast('已标记为已掌握'); });
        document.getElementById('pqMasterNo').addEventListener('click', function () { n.mastered = false; saveNote(n); toast('已标记为未掌握'); });
        document.getElementById('pqNext').addEventListener('click', nextQuestion);
      }
    });
  }
  function gradeStep(answerStep, userLines) {
    var ans = (answerStep.lines || []).slice();
    var used = ans.map(function () { return false; });
    var matched = 0;
    (userLines || []).forEach(function (ul) {
      for (var i = 0; i < ans.length; i++) {
        if (used[i]) continue;
        if (ans[i].dir === ul.dir && looseMatch(ul.subject, ans[i].subject) && numEq(ul.amount, ans[i].amount)) {
          used[i] = true; matched++; break;
        }
      }
    });
    return { matched: matched, total: ans.length, score: ans.length ? matched / ans.length : 0, used: used };
  }
  function renderGradedStep(answerStep, userLines, res) {
    var h = '<table class="entry-tbl"><thead><tr><th style="width:60px">结果</th><th style="width:60px">借/贷</th><th>你的答案</th><th style="width:100px">金额</th><th>正确答案</th></tr></thead><tbody>';
    var max = Math.max((userLines || []).length, (answerStep.lines || []).length);
    for (var i = 0; i < max; i++) {
      var ul = (userLines || [])[i], al = (answerStep.lines || [])[i];
      var correct = ul && al && ul.dir === al.dir && looseMatch(ul.subject, al.subject) && numEq(ul.amount, al.amount);
      h += '<tr><td>' + (correct ? '<span class="pass">✓</span>' : '<span class="fail">✗</span>') + '</td>';
      h += '<td>' + (ul ? esc(ul.dir) : '') + '</td>';
      h += '<td>' + (ul ? esc(ul.subject) : '') + '</td>';
      h += '<td class="amt">' + (ul && ul.amount != null ? esc(ul.amount) : '') + '</td>';
      h += '<td>' + (al ? '<span class="' + (al.dir === '借' ? 'dir-debit' : 'dir-credit') + '">' + esc(al.dir) + '</span> ' + subjectClickableHtml(al.subject) + (al.amount != null ? ' ' + esc(al.amount) : '') : '') + '</td></tr>';
    }
    return h + '</tbody></table>';
  }
  function renderStepTable(st) {
    var h = '<table class="entry-tbl"><thead><tr><th style="width:70px">借/贷</th><th>科目</th><th style="width:110px">金额（万元）</th></tr></thead><tbody>';
    (st.lines || []).forEach(function (l) {
      h += '<tr><td class="' + (l.dir === '借' ? 'dir-debit' : 'dir-credit') + '">' + esc(l.dir) + '</td><td>' + subjectClickableHtml(l.subject) + '</td><td class="amt">' + (l.amount == null ? '' : esc(l.amount)) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function renderFlashStep(n) {
    var total = n.steps.length;
    var html = '<div class="quiz-q">';
    html += '<div class="muted" style="font-size:12px;margin-bottom:6px">共 ' + total + ' 步分录。心里作答后，逐一点击揭晓。</div>';
    for (var i = 0; i < total; i++) {
      if (i < PQ.revealed) {
        html += '<div class="step-block"><div class="step-title">步骤 ' + (i + 1) + (n.steps[i].title ? '：' + esc(n.steps[i].title) : '') + '</div>' + renderStepTable(n.steps[i]) + '</div>';
      } else {
        html += '<div class="step-block" style="border-style:dashed;opacity:.7"><div class="step-title">步骤 ' + (i + 1) + (n.steps[i].title ? '：' + esc(n.steps[i].title) : '') + ' <span class="muted">（未揭晓）</span></div></div>';
      }
    }
    if (PQ.revealed < total) {
      html += '<div><button class="btn primary reveal-btn" id="pqReveal">揭晓第 ' + (PQ.revealed + 1) + ' 步</button></div>';
    } else {
      html += '<div style="margin-top:14px;padding-top:10px;border-top:1px dashed var(--border)"><b>全部答案已揭晓，请自评：</b>';
      html += '<div style="margin-top:10px;display:flex;gap:10px"><button class="btn primary" id="pqKnow">会了 ✓</button><button class="btn danger" id="pqDontKnow">不会 ✗</button><button class="btn" id="pqNext2">下一题 →</button></div></div>';
    }
    return html + '</div>';
  }
  function bindFlash(n) {
    var rv = document.getElementById('pqReveal');
    if (rv) rv.addEventListener('click', function () { PQ.revealed++; renderPracticeStage(); });
    var k = document.getElementById('pqKnow');
    if (k) k.addEventListener('click', function () { n.mastered = true; saveNote(n); toast('已标记为已掌握'); nextQuestion(); });
    var dk = document.getElementById('pqDontKnow');
    if (dk) dk.addEventListener('click', function () { n.mastered = false; saveNote(n); toast('已标记为未掌握，建议复习'); nextQuestion(); });
    var nx = document.getElementById('pqNext2');
    if (nx) nx.addEventListener('click', nextQuestion);
  }
  function nextQuestion() {
    if (PQ.idx < PQ.ids.length - 1) {
      PQ.idx++; PQ.stepIdx = 0; PQ.revealed = 0; PQ.doneThrough = 0;
      renderPracticeStage();
      return;
    }
    var c = document.getElementById('content');
    var total = PQ.results.length ? PQ.results.reduce(function (a, b) { return a + b.score; }, 0) / PQ.results.length : 0;
    var html = '<div class="quiz-setup" style="text-align:center"><h2>练习完成</h2>';
    html += '<div style="font-size:36px;font-weight:700;color:var(--primary)">' + (PQ.results.length ? Math.round(total * 100) + '%' : '—') + '</div>';
    html += '<div class="muted">共练习 ' + PQ.ids.length + ' 条笔记' + (PQ.results.length ? '' : '（闪卡模式由你自评掌握度）') + '</div>';
    html += '<div style="margin-top:16px"><button class="btn primary" id="pqAgain">再来一组</button> <button class="btn" id="pqBack">返回笔记库</button></div></div>';
    c.innerHTML = html;
    document.getElementById('pqAgain').addEventListener('click', function () { PQ = null; renderPracticeView(); });
    document.getElementById('pqBack').addEventListener('click', function () {
      PQ = null; S.view = 'notes'; renderNavActive(); renderNotesView();
    });
    PQ = null;
  }

  /* ============================================================
   * 顶栏 / 启动
   * ============================================================ */
  /* ---- 配色主题（VSCode 风格，可切换） ---- */
  var THEMES = { light: '浅色 Light+', dark: '深色 Dark+', monokai: 'Monokai', onedark: 'One Dark', 'solarized-light': 'Solarized 浅色', 'solarized-dark': 'Solarized 深色' };
  function applyTheme(name, save) {
    if (!THEMES[name]) name = 'light';
    document.documentElement.setAttribute('data-theme', name);
    if (save !== false) { try { localStorage.setItem('cpa_theme', name); } catch (e) { /* ignore */ } }
    var sel = document.getElementById('themeSel');
    if (sel && sel.value !== name) sel.value = name;
  }
  function initTheme() {
    var cur = 'light';
    try {
      cur = localStorage.getItem('cpa_theme') || document.documentElement.getAttribute('data-theme') || 'light';
    } catch (e) { /* ignore */ }
    if (!THEMES[cur]) cur = 'light';
    applyTheme(cur, false);
    var sel = document.getElementById('themeSel');
    if (sel) sel.addEventListener('change', function () { applyTheme(sel.value, true); });
  }
  function renderNavActive() {
    document.querySelectorAll('#nav button').forEach(function (x) { x.classList.toggle('active', x.dataset.view === S.view); });
  }
  function anyModalOpen() {
    return MODAL_ROOTS.some(function (id) { var el = document.getElementById(id); return el && el.innerHTML.trim().length > 0; });
  }
  function render() {
    if (S.view === 'practice') renderPracticeView();
    else if (S.view === 'drafts') renderDraftsView();
    else renderNotesView();
  }
  function bindTopbar() {
    initTheme();
    document.getElementById('nav').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]'); if (!b) return;
      if (draftFlush) { try { draftFlush(); } catch (err) { /* ignore */ } }
      S.view = b.dataset.view;
      S.selectedNoteId = null;
      PQ = null;
      renderNavActive();
      render();
    });
    document.getElementById('btnData').addEventListener('click', openDataPanel);
    document.getElementById('btnExport').addEventListener('click', exportBackup);
    document.getElementById('btnImport').addEventListener('click', importBackup);
    document.getElementById('btnSettings').addEventListener('click', openAiSettings);
    MODAL_ROOTS.forEach(function (id) { document.getElementById(id).addEventListener('click', onModalClick); });
    document.getElementById('content').addEventListener('click', function (e) {
      if (e.target.closest('.ac-list')) return;
      var t = e.target.closest('[data-subj]');
      if (t) showSubjectCard(t.dataset.subj);
    });
    document.addEventListener('mousedown', function (e) {
      document.querySelectorAll('.ac-list:not(.hidden)').forEach(function (l) {
        if (l.parentElement && !l.parentElement.contains(e.target)) l.classList.add('hidden');
      });
    }, true);
    // 草稿本粘贴（图片/文字）统一在 document 分发：焦点在页面空白处也能触发；弹层打开时不抢
    document.addEventListener('paste', function (e) {
      if (e.defaultPrevented || !draftPasteHandler) return;
      if (anyModalOpen()) return;
      draftPasteHandler(e);
    });
    window.addEventListener('blur', function () { if (dirty) flushSave(); });
    window.addEventListener('beforeunload', function () {
      if (draftFlush) { try { draftFlush(); } catch (e) { /* ignore */ } }
      if (dirty) flushSave();
    });
    if (window.cpaAPI && window.cpaAPI.onMenu) {
      window.cpaAPI.onMenu('export', exportBackup);
      window.cpaAPI.onMenu('import', importBackup);
    }
  }
  function applyLoaded(res) {
    var d = res.data || {};
    S.notes = (d.notes || []).map(function (n) { if (!n.lib) n.lib = 'my'; return n; });
    S.subjects = (d.subjects || []).map(function (s) { if (!s.py) s.py = window.toPinyinInitials(s.name); return s; });
    S.userChapters = (d.userChapters || []).map(function (c) { if (!c.lib) c.lib = 'my'; return c; });
    S.drafts = d.drafts || [];
    S.meta.filePath = res.filePath || '';
    S.meta.savedAt = res.savedAt || 0;
    S.expanded = {};
    S.filter = { chapterId: 'all', kpId: 'all', tag: 'all', mastered: 'all', q: '' };
    S.selectedNoteId = null;
    rebuildChapters();
    updateDataBadge('saved');
  }
  function showFatal(msg) {
    var c = document.getElementById('content');
    c.innerHTML = '<div class="fatal"><div style="font-size:16px;font-weight:600;margin-bottom:10px;color:var(--debit)">无法打开数据</div><div>' + esc(msg) + '</div><div style="margin-top:16px"><button class="btn primary" id="fatalRetry">重试</button></div></div>';
    var b = document.getElementById('fatalRetry');
    if (b) b.addEventListener('click', function () { location.reload(); });
    updateDataBadge('error');
  }
  async function init() {
    bindTopbar();
    initFilePicker();
    // 主进程关闭窗口前会调用：把防抖中的输入也立刻落盘
    window.__flushNow = async function () {
      if (draftFlush) { try { draftFlush(); } catch (e) { /* ignore */ } }
      await flushSave();
      if (dirty) { await new Promise(function (r) { setTimeout(r, 150); }); await flushSave(); }
      return true;
    };
    var q = new URLSearchParams(location.search);
    if (q.get('view') === 'drafts') S.view = 'drafts';
    renderNavActive();
    try {
      var res = await window.cpaAPI.loadData();
      if (!res || !res.ok) { showFatal((res && res.message) || '无法读取数据文件'); return; }
      applyLoaded(res);
      render();
      if (res.recoveredFromBackup) toast('数据文件损坏，已自动从备份恢复：' + res.recoveredFromBackup, true);
    } catch (e) {
      showFatal(e && e.message ? e.message : String(e));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
