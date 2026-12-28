/**
 * 从原网页版 index.html 中抽取「拼音首字母映射 + 预置科目库」两段，
 * 生成 renderer/preset.js 与 lib/preset-subjects.json（避免手抄出错）。
 * 用法：node build/extract-presets.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..', '..');
const htmlPath = path.join(root, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

// 1) 拼音块：从“// 汉字 -> 拼音首字母”到“// 预置 CPA 会计章节框架”之前
const pyStart = html.indexOf('// 汉字 -> 拼音首字母');
const pyEnd = html.indexOf('// 预置 CPA 会计章节框架');
if (pyStart < 0 || pyEnd < 0 || pyEnd <= pyStart) throw new Error('未找到拼音块');
let pinyinChunk = html.slice(pyStart, pyEnd);
const scriptClose = pinyinChunk.indexOf('</script>');
if (scriptClose >= 0) pinyinChunk = pinyinChunk.slice(0, scriptClose); // 去掉尾部 </script><script>
pinyinChunk = pinyinChunk.trim();

// 2) 科目数组：用沙箱执行拿到真实对象，再序列化成 JSON
const subjStart = html.indexOf('window.PRESET_SUBJECTS = [');
const subjEndMark = '];';
const subjEnd = html.indexOf('\n' + subjEndMark, subjStart);
if (subjStart < 0 || subjEnd < 0) throw new Error('未找到 PRESET_SUBJECTS');
const subjChunk = html.slice(subjStart, subjEnd + subjEndMark.length);

const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(subjChunk, sandbox, { timeout: 5000 });
const subjects = sandbox.window.PRESET_SUBJECTS;
if (!Array.isArray(subjects) || !subjects.length) throw new Error('PRESET_SUBJECTS 抽取失败');

// 生成 renderer/preset.js
const out = [];
out.push('/* 由 build/extract-presets.js 从 ../index.html 自动生成，请勿手改 */');
out.push(pinyinChunk);
out.push('');
out.push('window.PRESET_SUBJECTS = ' + JSON.stringify(subjects) + ';');
out.push('');
const rendererDir = path.resolve(__dirname, '..', 'renderer');
fs.writeFileSync(path.join(rendererDir, 'preset.js'), out.join('\n'), 'utf8');

// 生成 lib/preset-subjects.json（主进程首次建库时写入）
const libDir = path.resolve(__dirname, '..', 'lib');
fs.mkdirSync(libDir, { recursive: true });
fs.writeFileSync(path.join(libDir, 'preset-subjects.json'), JSON.stringify(subjects, null, 1), 'utf8');

console.log('preset.js ok, subjects =', subjects.length, ', pinyin chars =', Object.keys(pinyinChunk).length);
