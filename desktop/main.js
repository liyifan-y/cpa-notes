'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { createStore } = require('./lib/data');
const { recognize } = require('./lib/recognize');

const APP_NAME = '会计分录笔记';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.kuaijifenlu.notes.desktop');

// 测试隔离用：允许把 userData 指到临时目录
if (process.env.CPA_DESKTOP_USERDATA) {
  app.setPath('userData', process.env.CPA_DESKTOP_USERDATA);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let store = null;

function getDefaultDataFile() {
  if (process.env.CPA_DESKTOP_DATA) return process.env.CPA_DESKTOP_DATA;
  if (app.isPackaged) {
    // 便携版：exe 位于 <项目>/桌面版/会计分录笔记/会计分录笔记.exe → 数据放 <项目>/桌面版数据/
    const projRoot = path.resolve(path.dirname(app.getPath('exe')), '..', '..');
    return path.join(projRoot, '桌面版数据', 'CPA笔记数据.json');
  }
  return path.resolve(__dirname, '..', '桌面版数据', 'CPA笔记数据.json');
}

function initStore() {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'preset-subjects.json'), 'utf8'));
  store = createStore({
    userDataDir: app.getPath('userData'),
    defaultDataFile: getDefaultDataFile(),
    seedSubjects: seed
  });
}

function createWindow(initialView) {
  const iconPath = path.join(__dirname, 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    title: APP_NAME,
    backgroundColor: '#f4f5f7',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  mainWindow.once('ready-to-show', function () { mainWindow.show(); });
  const q = initialView ? ('?view=' + encodeURIComponent(initialView)) : '';
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), q ? { search: q } : undefined);
  // 关闭窗口前先让渲染层把未落盘的内容存好（防抖中的输入也不会丢）
  let allowClose = false;
  mainWindow.on('close', function (e) {
    if (allowClose) return;
    e.preventDefault();
    let finished = false;
    const finish = function () {
      if (finished) return;
      finished = true;
      allowClose = true;
      if (mainWindow) mainWindow.close();
    };
    try {
      mainWindow.webContents.executeJavaScript('(window.__flushNow ? window.__flushNow() : true)', true)
        .catch(function () { /* ignore */ })
        .then(function () { setTimeout(finish, 200); });
    } catch (err) { finish(); }
    setTimeout(finish, 1200); // 兜底：无论怎样 1.2 秒内一定关闭
  });
  mainWindow.on('closed', function () { mainWindow = null; });
  return mainWindow;
}

function buildMenu() {
  const template = [
    {
      label: '文件(&F)',
      submenu: [
        { label: '导入备份…', click: function () { mainWindow && mainWindow.webContents.send('menu:import'); } },
        { label: '导出备份…', click: function () { mainWindow && mainWindow.webContents.send('menu:export'); } },
        { type: 'separator' },
        { label: '打开数据文件所在文件夹', click: function () { if (store) shell.showItemInFolder(store.dataFile()); } },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '编辑(&E)',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' }
      ]
    },
    {
      label: '视图(&V)',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '开发者工具', role: 'toggleDevTools' },
        { type: 'separator' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' }
      ]
    },
    {
      label: '帮助(&H)',
      submenu: [
        {
          label: '关于',
          click: function () {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于 ' + APP_NAME,
              message: APP_NAME + '  v' + app.getVersion(),
              detail: '笔记库 + 草稿本 桌面版\n数据文件：' + (store ? store.dataFile() : ''),
              buttons: ['好的']
            });
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  ipcMain.handle('app:info', function () {
    return { version: app.getVersion(), name: APP_NAME, dataFile: store.dataFile(), isPackaged: app.isPackaged };
  });

  ipcMain.handle('data:load', function () {
    try {
      return Object.assign({ ok: true }, store.loadData());
    } catch (e) {
      return { ok: false, code: e.code || 'LOAD_ERROR', message: e.message || String(e) };
    }
  });

  ipcMain.handle('data:save', function (_e, payload) {
    try {
      return store.saveData(payload);
    } catch (e) {
      return { ok: false, message: e && e.message ? e.message : String(e) };
    }
  });

  ipcMain.handle('data:backups', function () { return { ok: true, backups: store.listBackups() }; });
  ipcMain.handle('data:backupNow', function () { return store.backupNow(); });
  ipcMain.handle('data:restore', function (_e, name) { return store.restoreBackup(name); });

  ipcMain.handle('data:choose', async function () {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '选择数据文件',
      filters: [{ name: 'JSON 数据文件', extensions: ['json'] }],
      properties: ['openFile']
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return store.setDataFile(r.filePaths[0]);
  });

  ipcMain.handle('data:openFolder', function () {
    try { shell.showItemInFolder(store.dataFile()); return true; } catch (e) { return false; }
  });

  ipcMain.handle('data:export', async function (_e, payloadText) {
    const d = new Date();
    const pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    const def = '会计分录笔记-备份-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json';
    const r = await dialog.showSaveDialog(mainWindow, {
      title: '导出备份',
      defaultPath: path.join(path.dirname(store.dataFile()), def),
      filters: [{ name: 'JSON 数据文件', extensions: ['json'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(r.filePath, payloadText, 'utf8');
      return { ok: true, path: r.filePath };
    } catch (e) {
      return { ok: false, message: '导出失败：' + (e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('data:import', async function () {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: '导入备份',
      filters: [{ name: 'JSON 数据文件', extensions: ['json'] }],
      properties: ['openFile']
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return store.importFrom(r.filePaths[0]);
  });

  ipcMain.handle('ai:getPublic', function () { return store.getAiPublic(); });
  ipcMain.handle('ai:set', function (_e, patch) { return store.setAiConfig(patch); });
  ipcMain.handle('ai:recognize', async function (_e, dataUrl) {
    return await recognize({ dataUrl: dataUrl, ai: store.getAiRuntime() });
  });
}

function parseArgs() {
  const args = process.argv.slice(1);
  const out = {};
  args.forEach(function (a) {
    let m = a.match(/^--([a-zA-Z0-9-]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  });
  return out;
}

if (gotLock) {
  app.on('second-instance', function () {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(function () {
    initStore();
    registerIpc();
    buildMenu();
    const args = parseArgs();
    const win = createWindow(args.view || '');

    if (args.driver) {
      // 测试/自动化驱动：--driver=<js 文件路径>，导出 async function({app, win, store})
      win.webContents.once('did-finish-load', function () {
        setTimeout(async function () {
          try {
            const driver = require(path.resolve(args.driver));
            const code = await driver({ app: app, win: win, store: store });
            app.exit(typeof code === 'number' ? code : 0);
          } catch (e) {
            console.error('[driver failed]', e);
            app.exit(1);
          }
        }, 600);
      });
    } else if (args.shot) {
      // 快速截图：--shot=<png 路径>
      win.webContents.once('did-finish-load', function () {
        setTimeout(async function () {
          try {
            const img = await win.webContents.capturePage();
            fs.writeFileSync(path.resolve(args.shot), img.toPNG());
          } catch (e) { console.error(e); }
          app.exit(0);
        }, 1800);
      });
    }

    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow('');
    });
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
  });
}
