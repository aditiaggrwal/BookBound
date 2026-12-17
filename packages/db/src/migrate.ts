import { loadEnv } from '@bookbound/shared/env'
import { createDb } from './client'
import { applyMigrations } from './migrations'

loadEnv(import.meta.url)

// Migrations take a lock, so use the direct connection when the host provides one next to a pooled URL.
const url = process.env.DATABASE_URL_UNPOOLED?.trim() || process.env.DATABASE_URL?.trim() || ''
if (url === '') {
  if (process.argv.includes('--if-configured')) {
    console.log('migrate: DATABASE_URL is not set, skipping. The hosted app applies migrations when it starts.')
    process.exit(0)
  }
  console.error('DATABASE_URL is not set. Copy .env.example to .env and start Postgres.')
  process.exit(1)
}

const { client } = createDb(url, { max: 1 })
try {
  const applied = await applyMigrations(client)
  console.log(applied.length > 0 ? `Applied ${applied.join(', ')}.` : 'Database schema is up to date.')
} finally {
  await client.end()
}
