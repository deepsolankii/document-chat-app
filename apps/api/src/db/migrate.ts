import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

export async function runMigrations(connectionString: string) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // src/db -> ../../drizzle, dist -> ../drizzle
  const candidates = [path.resolve(here, "../../drizzle"), path.resolve(here, "../drizzle")];
  const { existsSync } = await import("node:fs");
  const migrationsFolder = candidates.find((p) => existsSync(path.join(p, "meta")));
  if (!migrationsFolder) throw new Error("Could not find the drizzle migrations folder");
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  runMigrations(url)
    .then(() => console.log("Migrations applied"))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
