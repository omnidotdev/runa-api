/**
 * Preloaded into a server under test (`bun --preload`): lets the server start
 * without a database, by answering every query with no rows
 */

import pg from "pg";

pg.Pool.prototype.connect = (async () => ({
  query: async () => ({ rows: [], rowCount: 0 }),
  release: () => {},
})) as never;
pg.Pool.prototype.query = (async () => ({ rows: [], rowCount: 0 })) as never;
