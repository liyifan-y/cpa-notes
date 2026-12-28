'use strict';
/* 用 Electron 自带 shell.writeShortcutLink 在桌面创建快捷方式（不依赖 WScript COM）
 * 用法：会计分录笔记.exe --driver=build/make-shortcut.js
 */
const path = require('path');
const { shell } = require('electron');

module.exports = async function ({ app }) {
  const desktop = app.getPath('desktop');
  const exeDir = path.dirname(app.getPath('exe'));
  const exe = path.join(exeDir, '会计分录笔记.exe');
  const icon = path.join(exeDir, 'resources', 'app', 'build', 'icon.ico');
  const lnk = path.join(desktop, '会计分录笔记.lnk');
  const ok = shell.writeShortcutLink(lnk, 'create', {
    target: exe,
    cwd: exeDir,
    icon: icon,
    iconIndex: 0,
    description: '会计分录笔记 · 笔记库 + 草稿本',
    appUserModelId: 'com.kuaijifenlu.notes.desktop'
  });
  console.log('SHORTCUT ' + JSON.stringify({ ok: ok, lnk: lnk, target: exe, icon: icon }));
  return ok ? 0 : 1;
};
