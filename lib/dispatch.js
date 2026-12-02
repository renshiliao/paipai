// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 任世燎
// 派派 · 工单引擎 —— 查册 → 派活 → 收活 → 坑账回流（四步一扇门，每步各有执行账）
// 契约（diao-ling/1 + MCP 扩展）：调令带 {via:'mcp', server, tool, key_ref}；凭证只收 key_ref 零 key 本体（红线）。
// 状态机：建单 → 派活 → 收活 → 完结；坑账回流可从任何状态进（回流后可再派）。
'use strict';
const fs = require('fs');
const path = require('path');

const NOW = () => new Date().toISOString(); // 机器注入，禁手编
const STATUS = ['建单', '派活', '收活', '完结', '回流'];

function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }

function createDispatch({ dir } = {}) {
  if (!dir) throw new Error('createDispatch: 必须给 dir——自纠：传一个可写目录');
  ensureDir(dir);
  const ordersFile = path.join(dir, '工单库.json');
  const rosterFile = path.join(dir, '花名册.json');
  const dayStamp = () => {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  };
  const ledgerFile = () => path.join(dir, `派单账-${dayStamp()}.jsonl`);

  const readJson = (f, dft) => {
    // fail loudly：只把「文件不存在」当空册；坏 JSON/权限错一律报错拒写，防静默清库
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch (e) {
      if (e && e.code === 'ENOENT') return dft;
      throw new Error(`工单库读取失败（${path.basename(f)}）：${e.code || e.message}——自纠：文件损坏时禁止写覆盖，先备份坏件再修复；本进程已拒写保现场`);
    }
  };
  const writeJson = (f, v) => {
    ensureDir(dir);
    // 原子替换：先写临时文件再 rename，防写一半断电把库截坏
    const tmp = `${f}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
    fs.renameSync(tmp, f);
  };

  function orders() { return readJson(ordersFile, []); }
  function saveOrders(list) { writeJson(ordersFile, list); }
  function roster() { return readJson(rosterFile, []); }
  function saveRoster(list) { writeJson(rosterFile, list); }

  // 密钥形扫描（红线第二层：不只查字段名，自由文本里的密钥形值同样拒收，回文零原文）
  const SECRET_RE = /(ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|gho_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|passwd|secret|token|api[_-]?key|apikey)\s*[:=]\s*["']?\S{6,})/i;
  function assertNoSecret(field, val) {
    if (typeof val === 'string' && SECRET_RE.test(val)) {
      throw new Error(`密钥不落：${field} 含密钥形内容，拒收（回文零原文）——自纠：密钥本体换 key_ref 指针，或删去密钥字样`);
    }
    if (Array.isArray(val)) val.forEach((v, i) => assertNoSecret(`${field}[${i}]`, v));
    else if (val && typeof val === 'object') for (const [k, v] of Object.entries(val)) assertNoSecret(`${field}.${k}`, v);
  }
  const KEYREF_RE = /^keyref:\/\/[A-Za-z0-9._/-]+$/;

  /** 执行账：每步一行；账写失败必须抛错（禁「状态已改、账没落」的无凭证成功） */
  function account(order_id, step, detail) {
    const row = { ts: NOW(), order_id, step, ...detail };
    ensureDir(dir);
    fs.appendFileSync(ledgerFile(), JSON.stringify(row) + '\n');
    return row;
  }

  /** 事务补偿痕（2026-12-02 修件三批·②N-09）：账先落＋态写失败必补「·回滚」痕——
      两写不原子，但账面不再留「称成功无下文」的假账；补痕失败保留原错误上抛（盘面故障时 fail loud） */
  function compensate(order_id, step, e) {
    try {
      account(order_id, `${step}·回滚`, { 原因: '状态写入失败，本步未生效', err: String((e && e.code) || (e && e.message) || e).slice(0, 120) });
    } catch (e2) { /* 账也写不进=盘面故障，原错误上抛 */ }
  }

  function getOrder(order_id) {
    const o = orders().find((x) => x.order_id === order_id);
    if (!o) throw new Error(`工单 ${order_id} 不在册——自纠：先 dispatch_register 建单，或 dispatch_list 查在册单号`);
    return o;
  }

  function update(order_id, patch) {
    const list = orders();
    const i = list.findIndex((x) => x.order_id === order_id);
    if (i < 0) throw new Error(`工单 ${order_id} 不在册——自纠：先 dispatch_register`);
    list[i] = { ...list[i], ...patch, updated: NOW() };
    saveOrders(list);
    return list[i];
  }

  // ① 查册 → 建单（capabilities 能力匹配，不匹配如实报「局里无人能办」，不硬凑）
  function register({ task, caller = '甲方', need = [], note = '' } = {}) {
    if (!task) throw new Error('dispatch_register: task 必填——自纠：{"task":"要干的活"}');
    assertNoSecret('task', task); assertNoSecret('caller', caller);
    assertNoSecret('need', need); assertNoSecret('note', note);
    const list = orders();
    const order_id = `w-${dayStamp()}-${String(list.length + 1).padStart(4, '0')}`;
    const matched = roster().filter((w) => (need || []).every((c) => (w.capabilities || []).includes(c)));
    const o = {
      order_id, task, caller, need: need || [], note,
      status: '建单', created: NOW(), updated: NOW(),
      matched_workers: matched.map((w) => w.name),
      steps: [{ step: '查册/建单', at: NOW(), detail: matched.length ? `能力匹配 ${matched.map((w) => w.name).join('/')}` : (need.length ? '局里无人能办（如实，不硬凑）' : '未指定能力，待派') }],
      key_refs: [], deliverables: [], pits: [],
    };
    account(order_id, '查册/建单', { task, caller, need, matched: o.matched_workers }); // 账先落，禁无凭证成功
    try {
      list.push(o);
      saveOrders(list);
    } catch (e) { compensate(order_id, '查册/建单', e); throw e; }
    return { ok: true, order: o, matched_workers: o.matched_workers, note: matched.length || !need.length ? '在局可派' : '局里无人能办（不硬凑）' };
  }

  // ② 派活（出调令 diao-ling/1 + MCP 扩展；只收 key_ref 零 key 本体）
  function assign(args) {
    const { order_id, worker, tools = [], key_ref = null, instruction = '' } = args || {};
    const o = getOrder(order_id);
    if (o.status !== '建单' && o.status !== '回流') {
      throw new Error(`工单 ${order_id} 现为「${o.status}」，不能再派——自纠：四步一扇门，收活/完结的单要再来先回流或建新单`);
    }
    if (!worker) throw new Error('dispatch_assign: worker 必填——自纠：{"worker":"工具/员工名"}');
    // key 三层分权红线：明文 key 一律拒收，只收 key_ref
    for (const k of Object.keys(args || {})) {
      if (/^(key|token|secret|password|apikey|api_key)$/i.test(k)) {
        throw new Error('密钥不落：只收 key_ref（如 keyref://key/xxx），key 本体归用户/密钥保管方——自纠：把明文钥匙换成 key_ref');
      }
    }
    // key_ref 只收指针形；自由文本密钥形值同样拒收（回文零原文）；
    // 值闸铺满 key_ref（2026-12-02 修件三批·②N-02）：指针形≠免检——keyref:// 后面照样不许藏密钥形值
    if (key_ref != null && (typeof key_ref !== 'string' || !KEYREF_RE.test(key_ref))) {
      throw new Error('密钥不落：key_ref 只收 keyref:// 指针形（如 keyref://key/xxx）——自纠：把明文钥匙/任意串换成 key_ref 指针');
    }
    if (key_ref != null) assertNoSecret('key_ref', key_ref);
    assertNoSecret('instruction', instruction); assertNoSecret('worker', worker);
    assertNoSecret('tools', tools);
    const 调令 = {
      schema: 'diao-ling/1', order_id, worker, tools,
      via: 'mcp', server: (tools[0] || '').includes('.') ? String(tools[0]).split('.')[0] : null,
      tool: (tools[0] || '').includes('.') ? String(tools[0]).split('.').slice(1).join('.') : (tools[0] || null),
      key_ref, instruction, at: NOW(),
    };
    account(order_id, '派活', { worker, tools, key_ref, instruction: String(instruction).slice(0, 200) }); // 账先落
    let o2;
    try {
    o2 = update(order_id, {
      status: '派活', worker, key_refs: key_ref ? [...new Set([...(o.key_refs || []), key_ref])] : o.key_refs,
      steps: [...o.steps, { step: '派活', at: 调令.at, detail: `派给 ${worker}（${tools.join('/') || '无工具'}）` }],
      调令,
    });
    } catch (e) { compensate(order_id, '派活', e); throw e; }
    return { ok: true, order: o2, 调令 };
  }

  // ③ 收活（收活必带件；"已完成"式空手汇报=置信度 0，拒收）
  function collect({ order_id, deliverables = [], confidence = null, evidence = '', conclusion = '' } = {}) {
    const o = getOrder(order_id);
    if (o.status !== '派活') {
      throw new Error(`工单 ${order_id} 现为「${o.status}」，没派过活不能收——自纠：先 dispatch_assign 再收活`);
    }
    if (!Array.isArray(deliverables) || deliverables.length === 0) {
      throw new Error('收活必带件：零件数的「已完成」式汇报置信度 0，拒收——自纠：deliverables 交真产物路径/数据');
    }
    if (!deliverables.every((d) => typeof d === 'string' && d.trim())) {
      throw new Error('收活必带件：deliverables 逐项须为非空字符串（真产物路径/数据）——自纠：[{...}]式对象/空串/数字一律拒收');
    }
    assertNoSecret('deliverables', deliverables);
    assertNoSecret('evidence', evidence); assertNoSecret('conclusion', conclusion);
    // confidence 只收 0-1 有限数（数值型）；布尔/数组/字符串一律拒收——
    // 值域闸挡 99/NaN，类型闸挡 Number() 强转洗白（2026-12-02 修件三批·②N-03：true/[0.9]/"0.9" 曾直通完结）
    if (confidence != null && typeof confidence !== 'number') {
      throw new Error(`confidence 只收 0-1 有限数（收到 ${typeof confidence} 型，回文零原文）——自纠：{"confidence":0.8}；不填按 0 记`);
    }
    const conf = Number(confidence == null ? 0 : confidence);
    if (!Number.isFinite(conf) || conf < 0 || conf > 1) {
      throw new Error(`confidence 只收 0-1 有限数（收到非 0-1 有限数，回文零原文）——自纠：{"confidence":0.8}；不填按 0 记`);
    }
    account(order_id, '收活', { count: deliverables.length, confidence: conf, evidence: String(evidence).slice(0, 200) }); // 账先落
    let o2;
    try {
    o2 = update(order_id, {
      status: conf >= 0.6 ? '完结' : '收活',
      deliverables: deliverables.map((d) => ({ item: d })),
      confidence: conf, evidence, conclusion,
      steps: [...o.steps, { step: '收活', at: NOW(), detail: `${deliverables.length} 件，置信度 ${conf}` }],
    });
    } catch (e) { compensate(order_id, '收活', e); throw e; }
    return { ok: true, order: o2, verdict: conf >= 0.6 ? '完结' : '收活待核（置信度<0.6）' };
  }

  // ④ 坑账回流（三杀：杀因/杀根/杀复发——失败 100% 入坑账）
  function pitflow({ order_id, kill_cause, kill_root, kill_prevent, tag = '' } = {}) {
    const o = getOrder(order_id);
    if (!kill_cause || !kill_root || !kill_prevent) {
      throw new Error('坑账三杀缺项：杀因/杀根/杀复发 三样必填——自纠：{"kill_cause":"…","kill_root":"…","kill_prevent":"…"}');
    }
    assertNoSecret('kill_cause', kill_cause); assertNoSecret('kill_root', kill_root);
    assertNoSecret('kill_prevent', kill_prevent); assertNoSecret('tag', tag);
    const pit = { at: NOW(), kill_cause, kill_root, kill_prevent, tag };
    account(order_id, '坑账回流', { kill_cause, kill_root, kill_prevent, tag }); // 账先落
    let o2;
    try {
    o2 = update(order_id, {
      status: '回流', pits: [...(o.pits || []), pit],
      steps: [...o.steps, { step: '坑账回流', at: pit.at, detail: `三杀入账（${tag || '无标签'}）` }],
    });
    } catch (e) { compensate(order_id, '坑账回流', e); throw e; }
    return { ok: true, order: o2, pit };
  }

  function list({ status, limit = 50 } = {}) {
    let all = orders();
    if (status) all = all.filter((o) => o.status === status);
    // limit 归一：正整数才生效，0/负数/非数/NaN 一律回默认 50（防 slice(0) 全量倒灌）
    const n = Number(limit);
    const lim = (Number.isInteger(n) && n > 0) ? n : 50;
    return { ok: true, orders: all.slice(-lim), count: all.length };
  }

  /** 花名册：登记工具/员工卡（name + capabilities），查册用 */
  function enroll({ name, capabilities = [], note = '' } = {}) {
    if (!name) throw new Error('roster_enroll: name 必填——自纠：{"name":"工具名","capabilities":["能力词"]}');
    assertNoSecret('name', name); assertNoSecret('capabilities', capabilities); assertNoSecret('note', note);
    const list2 = roster().filter((w) => w.name !== name);
    list2.push({ name, capabilities, note, at: NOW() });
    saveRoster(list2);
    account('-', '花名册登记', { name, capabilities });
    return { ok: true, roster: list2 };
  }

  function status() {
    const all = orders();
    const by = {};
    for (const s of STATUS) by[s] = all.filter((o) => o.status === s).length;
    return { ok: true, schema: 'diao-ling/1', orders: all.length, by_status: by, roster: roster().length, ledger: ledgerFile() };
  }

  return { register, assign, collect, pitflow, list, enroll, status, orders, roster, ledgerFile, ordersFile, rosterFile };
}

module.exports = { createDispatch, STATUS };
