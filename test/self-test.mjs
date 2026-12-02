// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 任世燎
// 派派 · 自测台 —— 四步一扇门状态机 + key 红线 + MCP 真跑 + 并发/时基/把关
// 跑法：node test/self-test.mjs（全绿 exit 0）；每测注明它锁住的特性（变异红点见 test/mutation.mjs）
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createDispatch } = require('../lib/dispatch.js');

let pass = 0, fail = 0;
function T(name, fn) {
  return Promise.resolve().then(fn).then(() => { pass += 1; console.log('[PASS]', name); })
    .catch((e) => { fail += 1; console.log('[FAIL]', name, '→', String(e.message || e).slice(0, 200)); });
}

const dir = mkdtempSync(join(tmpdir(), 'dispatch-test-'));
const eng = createDispatch({ dir });
const ledgerRows = () => { try { return readFileSync(eng.ledgerFile(), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

// 锁：能力匹配精确（T1 变异「精确匹配换全花名册」必红）＋字段不串台（P4 变异「route_note 回退同名」必红）
await T('查册→建单：能力匹配精确/无人能办如实报/字段不串台', () => {
  eng.enroll({ name: 'gh', capabilities: ['git.pr.open'] });
  eng.enroll({ name: 'other', capabilities: ['cooking'] });
  const r = eng.register({ task: '开 PR', need: ['git.pr.open'], note: '客户原话A' });
  assert.deepEqual(r.matched_workers, ['gh'], '精确匹配：只许能力命中的入匹配名单');
  assert.equal(r.note, '客户原话A', '入参 note 原样回显，不被路由结论覆盖');
  assert.equal(r.route_note, '在局可派', '路由结论只走 route_note');
  const r2 = eng.register({ task: '飞天', need: ['飞天'], note: '客户原话B' });
  assert.deepEqual(r2.matched_workers, [], '无人能办时匹配名单必须为空');
  assert.ok(r2.route_note.includes('局里无人能办'), '无人能办如实报（route_note）');
  assert.equal(r2.note, '客户原话B', 'note 不串台');
});

// 锁：key_ref 指针形闸（T2 变异「删 key_ref 校验」必红）＋调令 diao-ling/1 形
await T('派活：状态机 + 调令 diao-ling/1 + key_ref 指针形', () => {
  eng.enroll({ name: 'docx', capabilities: ['docx.write'] });
  const { order } = eng.register({ task: '写文档', need: ['docx.write'] });
  assert.throws(() => eng.assign({ order_id: order.order_id, worker: 'docx', key_ref: 'not-a-keyref' }), /keyref/, 'key_ref 只收 keyref:// 指针形');
  const a = eng.assign({ order_id: order.order_id, worker: 'docx', tools: ['docx.write'], key_ref: 'keyref://key/docx' });
  assert.equal(a.order.status, '派活');
  assert.equal(a.调令.schema, 'diao-ling/1');
  assert.equal(a.调令.via, 'mcp');
  assert.equal(a.调令.server, 'docx');
  assert.equal(a.调令.tool, 'write');
});

// 锁：明文 key 字段闸（红线，回文零原文）
await T('key 红线：明文 key 拒收（只收 key_ref）', () => {
  const { order } = eng.register({ task: '红线单' });
  assert.throws(() => eng.assign({ order_id: order.order_id, worker: 'x', key: 'ghp_abc123' }), /密钥不落/);
});

// 锁：收活必带件＋逐项非空（T6 变异「删逐项闸」必红）＋跳步闸＋承诺必填（P4 变异「删必填闸」必红）＋待核判级（T7 变异「删待核分支」必红）
await T('收活：必带件/逐项非空/不许跳步/承诺必填/待核判级', () => {
  const { order } = eng.register({ task: '收活单' });
  // 跳步：没派就收 → 拒
  let err0 = null;
  try { eng.collect({ order_id: order.order_id, deliverables: ['f.md'], evidence: 'e', conclusion: 'c' }); } catch (e) { err0 = e; }
  assert.ok(err0 instanceof Error && /没派过活/.test(err0.message));
  eng.enroll({ name: 'w1', capabilities: [] });
  eng.assign({ order_id: order.order_id, worker: 'w1' });
  // 派了但零件数 → 拒（收活必带件）
  let err = null;
  try { eng.collect({ order_id: order.order_id, deliverables: [] }); } catch (e) { err = e; }
  assert.ok(err instanceof Error && /收活必带件/.test(err.message));
  // 逐项非空字符串闸（空串/对象/数字拒收）
  assert.throws(() => eng.collect({ order_id: order.order_id, deliverables: [''], evidence: 'e', conclusion: 'c' }), /收活必带件/);
  // 承诺必填：evidence/conclusion 空 → 拒收并回明缺哪项
  let err2 = null;
  try { eng.collect({ order_id: order.order_id, deliverables: ['产物/f.md'], confidence: 0.9, evidence: '', conclusion: '' }); } catch (e) { err2 = e; }
  assert.ok(err2 instanceof Error && /缺项/.test(err2.message) && /evidence/.test(err2.message) && /conclusion/.test(err2.message), 'fail loudly 回明缺 evidence/conclusion');
  // 待核判级：置信度<0.6 → 收活（待核），不是完结
  const c = eng.collect({ order_id: order.order_id, deliverables: ['产物/f.md'], confidence: 0.3, evidence: 'sha256 对账', conclusion: '证据不足待核' });
  assert.equal(c.order.status, '收活');
  assert.ok(/待核/.test(c.verdict));
});

// 锁：收活死端显式回执（拒收必须回明当前态可走哪步）＋待核重提转移（P2③）
await T('状态机：收活死端显式回执 + 待核重提', () => {
  const o = eng.orders().find((x) => x.status === '收活');
  assert.ok(o, '前置：有一张待核单');
  let err = null;
  try { eng.assign({ order_id: o.order_id, worker: 'w1' }); } catch (e) { err = e; }
  assert.ok(err instanceof Error && /不能再派/.test(err.message) && /可走/.test(err.message), '死端拒收须回显式回执（当前态可走哪步）');
  const again = eng.collect({ order_id: o.order_id, deliverables: ['产物/f2.md'], confidence: 0.9, evidence: '补证对账', conclusion: '补齐证据，验收通过' });
  assert.equal(again.order.status, '完结', '待核重提：收活态合法再收');
});

// 锁：完结幂等键（P2①；变异「删幂等键」必红）——已完结再收活=幂等回执，不新增账行、不重复计数
await T('状态机：完结幂等（重复收活不重复计数）', () => {
  const o = eng.orders().find((x) => x.status === '完结');
  const rowsBefore = ledgerRows().length;
  const stepsBefore = o.steps.length;
  const r = eng.collect({ order_id: o.order_id, deliverables: ['again.md'], confidence: 0.9, evidence: 'e', conclusion: 'c' });
  assert.equal(r.idempotent, true, '已完结再收活回显式幂等回执');
  assert.equal(r.order.status, '完结');
  assert.equal(ledgerRows().length, rowsBefore, '幂等回执不新增账行');
  assert.equal(r.order.steps.length, stepsBefore, '幂等回执不重复计步');
});

// 锁：终态闸（P2②；变异「删终态闸」必红）——完结/rejected 不可再流转（防完结复活）
await T('状态机：终态不可再流转（完结/rejected）', () => {
  const done = eng.orders().find((x) => x.status === '完结');
  assert.throws(() => eng.pitflow({ order_id: done.order_id, kill_cause: 'a', kill_root: 'b', kill_prevent: 'c' }), /终态不可再流转/, '完结后回流复活必须拒');
  assert.throws(() => eng.assign({ order_id: done.order_id, worker: 'w1' }), /终态不可再流转/);
  // 拒绝终态：pitflow reject:true → rejected，终态不可再流转
  const { order } = eng.register({ task: '拒单' });
  eng.enroll({ name: 'w2', capabilities: [] });
  eng.assign({ order_id: order.order_id, worker: 'w2' });
  const p = eng.pitflow({ order_id: order.order_id, kill_cause: '因', kill_root: '根', kill_prevent: '防', tag: '拒', reject: true });
  assert.equal(p.order.status, 'rejected');
  assert.throws(() => eng.assign({ order_id: order.order_id, worker: 'w2' }), /终态不可再流转/);
  assert.throws(() => eng.pitflow({ order_id: order.order_id, kill_cause: 'a', kill_root: 'b', kill_prevent: 'c' }), /终态不可再流转/);
  assert.throws(() => eng.collect({ order_id: order.order_id, deliverables: ['x.md'], evidence: 'e', conclusion: 'c' }), /终态不可再流转/);
});

// 锁：三杀正文持久化（T3 变异「删三杀正文持久化」必红）——pits 里杀因/杀根/杀复发原样在案
await T('坑账回流：三杀缺项拒收，三杀正文入 pits', () => {
  const { order } = eng.register({ task: '回流单' });
  assert.throws(() => eng.pitflow({ order_id: order.order_id, kill_cause: 'a' }), /三杀缺项/);
  const p = eng.pitflow({ order_id: order.order_id, kill_cause: '因', kill_root: '根', kill_prevent: '防', tag: '测试' });
  assert.equal(p.order.status, '回流');
  assert.equal(p.order.pits.length, 1);
  assert.equal(p.order.pits[0].kill_cause, '因', '杀因入 pits 原文');
  assert.equal(p.order.pits[0].kill_root, '根', '杀根入 pits 原文');
  assert.equal(p.order.pits[0].kill_prevent, '防', '杀复发入 pits 原文');
  assert.equal(p.order.pits[0].tag, '测试');
  // 回流后可再派
  const again = eng.assign({ order_id: order.order_id, worker: 'w2' });
  assert.equal(again.order.status, '派活');
});

// 锁：账行身份字段（T4 变异「删账行身份字段」必红）——每行带 order_id+step
await T('执行账：每步各有账行 + 账行身份字段', () => {
  const rows = ledgerRows();
  const steps = new Set(rows.map((r) => r.step));
  assert.ok(steps.has('查册/建单') && steps.has('派活') && steps.has('收活') && steps.has('坑账回流') && steps.has('花名册登记'));
  assert.ok(rows.length >= 8);
  for (const [i, r] of rows.entries()) {
    assert.ok(typeof r.order_id === 'string' && r.order_id.length > 0, `账行 ${i} 缺 order_id 身份字段`);
    assert.ok(typeof r.step === 'string' && r.step.length > 0, `账行 ${i} 缺 step 身份字段`);
  }
});

// 锁：派活把关（P5；变异「删在册校验」必红）——未入册/能力不匹配拒派（不硬凑），force 逃生口留痕
await T('派活把关：未入册/不匹配拒派，force 留痕', () => {
  const { order, route_note } = eng.register({ task: '飞天活', need: ['飞天'] });
  assert.ok(route_note.includes('局里无人能办'), '前置：局里无人能办');
  assert.throws(() => eng.assign({ order_id: order.order_id, worker: '未入册路人' }), /不硬凑/, '未入册派活必须拒');
  assert.throws(() => eng.assign({ order_id: order.order_id, worker: 'gh' }), /不硬凑/, '能力不匹配派活必须拒（在册也不许硬凑）');
  const rowsBefore = ledgerRows().length;
  const a = eng.assign({ order_id: order.order_id, worker: '未入册路人', force: true });
  assert.equal(a.order.status, '派活', 'force 逃生口放行');
  const row = ledgerRows()[ledgerRows().length - 1];
  assert.ok(String(row.force_note || '').includes('force 派册外'), 'force 必在账行留痕「force 派册外」');
  assert.ok(ledgerRows().length === rowsBefore + 1);
});

// 锁：并发临界区（P1；变异「删锁获取」必红）——双进程 register 无同号/无丢单，collect×pitflow 竞跑账/态一致
await T('并发：双进程 register 无同号无丢单 + collect×pitflow 竞跑账/态一致', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'dispatch-race-'));
  const dispatchPath = join(ROOT, 'lib', 'dispatch.js');
  // 双实例同目录写者互见（一致性冒烟）
  const ea = createDispatch({ dir: d2 });
  const eb = createDispatch({ dir: d2 });
  const ra = ea.register({ task: '实例A单' });
  const rb = eb.register({ task: '实例B单' });
  assert.notEqual(ra.order.order_id, rb.order.order_id, '双实例派号不许同号');
  assert.equal(eb.orders().length, 2, '双实例写者互见，无丢单');
  // 双进程并发 register：同刻起跑（就绪栅栏），每进程连注 5 单，断言无同号双单/无账库撕裂
  const childSrc = (tag) => `
const fs = require('fs');
const { createDispatch } = require(${JSON.stringify(dispatchPath)});
const [d, tag] = process.argv.slice(1);
fs.writeFileSync(d + '/ready-' + tag, '1');
const t0 = Date.now();
while (!fs.existsSync(d + '/go')) { if (Date.now() - t0 > 8000) process.exit(2); }
const eng = createDispatch({ dir: d });
const ids = [];
for (let i = 0; i < 5; i++) ids.push(eng.register({ task: '并发单-' + tag + '-' + i }).order.order_id);
console.log(JSON.stringify({ tag, ids }));
`;
  const kids = ['p1', 'p2'].map((tag) => new Promise((res) => {
    const k = spawn(process.execPath, ['-e', childSrc(tag), d2, tag]);
    let out = ''; k.stdout.on('data', (b) => out += b); k.stderr.on('data', (b) => out += b);
    k.on('exit', () => res(out));
  }));
  const t0 = Date.now();
  while (!(existsSync(join(d2, 'ready-p1')) && existsSync(join(d2, 'ready-p2')))) {
    if (Date.now() - t0 > 8000) throw new Error('并发栅栏超时');
  }
  writeFileSync(join(d2, 'go'), '1');
  const outs = await Promise.all(kids);
  const reports = outs.map((s) => { try { return JSON.parse(s.trim().split('\n').pop()); } catch { return { ids: [], raw: s.slice(0, 120) }; } });
  const raceIds = [...(reports[0].ids || []), ...(reports[1].ids || [])];
  assert.equal(raceIds.length, 10, '两进程各 5 回执齐: ' + JSON.stringify(reports));
  assert.equal(new Set(raceIds).size, 10, '并发 register 不许同号双单');
  const all = eb.orders();
  assert.equal(all.length, 12, '并发 10 单都落库，无丢单（账/库一致）');
  assert.equal(new Set(all.map((o) => o.order_id)).size, 12, '库内单号无重复');
  const regRows2 = (() => { try { return readFileSync(join(d2, `派单账-${raceIds[0].split('-')[1]}.jsonl`), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.step === '查册/建单'); } catch { return []; } })();
  assert.equal(regRows2.length, 12, '建单账行数=库内单数（禁账/库撕裂）');
  // collect × pitflow 竞跑：账/态一致（两写者不许撕裂）
  ea.enroll({ name: 'gh', capabilities: [] });
  const c = ea.register({ task: '竞跑单' });
  ea.assign({ order_id: c.order.order_id, worker: 'gh', tools: ['gh.x'] });
  const pitKid = new Promise((res) => {
    const k = spawn(process.execPath, ['-e', `
const { createDispatch } = require(${JSON.stringify(dispatchPath)});
const eng = createDispatch({ dir: process.argv[1] });
try { const p = eng.pitflow({ order_id: process.argv[2], kill_cause: 'c', kill_root: 'r', kill_prevent: 'p' }); console.log(JSON.stringify({ ok: true, status: p.order.status })); }
catch (e) { console.log(JSON.stringify({ ok: false, err: String(e.message).slice(0, 100) })); }
`, d2, c.order.order_id]);
    let out = ''; k.stdout.on('data', (b) => out += b); k.stderr.on('data', (b) => out += b);
    k.on('exit', () => res(out));
  });
  let colOk = false, colStatus = null;
  try { const r = ea.collect({ order_id: c.order.order_id, deliverables: ['x.md'], confidence: 0.9, evidence: 'e', conclusion: 'c' }); colOk = true; colStatus = r.order.status; } catch { colOk = false; }
  const pit = JSON.parse((await pitKid).trim().split('\n').pop());
  const okCount = (colOk ? 1 : 0) + (pit.ok ? 1 : 0);
  assert.ok(okCount <= 1, 'collect×pitflow 竞跑不许矛盾双成功: ' + JSON.stringify({ colOk, colStatus, pit }));
  const fin = ea.orders().find((o) => o.order_id === c.order.order_id);
  const crows = (() => { try { return readFileSync(join(d2, `派单账-${fin.order_id.split('-')[1]}.jsonl`), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.order_id === c.order.order_id); } catch { return []; } })();
  const hasPitRow = crows.some((r) => r.step === '坑账回流');
  const consistent = (hasPitRow && fin.status === '回流') || (!hasPitRow && fin.status === '完结') || (hasPitRow && fin.status === 'rejected');
  assert.ok(consistent, '账/态一致（禁账有回流、态无回流）: ' + JSON.stringify({ status: fin.status, steps: crows.map((r) => r.step) }));
  rmSync(d2, { recursive: true, force: true });
});

// 锁：MCP 回执文本（T5 变异「删 MCP 回执文本」必红）
await T('MCP 真跑：initialize → tools/list → 四步走一回', async () => {
  const child = spawn(process.execPath, [join(ROOT, 'server.js')], {
    env: { ...process.env, DISPATCH_DIR: dir }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const replies = new Map();
  let buf = '';
  child.stdout.on('data', (b) => {
    buf += b.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const m = JSON.parse(line);
      if (m.id !== undefined) replies.set(m.id, m);
    }
  });
  const rpc = (method, params, id) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  const wait = (id, ms = 8000) => new Promise((res, rej) => {
    const t0 = Date.now();
    const tick = setInterval(() => {
      if (replies.has(id)) { clearInterval(tick); res(replies.get(id)); }
      else if (Date.now() - t0 > ms) { clearInterval(tick); rej(new Error('RPC 超时 id=' + id)); }
    }, 25);
  });

  rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'self-test', version: '0' } }, 1);
  const init = await wait(1);
  assert.equal(init.result.serverInfo.name, 'dispatch');

  rpc('tools/list', {}, 2);
  const list = await wait(2);
  assert.equal(list.result.tools.length, 8);

  rpc('tools/call', { name: 'roster_enroll', arguments: { name: 'demo', capabilities: ['mcp'] } }, 21);
  await wait(21);

  rpc('tools/call', { name: 'dispatch_register', arguments: { task: 'MCP 四步真跑', need: ['mcp'], note: '原备注X' } }, 3);
  const reg = await wait(3);
  const oid = reg.result.structuredContent.order.order_id;
  assert.ok(reg.result.content[0].text.includes(oid), 'MCP 回执文本须含回执正文（order_id 在文）');
  assert.equal(reg.result.structuredContent.route_note, '在局可派');
  assert.equal(reg.result.structuredContent.note, '原备注X');

  rpc('tools/call', { name: 'dispatch_assign', arguments: { order_id: oid, worker: 'demo', tools: ['demo.run'], key_ref: 'keyref://key/demo' } }, 4);
  const asg = await wait(4);
  assert.equal(asg.result.structuredContent.order.status, '派活');

  rpc('tools/call', { name: 'dispatch_collect', arguments: { order_id: oid, deliverables: ['out/report.md'], confidence: 0.8, evidence: 'MCP 真回', conclusion: '四步走通' } }, 5);
  const col = await wait(5);
  assert.equal(col.result.structuredContent.order.status, '完结');

  rpc('tools/call', { name: 'dispatch_collect', arguments: { order_id: oid, deliverables: [] } }, 6);
  const col2 = await wait(6);
  assert.equal(col2.result.isError, true, '零件拒收 fail loudly');

  rpc('tools/call', { name: 'dispatch_assign', arguments: { order_id: oid, worker: 'demo', key: 'sk-secret' } }, 7);
  const keyLeak = await wait(7);
  assert.equal(keyLeak.result.isError, true, '明文 key 拒收');
  assert.ok(!JSON.stringify(keyLeak).includes('sk-secret'), '错误回文零 key 原文');

  child.kill('SIGKILL');
});

// 锁：时基单轨（P6；变异「UTC 归一回退本地」必红）——固定跨午夜时刻，册名/单号/行 ts 同一日界
await T('时基单轨：跨午夜时刻册名/单号/行 ts 同日界', async () => {
  const dispatchPath = join(ROOT, 'lib', 'dispatch.js');
  const out = await new Promise((res) => {
    const k = spawn(process.execPath, ['-e', `
const fs = require('fs');
const path = require('path');
const { createDispatch } = require(${JSON.stringify(dispatchPath)});
const d = fs.mkdtempSync(require('os').tmpdir() + '/dispatch-tz-');
const results = [];
for (const iso of ['2026-03-09T16:30:00.000Z', '2026-03-09T17:30:00.000Z']) {
  const eng = createDispatch({ dir: d, now: () => iso });
  const r = eng.register({ task: '跨午夜单 ' + iso });
  const rows = fs.readFileSync(eng.ledgerFile(), 'utf8').trim().split('\\n').map((l) => JSON.parse(l));
  const row = rows.find((x) => x.order_id === r.order.order_id);
  results.push({
    idDay: r.order.order_id.split('-')[1],
    ledgerDay: path.basename(eng.ledgerFile()).split('-')[1].split('.')[0],
    tsDay: String(row.ts).slice(0, 10).replace(/-/g, ''),
    ts: row.ts,
  });
}
fs.rmSync(d, { recursive: true, force: true });
console.log(JSON.stringify(results));
`], { env: { ...process.env, TZ: 'Asia/Shanghai' } });
    let o = ''; k.stdout.on('data', (b) => o += b); k.stderr.on('data', (b) => o += b);
    k.on('exit', () => res(o));
  });
  const results = JSON.parse(out.trim().split('\n').pop());
  assert.equal(results.length, 2, '两个固定跨午夜时刻各出一行: ' + out.slice(0, 200));
  for (const r of results) {
    assert.equal(r.idDay, r.tsDay, `单号日 ${r.idDay} 必须等于行 ts UTC 日 ${r.tsDay}`);
    assert.equal(r.ledgerDay, r.tsDay, `账册日 ${r.ledgerDay} 必须等于行 ts UTC 日 ${r.tsDay}`);
  }
  assert.equal(results[0].idDay, results[1].idDay, '两个时刻同 UTC 日界（不静默跨日）');
});

rmSync(dir, { recursive: true, force: true });
console.log(`\n=== 派派自测：${pass} 绿 ${fail} 红 ===`);
process.exit(fail ? 1 : 0);
