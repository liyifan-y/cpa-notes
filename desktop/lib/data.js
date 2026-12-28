'use strict';
/**
 * 数据仓库（纯 Node，不依赖 Electron，方便单测）
 * - 独立数据文件：默认 <项目>/桌面版数据/CPA笔记数据.json
 * - 配置：<userData>/config.json（数据文件路径、AI 识别设置）
 * - 写入：先写临时文件再原子替换；写前轮转备份（最多保留 15 份）
 */
const fs = require('fs');
const path = require('path');

const BACKUP_KEEP = 15;
const BACKUP_MIN_GAP = 90 * 1000; // 距上次备份不足 90 秒时不再重复备份

function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function stamp(d) {
  d = d || new Date();
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

function createStore(opts) {
  const userDataDir = opts.userDataDir;
  const defaultDataFile = opts.defaultDataFile;
  const seedSubjects = opts.seedSubjects || [];
  const configPath = path.join(userDataDir, 'config.json');

  function baseConfig() {
    return {
      dataFile: defaultDataFile,
      ai: {
        apiKey: '',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'doubao-seed-2-2-turbo-261215'
      },
      lastBackupAt: 0
    };
  }
  function readConfig() {
    var def = baseConfig();
    try {
      var c = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return Object.assign(def, c || {}, { ai: Object.assign(def.ai, (c && c.ai) || {}) });
    } catch (e) {
      return def;
    }
  }
  var config = readConfig();
  var lastKnownMtimeMs = 0;

  function writeConfig() {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  }

  function dataFile() { return config.dataFile; }
  function backupDir() { return path.join(path.dirname(config.dataFile), 'backups'); }
  function baseName() { return path.basename(config.dataFile, path.extname(config.dataFile)) || 'CPA笔记数据'; }

  function emptyPayload() {
    var subjects = seedSubjects.map(function (s) { return JSON.parse(JSON.stringify(s)); });
    return {
      app: 'cpa-notes', schema: 3, version: 1, profile: 'desktop',
      savedAt: Date.now(), exportedAt: new Date().toISOString(),
      notes: [], subjects: subjects, userChapters: [], drafts: []
    };
  }

  function normalizePayload(data) {
    var d = data && typeof data === 'object' ? data : {};
    var out = {
      app: 'cpa-notes', schema: 3, version: 1, profile: 'desktop',
      savedAt: d.savedAt || Date.now(),
      exportedAt: d.exportedAt || new Date().toISOString(),
      notes: Array.isArray(d.notes) ? d.notes : [],
      subjects: Array.isArray(d.subjects) ? d.subjects : [],
      userChapters: Array.isArray(d.userChapters) ? d.userChapters : [],
      drafts: Array.isArray(d.drafts) ? d.drafts : []
    };
    out.notes.forEach(function (n) { if (!n.lib) n.lib = 'my'; });
    out.userChapters.forEach(function (c) { if (!c.lib) c.lib = 'my'; });
    if (!out.subjects.length) out.subjects = emptyPayload().subjects;
    return out;
  }

  function ensureDataFile() {
    var f = dataFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (!fs.existsSync(f)) {
      fs.writeFileSync(f, JSON.stringify(emptyPayload(), null, 2), 'utf8');
      lastKnownMtimeMs = 0;
    }
  }

  function writeAtomic(payloadObj) {
    var f = dataFile();
    var dir = path.dirname(f);
    fs.mkdirSync(dir, { recursive: true });
    var text = JSON.stringify(payloadObj, null, 2);
    var tmp = path.join(dir, '.' + path.basename(f) + '.tmp-' + process.pid);
    try {
      fs.writeFileSync(tmp, text, 'utf8');
      fs.renameSync(tmp, f);
    } catch (e) {
      // 某些杀软会短暂锁文件：退化为直接写入
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e2) { /* ignore */ }
      fs.writeFileSync(f, text, 'utf8');
    }
    try { lastKnownMtimeMs = fs.statSync(f).mtimeMs; } catch (e3) { lastKnownMtimeMs = 0; }
  }

  function pruneBackups() {
    try {
      var dir = backupDir();
      if (!fs.existsSync(dir)) return;
      var prefix = baseName() + '_';
      var files = fs.readdirSync(dir).filter(function (n) { return n.indexOf(prefix) === 0 && n.slice(-5) === '.json'; });
      files.sort(); // 文件名含时间戳，升序=旧→新
      while (files.length > BACKUP_KEEP) {
        var old = files.shift();
        try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
  }

  function copyToBackup(suffix) {
    var f = dataFile();
    if (!fs.existsSync(f)) return null;
    var dir = backupDir();
    fs.mkdirSync(dir, { recursive: true });
    var name = baseName() + '_' + stamp() + (suffix || '') + '.json';
    fs.copyFileSync(f, path.join(dir, name));
    config.lastBackupAt = Date.now();
    writeConfig();
    pruneBackups();
    return name;
  }

  function listBackups() {
    var dir = backupDir();
    if (!fs.existsSync(dir)) return [];
    var out = [];
    fs.readdirSync(dir).forEach(function (n) {
      if (n.slice(-5) !== '.json') return;
      try {
        var st = fs.statSync(path.join(dir, n));
        out.push({ name: n, size: st.size, at: st.mtimeMs });
      } catch (e) { /* ignore */ }
    });
    out.sort(function (a, b) { return b.at - a.at; });
    return out;
  }

  function loadData() {
    ensureDataFile();
    var f = dataFile();
    var text = fs.readFileSync(f, 'utf8');
    var data = null;
    var recoveredFrom = null;
    try {
      data = JSON.parse(text);
    } catch (e) {
      // 数据文件损坏：尝试从最近一份备份恢复
      var backups = listBackups();
      if (backups.length) {
        var latest = path.join(backupDir(), backups[0].name);
        try {
          data = JSON.parse(fs.readFileSync(latest, 'utf8'));
          recoveredFrom = backups[0].name;
          fs.copyFileSync(latest, f); // 用备份覆盖损坏文件
        } catch (e2) { data = null; }
      }
      if (!data) {
        var err = new Error('数据文件不是有效的 JSON，且没有可用备份：' + f);
        err.code = 'BAD_DATA_FILE';
        throw err;
      }
    }
    var out = normalizePayload(data);
    try { lastKnownMtimeMs = fs.statSync(f).mtimeMs; } catch (e4) { lastKnownMtimeMs = 0; }
    return {
      data: out,
      filePath: f,
      savedAt: out.savedAt || 0,
      recoveredFromBackup: recoveredFrom
    };
  }

  function sameContent(a, b) {
    return a === b;
  }

  function saveData(payload) {
    var f = dataFile();
    var notice = '';
    // 外部修改检测：文件在应用之外被改过 → 先把外部版本备份下来再覆盖
    try {
      if (fs.existsSync(f)) {
        var st = fs.statSync(f);
        if (lastKnownMtimeMs && st.mtimeMs && Math.abs(st.mtimeMs - lastKnownMtimeMs) > 1) {
          var extName = copyToBackup('_外部修改');
          if (extName) notice = '检测到数据文件在应用外被改动，已把外部版本另存为备份：' + extName;
        }
      }
    } catch (e) { /* ignore */ }

    // 轮转备份：已有内容且距上次备份超过间隔
    try {
      if (fs.existsSync(f) && fs.statSync(f).size > 2 && (Date.now() - (config.lastBackupAt || 0)) > BACKUP_MIN_GAP) {
        copyToBackup('');
      }
    } catch (e2) { /* ignore */ }

    var out = normalizePayload(payload);
    out.savedAt = Date.now();
    out.exportedAt = new Date().toISOString();
    writeAtomic(out);
    return { ok: true, savedAt: out.savedAt, filePath: f, notice: notice };
  }

  function backupNow() {
    var name = copyToBackup('');
    return { ok: true, name: name, backups: listBackups() };
  }

  function restoreBackup(name) {
    if (!name || name !== path.basename(name) || name.slice(-5) !== '.json') {
      return { ok: false, message: '备份文件名不合法' };
    }
    var src = path.join(backupDir(), name);
    if (!fs.existsSync(src)) return { ok: false, message: '备份文件不存在：' + name };
    try {
      var text = fs.readFileSync(src, 'utf8');
      JSON.parse(text); // 校验
      if (fs.existsSync(dataFile())) copyToBackup('_恢复前');
      fs.copyFileSync(src, dataFile());
      lastKnownMtimeMs = 0;
      var loaded = loadData();
      loaded.notice = '已恢复到备份：' + name;
      return Object.assign({ ok: true }, loaded);
    } catch (e) {
      return { ok: false, message: '恢复失败：' + (e && e.message ? e.message : e) };
    }
  }

  function setDataFile(newPath) {
    if (!newPath || typeof newPath !== 'string') return { ok: false, message: '路径无效' };
    config.dataFile = newPath;
    writeConfig();
    lastKnownMtimeMs = 0;
    var loaded = loadData();
    return Object.assign({ ok: true }, loaded);
  }

  function getAiRuntime() {
    var envKey = process.env.ARK_API_KEY || '';
    var cfgKey = (config.ai && config.ai.apiKey) || '';
    return {
      apiKey: cfgKey || envKey,
      keySource: cfgKey ? 'config' : (envKey ? 'env' : 'none'),
      baseUrl: (config.ai && config.ai.baseUrl) || 'https://ark.cn-beijing.volces.com/api/v3',
      model: (config.ai && config.ai.model) || 'doubao-seed-2-2-turbo-261215'
    };
  }
  function maskKey(k) {
    if (!k) return '';
    if (k.length <= 8) return '****';
    return k.slice(0, 4) + '****' + k.slice(-4);
  }
  function getAiPublic() {
    var rt = getAiRuntime();
    var envKey = process.env.ARK_API_KEY || '';
    return {
      baseUrl: rt.baseUrl,
      model: rt.model,
      keySource: rt.keySource,
      hasKey: !!rt.apiKey,
      keyMasked: maskKey(rt.apiKey),
      envKeyMasked: envKey ? maskKey(envKey) : ''
    };
  }
  function setAiConfig(patch) {
    patch = patch || {};
    config.ai = config.ai || {};
    if (patch.clearKey) config.ai.apiKey = '';
    else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) config.ai.apiKey = patch.apiKey.trim();
    if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) config.ai.baseUrl = patch.baseUrl.trim();
    if (typeof patch.model === 'string' && patch.model.trim()) config.ai.model = patch.model.trim();
    writeConfig();
    return { ok: true, ai: getAiPublic() };
  }

  function exportTo(destPath, payloadObj) {
    try {
      var out = normalizePayload(payloadObj);
      out.exportedAt = new Date().toISOString();
      fs.writeFileSync(destPath, JSON.stringify(out, null, 2), 'utf8');
      return { ok: true, path: destPath };
    } catch (e) {
      return { ok: false, message: '导出失败：' + (e && e.message ? e.message : e) };
    }
  }
  function importFrom(srcPath) {
    try {
      var text = fs.readFileSync(srcPath, 'utf8');
      var data = JSON.parse(text);
      return { ok: true, data: normalizePayload(data), name: path.basename(srcPath) };
    } catch (e) {
      return { ok: false, message: '导入失败：' + (e && e.message ? e.message : e) };
    }
  }

  return {
    dataFile: dataFile,
    backupDir: backupDir,
    loadData: loadData,
    saveData: saveData,
    backupNow: backupNow,
    listBackups: listBackups,
    restoreBackup: restoreBackup,
    setDataFile: setDataFile,
    getAiRuntime: getAiRuntime,
    getAiPublic: getAiPublic,
    setAiConfig: setAiConfig,
    exportTo: exportTo,
    importFrom: importFrom
  };
}

module.exports = { createStore: createStore, stamp: stamp };
