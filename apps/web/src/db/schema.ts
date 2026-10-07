import { sql } from 'drizzle-orm';
import { bigint, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: varchar('username', { length: 32 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: varchar('display_name', { length: 32 }),
    role: varchar('role', { length: 16 }).notNull().default('user'),
    telegramId: bigint('telegram_id', { mode: 'bigint' }),
    bannedAt: timestamp('banned_at', { withTimezone: true }),
    settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_username_uq').on(table.username),
    uniqueIndex('users_telegram_uq').on(table.telegramId),
  ],
);

export const maps = pgTable(
  'maps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 60 }).notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** { tilesB64: string, units: Array<{type,faction,x,y}> } (row-major tiles) */
    data: jsonb('data').notNull(),
    /** private | public | official */
    visibility: varchar('visibility', { length: 16 }).notNull().default('private'),
    /** moderation state of the map: approved | pending | rejected (lazy column) */
    status: varchar('status', { length: 16 }).notNull().default('approved'),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    playsCount: integer('plays_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('maps_owner_idx').on(table.ownerId),
    index('maps_visibility_idx').on(table.visibility),
  ],
);

export const matches = pgTable('matches', {
  id: uuid('id').defaultRandom().primaryKey(),
  mapId: uuid('map_id').references(() => maps.id, { onDelete: 'set null' }),
  /** hotseat | online */
  mode: varchar('mode', { length: 16 }).notNull(),
  /** running | finished | aborted */
  status: varchar('status', { length: 16 }).notNull().default('running'),
  players: jsonb('players').notNull(),
  winnerUserId: uuid('winner_user_id').references(() => users.id, { onDelete: 'set null' }),
  winnerTeam: integer('winner_team'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const userStats = pgTable('user_stats', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  finished: integer('finished').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const adminAudit = pgTable(
  'admin_audit',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminId: uuid('admin_id').references(() => users.id, { onDelete: 'set null' }),
    adminName: varchar('admin_name', { length: 32 }).notNull(),
    /** user.role | user.ban | user.unban | user.password_reset | map.visibility | map.delete */
    action: varchar('action', { length: 40 }).notNull(),
    target: varchar('target', { length: 96 }).notNull().default(''),
    meta: jsonb('meta').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('admin_audit_created_idx').on(table.createdAt)],
);

export const friendships = pgTable(
  'friendships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: uuid('addressee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** pending | accepted */
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('friendships_pair_uq').on(table.requesterId, table.addresseeId),
    index('friendships_addressee_idx').on(table.addresseeId),
  ],
);

export const siteSettings = pgTable('site_settings', {
  key: varchar('key', { length: 64 }).primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const donations = pgTable(
  'donations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amountUsd: numeric('amount_usd', { precision: 10, scale: 2 }).notNull(),
    grantsDays: integer('grants_days').notNull().default(30),
    /** manual | buymeacoffee | boosty | ... */
    source: varchar('source', { length: 32 }).notNull().default('manual'),
    note: varchar('note', { length: 160 }).notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('donations_user_idx').on(table.userId)],
);
