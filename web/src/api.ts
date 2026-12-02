import { z } from "zod";
import { validateState, migrateCapital } from "../../engine.js";
import type {
  Account,
  AccountDocument,
  Ledger,
  QuoteBatch,
  TradePage,
  Health,
} from "./types";
const documentSchema = z.object({
  stateJson: z.string(),
  revision: z.number().int().positive(),
  updatedAt: z.string(),
});
const errorSchema = z.object({ error: z.string() });
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const value: unknown = await response.json();
  if (!response.ok) {
    const error = errorSchema.safeParse(value);
    throw new Error(
      error.success ? error.data.error : `请求失败（${response.status}）`,
    );
  }
  return value as T;
}
export function parseAccount(document: AccountDocument): Account {
  const doc = documentSchema.parse(document);
  const ledger: Ledger = JSON.parse(doc.stateJson);
  if (!validateState(ledger))
    throw new Error("数据库账本未通过规则校验，请先导出备份");
  return { ...doc, ledger };
}
export const getAccount = async () =>
  parseAccount(await request<AccountDocument>("/api/account"));
export const getHealth = () => request<Health>("/api/health");
export const getQuotes = (codes: string[]) =>
  request<QuoteBatch>(
    "/api/quotes?codes=" + encodeURIComponent(codes.join(",")),
  );
export const getTrades = (page: number, side: string) =>
  request<TradePage>(`/api/trades?page=${page}&pageSize=25&side=${side}`);
export async function saveAccount(stateJson: string, revision: number) {
  return parseAccount(
    await request<AccountDocument>("/api/account", {
      method: "PUT",
      body: JSON.stringify({ stateJson, revision }),
    }),
  );
}
export function importLedger(text: string): string {
  const migrated = migrateCapital(JSON.parse(text));
  if (!migrated) throw new Error("文件未通过原版账本校验，当前数据未更改");
  return JSON.stringify(migrated);
}
export function exportLedger(account: Account) {
  const blob = new Blob([account.stateJson], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `见微账本-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
