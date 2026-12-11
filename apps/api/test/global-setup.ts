import pg from "pg";
import { runMigrations } from "../src/db/migrate.js";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/docchat_test";
  await runMigrations(url);
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  await pool.query(
    "TRUNCATE users, sessions, documents, document_versions, document_files, chunks, conversations, messages CASCADE",
  );
  await pool.end();
}
