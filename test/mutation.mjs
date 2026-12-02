// SPDX-License-Identifier: AGPL-3.0-only
// 派派 · 机械变异套件 —— 逐刺「删特性必红、复原必绿」的机器凭据
// 跑法：node test/mutation.mjs（全变异红→复原绿 exit 0）；node test/mutation.mjs --only=<变异ID>
// 每条变异：精确字符串替换（目标丢失/不唯一当场报错），跑 self-test 断红，复原跑 self-test 断绿。
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DISPATCH = join(ROOT, 'lib', 'dispatch.js');
const SERVER = join(ROOT, 'server.js');

// 每条 = 一个删除变异（回退修复点/删特性）。id → 刺ID 对照见「刺」字段。
const MUTATIONS = [
  {
    id: 'P1-锁', 刺: 'P1', file: DISPATCH,
    pairs: [{ find: 'fs.mkdirSync(lockPath); break;', replace: 'break;' }],
    说明: '删并发锁获取（临界区拆除）→ 并发用例必须红（同号双单/账库撕裂）',
  },
  {
    id: 'P2-幂等键', 刺: 'P2', file: DISPATCH,
    pairs: [{ find: "if (o.status === '完结') {", replace: 'if (false) {' }],
    说明: '删完结幂等键 → 重复收活幂等用例必须红',
  },
  {
    id: 'P2-终态闸', 刺: 'P2', file: DISPATCH,
    pairs: [{ find: "const TERMINAL = ['完结', 'rejected'];", replace: 'const TERMINAL = [];' }],
    说明: '删终态闸（完结/rejected 可再流转）→ 终态用例必须红',
  },
  {
    id: 'T1-全花名册', 刺: 'P3', file: DISPATCH,
    pairs: [{
      find: "const matched = roster().filter((w) => (need || []).every((c) => (w.capabilities || []).includes(c)));",
      replace: 'const matched = roster();',
    }],
    说明: '精确匹配换全花名册 → 能力匹配精确用例必须红',
  },
  {
    id: 'T2-keyref校验', 刺: 'P3', file: DISPATCH,
    pairs: [{ find: "if (key_ref != null && (typeof key_ref !== 'string' || !KEYREF_RE.test(key_ref))) {", replace: 'if (false) {' }],
    说明: '删 key_ref 指针形校验 → key_ref 形闸用例必须红',
  },
  {
    id: 'T3-三杀正文', 刺: 'P3', file: DISPATCH,
    pairs: [{ find: 'const pit = { at: now(), kill_cause, kill_root, kill_prevent, tag };', replace: 'const pit = { at: now(), tag };' }],
    说明: '删三杀正文持久化 → 三杀入 pits 用例必须红',
  },
  {
    id: 'T4-账行身份', 刺: 'P3', file: DISPATCH,
    pairs: [{ find: 'const row = { ts: now(), order_id, step, ...detail };', replace: 'const row = { ts: now(), ...detail };' }],
    说明: '删账行身份字段（order_id/step）→ 账行身份用例必须红',
  },
  {
    id: 'T5-MCP回执文本', 刺: 'P3', file: SERVER,
    pairs: [{ find: 'text: JSON.stringify(out, null, 2)', replace: "text: ''" }],
    说明: '删 MCP 回执文本 → 回执文本用例必须红',
  },
  {
    id: 'T6-逐项闸', 刺: 'P3', file: DISPATCH,
    pairs: [{ find: "if (!deliverables.every((d) => typeof d === 'string' && d.trim())) {", replace: 'if (false) {' }],
    说明: '删 deliverables 逐项非空闸 → 逐项非空用例必须红',
  },
  {
    id: 'T7-待核判级', 刺: 'P3', file: DISPATCH,
    pairs: [{ find: "status: conf >= 0.6 ? '完结' : '收活',", replace: "status: '完结'," }],
    说明: '删待核判级分支（0.3 也完结）→ 待核判级用例必须红',
  },
  {
    id: 'P4-字段回退同名', 刺: 'P4', file: DISPATCH,
    pairs: [{ find: 'note, route_note:', replace: 'note:' }],
    说明: 'route_note 回退同名 note（两层语义串台）→ 字段不串台用例必须红',
  },
  {
    id: 'P4-必填闸', 刺: 'P4', file: DISPATCH,
    pairs: [{ find: 'if (missing.length) {', replace: 'if (false) {' }],
    说明: '删 evidence/conclusion 必填闸 → 空承诺拒收用例必须红',
  },
  {
    id: 'P5-在册闸', 刺: 'P5', file: DISPATCH,
    pairs: [{ find: 'if (unmet.length && force !== true) {', replace: 'if (false) {' }],
    说明: '删在册/能力把关（不硬凑）→ 未入册拒派用例必须红',
  },
  {
    id: 'P6-UTC归一', 刺: 'P6', file: DISPATCH,
    pairs: [
      { find: 'd.getUTCFullYear()', replace: 'd.getFullYear()' },
      { find: 'd.getUTCMonth()', replace: 'd.getMonth()' },
      { find: 'd.getUTCDate()', replace: 'd.getDate()' },
    ],
    说明: '单号/账册日回退本地日（与行 ts UTC 跨日）→ 时基用例必须红',
  },
];

function runSelfTest() {
  const r = spawnSync(process.execPath, ['test/self-test.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
  return { code: r.status, tail: String(r.stdout || '').trim().split('\n').slice(-3).join(' | ') };
}

function applyMutation(m) {
  const src = readFileSync(m.file, 'utf8');
  let out = src;
  for (const p of m.pairs) {
    const n = out.split(p.find).length - 1;
    if (n === 0) throw new Error(`变异 ${m.id} 目标丢失（find 不存在，代码漂了）：${p.find.slice(0, 60)}`);
    if (n > 1) throw new Error(`变异 ${m.id} 目标不唯一（${n} 处），换更长锚点：${p.find.slice(0, 60)}`);
    out = out.replace(p.find, p.replace);
  }
  writeFileSync(m.file, out);
  return () => writeFileSync(m.file, src);
}

const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];
const list = only ? MUTATIONS.filter((m) => m.id === only) : MUTATIONS;
if (!list.length) { console.error(`无此变异 ${only}；在册：${MUTATIONS.map((m) => m.id).join(', ')}`); process.exit(2); }

console.log(`=== 派派机械变异套件：${list.length} 条（删特性必红→复原必绿）===`);
let bad = 0;
const rows = [];
for (const m of list) {
  console.log(`\n--- [${m.id}] ${m.刺} | ${m.说明}`);
  let restore;
  try { restore = applyMutation(m); } catch (e) { console.log('[变异套件失败]', e.message); bad += 1; rows.push({ m, red: '目标丢失', green: '-' }); continue; }
  let red, green;
  try {
    const r1 = runSelfTest();
    red = r1.code === 0 ? '绿（变异存活=失败）' : `红 exit=${r1.code} ✓`;
    console.log(`变异后 self-test：${red} ${r1.tail}`);
    if (r1.code === 0) bad += 1;
  } finally { restore(); }
  const r2 = runSelfTest();
  green = r2.code === 0 ? '绿 ✓' : `红（复原失败）exit=${r2.code}`;
  console.log(`复原后 self-test：${green} ${r2.tail}`);
  if (r2.code !== 0) bad += 1;
  rows.push({ m, red, green });
}

console.log('\n=== 变异对照行（刺ID | 回归测试命令 | 变异命令 | 变异后结果 | 复原后结果）===');
for (const { m, red, green } of rows) {
  console.log(`${m.刺} | node test/self-test.mjs | node test/mutation.mjs --only=${m.id} | ${red} | ${green}`);
}
console.log(`\n=== 变异套件：${list.length - bad}/${list.length} 条合格（变异红→复原绿）===`);
process.exit(bad ? 1 : 0);
