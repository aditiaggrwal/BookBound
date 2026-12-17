import { readdirSync, readFileSync } from 'node:fs'
import type { SqlClient } from './client'

export type MigrationFile = { name: string; sql: string }

// The hosted bundle inlines the SQL files at build time (scripts/bundle-api.mjs), so serverless
// functions do not need to read them from disk. Everywhere else they are read from packages/db/sql.
declare const __BOOKBOUND_MIGRATIONS__: MigrationFile[] | undefined

export function migrationFiles(): MigrationFile[] {
  if (typeof __BOOKBOUND_MIGRATIONS__ !== 'undefined') return __BOOKBOUND_MIGRATIONS__
  const dir = new URL('../sql/', import.meta.url)
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(new URL(name, dir), 'utf8') }))
}

function statements(text: string): string[] {
  return text
    .split(/;\s*\n/)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0)
}

/**
 * Apply every SQL file not yet recorded in schema_migrations, in name order.
 * Runs in one transaction under a transaction-scoped advisory lock, so concurrent cold starts
 * wait for each other and it also works through a transaction pooler.
 * Every file is written to be safe to re-run, so databases created before schema_migrations existed are fine.
 */
export async function applyMigrations(client: SqlClient, files = migrationFiles()): Promise<string[]> {
  return client.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7272741)`
    await tx`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`
    const rows = await tx<{ name: string }[]>`select name from schema_migrations`
    const done = new Set(rows.map((row) => row.name))
    const applied: string[] = []
    for (const file of files) {
      if (done.has(file.name)) continue
      for (const statement of statements(file.sql)) {
        await tx.unsafe(statement)
      }
      await tx`insert into schema_migrations (name) values (${file.name})`
      applied.push(file.name)
    }
    return applied
  })
}
