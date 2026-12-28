'use strict';
/* 用真实图片调用识别接口（联调用）：node test/live-recognize.js <图片路径> [模型] */
const fs = require('fs');
const path = require('path');
const { recognize } = require('../lib/recognize');

(async function () {
  const imgPath = process.argv[2];
  const model = process.argv[3] || 'doubao-seed-2-2-turbo-261215';
  if (!imgPath) { console.error('用法: node test/live-recognize.js <图片路径> [模型]'); process.exit(2); }
  const ext = path.extname(imgPath).slice(1).toLowerCase();
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  const dataUrl = 'data:' + mime + ';base64,' + fs.readFileSync(imgPath).toString('base64');
  const t0 = Date.now();
  const res = await recognize({
    dataUrl: dataUrl,
    ai: { apiKey: process.env.ARK_API_KEY || '', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: model },
    timeoutMs: 60000
  });
  console.log('elapsed', Date.now() - t0, 'ms');
  console.log(JSON.stringify(res, null, 2));
})();
