import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { config } from "../config.ts";
import { createSchema } from "./schema.ts";

export type Db = Database.Database;

/** Open a database and make sure its tables exist. Tests pass ":memory:". */
export function openDb(file: string = config.dbPath()): Db {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  createSchema(db);
  return db;
}

let shared: Db | undefined;
/** The connection of this process. */
export function getDb(): Db {
  shared ??= openDb();
  return shared;
}
