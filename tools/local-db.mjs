import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function localDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../drizzle/0000_rooms.sql',import.meta.url),'utf8'));
  return {
    prepare(text) {
      const stmt = db.prepare(text);
      return {bind: (...args) => ({run: () => ({results:stmt.all(...args)})})};
    },
    batch(list) {
      db.exec('BEGIN');
      try {
        const results = list.map(v=>v.run());
        db.exec('COMMIT');
        return results;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
}
