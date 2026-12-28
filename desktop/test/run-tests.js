'use strict';
/* 数据层 + 识别后处理的离线单测：node test/run-tests.js */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { createStore } = require('../lib/data');
const rec = require('../lib/recognize');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log('  ok  ' + name); passed++; }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e)); failed++; }
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cpa-desktop-test-'));
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'preset-subjects.json'), 'utf8'));

function newStore(tag) {
  const dir = path.join(tmpRoot, tag);
  fs.mkdirSync(dir, { recursive: true });
  return createStore({
    userDataDir: path.join(dir, 'userData'),
    defaultDataFile: path.join(dir, '桌面版数据', 'CPA笔记数据.json'),
    seedSubjects: seed
  });
}

(async function main() {
  await test('首次 loadData 自动建文件并写入 153 个预置科目', function () {
    const st = newStore('basic');
    const r = st.loadData();
    assert.ok(fs.existsSync(r.filePath));
    assert.strictEqual(r.data.subjects.length, 153);
    assert.strictEqual(r.data.notes.length, 0);
    assert.strictEqual(r.data.drafts.length, 0);
  });

  await test('saveData 保留 remark 字段并可被重新读出', function () {
    const st = newStore('remark');
    st.loadData();
    const note = { id: 'u_1', source: 'user', lib: 'my', chapterId: 'ch1', kpId: '', tags: ['易错'], scenario: '测试场景', memoryHint: '', remark: '整题备注', steps: [{ title: '步骤一', lines: [{ dir: '借', subject: '管理费用', remark: '管理不善', amount: 12 }, { dir: '贷', subject: '银行存款', remark: '', amount: 12 }] }], relatedIds: [], image: null, mastered: true, createdAt: 1, updatedAt: 2 };
    const draft = { id: 'dft_1', title: '草稿 1', steps: [{ title: '', lines: [{ dir: '借', subject: '资产减值损失', remark: '', amount: null }, { dir: '贷', subject: '管理费用', remark: '管理不善', amount: null }] }], createdAt: 1, updatedAt: 2 };
    const r = st.saveData({ notes: [note], subjects: st.loadData().data.subjects, userChapters: [{ id: 'ch1', name: '我的章节', parentId: 'root', user: true, lib: 'my' }], drafts: [draft] });
    assert.strictEqual(r.ok, true);
    const r2 = st.loadData();
    assert.strictEqual(r2.data.notes.length, 1);
    assert.strictEqual(r2.data.notes[0].steps[0].lines[0].remark, '管理不善');
    assert.strictEqual(r2.data.notes[0].steps[0].lines[0].amount, 12);
    assert.strictEqual(r2.data.drafts.length, 1);
    assert.strictEqual(r2.data.drafts[0].steps[0].lines[1].remark, '管理不善');
    assert.strictEqual(r2.data.userChapters[0].lib, 'my');
  });

  await test('写入前生成轮转备份，最多保留 15 份', function () {
    const st = newStore('backup');
    st.loadData();
    const data = st.loadData().data;
    st.saveData(data);
    const bdir = path.join(path.dirname(st.dataFile()), 'backups');
    assert.ok(fs.existsSync(bdir));
    for (let i = 1; i <= 20; i++) {
      fs.writeFileSync(path.join(bdir, 'CPA笔记数据_202001' + (i < 10 ? '01-0' + i : '02-' + i) + '0000.json'), '{}');
    }
    st.backupNow();
    const names = fs.readdirSync(bdir).filter(function (n) { return n.slice(-5) === '.json'; });
    assert.ok(names.length <= 15, '备份数量应 <= 15，实际 ' + names.length);
    const list = st.listBackups();
    assert.ok(list.length >= 1);
    assert.ok(list[0].name.indexOf('CPA笔记数据_') === 0);
  });

  await test('restoreBackup 恢复历史版本并先备份当前', function () {
    const st = newStore('restore');
    st.loadData();
    st.saveData({ notes: [{ id: 'old', lib: 'my', steps: [] }], subjects: st.loadData().data.subjects, userChapters: [], drafts: [] });
    const bk = st.backupNow();
    st.saveData({ notes: [{ id: 'new', lib: 'my', steps: [] }], subjects: st.loadData().data.subjects, userChapters: [], drafts: [] });
    assert.strictEqual(st.loadData().data.notes[0].id, 'new');
    const r = st.restoreBackup(bk.name);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.data.notes[0].id, 'old');
    assert.ok(st.listBackups().some(function (b) { return b.name.indexOf('_恢复前') > 0; }));
    assert.strictEqual(st.restoreBackup('../evil.json').ok, false);
  });

  await test('数据文件被外部改动：保存时另存外部版本为备份并提示', async function () {
    const st = newStore('external');
    const subs = st.loadData().data.subjects;
    const st2 = createStore({ userDataDir: path.join(tmpRoot, 'external', 'userData2'), defaultDataFile: st.dataFile(), seedSubjects: seed });
    st.saveData({ notes: [], subjects: subs, userChapters: [], drafts: [] });
    await new Promise(function (r) { setTimeout(r, 40); });
    st2.saveData({ notes: [{ id: 'external-note', lib: 'my', steps: [] }], subjects: subs, userChapters: [], drafts: [] });
    await new Promise(function (r) { setTimeout(r, 40); });
    const r = st.saveData({ notes: [{ id: 'mine', lib: 'my', steps: [] }], subjects: subs, userChapters: [], drafts: [] });
    assert.ok(r.notice && r.notice.indexOf('外部') >= 0, '应提示外部修改：' + r.notice);
    const ext = st.listBackups().filter(function (b) { return b.name.indexOf('_外部修改') > 0; });
    assert.ok(ext.length >= 1);
  });

  await test('数据文件损坏时自动从最近备份恢复', function () {
    const st = newStore('corrupt');
    st.loadData();
    st.saveData({ notes: [{ id: 'good', lib: 'my', steps: [] }], subjects: st.loadData().data.subjects, userChapters: [], drafts: [] });
    st.backupNow();
    st.saveData({ notes: [{ id: 'good2', lib: 'my', steps: [] }], subjects: st.loadData().data.subjects, userChapters: [], drafts: [] });
    fs.writeFileSync(st.dataFile(), '{ this is not json', 'utf8');
    const r = st.loadData();
    assert.ok(r.recoveredFromBackup, '应标记从备份恢复');
    assert.ok(Array.isArray(r.data.notes));
  });

  await test('AI 配置：环境变量兜底 + 设置覆盖 + 清除', function () {
    const st = newStore('ai');
    const old = process.env.ARK_API_KEY;
    process.env.ARK_API_KEY = 'ark-env-1234567890';
    let pub = st.getAiPublic();
    assert.strictEqual(pub.keySource, 'env');
    assert.strictEqual(pub.hasKey, true);
    assert.ok(pub.keyMasked.indexOf('****') > 0);
    assert.strictEqual(st.getAiRuntime().apiKey, 'ark-env-1234567890');
    st.setAiConfig({ apiKey: 'ark-cfg-abcdefgh', model: 'my-model', baseUrl: 'https://example.com/v1' });
    pub = st.getAiPublic();
    assert.strictEqual(pub.keySource, 'config');
    assert.strictEqual(pub.model, 'my-model');
    assert.strictEqual(st.getAiRuntime().apiKey, 'ark-cfg-abcdefgh');
    st.setAiConfig({ clearKey: true });
    pub = st.getAiPublic();
    assert.strictEqual(pub.keySource, 'env');
    if (old === undefined) delete process.env.ARK_API_KEY; else process.env.ARK_API_KEY = old;
  });

  await test('导出 / 导入备份', function () {
    const st = newStore('export');
    const data = st.loadData().data;
    const out = path.join(tmpRoot, 'export', 'bak.json');
    const r = st.exportTo(out, { notes: [{ id: 'x', lib: 'my', steps: [] }], subjects: data.subjects, userChapters: [], drafts: [] });
    assert.strictEqual(r.ok, true);
    const imp = st.importFrom(out);
    assert.strictEqual(imp.ok, true);
    assert.strictEqual(imp.data.notes[0].id, 'x');
  });

  await test('setDataFile 切换数据文件', function () {
    const st = newStore('switch');
    st.loadData();
    const other = path.join(tmpRoot, 'switch', '另一份数据.json');
    const r = st.setDataFile(other);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(st.dataFile(), other);
    assert.ok(fs.existsSync(other));
    assert.strictEqual(r.data.subjects.length, 153);
  });

  /* ---------------- 识别模块（离线部分） ---------------- */
  await test('extractJson 处理代码块包裹 / 前后说明文字 / 尾逗号', function () {
    assert.deepStrictEqual(rec.extractJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepStrictEqual(rec.extractJson('识别结果：{"a":[1,2,],} 以上'), { a: [1, 2] });
  });

  await test('normalizeResult 规整方向 / 金额 / 过滤空行', function () {
    const steps = rec.normalizeResult({
      steps: [{
        title: ' 步骤一 ', lines: [
          { dir: '借方', subject: ' 管理费用 ', remark: '（管理不善）', amount: '1,234.50' },
          { dir: 'credit', subject: '银行存款', amount: '¥1234.5元' },
          { dir: '借', subject: '', amount: null },
          { dir: '借', subject: '未填金额的科目', amount: '' }
        ]
      }]
    });
    assert.strictEqual(steps.length, 1);
    assert.strictEqual(steps[0].title, '步骤一');
    assert.strictEqual(steps[0].lines[0].remark, '管理不善');
    assert.strictEqual(steps[0].lines[0].amount, 1234.5);
    assert.strictEqual(steps[0].lines[1].dir, '贷');
    assert.strictEqual(steps[0].lines[1].amount, 1234.5);
    assert.strictEqual(steps[0].lines.length, 3);
    assert.strictEqual(steps[0].lines[2].amount, null);
  });

  await test('endpointOf 拼接 /chat/completions', function () {
    assert.strictEqual(rec.endpointOf('https://ark.cn-beijing.volces.com/api/v3'), 'https://ark.cn-beijing.volces.com/api/v3/chat/completions');
    assert.strictEqual(rec.endpointOf('https://ark.cn-beijing.volces.com/api/v3/'), 'https://ark.cn-beijing.volces.com/api/v3/chat/completions');
    assert.strictEqual(rec.endpointOf('https://x.com/v1/chat/completions'), 'https://x.com/v1/chat/completions');
  });

  await test('recognize 无 Key 返回 NO_KEY', async function () {
    const old = process.env.ARK_API_KEY;
    delete process.env.ARK_API_KEY;
    try {
      const r = await rec.recognize({ dataUrl: 'data:image/png;base64,AAAA', ai: { apiKey: '' } });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.code, 'NO_KEY');
    } finally { if (old !== undefined) process.env.ARK_API_KEY = old; }
  });

  await test('recognize 网络错误返回友好中文提示', async function () {
    const r = await rec.recognize({
      dataUrl: 'data:image/png;base64,AAAA', ai: { apiKey: 'k', baseUrl: 'https://127.0.0.1:9/v1', model: 'm' }, timeoutMs: 3000,
      fetchImpl: async function () { const e = new Error('fetch failed'); e.cause = { code: 'ECONNREFUSED' }; throw e; }
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'NETWORK');
    assert.ok(r.message.indexOf('网络') >= 0);
  });

  await test('recognize 401 给出 Key 提示', async function () {
    const r = await rec.recognize({
      dataUrl: 'data:image/png;base64,AAAA', ai: { apiKey: 'k', baseUrl: 'https://example.com/v1', model: 'm' }, timeoutMs: 3000,
      fetchImpl: async function () { return { ok: false, status: 401, text: async function () { return '{"error":{"message":"bad key"}}'; } }; }
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'HTTP_401');
    assert.ok(r.message.indexOf('API Key') >= 0);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  process.exit(failed ? 1 : 0);
})();
