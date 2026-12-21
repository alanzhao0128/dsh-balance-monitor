// dsh-balance-monitor — host half.
//
// Two RPC channels:
// - /balance (DeepSeek): balance + official daily cost windows (today/7d/30d)
//   + balance-delta fallback. See header comments below.
// - /ark-quota (Volcano Ark): Agent Plan quota windows (5h/weekly/monthly)
//   via the GetAFPUsage control-plane OpenAPI, signed with AK/SK (SigV4).
//
// When the upstream call fails and a state file exists, the last known
// numbers are returned with a `stale: true` flag so the UI can keep showing
// something instead of flashing an error.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { buildSignedRequest, DEFAULT_VERSION, OPENAPI_HOST } from './signature.js'
import { Config, resolveConfig } from './config.js'

export const name = 'dsh-balance-monitor'
export const inject = ['connection', 'credentials', 'llm', 'sessionController']
export { Config } from './config.js'

/** Settings namespace for this plugin (bare literal since dsh-settings 0.1.2). */
const SETTINGS_NAMESPACE = 'dsh-balance-monitor'

const BALANCE_API = 'https://api.deepseek.com/user/balance'
/** Platform usage (cost) endpoint: per-day cost for one month, filterable by date. */
const PLATFORM_USAGE_URL = 'https://platform.deepseek.com/api/v0/usage/cost'
const STATE_FILE = 'balance-monitor.json'

// ---- Volcano Ark Agent Plan quota -----------------------------------------

// Timeout/cache durations live in the settings-managed config (lib/config.js),
// not as module constants, so the settings panel can tune them at runtime.

// ---- Command Code quota ----------------------------------------------------

const CMDCODE_API_BASE = 'https://api.commandcode.ai'
const CMDCODE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

// ---- Vercel AI Gateway Token Pass -----------------------------------------

const VERCEL_CREDITS_URL = 'https://ai-gateway.vercel.sh/v1/credits'

function dshHome() {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

/**
 * The live settings-managed configuration. `resolveConfig` is applied once
 * here (defaults + user layer), and the settings section re-resolves it on
 * every change; consumers read through `liveConfig()` so edits take effect
 * without a restart. Absent a settings service, `apply` falls back to the
 * composition entry (which resolveConfig defaults).
 */
let live = null
const liveConfig = () => {
  if (live === null) throw new Error('dsh-balance-monitor: config not initialised')
  return live
}
const credentialsFile = () => join(dshHome(), liveConfig().credentials.file)

/** The plugin's cordis ctx, captured at apply() for lazy service resolution. */
let pluginCtx = null

/** Resolve a service by name; null when absent or not yet registered. */
function getService(name) {
  try {
    const svc = pluginCtx && pluginCtx.get(name)
    return svc || null
  } catch {
    return null
  }
}

/** Refresh the cached service references from the live ctx. A null result
 * (service not yet registered) leaves the previous reference untouched, so an
 * early call cannot clobber a later-successful capture. */
function refreshServices() {
  const c = getService('credentials')
  const s = getService('settings')
  const l = getService('llm')
  const a = getService('agentDefaultModel')
  const sc = getService('sessionController')
  if (c) credentialsService = c
  if (s) settingsService = s
  if (l) llmService = l
  if (a) agentDefaultModelService = a
  if (sc) sessionControllerService = sc
}

/** The official `ctx.credentials` service, or null when unavailable. */
let credentialsService = null
const creds = () => credentialsService

/** The settings service (`ctx.settings`), or null when unavailable. */
let settingsService = null
/** The llm service (`ctx.llm`), or null when unavailable. */
let llmService = null
/** The agent-default-model service (`ctx.agentDefaultModel`), or null when unavailable. */
let agentDefaultModelService = null
/** The session-controller service (`ctx.sessionController`), or null when unavailable. */
let sessionControllerService = null

/**
 * Locate one configurable provider's config object inside its settings
 * namespace descriptor, following the provider's declared `settingsPath`.
 * `settingsPath: []` means the provider config IS the namespace value
 * (e.g. dsh-llm-deepseek); `["providers", "<id>"]` means it is nested
 * (e.g. dsh-llm-pi-ai). Returns undefined when the path does not resolve.
 */
function providerConfig(entry, descriptor) {
  let node = descriptor && typeof descriptor.value === 'object' && descriptor.value !== null ? descriptor.value : undefined
  const path = Array.isArray(entry.settingsPath) ? entry.settingsPath : []
  if (path.length === 0) return node
  for (const segment of path) {
    if (node === undefined || node === null || typeof node !== 'object') return undefined
    node = node[segment]
  }
  // If the final path element names the provider id ("providers"), the
  // config object is node[entry.provider] — but for "providers/<id>"
  // settingsPath the id is already the last segment; only descend one more
  // level when the resolved node itself looks like a map of provider ids.
  if (node && typeof node === 'object' && entry.provider in node) {
    const direct = node[entry.provider]
    if (direct && typeof direct === 'object') return direct
  }
  return node
}

/**
 * Volcengine Ark region: resolved from the DSH model configuration when a
 * configurable provider for `huoshan` declares a baseURL containing
 * `ark.<region>.volces.com`, falling back to the historical default.
 */
const FALLBACK_REGION = 'cn-beijing'
function arkRegion() {
  try {
    const llm = llmService
    if (llm && typeof llm.listConfigurableProviders === 'function') {
      for (const entry of llm.listConfigurableProviders()) {
        if (entry.provider !== 'huoshan') continue
        const settings = settingsService
        if (settings && typeof settings.describe === 'function') {
          for (const descriptor of settings.describe({ redactSecrets: false })) {
            if (descriptor.ns !== entry.settingsNs) continue
            const cfg = providerConfig(entry, descriptor)
            const baseURL = cfg && typeof cfg === 'object' ? cfg.baseURL : undefined
            if (typeof baseURL === 'string') {
              const match = baseURL.match(/ark\.([a-z0-9-]+)\.volces\.com/)
              if (match) return match[1]
            }
          }
        }
        break
      }
    }
  } catch {
    // fall through to default
  }
  return FALLBACK_REGION
}

/**
 * Which credential refs the DSH model configuration references (via
 * configurable providers' `apiKeyEnv`). These are "DSH-managed" — the
 * settings panel shows them read-only.
 * @returns Set<string>
 */
function dshManagedRefs() {
  const refs = new Set()
  try {
    const llm = llmService
    const settings = settingsService
    if (!llm || typeof llm.listConfigurableProviders !== 'function') return refs
    if (!settings || typeof settings.describe !== 'function') return refs
    for (const entry of llm.listConfigurableProviders()) {
      for (const descriptor of settings.describe({ redactSecrets: false })) {
        if (descriptor.ns !== entry.settingsNs) continue
        const cfg = providerConfig(entry, descriptor)
        if (cfg && typeof cfg === 'object' && typeof cfg.apiKeyEnv === 'string') refs.add(cfg.apiKeyEnv)
      }
    }
  } catch {
    // best effort
  }
  return refs
}

/**
 * Resolve one credential through the official credentials seam
 * (`ctx.credentials.resolve`, which layers process env → managed document →
 * `.env` fallbacks). Falls back to the legacy env-var + file regex path when
 * the service is absent (e.g. tests, minimal profiles).
 */
async function readCredential(ref) {
  const svc = creds()
  if (svc) {
    try {
      const resolved = await svc.resolve(ref)
      if (resolved && typeof resolved.value === 'string' && resolved.value.length > 0) return resolved.value
      return null
    } catch {
      // fall through to the legacy path
    }
  }
  if (process.env[ref]) return process.env[ref]
  try {
    const yaml = await readFile(credentialsFile(), 'utf8')
    return yaml.match(new RegExp(`^\\s*${ref}:\\s*(\\S+)`, 'm'))?.[1] ?? null
  } catch {
    return null
  }
}

/** Extract the API key (env → credentials seam → legacy file). */
const readApiKey = () => readCredential('DEEPSEEK_API_KEY')

/** Extract the optional platform session token (localStorage `userToken` of platform.deepseek.com). */
const readPlatformToken = () => readCredential('DEEPSEEK_PLATFORM_TOKEN')

/** Read the official DeepSeek Desktop account token from credentials if present. */
async function readAccountToken() {
  const svc = creds()
  if (svc && typeof svc.readRecord === 'function') {
    try {
      const record = await svc.readRecord('deepseek-account-platform/default')
      const token = record?.payload?.token
      if (typeof token === 'string' && token.length > 0) return token
    } catch {
      // fall through to yaml parsing
    }
  }
  try {
    const yaml = await readFile(credentialsFile(), 'utf8')
    const blockMatch = yaml.match(/deepseek-account-platform\/default:[\s\S]*?token:\s*(\S+)/m)
    if (blockMatch && blockMatch[1]) {
      return blockMatch[1].replace(/^["']|["']$/g, '')
    }
  } catch {
    // ignore
  }
  return null
}

function today() {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** Local calendar day as `YYYY-MM-DD` (dashboard rows are keyed by date). */
function localDate(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Coerce a possibly-string number to a finite number, or NaN. */
function toFinite(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : NaN
  }
  return NaN
}

/**
 * Fetch total balance (normal wallets + bonus wallets) from platform get_user_summary
 * using the official account login token.
 */
async function fetchAccountBalance(token, signal) {
  const res = await fetch('https://platform.deepseek.com/api/v0/users/get_user_summary', {
    headers: {
      'x-dsh-auth-token': token,
      Accept: 'application/json',
      'x-client-platform': 'desktop-mac',
      'x-app-version': '1.0.0',
      Origin: 'https://platform.deepseek.com',
    },
    signal,
  })
  if (!res.ok) throw new Error(`platform summary api responded ${res.status}`)
  const body = await res.json()
  const biz = body && typeof body === 'object' ? body.data : undefined
  if (body?.code !== 0 || biz === undefined || biz.biz_code !== 0) {
    throw new Error(`platform summary api error (code ${body?.code ?? biz?.biz_code ?? 'unknown'})`)
  }
  const bizData = biz.biz_data
  const normal = Array.isArray(bizData?.normal_wallets) ? bizData.normal_wallets : []
  const bonus = Array.isArray(bizData?.bonus_wallets) ? bizData.bonus_wallets : []
  let total = 0
  let currency = 'CNY'
  for (const w of [...normal, ...bonus]) {
    if (!w) continue
    const val = toFinite(w.balance)
    if (Number.isFinite(val)) total += val
    if (w.currency) currency = w.currency
  }
  total = Math.round(total * 100) / 100
  return {
    available: true,
    total,
    currency,
  }
}

/**
 * Fetch one month of official daily cost from the DeepSeek platform
 * dashboard API — the same date-filterable data the platform console
 * shows. Parsing is defensive against renamed fields.
 * Supports either a string token (defaults to Bearer) or an object
 * `{ token, header }` (e.g. `{ token, header: 'x-dsh-auth-token' }`).
 * @returns array of `{ date: 'YYYY-MM-DD', cost: number }` (may include
 *   future calendar rows with zero cost), or `null` when the shape differs.
 * @throws on transport errors, non-zero envelope codes, and HTTP failures.
 */
async function fetchPlatformMonthDays(auth, year, month) {
  const token = typeof auth === 'string' ? auth : auth.token
  const headerName = typeof auth === 'object' && auth.header ? auth.header : null
  const url = `${PLATFORM_USAGE_URL}?month=${month}&year=${year}`
  const headers = {
    Accept: 'application/json',
    'x-app-version': '1.0.0',
    Origin: 'https://platform.deepseek.com',
    Referer: 'https://platform.deepseek.com/usage',
  }
  if (headerName) {
    headers[headerName] = token
  } else {
    headers.Authorization = `Bearer ${token}`
  }
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
  })
  if (!response.ok) throw new Error(`platform usage api responded ${response.status}`)
  const body = await response.json()
  const biz = body && typeof body === 'object' ? body.data : undefined
  if (body?.code !== 0 || biz === undefined || biz.biz_code !== 0) {
    const code = body?.code ?? biz?.biz_code
    if (code === 40002 || code === 40003) {
      const error = new Error('DEEPSEEK_PLATFORM_TOKEN 已过期：请重新登录 platform.deepseek.com 并更新 userToken')
      error.code = 'PLATFORM_TOKEN_EXPIRED'
      throw error
    }
    throw new Error(`platform usage api error (code ${code ?? 'unknown'})`)
  }
  const bizData = biz.biz_data
  const container = Array.isArray(bizData) ? bizData[0] : bizData
  const days = container && typeof container === 'object' ? container.days : undefined
  if (!Array.isArray(days)) return null
  const rows = []
  for (const entry of days) {
    if (!entry || typeof entry.date !== 'string' || !Array.isArray(entry.data)) continue
    let dayTotal = 0
    for (const modelEntry of entry.data) {
      if (!modelEntry || typeof modelEntry !== 'object' || !Array.isArray(modelEntry.usage)) continue
      for (const u of modelEntry.usage) {
        if (!u || typeof u !== 'object') continue
        const value = toFinite(u.cost ?? u.amount)
        if (Number.isFinite(value)) dayTotal += value
      }
    }
    rows.push({ date: entry.date, cost: Math.round(dayTotal * 100) / 100 })
  }
  return rows
}

/** Date `n` calendar days before today, as `YYYY-MM-DD`. */
function daysAgo(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return localDate(d)
}

/**
 * Sum official daily cost over an inclusive `[from, to]` date window
 * (`YYYY-MM-DD`, lexicographic compare is safe for this format).
 * @returns rounded sum, or `null` when the window contains no rows at all.
 */
function sumWindow(rows, from, to) {
  const inWindow = rows.filter((r) => r.date >= from && r.date <= to)
  if (inWindow.length === 0) return null
  return Math.round(inWindow.reduce((s, r) => s + r.cost, 0) * 100) / 100
}

async function fetchBalance(apiKey, signal) {
  const res = await fetch(BALANCE_API, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
  if (!res.ok) throw new Error(`balance api responded ${res.status}`)
  const json = await res.json()
  const infos = Array.isArray(json.balance_infos) ? json.balance_infos : []
  const info = infos.find((i) => i.currency === 'CNY') ?? infos[0]
  if (!info) throw new Error('balance api returned no balance_infos')
  return {
    available: json.is_available === true,
    currency: info.currency,
    total: Number.parseFloat(info.total_balance),
    granted: Number.parseFloat(info.granted_balance),
    toppedUp: Number.parseFloat(info.topped_up_balance),
  }
}

const statePath = () => join(dshHome(), 'storages', STATE_FILE)

async function loadState() {
  try {
    const state = JSON.parse(await readFile(statePath(), 'utf8'))
    if (state && typeof state.date === 'string' && typeof state.dayStart === 'number') return state
  } catch {
    // no state yet
  }
  return null
}

async function saveState(state) {
  try {
    await mkdir(join(dshHome(), 'storages'), { recursive: true })
    await writeFile(statePath(), JSON.stringify(state, null, 2))
  } catch (error) {
    console.error('[balance-monitor] state write failed:', error)
  }
}

// ---- Volcano Ark Agent Plan quota -----------------------------------------

/** Read AK/SK through the credentials seam (env → managed document → legacy file). */
async function readArkCredentials() {
  const ak = await readCredential('ARK_ACCESS_KEY_ID')
  const sk = await readCredential('ARK_SECRET_ACCESS_KEY')
  return { ak, sk };
}

/**
 * Parse GetAFPUsage Result windows → [{ level, percentUsed, percentRemaining, resetAt }].
 * Absolute Used / Quota values come from the control-plane API; this normalises
 * them into consistent percentages for the widget.
 */
function parseAgentPlan(result) {
  const windows = [
    ["AFPFiveHour", "5h"],
    ["AFPWeekly", "weekly"],
    ["AFPMonthly", "monthly"],
  ];
  const out = [];
  for (const [key, level] of windows) {
    const win = result?.[key];
    const quota = Number(win?.Quota ?? 0);
    if (!(quota > 0)) continue;
    const used = Number(win?.Used ?? 0);
    const percentUsed = Math.round((used / quota) * 100 * 100) / 100;
    out.push({
      level,
      percentUsed,
      percentRemaining: Math.max(0, Math.min(100, Math.round((100 - percentUsed) * 100) / 100)),
      cap: 100,
      resetAt: typeof win.ResetTime === "number" ? win.ResetTime : null,
    });
  }
  return out;
}

/**
 * Call GetAFPUsage once with the current AK/SK and region.
 * @returns { quota, status, updatedAt } or null on failure.
 */
async function fetchArkQuota() {
  const creds = await readArkCredentials();
  if (!creds.ak || !creds.sk) throw new Error("ARK_ACCESS_KEY_ID / ARK_SECRET_ACCESS_KEY not found in .credentials.yaml");
  const { url, headers } = buildSignedRequest({
    accessKeyId: creds.ak,
    secretAccessKey: creds.sk,
    region: arkRegion(),
    version: DEFAULT_VERSION,
    action: "GetAFPUsage",
  });
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: "",
    signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
  });
  if (!response.ok) throw new Error(`ark GetAFPUsage responded ${response.status}`);
  const body = await response.json();
  const result = body?.Result;
  if (!result) throw new Error("ark GetAFPUsage returned no Result");
  const quota = parseAgentPlan(result);
  return {
    ok: true,
    plan: "agent-plan",
    status: body?.Status ?? null,
    updatedAt: typeof body?.UpdateTimestamp === "number" ? body.UpdateTimestamp : Math.floor(Date.now() / 1000),
    hasReward: body?.HasReward === true,
    quota,
  };
}

// ---- Command Code quota ----------------------------------------------------

/** Read the Command Code API key through the credentials seam. */
const readCommandCodeKey = () => readCredential('COMMANDCODE_API_KEY')

/**
 * Normalise Command Code usage into the same window shape as the Ark card:
 * [{ level, used, cap, percentUsed, resetAt }].
 *   - 5h / weekly come straight from windowLimits (used/cap/resetAt).
 *   - monthly has no window structure: monthlyCredits is the *remaining*
 *     balance, and usage.summary.totalMonthlyCredits is what was consumed this
 *     billing period, so used = totalMonthlyCredits, cap = used + remaining.
 */
function parseCommandCodeQuota(credits, summary, subscription) {
  const windows = []
  const fiveHour = credits?.windowLimits?.fiveHour
  if (fiveHour && Number(fiveHour.cap) > 0) {
    const used = Number(fiveHour.used) || 0
    const cap = Number(fiveHour.cap)
    windows.push({
      level: '5h',
      used,
      cap,
      percentUsed: Math.round((used / cap) * 10000) / 100,
      resetAt: Number(fiveHour.resetAt) || null,
    })
  }
  const weekly = credits?.windowLimits?.weekly
  if (weekly && Number(weekly.cap) > 0) {
    const used = Number(weekly.used) || 0
    const cap = Number(weekly.cap)
    windows.push({
      level: 'weekly',
      used,
      cap,
      percentUsed: Math.round((used / cap) * 10000) / 100,
      resetAt: Number(weekly.resetAt) || null,
    })
  }
  const remainingMonthly = Number(credits?.credits?.monthlyCredits) || 0
  const usedMonthly = Number(summary?.totalMonthlyCredits) || 0
  const monthlyCap = usedMonthly + remainingMonthly
  if (monthlyCap > 0) {
    windows.push({
      level: 'monthly',
      used: usedMonthly,
      cap: monthlyCap,
      percentUsed: Math.round((usedMonthly / monthlyCap) * 10000) / 100,
      resetAt: (() => {
        const raw = subscription?.data?.currentPeriodEnd
        if (!raw) return null
        const t = new Date(raw).getTime()
        return Number.isFinite(t) ? t : null
      })(),
    })
  }
  return windows
}

/** Call the Command Code usage endpoints once with the API key. */
async function fetchCommandCodeQuota() {
  const key = await readCommandCodeKey()
  if (!key) throw new Error("COMMANDCODE_API_KEY not found in .credentials.yaml")
  const headers = {
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    'User-Agent': CMDCODE_UA,
    Origin: 'https://commandcode.ai',
    Referer: 'https://commandcode.ai/',
  }
  const getJson = async (path) => {
    const res = await fetch(`${CMDCODE_API_BASE}${path}`, {
      headers,
      signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
    })
    if (!res.ok) throw new Error(`commandcode ${path} responded ${res.status}`)
    return res.json()
  }
  const [credits, summary, subscription] = await Promise.all([
    getJson('/alpha/billing/credits'),
    getJson('/alpha/usage/summary'),
    getJson('/alpha/billing/subscriptions').catch(() => null),
  ])
  const quota = parseCommandCodeQuota(credits, summary, subscription)
  return {
    ok: true,
    plan: subscription?.data?.planId ?? null,
    status: subscription?.data?.status ?? null,
    updatedAt: Math.floor(Date.now() / 1000),
    quota,
  }
}

// ---- Vercel AI Gateway Token Pass -----------------------------------------
//
// GET /v1/credits returns ordinary AI Gateway credits, the shared team Token
// Pass (granted/remaining/monthly reset) and — on the $5 tier — a fixed
// 5-hour window. All amounts arrive as decimal strings. `granted` is present
// in live responses but missing from the docs sample, so missing fields stay
// null (never coerced to 0) and the client falls back gracefully.

/** ISO-8601 timestamp (or epoch-ms number) → epoch ms, or null. */
function resetTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value)
    return Number.isFinite(ms) ? ms : null
  }
  return null
}

/** Clamp a percentage to 0–100, rounding to 2 decimal places; NaN → null. */
function clampPercent(value) {
  if (!Number.isFinite(value)) return null
  return Math.round(Math.max(0, Math.min(100, value)) * 100) / 100
}

/**
 * Normalize a GET https://ai-gateway.vercel.sh/v1/credits body.
 * `granted` / `remaining` are Token Pass allowance units (not list-price
 * dollars): the UI shows used percent and never treats `remaining === null`
 * as zero. tokenPass is null when the team has no active Token Pass.
 */
export function normalizeVercelCredits(body) {
  if (!body || typeof body !== 'object') throw new Error('invalid vercel credits payload')

  const balanceRaw = toFinite(body.balance)
  const balance = Number.isFinite(balanceRaw) ? balanceRaw : null
  const tp = body.token_pass
  let tokenPass = null

  if (tp && typeof tp === 'object') {
    const grantedRaw = toFinite(tp.granted)
    const remainingRaw = toFinite(tp.remaining)
    const granted = Number.isFinite(grantedRaw) ? grantedRaw : null
    const remaining = Number.isFinite(remainingRaw) ? remainingRaw : null
    const usedPercent = granted !== null && granted > 0 && remaining !== null
      ? clampPercent(((granted - remaining) / granted) * 100)
      : null

    let window = null
    if (tp.window && typeof tp.window === 'object') {
      const limitRaw = toFinite(tp.window.limit)
      const usedRaw = toFinite(tp.window.used)
      const limit = Number.isFinite(limitRaw) ? limitRaw : null
      const used = Number.isFinite(usedRaw) ? usedRaw : null
      window = {
        limit,
        used,
        usedPercent: limit !== null && limit > 0 && used !== null
          ? clampPercent((used / limit) * 100)
          : null,
        startedAt: resetTimestamp(tp.window.started_at),
        resetAt: resetTimestamp(tp.window.resets_at),
      }
    }

    tokenPass = {
      granted,
      remaining,
      usedPercent,
      resetAt: resetTimestamp(tp.resets_at),
      window,
    }
  }

  return {
    channel: 'vercel-ai-gateway',
    updatedAt: Date.now(),
    balance,
    tokenPass,
  }
}

/** Fetch Vercel AI Gateway credits / Token Pass using the DSH-managed key. */
async function fetchVercelQuota() {
  const key = await readCredential('VERCEL_AI_GATEWAY_API_KEY')
  if (!key) {
    return {
      ok: false,
      error: {
        code: 'unconfigured',
        message: 'VERCEL_AI_GATEWAY_API_KEY not found in .credentials.yaml',
        details: {},
      },
    }
  }
  const response = await fetch(VERCEL_CREDITS_URL, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
  })
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error: {
        code: 'unauthorized',
        message: `Vercel AI Gateway rejected the credentials (HTTP ${response.status})`,
        details: {},
      },
    }
  }
  if (!response.ok) throw new Error(`vercel credits api responded ${response.status}`)
  const body = await response.json()
  return { ok: true, value: normalizeVercelCredits(body) }
}

// ---- CLIProxyAPI (CPA) — Google AI Pro / Antigravity quota -----------------
//
// The `cliproxy` channel reverses Google AI Pro (Antigravity) through
// CLIProxyAPI. The quota snapshot is served by Nginx from the static cache
// (/v0/google/quota), populated by the event-driven gemini_quota_probe service.
// Protected by Basic auth.

let lastGoogleQuota = null
let lastGoogleFetchAt = 0

/** Fetch the Google AI Pro quota snapshot from CPA via Nginx /v0/google/quota. */
async function fetchCpaQuota() {
  const base = String(liveConfig().network.cpaBaseUrl || '').replace(/\/+$/, '')
  if (!base) {
    return { ok: false, error: { code: 'unconfigured', message: 'network.cpaBaseUrl is not configured', details: {} } }
  }

  const now = Date.now()
  if (lastGoogleQuota && now - lastGoogleFetchAt < liveConfig().network.cacheMs) {
    return lastGoogleQuota
  }

  try {
    const basicAuth = await readCredential('CPA_BASIC_AUTH')
    const headers = { accept: 'application/json' }
    if (basicAuth) {
      headers.authorization = `Basic ${Buffer.from(basicAuth).toString('base64')}`
    }

    const response = await fetch(`${base}/v0/google/quota`, {
      headers,
      signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
    })
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          error: { code: 'unauthorized', message: `CPA rejected the credentials (HTTP ${response.status})`, details: {} },
        }
      }
      if (response.status === 404) {
        // 0.9.0 moved the Google card from the antigravity-priority management API to a
        // static snapshot; a 404 almost always means the endpoint is not set up yet.
        return {
          ok: false,
          error: { code: 'notfound', message: 'GET /v0/google/quota returned 404 — see the README (Google AI Pro setup / 0.9.0 migration)', details: {} },
        }
      }
      throw new Error(`HTTP ${response.status}`)
    }
    const data = await response.json()
    if (!data || !Array.isArray(data.groups)) {
      throw new Error('invalid google quota payload')
    }
    const observedAt = data.observed_at ? Date.parse(data.observed_at) : null
    const stale = observedAt ? Date.now() - observedAt > liveConfig().network.cpaStaleMs : false
    const groups = data.groups.map((g) => ({
      ...g,
      windows: Array.isArray(g.windows)
        ? g.windows.map((w) => ({
            ...w,
            resetAt: typeof w.resetAt === 'string' ? (Date.parse(w.resetAt) || null) : (w.resetAt || null),
          }))
        : [],
    }))

    const result = {
      ok: true,
      value: {
        channel: 'google-ai-pro',
        updatedAt: Date.now(),
        observedAt,
        plan: data.plan || 'pro',
        account: data.account || null,
        groups,
        ...(stale ? { stale: true } : {}),
      },
    }
    lastGoogleQuota = result
    lastGoogleFetchAt = Date.now()
    return result
  } catch (error) {
    // Graceful fallback (same as the Claude card): keep showing the last known snapshot, flagged stale
    if (lastGoogleQuota && lastGoogleQuota.ok && lastGoogleQuota.value) {
      return { ok: true, value: { ...lastGoogleQuota.value, stale: true } }
    }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: { code: 'internal', message: `google quota request failed: ${message}`, details: {} } }
  }
}

// ---- Claude Pro quota (via CPA Nginx cache endpoint) ----------------------

let lastClaudeQuota = null
let lastClaudeFetchAt = 0

/** Fetch Claude Pro quota snapshot from CPA Nginx endpoint. */
async function fetchClaudeQuota() {
  const base = String(liveConfig().network.cpaBaseUrl || '').replace(/\/+$/, '')
  if (!base) {
    return { ok: false, error: { code: 'unconfigured', message: 'network.cpaBaseUrl is not configured', details: {} } }
  }

  // In-process cache to avoid hitting CPA / Nginx rate limits on frequent polls.
  const now = Date.now()
  if (lastClaudeQuota && now - lastClaudeFetchAt < liveConfig().network.cacheMs) {
    return lastClaudeQuota
  }

  try {
    const basicAuth = await readCredential('CPA_BASIC_AUTH')
    const headers = { accept: 'application/json' }
    if (basicAuth) {
      headers.authorization = `Basic ${Buffer.from(basicAuth).toString('base64')}`
    }

    const response = await fetch(`${base}/v0/claude/quota`, {
      headers,
      signal: AbortSignal.timeout(liveConfig().network.timeoutMs),
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const data = await response.json()
    if (!data || !Array.isArray(data.groups)) {
      throw new Error('invalid claude quota payload')
    }
    const observedAt = data.observed_at ? Date.parse(data.observed_at) : null
    const stale = observedAt ? Date.now() - observedAt > liveConfig().network.cpaStaleMs : false
    const groups = data.groups.map((g) => ({
      ...g,
      windows: Array.isArray(g.windows)
        ? g.windows.map((w) => ({
            ...w,
            resetAt: typeof w.resetAt === 'string' ? (Date.parse(w.resetAt) || null) : (w.resetAt || null),
          }))
        : [],
    }))

    const result = {
      ok: true,
      value: {
        channel: 'claude-official',
        updatedAt: Date.now(),
        observedAt,
        plan: data.plan || 'pro',
        account: data.account || null,
        groups,
        ...(stale ? { stale: true } : {}),
      },
    }
    lastClaudeQuota = result
    lastClaudeFetchAt = Date.now()
    return result
  } catch (error) {
    // Graceful fallback: return the last known snapshot with a stale flag if available
    if (lastClaudeQuota && lastClaudeQuota.ok && lastClaudeQuota.value) {
      return {
        ok: true,
        value: {
          ...lastClaudeQuota.value,
          stale: true,
        },
      }
    }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: { code: 'internal', message: `claude quota request failed: ${message}`, details: {} } }
  }
}

// dsh 0.1.5: connection.rpc.handle is unusable upstream — the connection
// plugin no longer injects webServer (deepseek-ai/deepseek-harness
// discussion #5926), so registering a web route through it aborts boot with
// `cannot get property "webServer" without inject`. Official plugin RPC now
// rides the shared /api channel as exact Fetch routes
// (connection.fetch.register) with the same client-request / server-response
// envelope. These two helpers keep the old rpc.handle(channel, handler) call
// shape; the browser client must call connection.rpc.call('/api',
// '<channel-without-slash>/<endpoint>', payload) instead of
// connection.rpc.call(channel, endpoint, payload).
export function rpcRoute(endpoint, handler) {
  return {
    path: `/api/${endpoint}`,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      if (request.method !== 'POST') {
        return new Response('not found', { status: 404 })
      }
      const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (mediaType !== 'application/json') {
        return new Response('content type must be application/json', { status: 415 })
      }
      let message
      try {
        message = await request.json()
      } catch {
        return Response.json(
          { type: 'server-response', rpcId: null, result: { ok: false, error: { code: 'gateway/bad-request', message: 'body is not JSON', details: {} } } },
          { status: 400 },
        )
      }
      if (!message || message.type !== 'client-request' || typeof message.rpcId !== 'string' || message.method !== endpoint) {
        return Response.json(
          { type: 'server-response', rpcId: null, result: { ok: false, error: { code: 'gateway/bad-request', message: 'invalid client-request message', details: {} } } },
          { status: 400 },
        )
      }
      try {
        const result = await handler(endpoint, message.payload, request.signal)
        return Response.json({ type: 'server-response', rpcId: message.rpcId, result })
      } catch (error) {
        // Structured failure keeps the browser client on its normal {ok:false}
        // path (connection.rpc.call throws on a non-2xx HTTP status).
        return Response.json(
          { type: 'server-response', rpcId: message.rpcId, result: { ok: false, error: { code: 'gateway/internal', message: `handler failure: ${String(error)}`, details: {} } } },
          { status: 200 },
        )
      }
    },
  }
}

/** 0.1.5 shim for the removed connection.rpc.handle(channel, handler). */
export function rpcHandle(ctx, channel, endpoint, handler) {
  ctx.effect(
    () => ctx.connection.fetch.register(rpcRoute(`${channel.slice(1)}/${endpoint}`, handler)),
    `balance-monitor: /api/${channel.slice(1)}/${endpoint}`,
  )
}

export function apply(ctx, config) {
  // In-process fallback so a transient upstream failure after a success
  // still answers the UI without touching disk.
  let last = null

  // Live settings-managed config: defaults + user layer (settings.yaml / cordis.patch.yml).
  // The settings section re-resolves on every change; cache/timeout/credential
  // reads go through liveConfig() so panel edits apply without a restart.
  let source = () => config
  live = resolveConfig(config)
  // Dual-engine settings registration:
  // - dsh <= 0.1.5: SettingsProvider with installSection()
  // - dsh >= 0.1.7: SettingsForms (Config exported at module level, disable auto-form)
  // Ride ctx.inject so an absent settings service is a silent no-op.
  ctx.inject(['settings'], (settingsCtx) => {
    const settings = settingsCtx.settings
    if (!settings) return
    // Branch A: dsh <= 0.1.5 (SettingsProvider with installSection)
    if (typeof settings.installSection === 'function') {
      settings.installSection(ctx, SETTINGS_NAMESPACE, Config, config, {
        setSource: (get) => { source = get },
        onChange: () => { live = resolveConfig(source()) },
      })
      return
    }
    // Branch B: dsh >= 0.1.7 (SettingsForms)
    source = () => {
      const entryConfig = ctx.fiber?.entry?.options?.config
      const fiberConfig = ctx.fiber?.config
      return entryConfig ?? fiberConfig ?? config
    }
    if (typeof settings.configure === 'function') {
      settingsCtx.effect(
        () => settings.configure({ auto: false }, ctx.fiber),
        'dsh-balance-monitor: disable auto-generated settings form',
      )
    }
    settingsCtx.on('app-boot/config-reload', () => {
      live = resolveConfig(source())
    })
    live = resolveConfig(source())
  })

  // Official credentials seam (env → managed .credentials.yaml → .env).
  // Services are resolved lazily: at apply() time credentials/settings/llm
  // may not be registered yet (they come from dsh-base/dsh-llm, loaded after
  // this plugin). Store ctx; each RPC handler refreshes the refs on entry.
  pluginCtx = ctx
  refreshServices()

  rpcHandle(
    ctx,
    '/balance',
    'snapshot',
    async (endpoint, _payload, signal) => {
      refreshServices()
      try {
        const accountToken = await readAccountToken()
        const apiKey = await readApiKey()
        if (!accountToken && !apiKey) {
          return {
            ok: false,
            error: {
              code: 'unauthorized',
              message: 'DEEPSEEK_API_KEY / DeepSeek Account not found in .credentials.yaml',
              details: {},
            },
          }
        }
        let balance = null
        if (accountToken) {
          try {
            balance = await fetchAccountBalance(accountToken, signal)
          } catch (err) {
            console.warn('[balance-monitor] account summary api failed, falling back to apiKey:', err?.message ?? err)
          }
        }
        if (!balance && apiKey) {
          balance = await fetchBalance(apiKey, signal)
        }
        if (!balance) {
          throw new Error('failed to fetch balance from both account and API key')
        }
        const state = (await loadState()) ?? {}
        const date = today()
        const sameDay = state.date === date
        const sameCurrency = state.lastCurrency === undefined || state.lastCurrency === balance.currency

        // Cross-day or currency switch: reset the day-start baseline and the
        // spend ledger (never carry either across days or currencies).
        let dayStart = sameDay && sameCurrency ? state.dayStart : balance.total
        let spent = sameDay && sameCurrency ? (state.spent ?? 0) : 0
        const prevTotal = sameDay && sameCurrency ? state.lastTotal : balance.total

        // Official source first: with an account token or platform token, read daily cost
        // straight from the DeepSeek dashboard usage API (same data as the
        // platform console). This is the accurate figure regardless of where
        // the API key was used from. The API returns one month per request,
        // so fetch the current month plus the previous one when the 7d/30d
        // windows may reach back across the month boundary. Falls back to
        // the balance estimate below on: missing token, transport/envelope
        // errors, or no rows at all.
        let spentSource = 'estimate'
        let spent7d = null
        let spent30d = null
        const platformToken = await readPlatformToken()
        const auth = accountToken
          ? { token: accountToken, header: 'x-dsh-auth-token' }
          : platformToken
            ? { token: platformToken }
            : null
        if (auth) {
          try {
            const now = new Date()
            const months = [{ year: now.getFullYear(), month: now.getMonth() + 1 }]
            if (now.getDate() <= 29) {
              const prev = new Date(now.getFullYear(), now.getMonth(), 0) // last day of previous month
              months.push({ year: prev.getFullYear(), month: prev.getMonth() + 1 })
            }
            const monthRows = await Promise.all(
              months.map(({ year, month }) => fetchPlatformMonthDays(auth, year, month)),
            )
            const rows = monthRows.filter(Boolean).flat()
            if (rows.length > 0) {
              const today = localDate()
              const officialToday = sumWindow(rows, today, today)
              spent7d = sumWindow(rows, daysAgo(6), today)
              spent30d = sumWindow(rows, daysAgo(29), today)
              if (officialToday !== null) {
                spent = officialToday
                spentSource = 'official'
              } else {
                console.warn('[balance-monitor] platform usage api returned no row for today; falling back to balance estimate')
              }
            } else {
              console.warn('[balance-monitor] platform usage api returned no rows; falling back to balance estimate')
            }
          } catch (error) {
            console.warn('[balance-monitor] platform usage api failed; falling back to balance estimate:', error?.message ?? error)
          }
        }

        // Balance-delta ledger — only when the official source did not win.
        // Accumulate balance *drops* only. A refill (or refund) raises the
        // balance and is not consumption, so it must not inflate today's
        // spend — and must not wash out spend already accumulated.
        if (spentSource !== 'official') {
          if (prevTotal > balance.total) {
            spent += prevTotal - balance.total
            spent = Math.round(spent * 100) / 100 // keep float drift out of the ledger
          }
        }

        // Refill re-fills the bar: the baseline follows balance rises, so the
        // ratio bar reads full right after a top-up and every later drop is
        // visible immediately instead of being clamped at 100%.
        if (balance.total > dayStart) dayStart = balance.total

        await saveState({
          date,
          dayStart,
          lastTotal: balance.total,
          lastCurrency: balance.currency,
          spent,
          spent7d,
          spent30d,
          spentSource,
          updatedAt: Date.now(),
        })

        const snapshot = {
          date,
          dayStart,
          total: balance.total,
          currency: balance.currency,
          available: balance.available,
          spent,
          spent7d,
          spent30d,
          spentSource,
          updatedAt: Date.now(),
          stale: false,
        }
        last = snapshot
        return { ok: true, value: snapshot }
      } catch (error) {
        // Upstream failure: serve the freshest known numbers if we have any.
        // The in-process `last` is a snapshot (total/dayStart/spent) while the
        // disk state uses lastTotal/lastCurrency — accept both shapes.
        const platformTokenExpired = error && typeof error === 'object' && error.code === 'PLATFORM_TOKEN_EXPIRED'
        const fallback = last ?? (await loadState())
        const lastTotal = fallback && (typeof fallback.lastTotal === 'number' ? fallback.lastTotal : typeof fallback.total === 'number' ? fallback.total : NaN)
        if (fallback && Number.isFinite(lastTotal)) {
          return {
            ok: true,
            value: {
              date: fallback.date,
              dayStart: fallback.dayStart,
              total: lastTotal,
              currency: fallback.lastCurrency ?? fallback.currency ?? 'CNY',
              available: false,
              spent: fallback.spent ?? Math.max(0, fallback.dayStart - lastTotal),
              spent7d: fallback.spent7d ?? null,
              spent30d: fallback.spent30d ?? null,
              spentSource: fallback.spentSource ?? 'estimate',
              updatedAt: fallback.updatedAt ?? 0,
              stale: true,
              ...(platformTokenExpired ? { platformTokenExpired: true } : {}),
            },
          }
        }
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: {
            code: platformTokenExpired ? 'platform-token-expired' : 'internal',
            message: `balance query failed: ${message}`,
            details: {},
          },
        }
      }
    },
  )

  // ---- Volcano Ark Agent Plan quota RPC ----------------------------------

  let arkCache = null // { at: number, payload: { ok, quota, ... } }

  rpcHandle(
    ctx,
    '/ark-quota',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const now = Date.now();
        if (arkCache !== null && now - arkCache.at < liveConfig().network.cacheMs) {
          return { ok: true, value: arkCache.payload };
        }
        const payload = await fetchArkQuota();
        arkCache = { at: now, payload };
        return { ok: true, value: payload };
      } catch (error) {
        if (arkCache !== null) {
          return {
            ok: true,
            value: { ...arkCache.payload, stale: true },
          };
        }
        const message = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          error: { code: 'internal', message: `ark quota query failed: ${message}`, details: {} },
        };
      }
    },
  )

  // ---- Command Code quota RPC ---------------------------------------------

  let cmdcodeCache = null // { at: number, payload: { ok, quota, ... } }

  rpcHandle(
    ctx,
    '/cmdcode-quota',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const now = Date.now();
        if (cmdcodeCache !== null && now - cmdcodeCache.at < liveConfig().network.cacheMs) {
          return { ok: true, value: cmdcodeCache.payload };
        }
        const payload = await fetchCommandCodeQuota();
        cmdcodeCache = { at: now, payload };
        return { ok: true, value: payload };
      } catch (error) {
        if (cmdcodeCache !== null) {
          return {
            ok: true,
            value: { ...cmdcodeCache.payload, stale: true },
          };
        }
        const message = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          error: { code: 'internal', message: `commandcode quota query failed: ${message}`, details: {} },
        };
      }
    },
  )

  // ---- Vercel AI Gateway Token Pass quota RPC ------------------------------
  let vercelCache = null // { at, payload }

  rpcHandle(
    ctx,
    '/vercel-quota',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const now = Date.now()
        if (vercelCache !== null && now - vercelCache.at < liveConfig().network.cacheMs) {
          return { ok: true, value: vercelCache.payload }
        }
        const result = await fetchVercelQuota()
        if (!result.ok) {
          // Keep showing the last known quota rather than flashing an error.
          if (vercelCache !== null) return { ok: true, value: { ...vercelCache.payload, stale: true } }
          return result
        }
        vercelCache = { at: now, payload: result.value }
        return result
      } catch (error) {
        if (vercelCache !== null) return { ok: true, value: { ...vercelCache.payload, stale: true } }
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: { code: 'internal', message: `vercel quota failed: ${message}`, details: {} },
        }
      }
    },
  )

  // ---- Credential status RPC ----------------------------------------------
  // Read-only status per credential ref the plugin cares about:
  //   - configured / writable / source from the official credentials seam
  //   - managedByDsh: whether the DSH model configuration references the ref
  //     (via a configurable provider's apiKeyEnv) — such refs render read-only
  //   - arkRegion: the region resolved from the huoshan provider baseURL
  // Never returns credential values — describe() only reports presence.
  rpcHandle(
    ctx,
    '/credential-status',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const refs = ['DEEPSEEK_API_KEY', 'DEEPSEEK_PLATFORM_TOKEN', 'ARK_ACCESS_KEY_ID', 'ARK_SECRET_ACCESS_KEY', 'COMMANDCODE_API_KEY', 'VERCEL_AI_GATEWAY_API_KEY', 'CPA_BASIC_AUTH']
        const managed = dshManagedRefs()
        const credentials = {}
        const svc = creds()
        if (svc && typeof svc.describe === 'function') {
          for (const ref of refs) {
            try {
              const view = await svc.describe(ref)
              credentials[ref] = {
                configured: view ? view.configured === true : false,
                writable: view ? view.writable === true : false,
                source: view && typeof view.source === 'string' ? view.source : null,
                managedByDsh: managed.has(ref),
              }
            } catch {
              credentials[ref] = { configured: false, writable: false, source: null, managedByDsh: managed.has(ref) }
            }
          }
        } else {
          // No credentials service: fall back to env-var presence only.
          for (const ref of refs) {
            credentials[ref] = {
              configured: typeof process.env[ref] === 'string' && process.env[ref].length > 0,
              writable: false,
              source: process.env[ref] ? 'env' : null,
              managedByDsh: managed.has(ref),
            }
          }
        }
        return {
          ok: true,
          value: {
            credentials,
            arkRegion: arkRegion(),
            updatedAt: Date.now(),
          },
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: { code: 'internal', message: `credential status failed: ${message}`, details: {} },
        }
      }
    },
  )

  // ---- Session provider RPC ------------------------------------------------
  // The card follows the CURRENT SESSION's model channel. dsh 0.1.2 removed the
  // browser connection.api.sessions.models aggregate (its `current` read); the
  // host equivalent is the session-scoped modelSelection projection, read via
  // ctx.sessionController.resolveAgent(sessionId) ->
  // ctx.sessionProjections.stateOf(agent.session, 'modelSelection'). Falls back
  // to agentDefaultModel.currentSelection() when the session projection is
  // unavailable (cold/unresolvable session, or services absent). Returns
  // { provider, model, name } or a null value when nothing can be resolved.
  rpcHandle(
    ctx,
    '/session-provider',
    'snapshot',
    async (_endpoint, payload, _signal) => {
      refreshServices()
      const sessionId = payload && typeof payload === 'object' ? payload.sessionId : undefined
      const fallback = () => {
        const svc = agentDefaultModelService
        if (!svc || typeof svc.currentSelection !== 'function') return null
        try {
          const selection = svc.currentSelection()
          if (!selection || typeof selection.provider !== 'string' || selection.provider === '') return null
          return selection
        } catch {
          return null
        }
      }
      try {
        let selection = null
        // 1) Session-scoped model selection (per-session channel).
        if (typeof sessionId === 'string' && sessionId !== '') {
          const controller = sessionControllerService
          if (controller && typeof controller.resolveAgent === 'function') {
            const found = await controller.resolveAgent(sessionId)
            if (found && found.agent && found.agent.session) {
              try {
                const projections = (found.agent.ctx && typeof found.agent.ctx.get === 'function')
                  ? found.agent.ctx.get('sessionProjections')
                  : pluginCtx && pluginCtx.get('sessionProjections')
                if (projections && typeof projections.stateOf === 'function') {
                  const state = projections.stateOf(found.agent.session, 'modelSelection')
                  // Raw projection state: { lastUsed, pending } — pending is
                  // the session's selectModel choice, lastUsed the most recent
                  // actual request model. Prefer pending, then lastUsed.
                  const pendingSel = state && state.pending ? state.pending : null
                  const lastUsedSel = state && state.lastUsed ? state.lastUsed : null
                  const candidate = pendingSel || lastUsedSel
                  if (candidate && typeof candidate.provider === 'string' && candidate.provider !== '') selection = candidate
                }
              } catch {
                // fall through to default
              }
            }
          }
        }
        // 2) Default model fallback.
        if (!selection) selection = fallback()
        if (!selection) return { ok: true, value: null }
        // Human-readable provider name when the LLM registry knows the route;
        // falls back to the route id (e.g. "commandcode").
        let name = selection.provider
        try {
          const llm = llmService
          if (llm && typeof llm.listConfigurableProviders === 'function') {
            for (const entry of llm.listConfigurableProviders()) {
              if (entry.provider === selection.provider && typeof entry.displayName === 'string' && entry.displayName !== '') {
                name = entry.displayName
                break
              }
            }
          }
        } catch {
          // keep route id as the display name
        }
        return {
          ok: true,
          value: {
            provider: selection.provider,
            model: typeof selection.model === 'string' ? selection.model : null,
            name,
          },
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: { code: 'internal', message: `session provider failed: ${message}`, details: {} },
        }
      }
    },
  )

  // ---- Google AI Pro quota RPC (cliproxy → CPA) ---------------------------
  let cpaCache = null // { at, payload }

  rpcHandle(
    ctx,
    '/cpa-quota',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const now = Date.now()
        if (cpaCache !== null && now - cpaCache.at < liveConfig().network.cacheMs) {
          return { ok: true, value: cpaCache.payload }
        }
        const result = await fetchCpaQuota()
        if (!result.ok) {
          // Keep showing the last known quota rather than flashing an error.
          if (cpaCache !== null) return { ok: true, value: { ...cpaCache.payload, stale: true } }
          return result
        }
        cpaCache = { at: now, payload: result.value }
        return result
      } catch (error) {
        if (cpaCache !== null) return { ok: true, value: { ...cpaCache.payload, stale: true } }
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: { code: 'internal', message: `cpa quota failed: ${message}`, details: {} },
        }
      }
    },
  )

  // ---- Claude Pro quota RPC (claude-official → CPA Nginx /v0/claude/quota) --
  let claudeCache = null // { at, payload }

  rpcHandle(
    ctx,
    '/claude-quota',
    'snapshot',
    async (_endpoint, _payload, _signal) => {
      refreshServices()
      try {
        const now = Date.now()
        if (claudeCache !== null && now - claudeCache.at < liveConfig().network.cacheMs) {
          return { ok: true, value: claudeCache.payload }
        }
        const result = await fetchClaudeQuota()
        if (!result.ok) {
          if (claudeCache !== null) return { ok: true, value: { ...claudeCache.payload, stale: true } }
          return result
        }
        claudeCache = { at: now, payload: result.value }
        return result
      } catch (error) {
        if (claudeCache !== null) return { ok: true, value: { ...claudeCache.payload, stale: true } }
        const message = error instanceof Error ? error.message : String(error)
        return {
          ok: false,
          error: { code: 'internal', message: `claude quota failed: ${message}`, details: {} },
        }
      }
    },
  )
}
