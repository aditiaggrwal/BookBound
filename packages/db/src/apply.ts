import { readdirSync, readFileSync } from 'node:fs'
import type postgres from 'postgres'

/**
 * Runs every SQL file in packages/db/sql, in name order. Each statement is written to be safe to run again,
 * so the API can call this every time it starts and a pulled schema change never leaves the app half-updated.
 */
export async function applySchema(client: postgres.Sql): Promise<void> {
  const dir = new URL('../sql/', import.meta.url)
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
  for (const name of files) {
    const statements = readFileSync(new URL(name, dir), 'utf8')
      .split(/;\s*\n/)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0)
    for (const statement of statements) await client.unsafe(statement)
  }
}
