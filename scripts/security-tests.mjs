// Checks the database and Storage rules on the project "daftari-test", with fake people.
// Everything it creates is deleted at the end. It refuses to run on the real project.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import process from 'node:process'
import { createClient } from '@supabase/supabase-js'

for (const file of ['.env.local', '.env.test.local']) {
  if (existsSync(file)) process.loadEnvFile(file)
}
const { TEST_SUPABASE_URL: url, TEST_PUBLISHABLE_KEY: key, TEST_SECRET_KEY: secret } = process.env
if (!url || !key || !secret) stop('Fill in .env.test.local first. See .env.test.example.')
if (!process.env.VITE_SUPABASE_URL) stop('.env.local is missing, so I cannot rule out the real project.')
if (new URL(url).host === new URL(process.env.VITE_SUPABASE_URL).host) {
  stop('This is the REAL project. Use the values of daftari-test.')
}

function stop(message) {
  console.error(message)
  process.exit(1)
}

const options = { auth: { persistSession: false, autoRefreshToken: false } }
const owner = createClient(url, secret, options) // passes every rule: only to prepare and clean up
const visitor = createClient(url, key, options)
const run = randomUUID().slice(0, 8)
const people = {}
const paths = []
const documents = []
let classId = null
let failures = 0

function check(name, passed, details) {
  if (!passed) failures++
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`)
  if (!passed && details !== undefined) console.log('      ', JSON.stringify(details))
}

function must({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.message}`)
  return data
}

/** True if the answer is an error or contains nothing. */
const nothing = ({ data, error }) => Boolean(error) || data === null || data.length === 0

async function createPerson(name) {
  const email = `test-${name}-${run}@example.com`
  const password = randomBytes(24).toString('base64url')
  const created = await owner.auth.admin.createUser({ email, password, email_confirm: true })
  const { user } = must(created, `create ${name}`)
  people[name] = { id: user.id, client: createClient(url, key, options) }
  must(await people[name].client.auth.signInWithPassword({ email, password }), `sign in ${name}`)
}

const pdf = (text) => new Blob([`%PDF-1.4\n% TEST ${run} ${text}\n%%EOF`], { type: 'application/pdf' })
const hashOf = (text) => createHash('sha256').update(run + text).digest('hex')
const files = (client) => client.storage.from('documents')
const newPath = (person) => `${person.id}/${randomUUID()}.pdf`

async function upload(client, path, body, contentType = 'application/pdf', upsert = false) {
  paths.push(path)
  return files(client).upload(path, body, { contentType, upsert })
}

async function prepare() {
  // One after the other: Supabase limits how fast accounts can be created.
  for (const name of ['admin', 'student', 'other', 'outsider']) await createPerson(name)
  const { admin, student, other } = people

  const classes = must(await owner.from('classes').select('id').eq('name', 'L1 LCS'), 'class')
  classId = classes[0]?.id
  if (!classId) throw new Error('The class is missing. Run the three SQL files first.')

  const profile = (name, role) => ({ id: people[name].id, display_name: `Test ${name}`, role })
  must(
    await owner
      .from('profiles')
      .insert([profile('admin', 'admin'), profile('student', 'student'), profile('other', 'student')]),
    'profiles',
  )
  must(
    await owner
      .from('memberships')
      .insert([admin, student, other].map((person) => ({ class_id: classId, user_id: person.id }))),
    'memberships',
  )
}

async function main() {
  await prepare()
  const { admin, student, other, outsider } = people
  const subjects = must(await student.client.from('subjects').select('id'), 'subjects')
  check('a member sees the subjects', subjects.length > 0)
  const subjectId = subjects[0].id

  const publish = (client, path, text) =>
    client.rpc('admin_publish_document', {
      subject_id: subjectId,
      type: 'td',
      number: 1,
      title: `TEST ${run}`,
      academic_year: '2026-2027',
      has_solution: false,
      sharing_basis: 'own_work',
      file_path: path,
      file_hash: hashOf(text),
      page_count: 1,
    })

  // Publishing
  const published = newPath(admin)
  const sent = await upload(admin.client, published, pdf('published'))
  check('the admin can send a PDF', !sent.error, sent.error?.message)
  const refusedPublish = await publish(student.client, published, 'published')
  check('a student cannot publish', refusedPublish.error?.code === '42501', refusedPublish)
  const result = await publish(admin.client, published, 'published')
  check('the admin can publish', !result.error, result.error)
  if (result.data) documents.push(result.data)

  // Test 2: role and membership
  const role = await student.client.from('profiles').update({ role: 'admin' }).eq('id', student.id)
  check('a student cannot change their role', role.error?.code === '42501', role)
  const membership = await outsider.client
    .from('memberships')
    .insert({ class_id: classId, user_id: outsider.id })
  check('a person cannot add themselves to the class', membership.error?.code === '42501', membership)

  // Test 3: another student's pending file (placed by the owner, students cannot send yet)
  const pendingPath = newPath(other)
  must(await upload(owner, pendingPath, pdf('pending')), 'pending file')
  const pending = must(
    await owner
      .from('documents')
      .insert({
        subject_id: subjectId,
        type: 'td',
        title: `TEST pending ${run}`,
        academic_year: '2026-2027',
        sharing_basis: 'own_work',
        file_path: pendingPath,
        file_hash: hashOf('pending'),
        file_size: 50,
        uploaded_by: other.id,
      })
      .select('id'),
    'pending document',
  )
  documents.push(pending[0].id)
  const readPending = await student.client.from('documents').select('id').eq('id', pending[0].id)
  check("a student cannot read another student's pending document", nothing(readPending))
  const linkPending = await files(student.client).createSignedUrl(pendingPath, 60)
  check("a student cannot open another student's pending file", Boolean(linkPending.error))
  const ownPending = await files(other.client).createSignedUrl(pendingPath, 60)
  check('the sender can open their own pending file', !ownPending.error, ownPending.error?.message)

  // Test 4: published files
  await files(admin.client).remove([published])
  await files(student.client).remove([published])
  await files(admin.client).upload(published, pdf('REPLACED'), {
    contentType: 'application/pdf',
    upsert: true,
  })
  const link = await files(student.client).createSignedUrl(published, 60)
  const content = link.data ? await (await fetch(link.data.signedUrl)).text() : ''
  check('a published file cannot be deleted or replaced', content.includes(`TEST ${run} published`))

  // Tests 5 and 6: outside the class
  for (const [name, client] of [
    ['a person without the class code', outsider.client],
    ['a visitor', visitor],
  ]) {
    const answers = await Promise.all([
      client.from('classes').select('id'),
      client.from('subjects').select('id'),
      client.from('documents').select('id'),
      client.from('profiles').select('id'),
      files(client).list(admin.id),
    ])
    check(`${name} reads nothing`, answers.every(nothing))
    const signed = await files(client).createSignedUrl(published, 60)
    check(`${name} cannot open a file`, Boolean(signed.error))
  }
  const publicUrl = files(visitor).getPublicUrl(published).data.publicUrl
  check('the bucket has no public address', !(await fetch(publicUrl)).ok)
  const secretTable = await student.client.from('class_codes').select('code_hash')
  check('nobody can read the class code hash', secretTable.error?.code === '42501', secretTable)

  // Test 8: what Storage accepts
  const text = await upload(admin.client, newPath(admin), new Blob(['hello'], { type: 'text/plain' }), 'text/plain')
  check('a file declared as text is refused', Boolean(text.error))
  const big = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' })
  const tooBig = await upload(admin.client, newPath(admin), big)
  check('a file over 10 MB is refused', Boolean(tooBig.error))
  const badName = await upload(admin.client, `${admin.id}/original-name-${run}.pdf`, pdf('name'))
  check('a file cannot keep its original name', Boolean(badName.error))
  const html = new Blob(['<html>not a pdf</html>'], { type: 'application/pdf' })
  const fake = await upload(admin.client, newPath(admin), html)
  console.log(
    `INFO  a fake PDF (text declared as PDF) is ${fake.error ? 'refused' : 'ACCEPTED'} by Storage`,
  )

  await sendingTests(subjectId, published)

  // Wrong class codes: 6 at the same moment, to check that speed does not help.
  const guesses = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      outsider.client.rpc('join_class', { code: `WRONG-${run}-${i}`, display_name: 'Test guess' }),
    ),
  )
  const words = guesses.map((guess) => guess.data ?? guess.error?.message).sort()
  check(
    'the sixth wrong code is blocked, even all at once',
    words.filter((word) => word === 'wrong_code').length === 5 && words.includes('too_many_attempts'),
    words,
  )
}

/** Phase 2: what a member can send. */
async function sendingTests(subjectId, publishedPath) {
  const { admin, student, other, outsider } = people
  const details = (path, text) => ({
    subject_id: subjectId,
    type: 'td',
    number: 2,
    title: `TEST send ${run}`,
    academic_year: '2026-2027',
    has_solution: false,
    sharing_basis: 'own_work',
    file_path: path,
    file_hash: hashOf(text),
    page_count: 1,
  })
  const submit = async (person, path, text, extra = {}) => {
    const answer = await person.client.rpc('submit_document', {
      ...details(path, text),
      replaces_id: null,
      ...extra,
    })
    if (answer.data) documents.push(answer.data)
    return answer
  }
  const readable = async (person, path) =>
    !(await files(person.client).createSignedUrl(path, 60)).error

  const path = newPath(student)
  const sent = await upload(student.client, path, pdf('send'))
  check('a member can send a file', !sent.error, sent.error?.message)
  const elsewhere = await upload(student.client, newPath(other), pdf('elsewhere'))
  check("a member cannot write in another person's folder", Boolean(elsewhere.error))
  const outside = await upload(outsider.client, newPath(outsider), pdf('outside'))
  check('a non-member cannot send a file', Boolean(outside.error))

  const cheat = await submit(student, path, 'send', { status: 'approved' })
  check('a student cannot choose the status', Boolean(cheat.error))
  const stolen = await submit(other, path, 'send')
  check("a student cannot submit another person's file", stolen.error?.code === '42501', stolen)
  const result = await submit(student, path, 'send')
  check('a student can submit', !result.error, result.error)
  const row = must(
    await owner.from('documents').select('status, uploaded_by').eq('id', result.data),
    'read submitted document',
  )[0]
  check('it is pending, in their name', row.status === 'pending' && row.uploaded_by === student.id)
  check('the sender can open it', await readable(student, path))
  check('the admin can open it', await readable(admin, path))
  check('another student cannot open it', !(await readable(other, path)))

  const change = await student.client
    .from('documents')
    .update({ status: 'approved' })
    .eq('id', result.data)
  check('test 1: a student cannot approve their document', change.error?.code === '42501', change)
  await files(student.client).remove([path])
  await files(student.client).upload(path, pdf('SWAPPED'), {
    contentType: 'application/pdf',
    upsert: true,
  })
  const signed = await files(student.client).createSignedUploadUrl(path, { upsert: true })
  check('a student cannot get a link to replace the file', Boolean(signed.error))
  const link = await files(student.client).createSignedUrl(path, 60)
  const content = link.data ? await (await fetch(link.data.signedUrl)).text() : ''
  check('a submitted file cannot be deleted or replaced', content.includes(`TEST ${run} send`))

  const copy = newPath(student)
  await upload(student.client, copy, pdf('published'))
  const duplicate = await submit(student, copy, 'published')
  check('an already published file is refused', duplicate.error?.code === 'DF002', duplicate)
  check('the published file is still there', await readable(student, publishedPath))

  const theft = await other.client.rpc('withdraw_document', { document_id: result.data })
  check("a student cannot withdraw another person's document", theft.error?.code === '42501', theft)
  const early = await student.client.rpc('resubmit_document', {
    ...details(copy, 'copy'),
    document_id: result.data,
  })
  check('a pending document cannot be sent again', early.error?.code === '42501', early)
  must(
    await owner
      .from('documents')
      .update({ status: 'needs_changes', review_reason: 'TEST reason' })
      .eq('id', result.data),
    'ask for changes',
  )
  const mine = must(await student.client.rpc('my_documents'), 'my documents')
  check('the sender reads the reason', mine.some((doc) => doc.review_reason === 'TEST reason'))
  const again = await student.client.rpc('resubmit_document', {
    ...details(copy, 'copy'),
    document_id: result.data,
  })
  check('after "changes requested", a new file can be sent', !again.error, again.error)
  const withdrawn = await student.client.rpc('withdraw_document', { document_id: result.data })
  check('a student can withdraw a pending document', !withdrawn.error, withdrawn.error)
  const removed = await files(student.client).remove([copy, path])
  check('the files of a withdrawn document can be deleted', removed.data?.length === 2, removed)

  const results = []
  for (let i = 0; i < 6; i++) {
    const loose = await upload(student.client, newPath(student), pdf(`loose ${i}`))
    results.push(loose.error ? 'refused' : 'ok')
  }
  check('at most 5 files without a document', results.join() === 'ok,ok,ok,ok,ok,refused', results)
}

async function cleanUp() {
  const problems = []
  const note = (step, { error }) => error && problems.push(`${step}: ${error.message}`)
  if (documents.length) {
    note('review_log', await owner.from('review_log').delete().in('document_id', documents))
    note('documents', await owner.from('documents').delete().in('id', documents))
  }
  if (paths.length) note('files', await files(owner).remove(paths))
  for (const person of Object.values(people)) {
    note('person', await owner.auth.admin.deleteUser(person.id))
  }
  console.log(problems.length ? `CLEAN-UP PROBLEMS: ${problems.join('; ')}` : 'Test data deleted.')
}

try {
  await main()
} catch (error) {
  failures++
  console.error('STOPPED:', error.message)
} finally {
  await cleanUp()
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`)
process.exitCode = failures === 0 ? 0 : 1
