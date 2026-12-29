'use strict';
/* 生成 driver-practice.js 所需的隔离数据文件：node test/fixture-practice.js <输出 JSON 路径> */
const fs = require('fs');
const path = require('path');

const out = process.argv[2];
if (!out) { console.error('用法：node test/fixture-practice.js <输出 JSON 路径>'); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true });
const subjects = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'preset-subjects.json'), 'utf8'));

const data = {
  subjects,
  userChapters: [
    { id: 'ch1', name: '存货', parentId: 'root', user: true, lib: 'my', order: 0 },
    { id: 'ch2', name: '固定资产', parentId: 'root', user: true, lib: 'my', order: 1 },
    { id: 'ch3', name: '无形资产', parentId: 'root', user: true, lib: 'my', order: 2 },
    { id: 'kp1', name: '外购', parentId: 'ch1', user: true, lib: 'my', order: 3 },
    { id: 'kp2', name: '自行建造', parentId: 'ch1', user: true, lib: 'my', order: 4 },
    { id: 'kp3', name: '后续支出', parentId: 'ch1', user: true, lib: 'my', order: 5 }
  ],
  notes: [
    {
      id: 'n1', title: '外购原材料', source: 'user', lib: 'my',
      scenario: '外购一批原材料，价款 100 万元、增值税 13 万元，以银行存款支付；随后验收入库。',
      memoryHint: '借原材料/进项税，贷银行存款',
      chapterId: 'ch1', kpId: 'kp1', tags: ['易错'], remark: '', relatedIds: [], image: null, mastered: false,
      steps: [
        { title: '购入', lines: [
          { dir: '借', subject: '原材料', remark: '', amount: 100 },
          { dir: '借', subject: '应交税费——应交增值税（进项税额）', remark: '', amount: 13 },
          { dir: '贷', subject: '银行存款', remark: '', amount: 113 }
        ] },
        { title: '入库', lines: [
          { dir: '借', subject: '库存商品', remark: '', amount: 100 },
          { dir: '贷', subject: '原材料', remark: '', amount: 100 }
        ] }
      ], createdAt: 1, updatedAt: 1
    },
    {
      id: 'n2', title: '固定资产盘亏', source: 'user', lib: 'my',
      scenario: '盘亏一台设备，净值 5 万元，转入待处理财产损溢。',
      memoryHint: '', chapterId: 'ch2', kpId: '', tags: ['重点'], remark: '', relatedIds: [], image: null, mastered: false,
      steps: [{ title: '', lines: [
        { dir: '借', subject: '待处理财产损溢', remark: '', amount: 5 },
        { dir: '贷', subject: '固定资产', remark: '', amount: 5 }
      ] }], createdAt: 2, updatedAt: 2
    },
    {
      id: 'n3', title: '尚未填写分录', source: 'user', lib: 'my',
      scenario: '空白笔记，不应出现在练习范围。',
      memoryHint: '', chapterId: 'ch1', kpId: 'kp2', tags: [], remark: '', relatedIds: [], image: null, mastered: false,
      steps: [], createdAt: 3, updatedAt: 3
    }
  ],
  drafts: []
};
fs.writeFileSync(out, JSON.stringify(data, null, 2), 'utf8');
console.log('fixture written:', out);
