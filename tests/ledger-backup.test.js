import test from "node:test";
import assert from "node:assert/strict";
import { initialState, validateState } from "../engine.js";
import { importLedger } from "../ledger-backup.js";

test("旧版导出文件的 kind/state 包装可导入，成交和研究扩展原样保留", () => {
  const state = initialState();
  state.shortIntent = {
    selected: ["601133:ADD"],
    createdAt: "2026-12-02T10:00:00+08:00",
  };
  const file = JSON.stringify(
    {
      exportedAt: "2026-12-03T00:00:00Z",
      kind: "stock-market-paper-v1",
      state,
    },
    null,
    2,
  );
  const imported = JSON.parse(importLedger(file));
  assert.deepEqual(imported, state);
  assert.equal(validateState(imported), true);
  assert.equal(imported.kind, undefined);
});

test("新版不含包装的账本文件继续可以直接导入", () => {
  const state = initialState();
  assert.deepEqual(JSON.parse(importLedger(JSON.stringify(state))), state);
});

test("旧版 80 万本金导出文件只补足本金与现金，不修改历史成交", () => {
  const state = initialState();
  state.initialCash = 800000;
  state.cash -= 200000;
  const imported = JSON.parse(
    importLedger(JSON.stringify({ kind: "stock-market-paper-v1", state })),
  );
  assert.equal(imported.initialCash, 1000000);
  assert.equal(imported.cash, Math.round((state.cash + 200000) * 100) / 100);
  assert.deepEqual(imported.trades, state.trades);
  assert.equal(validateState(imported), true);
});

test("损坏的旧版备份仍被真实账本规则拒绝", () => {
  const state = initialState();
  state.cash += 10000;
  assert.throws(
    () =>
      importLedger(JSON.stringify({ kind: "stock-market-paper-v1", state })),
    /未通过原版账本校验/,
  );
});

test("未知导出类型、缺失账本和无效 JSON 不作为可导入文件", () => {
  assert.throws(
    () =>
      importLedger(JSON.stringify({ kind: "unknown", state: initialState() })),
    /未通过原版账本校验/,
  );
  assert.throws(
    () => importLedger('{"kind":"stock-market-paper-v1"}'),
    /未通过原版账本校验/,
  );
  assert.throws(() => importLedger("null"), /未通过原版账本校验/);
  assert.throws(() => importLedger("{"), SyntaxError);
});
