// Runs a .sql file against DATABASE_URL. Usage: node --env-file=.env scripts/db-run.mjs db/schema.sql
import { readFileSync } from 'node:fs'
import { Pool } from 'pg'

const file = process.argv[2]
if (!file) {
  console.error('Usage: node scripts/db-run.mjs <path-to-sql-file>')
  process.exit(1)
}

const sql = readFileSync(file, 'utf8')
const pool = new Pool({ connectionString: process.env.DATABASE_URL })

try {
  await pool.query(sql)
  console.log(`✅ Ran ${file}`)
} catch (err) {
  console.error(`❌ Failed running ${file}`)
  console.error(err)
  process.exit(1)
} finally {
  await pool.end()
}
