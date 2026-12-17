import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { schema } from './schema.js'

export type CreateDbOptions = {
  /** Most connections this process may hold. Serverless functions should keep this small. */
  max?: number
}

/**
 * Transaction poolers (PgBouncer, Neon's -pooler hosts, Supabase on 6543) cannot keep prepared statements
 * between queries, so they are turned off for those URLs. DATABASE_PREPARE=false forces the same.
 */
export function usesPooler(databaseUrl: string): boolean {
  if (process.env.DATABASE_PREPARE === 'false') return true
  return /pooler|pgbouncer=true|:6543\b/i.test(databaseUrl)
}

export function createDb(databaseUrl = process.env.DATABASE_URL, options: CreateDbOptions = {}) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env and start Postgres.')
  }
  const client = postgres(databaseUrl, {
    max: options.max ?? 5,
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: !usesPooler(databaseUrl),
    onnotice: () => undefined,
  })
  const db = drizzle(client, { schema })
  return { db, client }
}

export type Database = ReturnType<typeof createDb>['db']
export type SqlClient = ReturnType<typeof createDb>['client']
