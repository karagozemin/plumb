import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { KeyValueStore } from '../shared/adapter.ts';

export class Storage {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    try {
      chmodSync(path, 0o600);
      // The backend owns each database for its lifetime. A second server fails closed.
      this.db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE; COMMIT;');
      this.db.exec('CREATE TABLE IF NOT EXISTS kv (scope TEXT, name TEXT, value TEXT NOT NULL, PRIMARY KEY(scope,name)) STRICT');
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  scope(scope: string): KeyValueStore {
    const read = this.db.prepare('SELECT value FROM kv WHERE scope=? AND name=?');
    const write = this.db.prepare(
      'INSERT INTO kv(scope,name,value) VALUES(?,?,?) ON CONFLICT(scope,name) DO UPDATE SET value=excluded.value',
    );
    return {
      get<T>(key: string): T | null {
        const row = read.get(scope, key);
        return row ? JSON.parse(row.value as string) as T : null;
      },
      set<T>(key: string, value: T): void {
        write.run(scope, key, JSON.stringify(value));
      },
    };
  }

  close(): void {
    this.db.close();
  }
}
