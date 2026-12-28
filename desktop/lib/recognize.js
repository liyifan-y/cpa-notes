'use strict';
/**
 * 分录截图识别：调用 OpenAI 兼容的视觉模型（默认火山方舟豆包视觉模型），
 * 输出结构化 JSON：{ steps: [{ title, lines: [{ dir, subject, remark, amount }] }] }
 * 纯 Node 模块（不依赖 Electron），方便单测。
 */

const SYSTEM_PROMPT = [
  '你是会计分录识别助手。用户会给你一张包含会计分录的图片（可能来自教材、讲义、题库或手写笔记）。',
  '请忠实提取其中的分录，只输出一个 JSON 对象，不要输出任何解释文字、不要使用 Markdown 代码块。',
  '',
  '输出格式（严格按此结构）：',
  '{"steps":[{"title":"","lines":[{"dir":"借","subject":"","remark":"","amount":null}]}]}',
  '',
  '规则：',
  '1. 按图片中的先后顺序组织为 steps。出现“一、”“二、”“（1）”“（2）”“第1步”“①”等步骤分界时拆成多个 step，title 填该步骤的标题文字（没有就留空字符串）；图片里没有明显步骤时就只输出 1 个 step。',
  '2. “借：”下面连续的若干行都属于借方，“贷：”下面连续的若干行都属于贷方。一行也可以写成“借：科目 金额”或“贷：科目 金额”。“借/贷”兼容“借方/贷方”。dir 只能是 "借" 或 "贷"。',
  '3. subject 填会计科目全称，保留“——明细”写法（例如“应交税费——应交增值税（进项税额）”“应付债券——面值”“长期股权投资——投资成本”）。subject 里不要包含“借”“贷”“：”和金额。',
  '4. 科目后面用括号标注的“原因/说明”不属于科目名：把括号里的文字放到 remark（不要带括号），subject 只留科目本身。例如“管理费用（管理不善）” → subject="管理费用", remark="管理不善"；“原材料等（残料入库）” → subject="原材料", remark="残料入库”（去掉“等”字）；“营业外支出（非常损失）” → subject="营业外支出", remark="非常损失"。',
  '   但如果括号本身就是科目明细名称的一部分（前面有“——”明细科目时），必须保留在 subject 中、remark 留空。例如“应交税费——应交增值税（进项税额）”“其他权益工具投资（成本）”“交易性金融资产——公允价值变动”。',
  '5. amount 填数字：去掉千分位逗号、货币符号（¥/￥）和“元/万元”等文字，按原文数值填写，不要做单位换算；该行没有金额或图片里没有金额时填 null。“合计”“小计”“总计”行忽略，不要输出。',
  '6. 不要编造图片中不存在的科目、金额或行；文字不清时按最接近的字形识别，宁可保守。',
  '7. 与分录无关的题干、题号、页眉页脚、解析文字一律忽略。'
].join('\n');

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seed-2-2-turbo-261215';

function stripDataUrlPrefix(dataUrl) {
  var s = String(dataUrl || '');
  var m = s.match(/^data:([^;,]+)?(;[^,]*)?,/);
  if (m) return s; // 已经是 data URL：接口直接接受 data URL
  return 'data:image/png;base64,' + s;
}

function endpointOf(baseUrl) {
  var b = String(baseUrl || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(b)) return b;
  if (/\/v\d+$/.test(b)) return b + '/chat/completions';
  return b + '/chat/completions';
}

function isArkHost(url) {
  try { var h = new URL(url).hostname; return /(^|\.)(volces\.com|volcengine\.com)$/.test(h); } catch (e) { return false; }
}

function contentToText(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(function (c) {
      if (typeof c === 'string') return c;
      if (c && typeof c.text === 'string') return c.text;
      if (c && c.text && typeof c.text.value === 'string') return c.text.value;
      return '';
    }).join('');
  }
  return String(content);
}

function extractJson(text) {
  var t = String(text || '').trim();
  // 去掉 ```json ... ``` 包裹
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  var start = t.indexOf('{');
  var end = t.lastIndexOf('}');
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  try {
    return JSON.parse(t);
  } catch (e) {
    // 容错：去掉对象/数组结尾多余的逗号再试一次
    var fixed = t.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(fixed);
  }
}

function toAmount(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v).replace(/[,，\s]/g, '').replace(/[¥￥]/g, '').replace(/(万元|元|万)$/g, '');
  var n = parseFloat(s);
  return isNaN(n) ? null : n;
}

function normDir(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if (s === '贷' || s === '贷方' || s === 'credit' || s === 'cr' || s === 'c' || s === 'cr.' || s === 'credit.') return '贷';
  return '借';
}

function normalizeResult(obj) {
  var steps = [];
  if (obj && Array.isArray(obj.steps)) steps = obj.steps;
  else if (obj && Array.isArray(obj.lines)) steps = [{ title: '', lines: obj.lines }];
  else if (Array.isArray(obj)) steps = [{ title: '', lines: obj }];
  else if (obj && obj.data && Array.isArray(obj.data.steps)) steps = obj.data.steps;

  var out = [];
  steps.forEach(function (st) {
    st = st || {};
    var lines = Array.isArray(st.lines) ? st.lines : (Array.isArray(st.entries) ? st.entries : []);
    var ls = [];
    lines.forEach(function (l) {
      if (!l) return;
      var subject = String(l.subject == null ? '' : l.subject).trim();
      var remark = String(l.remark == null ? '' : l.remark).trim().replace(/^[（(]/, '').replace(/[）)]$/, '');
      var amount = toAmount(l.amount);
      if (!subject && amount == null) return;
      if (!subject) return;
      ls.push({ dir: normDir(l.dir), subject: subject, remark: remark, amount: amount });
    });
    if (ls.length) {
      var title = String(st.title == null ? '' : st.title).trim();
      // 去掉标题开头的“一、”“（1）”“1.”等编号
      title = title.replace(/^(?:第[一二三四五六七八九十\d]+步[：:、.\s]*|[一二三四五六七八九十]+[、.]\s*|[（(][一二三四五六七八九十\d]+[）)]\s*|\d+[、.．]\s*)/, '').trim();
      out.push({ title: title, lines: ls });
    }
  });
  return out;
}

/**
 * @param {object} o { dataUrl, ai:{apiKey,baseUrl,model}, timeoutMs }
 * @returns {Promise<{ok:boolean, steps?:Array, meta?:object, code?:string, message?:string}>}
 */
async function recognize(o) {
  o = o || {};
  var ai = o.ai || {};
  var apiKey = ai.apiKey || process.env.ARK_API_KEY || '';
  var baseUrl = ai.baseUrl || DEFAULT_BASE_URL;
  var model = ai.model || DEFAULT_MODEL;
  var timeoutMs = o.timeoutMs || 60000;
  var fetchImpl = o.fetchImpl || globalThis.fetch;

  if (!apiKey) {
    return { ok: false, code: 'NO_KEY', message: '尚未配置 API Key：请点右上角「识别设置」填写，或设置系统环境变量 ARK_API_KEY。' };
  }
  if (!o.dataUrl) return { ok: false, code: 'NO_IMAGE', message: '没有收到图片。' };

  var url = endpointOf(baseUrl);
  var imageUrl = stripDataUrlPrefix(o.dataUrl);
  var messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: '请识别这张图片中的会计分录，严格按要求的 JSON 结构输出。' },
        { type: 'image_url', image_url: { url: imageUrl } }
      ]
    }
  ];

  function buildBody(useThinking) {
    var body = { model: model, messages: messages, temperature: 0, max_tokens: 2048, stream: false };
    if (useThinking) body.thinking = { type: 'disabled' };
    return body;
  }

  async function callOnce(useThinking) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    try {
      var res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
        body: JSON.stringify(buildBody(useThinking)),
        signal: ctrl.signal
      });
      var text = await res.text();
      var data = null;
      try { data = JSON.parse(text); } catch (e) { /* 非 JSON 响应 */ }
      return { status: res.status, ok: res.ok, data: data, text: text };
    } finally {
      clearTimeout(timer);
    }
  }

  function friendlyHttpError(status, data, raw) {
    var msg = '';
    if (data && data.error) msg = data.error.message || data.error.code || JSON.stringify(data.error);
    else if (data && data.message) msg = data.message;
    if (status === 401 || status === 403) return 'API Key 无效或无权限（HTTP ' + status + '）。请到「识别设置」检查 Key。';
    if (status === 404) return '模型不存在或未开通：' + model + '（HTTP 404）。' + (msg ? ' ' + msg : '');
    if (status === 429) return '调用过于频繁或账户额度不足（HTTP 429）。' + (msg ? ' ' + msg : '');
    if (status >= 500) return '识别服务暂时不可用（HTTP ' + status + '），请稍后重试。';
    return '识别失败（HTTP ' + status + '）：' + (msg || String(raw || '').slice(0, 200) || '未知错误');
  }

  var t0 = Date.now();
  try {
    var useThinking = isArkHost(url); // 方舟豆包默认开启深度思考，关掉后 1~3 秒出结果
    var r1;
    try {
      r1 = await callOnce(useThinking);
    } catch (netErr) {
      // 偶发的连接超时/抖动：等半秒重试一次（自己设的整体超时不重试）
      if (netErr && (netErr.name === 'AbortError' || netErr.code === 'ABORT_ERR')) throw netErr;
      await new Promise(function (r) { setTimeout(r, 600); });
      r1 = await callOnce(useThinking);
    }
    // 若模型/网关不认识 thinking 参数（HTTP 400），去掉该参数重试一次
    if (!r1.ok && r1.status === 400 && useThinking) {
      var em = (r1.data && r1.data.error && (r1.data.error.message || r1.data.error.code)) || r1.text || '';
      if (/thinking|reasoning|unknown|unrecognized|invalid/i.test(String(em))) {
        r1 = await callOnce(false);
      }
    }
    if (!r1.ok) {
      return { ok: false, code: 'HTTP_' + r1.status, message: friendlyHttpError(r1.status, r1.data, r1.text) };
    }
    if (r1.data && r1.data.error) {
      return { ok: false, code: 'API_ERROR', message: '识别服务返回错误：' + (r1.data.error.message || JSON.stringify(r1.data.error)) };
    }
    var content = r1.data && r1.data.choices && r1.data.choices[0] && r1.data.choices[0].message ? r1.data.choices[0].message.content : '';
    var textOut = contentToText(content);
    if (!textOut.trim()) return { ok: false, code: 'EMPTY', message: '模型没有返回内容，请换一张更清晰的截图重试。' };
    var parsed;
    try {
      parsed = extractJson(textOut);
    } catch (e) {
      return { ok: false, code: 'BAD_JSON', message: '模型返回的不是有效 JSON，请重试一次。', raw: String(textOut).slice(0, 300) };
    }
    var steps = normalizeResult(parsed);
    if (!steps.length) return { ok: false, code: 'EMPTY', message: '图片里没有识别到会计分录，请确认截图内容是分录后重试。' };
    return { ok: true, steps: steps, meta: { model: model, ms: Date.now() - t0 } };
  } catch (err) {
    if (err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')) {
      return { ok: false, code: 'TIMEOUT', message: '识别超时（' + Math.round(timeoutMs / 1000) + ' 秒），请检查网络后重试。' };
    }
    var m = err && err.message ? err.message : String(err);
    var cause = err && err.cause && err.cause.code ? err.cause.code : '';
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket|network/i.test(m + ' ' + cause)) {
      return { ok: false, code: 'NETWORK', message: '网络不可用或无法连接识别服务（' + (cause || m) + '）。' };
    }
    return { ok: false, code: 'UNKNOWN', message: '识别出错：' + m };
  }
}

module.exports = {
  recognize: recognize,
  normalizeResult: normalizeResult,
  extractJson: extractJson,
  toAmount: toAmount,
  endpointOf: endpointOf,
  SYSTEM_PROMPT: SYSTEM_PROMPT
};
