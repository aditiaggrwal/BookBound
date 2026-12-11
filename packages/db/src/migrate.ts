import { readdirSync, readFileSync } from 'node:fs'
import { loadEnv } from '@bookbound/shared/env'
import { createDb } from './client'

loadEnv(import.meta.url)

const sqlDir = new URL('../sql/', import.meta.url)
const statements = readdirSync(sqlDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .flatMap((name) =>
    readFileSync(new URL(name, sqlDir), 'utf8')
      .split(/;\s*\n/)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0),
  )

const { client } = createDb()

for (const statement of statements) {
  await client.unsafe(statement)
}

await client.end()
console.log('Database schema is ready.')
