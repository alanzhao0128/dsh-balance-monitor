import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeVercelCredits } from '../lib/index.js'

test('normalizes a live /v1/credits response into monthly and 5-hour percentages', () => {
  const value = normalizeVercelCredits({
    balance: '5',
    token_pass: {
      granted: '5',
      remaining: '4.9963962128',
      resets_at: '2027-01-20T08:00:00.000Z',
      window: {
        limit: '1',
        used: '0.0036037872',
        started_at: '2026-12-21T06:52:42.112Z',
        resets_at: '2026-12-21T11:52:42.112Z',
      },
    },
    total_used: '0.0036037872',
  })

  assert.equal(value.channel, 'vercel-ai-gateway')
  assert.equal(value.balance, 5)
  assert.equal(value.tokenPass.granted, 5)
  assert.equal(value.tokenPass.usedPercent, 0.07)
  assert.equal(value.tokenPass.resetAt, Date.parse('2027-01-20T08:00:00.000Z'))
  assert.equal(value.tokenPass.window.limit, 1)
  assert.equal(value.tokenPass.window.usedPercent, 0.36)
  assert.equal(value.tokenPass.window.resetAt, Date.parse('2026-12-21T11:52:42.112Z'))
})

test('token_pass null means no active subscription, not an error', () => {
  const value = normalizeVercelCredits({ balance: '5', token_pass: null })
  assert.equal(value.tokenPass, null)
  assert.equal(value.balance, 5)
})

test('null remaining stays null and never becomes 0% used', () => {
  const value = normalizeVercelCredits({
    balance: '0',
    token_pass: { granted: '5', remaining: null, resets_at: '2027-01-20T08:00:00.000Z' },
  })
  assert.equal(value.tokenPass.remaining, null)
  assert.equal(value.tokenPass.usedPercent, null)
})

test('missing granted falls back to amount display (usedPercent null)', () => {
  const value = normalizeVercelCredits({
    balance: '0',
    token_pass: { remaining: '4.99', resets_at: null, window: null },
  })
  assert.equal(value.tokenPass.granted, null)
  assert.equal(value.tokenPass.remaining, 4.99)
  assert.equal(value.tokenPass.usedPercent, null)
  assert.equal(value.tokenPass.window, null)
})

test('a null window (Token Pass Plus or idle) is preserved as null', () => {
  const value = normalizeVercelCredits({
    balance: '0',
    token_pass: { granted: '20', remaining: '19', resets_at: null, window: null },
  })
  assert.equal(value.tokenPass.window, null)
})

test('percentages are clamped to 0–100', () => {
  const over = normalizeVercelCredits({
    token_pass: { granted: '5', remaining: '-1', window: { limit: '1', used: '2' } },
  })
  assert.equal(over.tokenPass.usedPercent, 100)
  assert.equal(over.tokenPass.window.usedPercent, 100)

  const under = normalizeVercelCredits({
    token_pass: { granted: '5', remaining: '6', window: { limit: '1', used: '-1' } },
  })
  assert.equal(under.tokenPass.usedPercent, 0)
  assert.equal(under.tokenPass.window.usedPercent, 0)
})

test('unreadable numbers become null, not zero', () => {
  const value = normalizeVercelCredits({
    balance: 'n/a',
    token_pass: { granted: 'oops', remaining: '', window: { limit: '0', used: 'x' } },
  })
  assert.equal(value.balance, null)
  assert.equal(value.tokenPass.granted, null)
  assert.equal(value.tokenPass.usedPercent, null)
  assert.equal(value.tokenPass.window.usedPercent, null)
})

test('invalid bodies throw', () => {
  assert.throws(() => normalizeVercelCredits(null))
  assert.throws(() => normalizeVercelCredits('not an object'))
})
