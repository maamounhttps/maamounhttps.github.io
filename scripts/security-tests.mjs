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
/** Used only by the tests, so that their requests are easy to find and delete. */
const REQUEST_YEAR = '2098-2099'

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
  for (const name of ['admin', 'student', 'other', 'moderator', 'outsider']) await createPerson(name)
  const { admin, student, other, moderator } = people

  const classes = must(await owner.from('classes').select('id').eq('name', 'L1 LCS'), 'class')
  classId = classes[0]?.id
  if (!classId) throw new Error('The class is missing. Run the three SQL files first.')

  const profile = (name, role) => ({ id: people[name].id, display_name: `Test ${name}`, role })
  must(
    await owner
      .from('profiles')
      .insert([
        profile('admin', 'admin'),
        profile('student', 'student'),
        profile('other', 'student'),
        profile('moderator', 'moderator'),
      ]),
    'profiles',
  )
  must(
    await owner
      .from('memberships')
      .insert([admin, student, other, moderator].map((person) => ({ class_id: classId, user_id: person.id }))),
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

  await reviewTests(subjectId)
  await sendingTests(subjectId, published)
  await adminTests(subjectId, published)
  await requestTests(subjectId)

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

  await classTests(subjectId)
}

/** Phase 3: decisions, versions and reports. */
async function reviewTests(subjectId) {
  const { admin, student, other, moderator, outsider } = people
  /** Sends a file and submits it, like the website does. */
  const propose = async (person, text, replacesId = null) => {
    const path = newPath(person)
    must(await upload(person.client, path, pdf(text)), `file ${text}`)
    const answer = await person.client.rpc('submit_document', {
      subject_id: subjectId,
      type: 'tp',
      number: 5,
      title: `TEST ${text} ${run}`,
      academic_year: '2026-2027',
      has_solution: false,
      sharing_basis: 'own_work',
      file_path: path,
      file_hash: hashOf(text),
      page_count: 1,
      replaces_id: replacesId,
    })
    const id = must(answer, `submit ${text}`)
    documents.push(id)
    return { id, path }
  }
  const review = (client, doc, decision, reason = null, path = doc.path) =>
    client.rpc('review_document', { document_id: doc.id, seen_file_path: path, decision, reason })
  const report = (client, doc, reason) =>
    client.rpc('report_document', { document_id: doc.id, reason, details: `TEST ${run}` })
  const handle = (client, id, decision, reason = null) =>
    client.rpc('handle_report', { report_id: id, decision, reason })
  const statusOf = async (doc) =>
    must(await owner.from('documents').select('status').eq('id', doc.id), 'status')[0].status
  const canOpen = async (person, doc) =>
    !(await files(person.client).createSignedUrl(doc.path, 60)).error

  const first = await propose(student, 'first')
  const own = await propose(moderator, 'own')
  const refusals = await Promise.all(
    [student.client, other.client, outsider.client, visitor].flatMap((client) => [
      review(client, first, 'approve'),
      client.rpc('review_queue'),
      client.rpc('review_details', { document_id: first.id }),
    ]),
  )
  check('test 1: only reviewers can decide or read the queue', refusals.every((a) => a.error), refusals)
  check('test 1: the document still waits', (await statusOf(first)) === 'pending')
  const self = await review(moderator.client, own, 'approve')
  check('test 7: a moderator cannot approve their own document', self.error?.code === '42501', self)
  const wrongFile = await review(moderator.client, first, 'approve', null, own.path)
  check('approving another file than the one read is refused', wrongFile.error?.code === 'DF003')
  const noReason = await review(moderator.client, first, 'reject')
  check('rejecting without a reason is refused', noReason.error?.code === '23514', noReason)

  // Two reviewers at the same moment
  const both = await Promise.all([
    review(admin.client, first, 'approve'),
    review(moderator.client, first, 'approve'),
  ])
  check('two reviewers together: only one decision counts', both.filter((a) => !a.error).length === 1, both)
  check('members can open the approved file', await canOpen(other, first))

  // Two better versions, approved at the same moment
  const second = await propose(student, 'second', first.id)
  const third = await propose(other, 'third', first.id)
  const versions = await Promise.all([
    review(admin.client, second, 'approve'),
    review(moderator.client, third, 'approve'),
  ])
  const states = await Promise.all([first, second, third].map(statusOf))
  check(
    'test 9: exactly one version stays published',
    versions.every((a) => !a.error) &&
      states.filter((status) => status === 'approved').length === 1 &&
      states.filter((status) => status === 'archived').length === 2,
    { versions, states },
  )
  check('members cannot open an archived version', !(await canOpen(other, first)))

  // Reports
  const current = states[1] === 'approved' ? second : third
  const outside = await Promise.all([
    report(outsider.client, current, 'personal_info'),
    report(visitor, current, 'personal_info'),
  ])
  check('only members can report', outside.every((a) => a.error), outside)
  const mild = await report(other.client, current, 'unreadable')
  check('an ordinary report does not hide', mild.data === false, mild)
  const twice = await report(other.client, current, 'personal_info')
  check('the same person cannot report twice', twice.error?.code === 'DF005', twice)
  const serious = await report(admin.client, current, 'personal_info')
  check('a serious report hides the document', serious.data === true, serious)
  check('members cannot open a hidden file', !(await canOpen(current === second ? other : student, current)))
  const direct = await other.client.from('reports').select('id')
  check('members cannot read reports', direct.error?.code === '42501', direct)
  const queue = must(await moderator.client.rpc('review_queue'), 'queue')
  const open = queue.reports.filter((item) => item.document_id === current.id)
  check('reviewers see both reports', open.length === 2, queue.reports.length)
  const byStudent = await handle(student.client, open[0].id, 'keep')
  check('a student cannot handle a report', byStudent.error?.code === '42501', byStudent)
  for (const item of open) must(await handle(moderator.client, item.id, 'keep'), 'keep')
  check('keeping the document brings it back', (await statusOf(current)) === 'approved')

  // At most 3 a day, even all at once. "own" is published for that.
  must(await review(admin.client, own, 'approve'), 'admin approves')
  const targets = [own, current, own, current, own].map((doc) =>
    report(student.client, doc, 'wrong_details'),
  )
  const burst = await Promise.all(targets)
  check('reports sent together do not pass the rules', burst.filter((a) => !a.error).length === 2, burst)
  await owner.from('reports').update({ status: 'kept' }).eq('reported_by', student.id)
  const more = await Promise.all([own, current].map((doc) => report(student.client, doc, 'other')))
  const codes = more.map((a) => a.error?.code ?? 'ok').sort()
  check('at most 3 reports a day', codes.join() === 'DF004,ok', codes)
}

/** Phase 4: the admin page. The admin never changes the class code here: it may be in use. */
async function adminTests(subjectId, publishedPath) {
  const { admin, student, other, moderator, outsider } = people
  const target = documents[0] // published by the admin at the start
  const calls = [
    ['admin_overview', {}],
    [
      'admin_save_subject',
      { subject_id: null, name: 'TEST', slug: `test-${run}`, file_code: 'T', semester: 1, hidden: true },
    ],
    ['admin_order_subjects', { subject_ids: [subjectId] }],
    ['admin_delete_subject', { subject_id: subjectId }],
    ['admin_set_class_code', { code: `TEST-${run}-CODE`, expires_on: '2099-01-01' }],
    ['admin_set_moderator', { member_id: student.id, is_moderator: true }],
    ['admin_restore_document', { document_id: target }],
  ]
  const clients = [student.client, moderator.client, outsider.client, visitor]
  const answers = await Promise.all(
    clients.flatMap((client) => calls.map(([name, values]) => client.rpc(name, values))),
  )
  check(
    'admin functions are closed to everybody else',
    answers.every((answer) => answer.error?.code === '42501'),
    answers.map((answer) => answer.error?.code ?? 'OPEN'),
  )

  const overview = must(await admin.client.rpc('admin_overview'), 'overview')
  check('the admin page shows no email address', !JSON.stringify(overview).includes('@'))
  check('the storage used is counted', overview.storage.some((part) => part.bytes > 0))
  const setModerator = (id, value) =>
    admin.client.rpc('admin_set_moderator', { member_id: id, is_moderator: value })
  must(await setModerator(other.id, true), 'moderator')
  const reads = await other.client.rpc('review_queue')
  must(await setModerator(other.id, false), 'student')
  const blocked = await other.client.rpc('review_queue')
  check('a role changes at once, both ways', !reads.error && blocked.error?.code === '42501')
  const self = await setModerator(admin.id, false)
  check('the role of the admin cannot change', self.error?.code === '42501', self)
  const full = await admin.client.rpc('admin_delete_subject', { subject_id: subjectId })
  check('a subject with documents cannot be deleted', Boolean(full.error), full)

  // Freeing space, through the real Storage
  const exists = async () => !(await files(owner).createSignedUrl(publishedPath, 60)).error
  await files(admin.client).remove([publishedPath])
  check('the admin cannot delete a published file', await exists())
  const setStatus = async (status) =>
    must(await owner.from('documents').update({ status }).eq('id', target), 'status')
  await setStatus('hidden')
  const restored = await admin.client.rpc('admin_restore_document', { document_id: target })
  check('a removed document can come back', !restored.error, restored.error)
  await setStatus('archived')
  await files(moderator.client).remove([publishedPath])
  await files(student.client).remove([publishedPath])
  check('nobody else can free space', await exists())
  const freed = await files(admin.client).remove([publishedPath])
  check('the admin frees the space of a replaced document', freed.data?.length === 1, freed)
  check('the file is really gone', !(await exists()))
  const late = await admin.client.rpc('admin_restore_document', { document_id: target })
  check('without its file, it cannot come back', late.error?.code === 'P0002', late)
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

/** Phase 5: the wanted board. */
async function requestTests(subjectId) {
  const { admin, student, other, moderator, outsider } = people
  const ask = (client, number, note = null) =>
    client.rpc('ask_for_document', {
      subject_id: subjectId,
      type: 'td',
      number,
      academic_year: REQUEST_YEAR,
      note,
    })
  const want = (client, id, wanted = true) =>
    client.rpc('want_document', { request_id: id, wanted })
  const board = async (person) =>
    must(await person.client.rpc('list_requests'), 'board').filter(
      (request) => request.academic_year === REQUEST_YEAR,
    )

  const outside = await Promise.all(
    [outsider.client, visitor].flatMap((client) => [ask(client, 1), client.rpc('list_requests')]),
  )
  check('only members can ask or read requests', outside.every((a) => a.error), outside)
  // Two people ask for the same document at the same moment.
  const same = await Promise.all([ask(student.client, 1), ask(other.client, 1)])
  const [request] = await board(student)
  check(
    'the same request twice becomes one, with two people',
    same.every((a) => !a.error) && (await board(student)).length === 1 && request.people === 2,
    same,
  )
  await Promise.all([want(other.client, request.id), want(other.client, request.id)])
  check('voting twice counts once', (await board(other))[0].people === 2)
  const seenByOther = JSON.stringify(await board(other))
  check(
    'members cannot see who asks',
    !seenByOther.includes('Test student') && !seenByOther.includes(student.id),
    seenByOther,
  )
  check('reviewers can', (await board(moderator))[0].asked_by !== null)
  const tables = await Promise.all(
    ['requests', 'request_votes'].map((name) => admin.client.from(name).select('*')),
  )
  check('the tables are closed', tables.every((a) => a.error?.code === '42501'), tables)
  const reason = `TEST ${run}`
  const byStudent = await other.client.rpc('close_request', { request_id: request.id, reason })
  check('a student cannot close a request', byStudent.error?.code === '42501', byStudent)
  const byOutsider = await want(outsider.client, request.id)
  check('a non-member cannot vote', Boolean(byOutsider.error), byOutsider)

  // At most 5 open requests, even all at once.
  const mine = (await board(moderator)).filter((r) => r.asked_by === 'Test other').length
  const many = await Promise.all([11, 12, 13, 14, 15, 16, 17].map((n) => ask(other.client, n)))
  check(
    'at most 5 open requests, even all at once',
    many.filter((a) => !a.error).length === 5 - mine &&
      many.every((a) => !a.error || a.error.code === 'DF008'),
    many,
  )

  // Found, removed, restored
  const path = newPath(admin)
  must(await upload(admin.client, path, pdf('wanted')), 'wanted file')
  const id = must(
    await admin.client.rpc('admin_publish_document', {
      subject_id: subjectId,
      type: 'td',
      number: 1,
      title: `TEST wanted ${run}`,
      academic_year: REQUEST_YEAR,
      has_solution: false,
      sharing_basis: 'own_work',
      file_path: path,
      file_hash: hashOf('wanted'),
      page_count: 1,
    }),
    'publish wanted',
  )
  documents.push(id)
  const state = async () => (await board(student)).find((r) => r.id === request.id)
  check('publishing answers the request', (await state())?.answer?.id === id)
  const late = await ask(student.client, 1)
  check('asking for a published document is refused', late.error?.code === 'DF007', late)
  must(
    await other.client.rpc('report_document', {
      document_id: id,
      reason: 'personal_info',
      details: '',
    }),
    'report',
  )
  check('hidden by a report: the request opens again', (await state())?.state === 'open')
  const closed = await moderator.client.rpc('close_request', { request_id: request.id, reason })
  check('a reviewer can close a request', !closed.error, closed.error)
}

/** Phase 7: proposals, and a second class that stays separate from the first. */
async function classTests(subjectId) {
  const { admin, student, moderator, outsider } = people
  const className = `TEST ${run}`
  const propose = (client, name = className) =>
    client.rpc('propose_class', {
      class_name: name,
      level: 'L2',
      display_name: 'Test delegate',
      subjects: [{ name: 'ASD', semester: 1 }],
      message: `TEST ${run}`,
    })
  const mine = async (person) => must(await person.client.rpc('my_proposals'), 'my proposals')

  check('a visitor cannot propose', (await propose(visitor)).error?.code === '42501')
  // Three at the same moment, to check that speed does not help.
  const same = await Promise.all([1, 2, 3].map((n) => propose(outsider.client, `${className} ${n}`)))
  check(
    'one waiting class per person, even all at once',
    same.filter((a) => !a.error).length === 1 &&
      same.every((a) => !a.error || a.error.code === 'DF010'),
    same,
  )
  const [{ id }] = await mine(outsider)
  const approve = (client, code) =>
    client.rpc('admin_approve_class', {
      proposal_id: id,
      class_name: className,
      level: 'L2',
      subjects: [{ name: 'ASD', semester: 1, slug: 'asd', file_code: 'ASD' }],
      code,
      expires_on: '2099-08-31',
    })
  const code = `TEST-${randomBytes(8).toString('hex')}`
  const notAdmin = [student, moderator, outsider].map((person) => person.client).concat(visitor)
  const refused = await Promise.all(
    notAdmin.flatMap((client) => [
      approve(client, code),
      client.rpc('admin_proposals'),
      client.rpc('admin_refuse_proposal', { proposal_id: id, reason: 'TEST' }),
      client.from('proposals').select('*'),
      client.from('proposals').update({ status: 'approved' }).eq('id', id),
    ]),
  )
  check('only the admin reads and decides', refused.every((a) => a.error?.code === '42501'), refused)
  check('other people do not see a proposal', (await mine(student)).length === 0)
  const waiting = must(await admin.client.rpc('admin_proposals'), 'waiting').find((p) => p.id === id)
  check('the admin gets the address to send the code', waiting?.email?.includes(run), waiting)

  const twice = await Promise.all([approve(admin.client, code), approve(admin.client, code)])
  check('approving twice creates one class', twice.filter((a) => !a.error).length === 1, twice)
  const seen = must(await outsider.client.from('subjects').select('id, name, slug'), 'subjects')
  check(
    'the person is in the new class and sees only its subject',
    seen.length === 1 && seen[0].name === 'ASD' && seen[0].slug !== 'asd',
    seen,
  )
  const before = await student.client.from('subjects').select('id').eq('id', seen[0].id)
  check('another class does not see it', nothing(before), before)

  // The same file in both classes
  const publish = async (subject) => {
    const path = newPath(admin)
    must(await upload(admin.client, path, pdf('two classes')), 'class file')
    const answer = await admin.client.rpc('admin_publish_document', {
      subject_id: subject,
      type: 'td',
      number: 1,
      title: `TEST class ${run}`,
      academic_year: '2026-2027',
      has_solution: false,
      sharing_basis: 'own_work',
      file_path: path,
      file_hash: hashOf('two classes'),
      page_count: 1,
    })
    if (answer.data) documents.push(answer.data)
    return { ...answer, path }
  }
  const first = await publish(subjectId)
  const second = await publish(seen[0].id)
  const again = await publish(subjectId)
  check('the same file: once per class', !first.error && !second.error, [first, second])
  check('but not twice in one class', again.error?.code === 'DF002', again)

  // The new class sends a document. Only its own people and the admin can see it.
  const path = newPath(outsider)
  must(await upload(outsider.client, path, pdf('class two')), 'second class file')
  const sent = await outsider.client.rpc('submit_document', {
    subject_id: seen[0].id,
    type: 'td',
    number: 2,
    title: `TEST waiting ${run}`,
    academic_year: '2026-2027',
    has_solution: false,
    sharing_basis: 'own_work',
    file_path: path,
    file_hash: hashOf('class two'),
    page_count: 1,
    replaces_id: null,
  })
  check('a member of the new class can send a document', !sent.error, sent.error)
  documents.push(sent.data)
  for (const [name, person] of Object.entries({ student, moderator })) {
    const answers = await Promise.all([
      person.client.from('documents').select('id').in('id', [second.data, sent.data]),
      files(person.client).createSignedUrl(second.path, 60),
      files(person.client).createSignedUrl(path, 60),
      person.client.rpc('review_details', { document_id: sent.data }),
      person.client.rpc('review_document', {
        document_id: sent.data,
        file_path: path,
        decision: 'approve',
        reason: null,
      }),
    ])
    check(`the ${name} of another class can neither read nor decide`, answers.every(nothing), answers)
  }
  const queue = must(await moderator.client.rpc('review_queue'), 'queue')
  check('nor see it in the list', !JSON.stringify(queue).includes(sent.data))
  const other = await outsider.client.from('documents').select('id').eq('id', first.data)
  check('the new class does not read the first one', nothing(other), other)
  const link = await files(admin.client).createSignedUrl(path, 60)
  check('the admin reads both', !link.error, link.error)

  // Subjects
  const subject = (n) =>
    student.client.rpc('propose_subject', {
      name: `TEST ${run} ${n}`,
      semester: 1,
      message: null,
    })
  const many = await Promise.all([1, 2, 3, 4, 5].map(subject))
  check(
    'at most 3 waiting subjects, even all at once',
    many.filter((a) => !a.error).length === 3 &&
      many.every((a) => !a.error || a.error.code === 'DF010'),
    many,
  )
  const [{ id: subjectProposal }] = await mine(student)
  const byModerator = await moderator.client.rpc('admin_approve_subject', {
    proposal_id: subjectProposal,
    name: 'TEST',
    slug: 'test',
    file_code: 'TEST',
    semester: 1,
  })
  check('a moderator cannot approve a subject', byModerator.error?.code === '42501', byModerator)
}

async function cleanUp() {
  const problems = []
  const note = (step, { error }) => error && problems.push(`${step}: ${error.message}`)
  note('requests', await owner.from('requests').delete().eq('academic_year', REQUEST_YEAR))
  if (documents.length) {
    note('reports', await owner.from('reports').delete().in('document_id', documents))
    note('review_log', await owner.from('review_log').delete().in('document_id', documents))
    note('documents', await owner.from('documents').delete().in('id', documents))
  }
  if (paths.length) note('files', await files(owner).remove(paths))
  for (const person of Object.values(people)) {
    note('person', await owner.auth.admin.deleteUser(person.id))
  }
  // The class of the tests. Its members and its code go with it.
  const created = await owner.from('classes').select('id').eq('name', `TEST ${run}`)
  note('find class', created)
  for (const { id } of created.data ?? []) {
    note('subjects', await owner.from('subjects').delete().eq('class_id', id))
    note('class', await owner.from('classes').delete().eq('id', id))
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
