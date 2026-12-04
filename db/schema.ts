import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
export const accounts = sqliteTable("accounts", {
  // 模拟账户标识，当前为 manual。
  id: text("id").primaryKey().notNull(),
  // 兼容原版的完整账本 JSON，扩展研究档案原样保存。
  stateJson: text("state_json").notNull(),
  // 模拟条件单及执行结果，和成交在同一次更新中写入。
  conditionsJson: text("conditions_json").notNull().default("[]"),
  // 条件单版本，跟踪进度更新时不占用账本版本。
  conditionRevision: integer("condition_revision").notNull().default(0),
  // 乐观锁版本，防止多个页面覆盖彼此的成交。
  revision: integer("revision").notNull(),
  // 最后成功保存时间，UTC。
  updatedAt: text("updated_at").notNull(),
});

export const workspaceProfiles = sqliteTable("workspace_profiles", {
  // 私有站点的研究资料标识。
  id: text("id").primaryKey().notNull(),
  // 自选分组、到价规则和成交笔记。
  profileJson: text("profile_json").notNull(),
  // 防止多页面覆盖彼此研究资料的版本。
  revision: integer("revision").notNull(),
});
