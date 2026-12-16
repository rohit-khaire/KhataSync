import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { SCHEMA } from './schema.sql';

export type Param = SQLInputValue;

/** Thin typed wrapper over node:sqlite. */
export class Db {
  readonly raw: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.raw.exec(SCHEMA);
  }
  all<T>(sql: string, ...params: Param[]): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }
  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.raw.prepare(sql).get(...params) as T | undefined;
  }
  run(sql: string, ...params: Param[]) {
    return this.raw.prepare(sql).run(...params);
  }
  /** Insert a row from an object's keys. */
  insert(table: string, row: Record<string, Param | undefined>) {
    const keys = Object.keys(row).filter((k) => row[k] !== undefined);
    const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
    return this.run(sql, ...keys.map((k) => row[k] as Param));
  }
  tx<T>(fn: () => T): T {
    this.raw.exec('BEGIN');
    try {
      const out = fn();
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  wipe() {
    const tables = this.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    // Drop and recreate, so a reseed also picks up new columns.
    this.raw.exec('PRAGMA foreign_keys = OFF;');
    for (const t of tables) this.raw.exec(`DROP TABLE IF EXISTS ${t.name}`);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec(SCHEMA);
  }
}

export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString('base64url')}`;
export const newToken = () => randomBytes(9).toString('base64url');
