// Shared by backup.mjs and restore.mjs.
import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { createClient } from '@supabase/supabase-js'

/** Next to the project folder, never inside it: Git cannot publish it by mistake. */
export const BACKUP_FOLDER = path.resolve(import.meta.dirname, '../../daftari-backup')

/** In the order that a restore needs: a table comes after the tables that it points to. */
export const TABLES = [
  { name: 'classes', order: 'id' },
  { name: 'profiles', order: 'id' },
  { name: 'memberships', order: 'user_id' },
  { name: 'class_codes', order: 'id' },
  { name: 'subjects', order: 'id' },
  { name: 'documents', order: 'id' },
  { name: 'reports', order: 'id' },
  { name: 'review_log', order: 'id' },
  { name: 'proposals', order: 'id' },
  { name: 'requests', order: 'id' },
  { name: 'request_votes', order: 'request_id', then: 'user_id' },
]

export function fail(message) {
  console.error(`\nSTOPPED: ${message}`)
  process.exit(1)
}

export function realAddress() {
  if (existsSync('.env.local')) process.loadEnvFile('.env.local')
  return process.env.VITE_SUPABASE_URL ?? ''
}

let input = null
let lines = null
let hidden = false

/** Asks a question. With "secret", the answer is not displayed. */
export async function ask(question, secret = false) {
  if (!input) {
    const output = new Writable({
      write(chunk, _encoding, done) {
        if (!hidden) process.stdout.write(chunk)
        done()
      },
    })
    input = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY })
    lines = input[Symbol.asyncIterator]()
  }
  process.stdout.write(question)
  hidden = secret
  const { value } = await lines.next()
  hidden = false
  if (secret) process.stdout.write('\n')
  return (value ?? '').trim()
}

export function closeQuestions() {
  input?.close()
}

/** The secret key passes every rule. It stays in memory and is never written anywhere. */
export async function connect(address) {
  const key = await ask('Secret key (sb_secret_..., it is not displayed): ', true)
  if (!key.startsWith('sb_secret_')) fail('This is not a secret key. It starts with sb_secret_.')
  return createClient(address, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function must({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.message}`)
  return data
}

/** Reads a whole table, 1000 lines at a time. */
export async function readTable(client, { name, order, then = order }) {
  const rows = []
  for (;;) {
    const part = must(
      await client
        .from(name)
        .select('*')
        .order(order)
        .order(then)
        .range(rows.length, rows.length + 999),
      name,
    )
    rows.push(...part)
    if (part.length < 1000) return rows
  }
}

/** Only the id and the email: enough to give people their account back. */
export async function readPeople(client) {
  const people = []
  for (let page = 1; ; page++) {
    const { users } = must(await client.auth.admin.listUsers({ page, perPage: 1000 }), 'accounts')
    people.push(...users.map(({ id, email }) => ({ id, email })))
    if (users.length < 1000) return people
  }
}
