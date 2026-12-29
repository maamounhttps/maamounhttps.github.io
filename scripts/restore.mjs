// Puts a backup into a NEW, empty project where all the migrations were run.
// It refuses a project that already contains people or documents.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  ask,
  closeQuestions,
  connect,
  fail,
  must,
  readPeople,
  readTable,
  TABLES,
} from './backup-common.mjs'

const folder = path.resolve(process.argv[2] ?? '')
if (!process.argv[2] || !existsSync(path.join(folder, 'documents.json'))) {
  fail('Give the dated folder of a backup: npm run restore -- "C:\\...\\2027-01-15_18-30-00"')
}
const filesFolder = path.join(folder, '../files')
/** These tables did not exist yet when the oldest backups were made. */
const ADDED_LATER = ['requests', 'request_votes', 'proposals']
const read = (name) => {
  const file = path.join(folder, `${name}.json`)
  if (!existsSync(file) && ADDED_LATER.includes(name)) return []
  return JSON.parse(readFileSync(file, 'utf8'))
}
// Before changing anything: every file must exist and be readable.
for (const name of ['people', ...TABLES.map((table) => table.name)]) {
  try {
    read(name)
  } catch {
    fail(`the backup is damaged: ${name}.json is missing or not readable.`)
  }
}

const address = await ask('Address of the NEW project (https://....supabase.co): ')
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(address)) fail('This address is not correct.')
const client = await connect(address)
const project = new URL(address).host.split('.')[0]

async function insert(name, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    must(await client.from(name).insert(rows.slice(i, i + 500)), name)
  }
  console.log(`${name}: ${rows.length}`)
}

/** A new version comes after the document that it replaces, or the database refuses it. */
function oldestFirst(documents) {
  const waiting = new Map(documents.map((doc) => [doc.id, doc]))
  const sorted = []
  const add = (doc) => {
    if (!doc || !waiting.delete(doc.id)) return
    add(waiting.get(doc.replaces_id))
    sorted.push(doc)
  }
  documents.forEach(add)
  return sorted
}

/** These three are created by the migrations. The rest must be empty. */
const CREATED_BY_MIGRATIONS = ['classes', 'subjects', 'class_codes']

let started = false
try {
  const used = (await readPeople(client)).length > 0 ? ['accounts'] : []
  for (const table of TABLES) {
    if (CREATED_BY_MIGRATIONS.includes(table.name)) continue
    if ((await readTable(client, table)).length > 0) used.push(table.name)
  }
  if (used.length > 0) fail(`the project "${project}" is not empty (${used.join(', ')}).`)

  const answer = await ask(`Type ${project} to put the backup into this project: `)
  if (answer !== project) fail('Nothing was changed.')
  closeQuestions()
  started = true

  // The class and the subjects of the migrations are replaced by those of the backup.
  for (const name of ['subjects', 'class_codes', 'classes']) {
    must(await client.from(name).delete().not('id', 'is', null), `empty ${name}`)
  }
  // The same ids as before. Google sign-in finds the account again with the email address.
  const people = read('people')
  for (const { id, email } of people) {
    must(await client.auth.admin.createUser({ id, email, email_confirm: true }), 'account')
  }
  console.log(`people: ${people.length}`)

  const documents = read('documents')
  const missing = []
  for (const doc of documents) {
    const file = path.join(filesFolder, doc.file_path)
    if (!existsSync(file)) {
      missing.push(doc.title)
      continue
    }
    const body = new Blob([readFileSync(file)], { type: 'application/pdf' })
    must(await client.storage.from('documents').upload(doc.file_path, body), doc.title)
  }
  console.log(`files: ${documents.length - missing.length}`)

  for (const { name } of TABLES) {
    let rows = read(name)
    if (name === 'documents') rows = oldestFirst(rows)
    // The database numbers the lines of the history itself. The order stays the same.
    if (name === 'review_log') rows = rows.map(({ id: _id, ...row }) => row)
    await insert(name, rows)
  }
  if (missing.length > 0) console.log(`\nWithout a file (deleted before): ${missing.join(', ')}`)
  console.log('\nRestore complete.')
} catch (error) {
  fail(
    started
      ? `${error.message}\nThe new project is only partly filled. Empty it before trying again.`
      : `${error.message}\nNothing was changed.`,
  )
}
process.exit(0)
