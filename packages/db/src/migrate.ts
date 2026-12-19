import { loadEnv } from '@bookbound/shared/env'
import { applySchema } from './apply'
import { createDb } from './client'

loadEnv(import.meta.url)

const { client } = createDb()
try {
  await applySchema(client)
  console.log('Database schema is ready.')
} finally {
  await client.end()
}
