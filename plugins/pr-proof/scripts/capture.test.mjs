import test from 'node:test'
import assert from 'node:assert/strict'
import { validateCases, isAuthEndpoint } from './capture.mjs'

test('a full valid case file has no problems', () => {
  const cases = [
    { id: 'orders', path: '/orders', fullPage: true, record: '/api/orders' },
    {
      id: 'new-order',
      path: '/orders/new',
      steps: [
        { fill: '#name', value: 'Ada' },
        { click: 'text=Save' },
        { press: 'Enter' },
        { waitFor: '.saved' },
        { scroll: 'footer' },
        { shot: 'saved' },
      ],
    },
  ]
  assert.deepEqual(validateCases(cases), [])
})

test('the file must be a non-empty array', () => {
  assert.equal(validateCases({ cases: [] }).length, 1)
  assert.equal(validateCases([]).length, 1)
})

test('every problem is reported at once', () => {
  const problems = validateCases([
    { id: 'Bad ID', path: 'orders', fullPage: 'yes', extra: 1 },
    { id: 'dup', path: '/a' },
    { id: 'dup', path: 'https://example.com/a' },
    { id: 'steps', path: '/b', steps: [{ click: '' }, { fill: '#a' }, { hover: '#a' }, { click: '#a', press: 'x' }] },
    'not an object',
  ])
  const text = problems.join('\n')
  assert.match(text, /case "Bad ID": "id" is required/)
  assert.match(text, /case "Bad ID": "path" is required/)
  assert.match(text, /case "Bad ID": "fullPage" must be/)
  assert.match(text, /case "Bad ID": unknown key "extra"/)
  assert.match(text, /case "dup": duplicate id/)
  assert.match(text, /case "dup": "path" is required/)
  assert.match(text, /case "steps": step 1: "click" must be a non-empty string/)
  assert.match(text, /case "steps": step 2: "fill" needs a string "value"/)
  assert.match(text, /case "steps": step 3: must have exactly one of/)
  assert.match(text, /case "steps": step 4: must have exactly one of/)
  assert.match(text, /case 5: must be an object/)
  assert.equal(problems.length, 11)
})

test('a path cannot point at another host', () => {
  assert.equal(validateCases([{ id: 'a', path: '//evil.example/x' }]).length, 1)
})

test('auth endpoints are blocked', () => {
  for (const p of [
    '/login',
    '/api/log-in',
    '/users/sign_in',
    '/api/session',
    '/api/sessions/current',
    '/api/token/refresh',
    '/api/items?access_token=abc',
    '/account/password',
    '/api/otp/verify',
    '/oauth/callback',
    '/api/auth/me',
    '/oauth2/authorize',
    '/API/LOGIN',
  ]) {
    assert.equal(isAuthEndpoint(p), true, p)
  }
})

test('ordinary endpoints are not blocked', () => {
  for (const p of ['/api/orders', '/api/authors', '/api/users/7', '/api/products?page=2']) {
    assert.equal(isAuthEndpoint(p), false, p)
  }
})

test('a record that matches an auth endpoint is a validation problem', () => {
  const problems = validateCases([{ id: 'a', path: '/a', record: '/api/session' }])
  assert.equal(problems.length, 1)
  assert.match(problems[0], /never recorded/)
})
