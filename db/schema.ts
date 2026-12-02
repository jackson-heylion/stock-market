import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
export const accounts = sqliteTable('accounts', {
  // 模拟账户标识，当前为 manual。
  id: text('id').primaryKey().notNull(),
  // 兼容原版的完整账本 JSON，扩展研究档案原样保存。
  stateJson: text('state_json').notNull(),
  // 乐观锁版本，防止多个页面覆盖彼此的成交。
  revision: integer('revision').notNull(),
  // 最后成功保存时间，UTC。
  updatedAt: text('updated_at').notNull(),
});
