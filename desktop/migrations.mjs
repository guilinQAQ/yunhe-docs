import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Miniflare } from "miniflare";
import {
  ENSURE_MIGRATIONS_TABLE_SQL,
  isMigrationPresentInSchema,
  listMigrationFiles,
  sqlQuote,
} from "../scripts/d1-migrations.mjs";

/**
 * Split a Drizzle SQL file into statements accepted by D1 prepared queries.
 * Handles quoted strings/identifiers, SQL comments and PostgreSQL-style
 * dollar-quoted strings. The bundled migrations do not use triggers.
 */
export function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let i = 0;

  const append = (value) => {
    current += value;
  };

  while (i < sql.length) {
    const char = sql[i];

    if (char === "'" || char === '"' || char === "`") {
      const quote = char;
      append(char);
      i += 1;
      while (i < sql.length) {
        append(sql[i]);
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            append(sql[i + 1]);
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (char === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      if (i < sql.length) i += 1;
      append("\n");
      continue;
    }

    if (char === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
      append(" ");
      continue;
    }

    if (char === "$") {
      const match = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (match) {
        const tag = match[0];
        const end = sql.indexOf(tag, i + tag.length);
        if (end !== -1) {
          append(sql.slice(i, end + tag.length));
          i = end + tag.length;
          continue;
        }
      }
    }

    if (char === ";") {
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = "";
      i += 1;
      continue;
    }

    append(char);
    i += 1;
  }

  const last = current.trim();
  if (last) statements.push(last);
  return statements;
}

async function queryRows(db, sql) {
  const result = await db.prepare(sql).all();
  return result.results ?? [];
}

/**
 * Apply the repository's Drizzle migrations to the desktop D1 database with
 * the same schema_migrations bookkeeping and legacy baseline probes as the
 * Wrangler-based migration script. D1 batch() makes each migration atomic.
 */
export async function migrateLocalDatabase({ drizzleDir, d1Persist, databaseId, log = () => {} }) {
  const mf = new Miniflare({
    modules: true,
    script: "",
    d1Persist,
    d1Databases: { DB: databaseId },
    cache: false,
  });

  try {
    const db = await mf.getD1Database("DB");
    await db.prepare(ENSURE_MIGRATIONS_TABLE_SQL).run();

    const files = listMigrationFiles(drizzleDir);
    const recorded = new Set(
      (await queryRows(db, "SELECT name FROM schema_migrations;")).map((row) => String(row.name)),
    );
    const pending = files.filter((file) => !recorded.has(file));
    if (pending.length === 0) {
      log(`Database migrations are up to date (${recorded.size} recorded).`);
      return { total: files.length, applied: [], baselined: [], skipped: files.length };
    }

    const masterRows = await queryRows(
      db,
      "SELECT type, name, sql FROM sqlite_master WHERE type IN ('table', 'index');",
    );
    const applied = [];
    const baselined = [];

    for (const file of pending) {
      if (isMigrationPresentInSchema(file, masterRows)) {
        baselined.push(file);
        continue;
      }

      const sql = readFileSync(join(drizzleDir, file), "utf8");
      const statements = splitSqlStatements(sql);
      if (statements.length === 0) {
        throw new Error(`Migration ${file} contains no SQL statements.`);
      }
      const now = new Date().toISOString();
      log(`Applying migration ${file} (${statements.length} statements)...`);
      await db.batch([
        ...statements.map((statement) => db.prepare(statement)),
        db.prepare(
          `INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (${sqlQuote(file)}, ${sqlQuote(now)});`,
        ),
      ]);
      applied.push(file);
    }

    if (baselined.length > 0) {
      const now = new Date().toISOString();
      const values = baselined
        .map((file) => `(${sqlQuote(file)}, ${sqlQuote(now)})`)
        .join(", ");
      await db
        .prepare(`INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES ${values};`)
        .run();
    }

    log(
      `Database migrations complete: ${applied.length} applied, ${baselined.length} baselined, ${files.length} total.`,
    );
    return {
      total: files.length,
      applied,
      baselined,
      skipped: files.length - applied.length - baselined.length,
    };
  } finally {
    await mf.dispose();
  }
}

function readArg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index + 1 >= process.argv.length) return "";
  return process.argv[index + 1];
}

const isEntryPoint =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isEntryPoint) {
  const d1Persist = readArg("--d1-persist");
  const databaseId = readArg("--database-id");
  const drizzleDir = readArg("--drizzle-dir") || fileURLToPath(new URL("../drizzle", import.meta.url));
  if (!d1Persist || !databaseId) {
    console.error("Usage: migrations.mjs --d1-persist <dir> --database-id <uuid> [--drizzle-dir <dir>]");
    process.exitCode = 2;
  } else {
    await migrateLocalDatabase({ drizzleDir, d1Persist, databaseId, log: console.log });
  }
}
