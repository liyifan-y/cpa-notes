'use strict';
/* 验证打包后的 exe 能正常启动、渲染，且默认数据路径正确 */
const fs = require('fs');
const path = require('path');
module.exports = async function ({ app, win, store }) {
  const outDir = process.env.CPA_UI_OUT;
  fs.mkdirSync(outDir, { recursive: true });
  await new Promise(function (r) { setTimeout(r, 1500); });
  const info = {
    isPackaged: app.isPackaged,
    exe: app.getPath('exe'),
    userData: app.getPath('userData'),
    dataFile: store.dataFile(),
    exists: fs.existsSync(store.dataFile()),
    subjects: store.loadData().data.subjects.length
  };
  console.log('PACKAGED_INFO ' + JSON.stringify(info));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, 'p01-packaged.png'), img.toPNG());
  return 0;
};
