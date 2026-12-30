#!/usr/bin/env node
// pr-proof capture script.
//   node capture.mjs validate <cases.json>
//   node capture.mjs login <url>
//   node capture.mjs capture <cases.json> --url <base-url> --label <before|after>
// Everything it writes goes to .pr-proof/ in the current directory.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const DIR = '.pr-proof'
const SESSION = path.join(DIR, 'session.json')
const INSTALL =
  "mkdir -p .pr-proof && echo '*' > .pr-proof/.gitignore && " +
  'npm install --prefix .pr-proof playwright && .pr-proof/node_modules/.bin/playwright install chromium'

const ID = /^[a-z0-9][a-z0-9-]*$/
const CASE_KEYS = ['id', 'path', 'steps', 'fullPage', 'record']
const STEP_KEYS = ['click', 'fill', 'press', 'waitFor', 'scroll', 'shot']
// Over-blocking is intended: a missed auth endpoint would put secrets on disk.
const AUTH =
  /log[-_]?in|sign[-_]?in|session|token|passw|otp|oauth|authori[sz]|authenticat|(^|[^a-z])auth([^a-z]|$)|2fa|mfa|saml|sso/i

// True when a URL path (with query) must never be recorded.
export function isAuthEndpoint(pathAndQuery) {
  return AUTH.test(pathAndQuery)
}

// Returns every problem in the case file as a list of strings. Empty = valid.
export function validateCases(cases) {
  if (!Array.isArray(cases)) return ['the case file must be a JSON array of cases']
  if (cases.length === 0) return ['the case file has no cases']
  const problems = []
  const seen = new Set()
  cases.forEach((c, i) => {
    const at = `case ${i + 1}`
    if (c === null || typeof c !== 'object' || Array.isArray(c)) {
      problems.push(`${at}: must be an object`)
      return
    }
    const name = typeof c.id === 'string' && c.id ? `case "${c.id}"` : at
    const bad = (msg) => problems.push(`${name}: ${msg}`)

    for (const key of Object.keys(c)) {
      if (!CASE_KEYS.includes(key)) bad(`unknown key "${key}"`)
    }
    if (typeof c.id !== 'string' || !ID.test(c.id)) {
      bad('"id" is required: lowercase letters, digits and dashes')
    } else if (seen.has(c.id)) {
      bad('duplicate id')
    } else {
      seen.add(c.id)
    }
    if (typeof c.path !== 'string' || !c.path.startsWith('/') || c.path.startsWith('//')) {
      bad('"path" is required and must start with a single "/" (no host)')
    }
    if ('fullPage' in c && typeof c.fullPage !== 'boolean') bad('"fullPage" must be true or false')
    if ('record' in c) {
      if (typeof c.record !== 'string' || !c.record.startsWith('/')) {
        bad('"record" must be part of an API path starting with "/"')
      } else if (isAuthEndpoint(c.record)) {
        bad(`"record" (${c.record}) matches an auth endpoint; those are never recorded`)
      }
    }
    if ('steps' in c) {
      if (!Array.isArray(c.steps)) bad('"steps" must be an array')
      else c.steps.forEach((s, j) => validateStep(s, (msg) => bad(`step ${j + 1}: ${msg}`)))
    }
  })
  return problems
}

function validateStep(step, bad) {
  if (step === null || typeof step !== 'object' || Array.isArray(step)) return bad('must be an object')
  const kinds = Object.keys(step).filter((k) => STEP_KEYS.includes(k))
  if (kinds.length !== 1) return bad(`must have exactly one of: ${STEP_KEYS.join(', ')}`)
  const kind = kinds[0]
  for (const key of Object.keys(step)) {
    if (key !== kind && !(kind === 'fill' && key === 'value')) bad(`unknown key "${key}"`)
  }
  if (typeof step[kind] !== 'string' || !step[kind]) bad(`"${kind}" must be a non-empty string`)
  if (kind === 'fill' && typeof step.value !== 'string') bad('"fill" needs a string "value"')
  if (kind === 'shot' && typeof step.shot === 'string' && !ID.test(step.shot)) {
    bad('"shot" name: lowercase letters, digits and dashes')
  }
}

function die(message) {
  console.error(message)
  process.exit(2)
}

function readCases(file) {
  let cases
  try {
    cases = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    die(`Cannot read ${file}: ${e.message}`)
  }
  const problems = validateCases(cases)
  if (problems.length) die(`${file} has ${problems.length} problem(s):\n` + problems.map((p) => `  - ${p}`).join('\n'))
  return cases
}

// Creates .pr-proof/ for the owner only and refuses to continue unless git ignores it.
function prepareDir() {
  process.umask(0o077)
  fs.mkdirSync(DIR, { recursive: true })
  fs.chmodSync(DIR, 0o700)
  fs.writeFileSync(path.join(DIR, '.gitignore'), '*\n')
  const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  try {
    git('rev-parse', '--is-inside-work-tree')
  } catch {
    return // not a git repo (or no git): nothing can be committed from here
  }
  if (git('ls-files', DIR)) die(`${DIR}/ has files tracked by git. Run "git rm -r --cached ${DIR}" first.`)
  try {
    git('check-ignore', '-q', SESSION)
  } catch {
    die(`git does not ignore ${DIR}/. Add "${DIR}/" to .gitignore and run again.`)
  }
}

async function launch(options) {
  let chromium
  try {
    chromium = createRequire(path.resolve(DIR, 'x.js'))('playwright').chromium
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e
    die(`Playwright is not installed. Run this in your project folder, then try again:\n\n  ${INSTALL}\n`)
  }
  try {
    return await chromium.launch(options)
  } catch (e) {
    if (!/Executable doesn't exist/.test(e.message)) throw e
    die(`The Playwright browser is not installed. Run this in your project folder, then try again:\n\n  ${INSTALL}\n`)
  }
}

// Opens a visible browser. The user signs in and closes the window; cookies are saved.
async function login(url) {
  prepareDir()
  const browser = await launch({ headless: false })
  const context = await browser.newContext()
  const page = await context.newPage()
  const save = () => context.storageState({ path: SESSION }).catch(() => {})
  page.on('framenavigated', (frame) => frame === page.mainFrame() && save())
  await page.goto(url)
  console.log('Sign in in the browser window, then close the window. Nothing you type is read or logged.')
  await page.waitForEvent('close', { timeout: 0 })
  await save()
  await browser.close()
  if (!fs.existsSync(SESSION)) die('No session was saved.')
  console.log(`Session saved to ${SESSION} (owner-only).`)
}

const first = (e) => String(e.message).split('\n')[0]

async function runStep(page, step, shoot) {
  if ('click' in step) await page.click(step.click)
  else if ('fill' in step) await page.fill(step.fill, step.value)
  else if ('press' in step) await page.keyboard.press(step.press)
  else if ('waitFor' in step) await page.waitForSelector(step.waitFor)
  else if ('scroll' in step) await page.locator(step.scroll).scrollIntoViewIfNeeded()
  else await shoot(step.shot)
}

async function runCase(context, base, c, outDir) {
  const page = await context.newPage()
  const findings = [] // problems: any finding fails the case
  const skipped = [] // auth responses left out on purpose: reported, not a failure
  const recorded = []
  const screenshots = []
  const origin = new URL(base).origin

  page.on('response', (res) => {
    const url = new URL(res.url())
    const where = `${res.request().method()} ${url.pathname}`
    if (res.status() >= 500) findings.push(`server error ${res.status()} on ${where}`)
    if (!c.record || url.origin !== origin || !url.pathname.includes(c.record)) return
    if (isAuthEndpoint(url.pathname + url.search)) {
      if (!skipped.includes(where)) skipped.push(where)
      return
    }
    if (!(res.headers()['content-type'] || '').includes('json')) return
    recorded.push(
      res.json().then(
        (body) => ({ method: res.request().method(), path: url.pathname + url.search, status: res.status(), body }),
        () => findings.push(`could not read the JSON response of ${where}`) && null,
      ),
    )
  })

  const settle = () => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
  const shoot = async (name) => {
    const file = path.join(outDir, name ? `${c.id}-${name}.png` : `${c.id}.png`)
    await page.screenshot({ path: file, fullPage: c.fullPage === true, animations: 'disabled' })
    screenshots.push(file)
  }
  const checkLogin = () => {
    const now = new URL(page.url()).pathname
    const msg = `redirected to login (${now})`
    if (now !== new URL(base + c.path).pathname && isAuthEndpoint(now) && !findings.includes(msg)) findings.push(msg)
  }

  try {
    const res = await page.goto(base + c.path)
    if (res && res.status() >= 400 && res.status() < 500) findings.push(`page returned ${res.status()}`)
    await settle()
    checkLogin()
    for (const [i, step] of (c.steps || []).entries()) {
      try {
        await runStep(page, step, shoot)
        await settle()
      } catch (e) {
        findings.push(`step ${i + 1} ${JSON.stringify(step)} failed: ${first(e)}`)
        break
      }
    }
    checkLogin()
    await shoot()
  } catch (e) {
    findings.push(`could not capture: ${first(e)}`)
  }

  let responses = null
  if (c.record) {
    responses = path.join(outDir, `${c.id}.json`)
    fs.writeFileSync(responses, JSON.stringify((await Promise.all(recorded)).filter(Boolean), null, 2))
  }
  const finalUrl = page.url().replace(origin, '')
  await page.close()
  return { id: c.id, path: c.path, finalUrl, screenshots, responses, skipped, findings }
}

async function capture(file, base, label) {
  if (!base || !/^https?:\/\//.test(base)) die('--url must be an http(s) URL, e.g. --url http://localhost:3000')
  if (label !== 'before' && label !== 'after') die('--label must be "before" or "after"')
  base = base.replace(/\/+$/, '')
  const cases = readCases(file)
  prepareDir()
  const outDir = path.join(DIR, label)
  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir)

  const browser = await launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    storageState: fs.existsSync(SESSION) ? SESSION : undefined,
  })
  context.setDefaultTimeout(10000)
  context.setDefaultNavigationTimeout(60000) // a dev server may compile the page on first load

  const results = []
  for (const c of cases) {
    const r = await runCase(context, base, c, outDir)
    results.push(r)
    console.log(`${r.findings.length ? 'FAIL' : 'ok  '} ${label}/${r.id}`)
    for (const f of r.findings) console.log(`       - ${f}`)
    for (const w of r.skipped) console.log(`       (not recorded, auth endpoint: ${w})`)
  }
  await browser.close()

  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ label, cases: results }, null, 2))
  const failed = results.filter((r) => r.findings.length).length
  console.log(`\n${results.length - failed} of ${results.length} cases clean. Output: ${outDir}/`)
  if (failed) process.exit(1)
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { url: { type: 'string' }, label: { type: 'string' } },
  })
  const [mode, arg] = positionals
  if (mode === 'validate' && arg) console.log(`${readCases(arg).length} case(s) OK`)
  else if (mode === 'login' && arg) await login(arg)
  else if (mode === 'capture' && arg) await capture(arg, values.url, values.label)
  else {
    die(
      'Usage:\n' +
        '  capture.mjs validate <cases.json>\n' +
        '  capture.mjs login <url>\n' +
        '  capture.mjs capture <cases.json> --url <base-url> --label <before|after>',
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e)
    process.exit(2)
  })
}
