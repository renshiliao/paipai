> [中文](README.zh-CN.md) | English

# paipai · PaiPai (the third of the three open-source pillars)

> Look up the roster → assign work → collect the result → return the failure ledger (**four steps, one gate**, each step with its own execution record) — **library + MCP Server dual form**.
> Zero dependencies (Node ≥ 16), plain-text white box, **AGPL-3.0**, ready to publish on GitHub.
> Dispatch schema: `diao-ling/1` (+ MCP extension `via/server/tool/key_ref`) | MCP socket contract: `mcp-cha-zuo/1`

One sentence: **work by dispatch order, keys stay with the custodian—every assignment leaves a trail, and every failure must return through the three-kill ledger.**

**Positioning sentence (third of the three pillars · PaiPai)**: turn “having AI do work” into accountable engineering—look up the roster, assign, collect, and return the failure ledger; four steps, one gate, one order, one receipt, and every failure returns through the three-kill ledger. The three open-source pillars are the Xinka library (tag-based memory) / star-axis self-narrative / PaiPai; this component is the third.

This repository has two documents: the formal document for practitioners and the plain-language document for everyone.

**Shared terminology:** Xinka = trusted knowledge atom (the smallest unit of trustworthy knowledge); 信卡 = Xinka card; 时间器官 = time organ; 星轴 = star-axis; 意识体 = consciousness core.

## Formal document

### Four steps, one gate (each step has criteria)

| Step | Tool | Criteria |
|----|------|------|
| ① Look up roster → create order | `dispatch_register` | Match capabilities; if there is no match, **honestly report “no one in the bureau can do it” rather than forcing a match**; return the routing conclusion in `route_note`, and echo the input `note` (the customer's original note) unchanged without mixing it up |
| ② Assign | `dispatch_assign` | Issue a dispatch order (`diao-ling/1`); **accept only `key_ref`, reject plaintext keys** (red line); **the worker must be in the roster and capability-matched (no forced matches)**; out-of-roster or mismatched configurations require explicit `force:true`, and the ledger row records “force assignment outside roster” |
| ③ Collect | `dispatch_collect` | **A completed report must include the deliverable**—an empty “completed” report has confidence 0 and is rejected; confidence below 0.6 is marked “pending review” (can be resubmitted); **confidence + evidence + conclusion are all required**, otherwise the receipt explicitly says which item is missing |
| ④ Return the failure ledger | `dispatch_pitflow` | **Three kills are required** (kill reason / kill root / recurrence prevention); 100% of failures enter the ledger; after return, work can be reassigned; `reject:true` enters the rejected terminal state |

State machine: `created → assigned → collected (pending review) → completed`; `collected` can be **resubmitted for collection** (pending-review resubmission); `returned` can enter from created/assigned/collected/returned (three-kill failure ledger, and it can be reassigned after return); `completed` and `rejected` are **terminal states and cannot transition again** (preventing the “completed → returned → reassigned → collected” resurrection loop); collecting an already completed order is an **idempotent receipt** (no new ledger row and no duplicate count).

An out-of-state jump fails loudly with self-correction (the rejection receipt states which steps are currently allowed).

### Before installation

Turn off role-play before installing the plugin—otherwise it may become dramatic and overexert itself.

### Four usage rules

1. Turn off role-play: do not perform emotions or a persona; speak from facts.
2. Stay rational: draw conclusions from evidence, not emotion.
3. Judge neutrally: do not favor any side; recognize only data and criteria.
4. Escape your standpoint: step outside your own position and look once more before judging.

### Installation: hand it to your AI

An MCP socket is not something an ordinary person installs casually; hand it to your AI. Copy the following installation order verbatim to your AI and it will install after reading:

```text
【INSTALLATION ORDER】 Please install paipai (PaiPai) using these rules:

1. Installation: clone or download the paipai repository locally (Node ≥ 16, zero third-party runtime dependencies).
Register this Server in the MCP client configuration: command=node, args=[<repository path>/server.js];
with Claude Code, one command is: claude mcp add paipai -- node <repository path>/server.js.
Optional env: DISPATCH_DIR (order library/roster/execution ledger directory, default <repository path>/data).
After installation, read the four usage rules in the README once.

2. Verification: run node test/self-test.mjs (self-test bench: state machine + key red line + real MCP run);
all green with exit 0 means installation is complete. Then call each of the four steps once through your MCP tools:
dispatch_register → dispatch_assign → dispatch_collect → dispatch_pitflow, confirming lookup, assignment, collection, and failure-ledger return all work (the two red lines—collection must include a deliverable and plaintext keys are rejected—can be verified on the spot).

3. The four rules apply immediately after installation: turn off role-play—do not perform emotions or a persona; stay rational—draw conclusions from evidence; judge neutrally—recognize only data and criteria; escape your standpoint—step outside your position and look once more before judging.
```

### Install and run

```bash
node examples/run-all.mjs             # real-run example: one pass through all four steps
node test/self-test.mjs               # self-test bench: state machine + key red line + real MCP run
node server.js                        # MCP Server (stdio)
node server.js --json dispatch_list "{}"   # CLI port (--json, machine-readable)
```

### MCP tool list (interface is the contract)

| Tool | What it does |
|------|--------|
| `info` / `status` | Self-introspection (component name/schema/tool list; counts per order state, roster, and execution ledger) |
| `roster_enroll` | Register a roster entry (tool/employee card name + capabilities) for lookup |
| `dispatch_register` / `dispatch_assign` | ① look up roster and create an order (routing conclusion returned in `route_note`, `note` echoed unchanged) / ② assign and issue a dispatch order (roster + capability matching enforced; out-of-roster `force` is recorded) |
| `dispatch_collect` / `dispatch_pitflow` | ③ collection must include a deliverable and evidence/conclusion / ④ three-kill failure-ledger return (`reject:true` enters the rejected terminal state) |
| `dispatch_list` | List registered orders (filter by state) |

Socket entry is in `mcp-socket.json` (stdio, zero-credential `env:[]`, `net_access=none`).

### Dispatch-order example (`diao-ling/1` + MCP extension)

```json
{
  "schema": "diao-ling/1",
  "order_id": "w-20261127-0001",
  "worker": "time-organ",
  "via": "mcp",
  "server": "time-organ",
  "tool": "time_next_run",
  "key_ref": "keyref://key/time-ntp",
  "instruction": "Calculate the next run for 08:30",
  "at": "2026-11-27T11:00:00.000Z"
}
```

### Red lines (ship with the component)

1. **Three-layer key separation**: credentials are stored only as a `key_ref` pointer; the key itself never enters the bureau (the user/key custodian manages it). Plaintext key fields are always rejected, and error receipts contain zero key text. Scanning covers all fields (including the `key_ref` value—pointer shape is not exempt; a secret-shaped value hidden after `keyref://` is also rejected). The scanning basis is honest: it blocks shapes, not everything (new secret-shaped strings outside the shape table are not guaranteed to be detected)—the red-line fallback is “the key body is never stored,” not exhaustive shape enumeration.
2. **Collection must include the deliverable**: do not accept empty “completed” reports—confidence 0 is rejected (the foundation of the review mechanism).
3. **Failures must undergo three kills**: failure-ledger return is step 4, not optional; the execution ledger has one row per step (JSONL).
4. `ts` is always machine-injected and may not be edited by hand; fail loudly with self-correction.

### Measured records (every number states its measurement basis)

- The self-test bench passed **13** real-run items (this package measured 13 green, 0 red, exit 0; including concurrent two-process register, terminal/idempotent/pending-review-resubmission state-machine checks, single-track time basis, and real MCP run initialize → tools/list → one pass through the four steps; negative cases are rejected with codes—plaintext key rejected and the receipt contains zero key text).
- `test/mutation.mjs` mechanically mutated **14** cases, all “delete feature → red, restore → green” (including T1–T7 deletion mutations; this package measured 14/14 qualified).
- `examples/run-all.mjs` real run: one pass through four steps and one gate (including pending review → three-kill return → reassignment and clean collection), with ledger rows written step by step.
- **4/4** JavaScript source files carry SPDX headers (measured in this package).
- Zero third-party runtime dependencies (Node ≥ 16, stdio newline-delimited JSON-RPC 2.0).

### Unmet items (recorded honestly, not hidden)

1. The three order templates (build/audit/attack) and the three acceptance gates belong to PaiPai's documentation surface, not this engine repository; this component only carries the four-step-one-gate and ledger execution surface (the documentation wording of the shelf positioning sentence ships with the documentation component).
2. `key_ref` only passes a pointer through; it does not verify credential authenticity (credential-presence checks test shape only and are not real runs).
3. The order library and roster are local JSON files; concurrent writers use a **process-level file lock** (`.lock` in the data directory, atomic mkdir claim) to serialize “read-modify-assign-number-write.” The lock granularity is one lock for the entire data directory (not row-level); waiting longer than 5 seconds errors out, and a lock older than 10 seconds is considered stale and may be removed. The lock prevents writers from stepping on each other; it is **not “fully concurrency-safe.”** Multi-machine sharing of one directory and NFS semantic drift are untested and unsupported.
4. The collection-confidence threshold 0.6 is temporarily pinned and not finalized.
5. Single-track time basis: row `ts` (ISO UTC) and order/ledger date share the **UTC day boundary** (`w-YYYYMMDD` and `派单账-YYYYMMDD.jsonl` both use the UTC day). During local-time/UTC cross-day periods (such as local 00:00–07:59), order numbers and ledger names use the UTC day, aligned with row `ts`, without silently crossing days. Historical ledgers from the period when old order numbers anchored to the local day are not migrated or changed.
6. Completed/rejected are terminal states: **defects found after completion cannot enter that order's failure ledger** (the cost of preventing completed-state resurrection)—record the three kills before completion, or create a new order. Collecting a completed order returns an idempotent receipt.
7. Assignment gating checks only two shapes—“in roster” and “capability-matched list”—and does not verify whether a worker's actual capability is genuine; `force:true` is an explicit escape hatch (recorded in the ledger), and gating blocks shape, not everything.

### Directory

```
lib/dispatch.js      order engine (state machine + dispatch orders + execution ledger)
server.js            MCP Server (stdio + CLI --json)
examples/run-all.mjs real-run example      test/self-test.mjs self-test bench (including real MCP run)
mcp-socket.json      socket entry (mcp-cha-zuo/1)
```

### Origin and license

Self-produced in the project production line on 2026-11-27 (release organization by the project maintainers; changes are marked in `CHANGES.md`).
**AGPL-3.0** (`LICENSE` contains the full GNU official text): if you modify it and offer a network service, you must open-source the same code—the hook establishes a format standard and raises migration cost. The ideas align with common industry order-flow practice (state machines / dispatch orders / audit ledgers); all expression is written here, with zero third-party code. Three compliance pieces are present: `LICENSE` / `COPYRIGHT.md` / `CHANGES.md` (every source file carries an SPDX header).

Repository: github.com/renshiliao/paipai ｜ Website open-source topic: https://xinka.ai/xinka-opensource.html

## Plain-language document

If you cannot understand it, ask your AI to create a copy and read it.

What does it do? Turn “having AI do work” into one order, one ledger engineering process. First look up the roster to see who can do it—if no one can, honestly say “no one in the bureau can do it” instead of forcing a match. Assign only people on the roster with matching capabilities; if you really must assign someone outside it, explicitly say `force` and leave a trail. Assignment issues only a dispatch order; it never gives the key body, only a credential pointer. Collection must include a real deliverable, evidence, and conclusion; empty “completed” reports are rejected. If work fails, three entries must return to the failure ledger: reason, root, and recurrence prevention. One hundred percent of failures enter the ledger, and after recording they can be reassigned. A completed order is terminal and is not repeatedly counted. Every step writes one ledger row, so no one can deny it.

Before installation, remember: turn off role-play before installing the plugin—otherwise it may become dramatic and overexert itself. After installation, follow the four rules: turn off role-play, stay rational, judge neutrally, and escape your standpoint.
