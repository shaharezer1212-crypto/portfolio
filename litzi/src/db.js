// הסכמה נוצרת לבד בבקשה הראשונה, כדי שההתקנה תהיה פריסה אחת בלי שלבים נוספים.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS homes (id TEXT PRIMARY KEY, name TEXT NOT NULL, budget INTEGER NOT NULL DEFAULT 0,
     settle INTEGER NOT NULL DEFAULT 1, rev INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, home_id TEXT NOT NULL, name TEXT NOT NULL,
     pay_token TEXT NOT NULL UNIQUE, pay_last INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS members_home ON members (home_id)`,
  `CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, member_id TEXT NOT NULL, home_id TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, home_id TEXT NOT NULL, member_id TEXT, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, member_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS subs_member ON subs (member_id)`,
  `CREATE TABLE IF NOT EXISTS items (home_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL,
     owner TEXT, month TEXT, due_at INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY (home_id, id)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS items_kind ON items (home_id, kind, month)`,
  `CREATE TABLE IF NOT EXISTS fresh (home_id TEXT NOT NULL, item_id TEXT NOT NULL, member_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (home_id, item_id)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS items_due ON items (due_at) WHERE due_at IS NOT NULL`,
];

let ready;
export function migrate(db) {
  ready ??= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = undefined; throw e; });
  return ready;
}

export async function getMeta(db, k) {
  return (await db.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first())?.v ?? null;
}
export const setMeta = (db, k, v) =>
  db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').bind(k, v);

export const bump = (db, homeId) => db.prepare('UPDATE homes SET rev = rev + 1 WHERE id = ?').bind(homeId);
