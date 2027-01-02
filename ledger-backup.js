import { migrateCapital } from "./engine.js";

/**
 * @param {string} text 用户选择的账本 JSON 文件内容。
 * @returns {string} 已校验、已迁移的完整账本 JSON，不含导出文件外层元信息。
 */
export function importLedger(text) {
  const backup = JSON.parse(text);
  // 旧版导出文件包含 kind/state 外层；新版导出文件直接包含账本。
  const ledger =
    backup?.kind === "stock-market-paper-v1" ? backup.state : backup;
  const migrated = migrateCapital(ledger);
  if (!migrated) throw new Error("文件未通过原版账本校验，当前数据未更改");
  return JSON.stringify(migrated);
}
