import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// Render VercelPlanCard in isolation: no React/DOM is available in this repo,
// so the client bundle is evaluated in a VM with tiny hook stubs. The card is
// exposed in memory only, immediately before the bundle's normal exports line.
const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const marker = 'exports.apply = apply;'
assert.ok(source.includes(marker), 'client bundle exports line moved')
const instrumented = source.replace(
  marker,
  'exports.__test = { VercelPlanCard, CHANNELS };\n    ' + marker,
)

function loadCard() {
  let spec
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { spec = value } } },
    document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    console,
  }
  vm.createContext(sandbox)
  vm.runInContext(instrumented, sandbox)

  let hookValues = [null, null]
  let hookIndex = 0
  const react = {
    useState(initial) {
      const i = hookIndex++
      if (i >= hookValues.length) hookValues[i] = initial
      return [hookValues[i], (value) => { hookValues[i] = value }]
    },
    useCallback(fn) { return fn },
    useEffect() {},
  }
  const jsx = (type, props) => ({ type, props })
  const mod = spec.factory((id) => {
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (id === 'react') return react
    throw new Error(`unexpected require: ${id}`)
  })
  const Card = mod.__test.VercelPlanCard
  const render = (state, errorCode = null, wide = true) => {
    hookValues = [state, errorCode]
    hookIndex = 0
    return Card({ wide, t: (key) => key, refreshVercel: async () => ({ ok: true }), pollMs: 60000, warn: 50, danger: 70 })
  }
  render.CHANNELS = mod.__test.CHANNELS
  return render
}

test('CHANNELS: a CPA-routed Vercel session keeps the Vercel Token Pass card', () => {
  const render = loadCard()
  // Cross-realm object (vm sandbox) → compare the field, not prototype identity.
  assert.equal(render.CHANNELS['vercel-via-cpa'].type, 'vercel-plan')
})

test('VercelPlanCard: the initial state=null wide frame does not throw', () => {
  const render = loadCard()
  assert.doesNotThrow(() => render(null))
  assert.doesNotThrow(() => render(null, null, false))
})

test('VercelPlanCard: a live snapshot renders monthly + 5-hour rows', () => {
  const render = loadCard()
  const live = {
    channel: 'vercel-ai-gateway',
    balance: 5,
    tokenPass: {
      granted: 5,
      remaining: 4.99,
      usedPercent: 0.2,
      resetAt: Date.now() + 86400000,
      window: { limit: 1, used: 0.1, usedPercent: 10, startedAt: Date.now(), resetAt: Date.now() + 3600000 },
    },
  }
  const tree = JSON.stringify(render(live))
  assert.match(tree, /vercel\.period\.monthly/)
  assert.match(tree, /vercel\.period\.5h/)
  assert.match(tree, /vercel\.credits/)
  assert.ok(tree.indexOf('vercel.period.5h') < tree.indexOf('vercel.period.monthly'), '5-hour row must come before monthly')
  assert.doesNotThrow(() => render({ ...live, tokenPass: null }))
})

test('VercelPlanCard: no-window and null-remaining snapshots render safely', () => {
  const render = loadCard()
  assert.doesNotThrow(() => render({ balance: 20, tokenPass: { granted: 20, remaining: 19, usedPercent: 5, resetAt: null, window: null } }))
  assert.doesNotThrow(() => render({ balance: 0, tokenPass: { granted: 5, remaining: null, usedPercent: null, resetAt: null, window: null } }))
})

test('VercelPlanCard: an error with no data renders the error card', () => {
  const render = loadCard()
  assert.doesNotThrow(() => render(null, 'internal', true))
  assert.doesNotThrow(() => render(null, 'unconfigured', false))
})
