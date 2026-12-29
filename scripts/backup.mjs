// Saves the database and the PDF files on this computer. It only reads: nothing changes online.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  ask,
  BACKUP_FOLDER,
  closeQuestions,
  connect,
  fail,
  must,
  readPeople,
  readTable,
  realAddress,
  TABLES,
} from './backup-common.mjs'

const real = realAddress()
const address = (await ask(`Project address [${real}]: `)) || real
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(address)) fail('This address is not correct.')
const client = await connect(address)
closeQuestions()

const project = new URL(address).host.split('.')[0]
// For example 2027-01-15_18-30-00
const date = new Date().toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')
const folder = path.join(BACKUP_FOLDER, project, date)
// Shared by all the backups: a file never changes, so it is downloaded only once.
const filesFolder = path.join(BACKUP_FOLDER, project, 'files')

/** The files that exist online, with their size. */
async function listFiles() {
  const bucket = client.storage.from('documents')
  const sizes = new Map()
  const all = async (prefix) => {
    const found = []
    for (;;) {
      const part = must(await bucket.list(prefix, { limit: 1000, offset: found.length }), 'list')
      found.push(...part)
      if (part.length < 1000) return found
    }
  }
  for (const person of await all('')) {
    for (const file of await all(person.name)) {
      sizes.set(`${person.name}/${file.name}`, file.metadata.size)
    }
  }
  return sizes
}

try {
  const tables = { people: await readPeople(client) }
  for (const table of TABLES) tables[table.name] = await readTable(client, table)

  mkdirSync(folder, { recursive: true })
  for (const [name, rows] of Object.entries(tables)) {
    writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(rows, null, 2))
    console.log(`${name}: ${rows.length}`)
  }

  const online = await listFiles()
  const problems = []
  let downloaded = 0
  let deleted = 0
  for (const doc of tables.documents) {
    const target = path.join(filesFolder, doc.file_path)
    if (existsSync(target)) continue
    if (!online.has(doc.file_path)) {
      deleted++ // the admin freed this space
      continue
    }
    const { data, error } = await client.storage.from('documents').download(doc.file_path)
    if (error) {
      problems.push(`${doc.title}: ${error.message}`)
      continue
    }
    const content = Buffer.from(await data.arrayBuffer())
    if (content.length !== online.get(doc.file_path)) {
      problems.push(`${doc.title}: incomplete download`)
      continue
    }
    const hash = createHash('sha256').update(content).digest('hex')
    if (hash !== doc.file_hash) console.log(`Note: "${doc.title}" has an unexpected fingerprint.`)
    // Written under another name first, so an interrupted backup leaves no broken file.
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(`${target}.part`, content)
    renameSync(`${target}.part`, target)
    downloaded++
  }

  // Read again: the backup is good only if every saved table can be opened.
  for (const [name, rows] of Object.entries(tables)) {
    const saved = JSON.parse(readFileSync(path.join(folder, `${name}.json`), 'utf8'))
    if (saved.length !== rows.length) problems.push(`${name}: not saved correctly`)
  }

  console.log(`files: ${downloaded} new, ${deleted} deleted online`)
  if (problems.length > 0) fail(`the backup is NOT complete. Run it again.\n${problems.join('\n')}`)
  console.log(`\nBackup complete: ${folder}`)
  console.log('It contains names and email addresses. Keep it private.')
} catch (error) {
  fail(`the backup is NOT complete. ${error.message}`)
}
process.exit(0)
