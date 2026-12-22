// dsh-balance-monitor — browser half.
//
// A minimal sidebar footer action (rendered above Settings) showing the
// DeepSeek account balance and spend windows: today / 7 days / 30 days
// (official platform data when a platform token is configured, balance
// estimate for today only otherwise).
// Data rides the /balance channel provided by the host half; the card
// polls every 60s and re-polls when the tab becomes visible again.
//
// Hand-written classic-script bundle: the module table answers require()
// for the platform entries (react, react/jsx-runtime); everything else is
// inlined here. No build step, no CSS files — inline styles only, using the
// design-system variables so the card follows the active theme.

window.__ModuleLoader__.load({
  id: '@alanzhao/dsh-balance-monitor',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    const { jsx, jsxs } = require('react/jsx-runtime');
    const { useCallback, useEffect, useState } = require('react');

    const NS = 'balance';
    const zh = {
      'balance.label': '余额',
      'period.today': '今日',
      'period.7d': '7日',
      'period.30d': '30日',
      'unavailable': '余额不可用',
      'tip.official': '官方用量数据（platform.deepseek.com）',
      'tip.estimate': '今日为余额差值估算，7日/30日不可用',
      'tip.tokenExpired': '官方用量 token 已过期，请到设置页更新 DEEPSEEK_PLATFORM_TOKEN',
      'channel.unsupported': '暂不支持此渠道',
      'ark.label': '火山方舟',
      'ark.period.5h': '5h',
      'ark.period.weekly': '周',
      'ark.period.monthly': '月',
      // Google AI Pro（cliproxy / CPA 反代）
      'cpa.label': 'Google AI Pro',
      'cpa.short.gemini': 'Gemini',
      'cpa.short.claude_gpt': 'C/GPT',
      'cpa.group.gemini': 'Gemini 组',
      'cpa.group.claude_gpt': 'Claude/GPT 组',
      'cpa.error.unconfigured': '未配置 CPA 地址',
      'cpa.error.unauthorized': 'CPA 凭证未配置或被拒绝',
      'cpa.error.notfound': 'CPA 上没有 /v0/google/quota 端点（见 README）',
      'cpa.error.other': '读取 CPA 配额失败',
      // Claude Pro 官方（claude-official / CPA 反代）
      'claude.label': 'Claude Pro',
      'claude.period.5h': '5h 会话',
      'claude.period.weekly': '7日周度',
      'claude.error.unconfigured': '未配置 CPA 地址',
      'claude.error.other': '读取 Claude 配额失败',
      // Vercel AI Gateway Token Pass（vercel-ai-gateway）
      'vercel.label': 'Vercel Token Pass',
      'vercel.gatewayLabel': 'Vercel AI Gateway',
      'vercel.period.monthly': '月度',
      'vercel.period.5h': '5小时',
      'vercel.error.unconfigured': '未配置 Vercel AI Gateway 凭证',
      'vercel.error.unauthorized': 'Vercel AI Gateway 凭证被拒绝',
      'vercel.error.other': '读取 Vercel 额度失败',
      'vercel.noPass': '未订阅 Token Pass',
      'vercel.credits': 'AI Gateway 余额',
      'ark.reset': '已重置',
      'cmd.label': 'Command Code',
      // settings page
      'settings.nav': '余额监控',
      'settings.title': '余额监控',
      'settings.intro': '配置侧边栏余额卡片的显示与刷新行为。改动保存后即时生效（个别参数重启后生效）。',
      'settings.group.display': '显示',
      'settings.group.refresh': '刷新',
      'settings.group.network': '网络',
      'settings.group.credentials': '凭证',
      'settings.group.channelCredentials': '渠道凭证',
      'settings.cc.intro': '每个渠道显示余额/用量需要的凭证。标注「DSH 模型配置」的是 dsh 模型里已配置的，只读；其余在此填写，保存后通过官方凭证服务写入。',
      'settings.cc.deepseek': 'DeepSeek 官方',
      'settings.cc.deepseek.apiKey': 'API Key',
      'settings.cc.deepseek.apiKeyNote': 'DSH 模型配置',
      'settings.cc.deepseek.token': '平台 Token（官方花费）',
      'settings.cc.deepseek.tokenHint1': '它是什么：DeepSeek 官网（platform.deepseek.com）网页登录态的会话令牌。API Key 只能查余额，查「今日/7日/30日花费」必须用这个网页 token 调官方用量接口。',
      'settings.cc.deepseek.tokenHint2': '怎么取：浏览器登录 platform.deepseek.com → 按 F12 打开 DevTools → Console 标签 → 粘贴执行 JSON.parse(localStorage.getItem(\'userToken\')).value → 复制输出的一长串字符。',
      'settings.cc.deepseek.tokenHint3': '用来干什么：把输出粘贴到下面并保存，插件就通过官方凭证服务写入 ~/.dsh/.credentials.yaml，卡片显示真实的官方用量（而非余额差值估算）。注意：它是网页会话，会过期（官方返回 40002/40003），过期后卡片会提示，在此重新粘贴新 token 即可。',
      'settings.cc.ark': '火山方舟',
      'settings.cc.ark.ak': 'Access Key ID',
      'settings.cc.ark.sk': 'Secret Access Key',
      'settings.cc.ark.region': '区域',
      'settings.cc.ark.regionNote': '跟随模型配置',
      'settings.cc.ark.hint': '查 Agent Plan 套餐额度（5h/周/月）。AK/SK 在 console.volcengine.com → 访问控制 → API 访问密钥 创建；与 DSH 模型用的 HUOSHAN_API_KEY 是两套不同凭证。',
      'settings.cc.cmd': 'Command Code',
      'settings.cc.cmd.apiKey': 'API Key',
      'settings.cc.cmd.apiKeyNote': 'DSH 模型配置',
      'settings.cc.cmd.hint': '查 5h/周/月 用量。API Key 在 commandcode.ai 账户设置中获取。',
      'settings.cc.vercel': 'Vercel AI Gateway',
      'settings.cc.vercel.apiKey': 'API Key',
      'settings.cc.vercel.apiKeyNote': 'DSH 模型配置',
      'settings.cc.vercel.hint': '查 Token Pass 月度额度与 5 小时窗口。复用 vercel-ai-gateway 模型配置的 API Key（VERCEL_AI_GATEWAY_API_KEY）；额度按该 Key 所属 team 共享。',
      'settings.cc.cpa': 'Google AI Pro（CPA 反代）',
      'settings.cc.cpa.basic': 'Basic 认证（user:pass）',
      'settings.cc.cpa.hint': '查 Gemini 5h/周 剩余配额。Basic 认证由你的 CPA 服务器 nginx 提供；插件只读取服务器上发布的静态快照 GET /v0/google/quota（搭建方法见 README）。0.9.0 起不再需要 CPA 管理密钥。',
      'settings.cc.claude': 'Claude Pro（官方 / CPA 反代）',
      'settings.cc.claude.hint': '查 5h 会话 / 7日周度 官方配额与重置时间。无需单独配置凭证，自动复用上方网络配置中的「CPA 地址（cpaBaseUrl）」，由 Nginx 缓存端点提供数据。',
      'settings.cc.configured': '已配置',
      'settings.cc.missing': '未配置',
      'settings.cc.save': '保存',
      'settings.showCard': '显示侧边栏卡片',
      'settings.showCardHint': '关闭后所有渠道卡片都不显示',
      'settings.warnThreshold': '黄色阈值（%）',
      'settings.warnThresholdHint': '用量达到该百分比进度条变黄',
      'settings.dangerThreshold': '红色阈值（%）',
      'settings.dangerThresholdHint': '用量达到该百分比进度条变红',
      'settings.pollSec': '卡片刷新间隔（秒）',
      'settings.pollSecHint': '默认 60 秒，与 DeepSeek 官方节奏一致',
      'settings.cacheSec': '服务端缓存（秒）',
      'settings.cacheSecHint': '默认 40 秒，建议保持低于卡片刷新间隔',
      'settings.timeoutSec': '上游超时（秒）',
      'settings.timeoutSecHint': '火山方舟 / Command Code / DeepSeek 官方用量请求超时',
      'settings.cpaBaseUrl': 'CPA 地址',
      'settings.cpaBaseUrlHint': '你自己的 CLIProxyAPI 管理地址，用于查 Google AI Pro 与 Claude Pro 官方配额（留空则不查，例：https://cpa.example.com）',
      'settings.cpaStaleSec': 'CPA 快照过期阈值（秒）',
      'settings.cpaStaleSecHint': 'CPA 额度快照（Claude / Google）超过该时长即视为过期，卡片数字淡显（默认 1200 秒）。插件只读快照，不会触发任何探测。Google 快照是"有会话才探测 + 约 1 小时冷静期"，闲置时可能比这更旧，介意淡显可调大（Claude 卡共用此值）。',
      'settings.credentialFile': '凭证文件',
      'settings.credentialFileHint': '凭证文档文件名（相对 DSH 主目录），默认 .credentials.yaml',
      'settings.save': '保存',
      'settings.saving': '保存中…',
      'settings.discard': '放弃修改',
      'settings.saved': '已保存',
      'settings.failed': '保存失败',
      'settings.readonly': '设置文档不可写（只读环境）。',
    };
    const en = {
      'balance.label': 'Balance',
      'period.today': 'Today',
      'period.7d': '7d',
      'period.30d': '30d',
      'unavailable': 'Balance unavailable',
      'tip.official': 'Official usage data (platform.deepseek.com)',
      'tip.estimate': 'Today is a balance-delta estimate; 7d/30d unavailable',
      'tip.tokenExpired': 'Official usage token expired — update DEEPSEEK_PLATFORM_TOKEN in the settings page',
      'channel.unsupported': 'Channel not supported',
      'ark.label': 'Volcano Ark',
      'ark.period.5h': '5h',
      'ark.period.weekly': 'Wk',
      'ark.period.monthly': 'Mo',
      // Google AI Pro (cliproxy / CPA reverse proxy)
      'cpa.label': 'Google AI Pro',
      'cpa.short.gemini': 'Gemini',
      'cpa.short.claude_gpt': 'C/GPT',
      'cpa.group.gemini': 'Gemini',
      'cpa.group.claude_gpt': 'Claude/GPT',
      'cpa.error.unconfigured': 'CPA base URL not configured',
      'cpa.error.unauthorized': 'CPA credentials missing or rejected',
      'cpa.error.notfound': 'CPA has no /v0/google/quota endpoint (see README)',
      'cpa.error.other': 'Failed to read CPA quota',
      // Claude Pro official (claude-official / CPA proxy)
      'claude.label': 'Claude Pro',
      'claude.period.5h': '5h Session',
      'claude.period.weekly': '7d Weekly',
      'claude.error.unconfigured': 'CPA base URL not configured',
      'claude.error.other': 'Failed to read Claude quota',
      // Vercel AI Gateway Token Pass (vercel-ai-gateway)
      'vercel.label': 'Vercel Token Pass',
      'vercel.gatewayLabel': 'Vercel AI Gateway',
      'vercel.period.monthly': 'Monthly',
      'vercel.period.5h': '5h',
      'vercel.error.unconfigured': 'Vercel AI Gateway credential not configured',
      'vercel.error.unauthorized': 'Vercel AI Gateway rejected the credential',
      'vercel.error.other': 'Failed to read Vercel quota',
      'vercel.noPass': 'No Token Pass',
      'vercel.credits': 'AI Gateway credits',
      'ark.reset': 'Reset',
      'cmd.label': 'Command Code',
      // settings page
      'settings.nav': 'Balance Monitor',
      'settings.title': 'Balance Monitor',
      'settings.intro': 'Configure the sidebar balance card display and refresh behaviour. Changes apply immediately after saving (a few after restart).',
      'settings.group.display': 'Display',
      'settings.group.refresh': 'Refresh',
      'settings.group.network': 'Network',
      'settings.group.credentials': 'Credentials',
      'settings.group.channelCredentials': 'Channel credentials',
      'settings.cc.intro': 'Credentials each channel needs to show its balance/usage. Rows marked "DSH model config" are already configured in dsh models and are read-only; the rest are entered here and saved through the official credentials service.',
      'settings.cc.deepseek': 'DeepSeek official',
      'settings.cc.deepseek.apiKey': 'API Key',
      'settings.cc.deepseek.apiKeyNote': 'DSH model config',
      'settings.cc.deepseek.token': 'Platform token (official spend)',
      'settings.cc.deepseek.tokenHint1': 'What it is: the session token of the DeepSeek website (platform.deepseek.com). The API key only queries the balance; the today/7d/30d spend requires this web token against the official usage API.',
      'settings.cc.deepseek.tokenHint2': 'How to get it: sign in at platform.deepseek.com → press F12 to open DevTools → Console tab → paste and run JSON.parse(localStorage.getItem(\'userToken\')).value → copy the long string it prints.',
      'settings.cc.deepseek.tokenHint3': 'What it does: paste it below and save; the plugin writes it into ~/.dsh/.credentials.yaml through the official credentials service, and the card shows real official usage (instead of a balance-delta estimate). Note: it is a web session and expires (official code 40002/40003); when it does, the card warns and you re-paste a fresh token here.',
      'settings.cc.ark': 'Volcano Ark',
      'settings.cc.ark.ak': 'Access Key ID',
      'settings.cc.ark.sk': 'Secret Access Key',
      'settings.cc.ark.region': 'Region',
      'settings.cc.ark.regionNote': 'follows model config',
      'settings.cc.ark.hint': 'Queries Agent Plan quota (5h/weekly/monthly). Create AK/SK at console.volcengine.com → Access Control → API Access Keys; these are a different pair from the HUOSHAN_API_KEY dsh models use.',
      'settings.cc.cmd': 'Command Code',
      'settings.cc.cmd.apiKey': 'API Key',
      'settings.cc.cmd.apiKeyNote': 'DSH model config',
      'settings.cc.cmd.hint': 'Queries 5h/weekly/monthly usage. Get the API key in your commandcode.ai account settings.',
      'settings.cc.vercel': 'Vercel AI Gateway',
      'settings.cc.vercel.apiKey': 'API Key',
      'settings.cc.vercel.apiKeyNote': 'DSH model config',
      'settings.cc.vercel.hint': 'Queries Token Pass monthly usage and the 5-hour window. Reuses the vercel-ai-gateway model API key (VERCEL_AI_GATEWAY_API_KEY); the allowance is shared per team.',
      'settings.cc.cpa': 'Google AI Pro (CPA)',
      'settings.cc.cpa.basic': 'Basic auth (user:pass)',
      'settings.cc.cpa.hint': 'Shows the Gemini 5h/weekly remaining quota. Basic auth is the one on your CPA server\'s nginx; the plugin only reads the static snapshot your server publishes at GET /v0/google/quota (see the README for the setup). The CPA management key is no longer needed since 0.9.0.',
      'settings.cc.claude': 'Claude Pro (Official / CPA)',
      'settings.cc.claude.hint': 'Queries 5h session / 7-day weekly official quota and reset countdowns. No extra credentials required; automatically reuses the CPA base URL from Network settings via the Nginx quota cache endpoint.',
      'settings.cc.configured': 'Configured',
      'settings.cc.missing': 'Not configured',
      'settings.cc.save': 'Save',
      'settings.showCard': 'Show sidebar cards',
      'settings.showCardHint': 'Turning this off hides all channel cards',
      'settings.warnThreshold': 'Amber threshold (%)',
      'settings.warnThresholdHint': 'Bar turns amber at this used %',
      'settings.dangerThreshold': 'Red threshold (%)',
      'settings.dangerThresholdHint': 'Bar turns red at this used %',
      'settings.pollSec': 'Card refresh interval (s)',
      'settings.pollSecHint': 'Default 60 s, matching DeepSeek official cadence',
      'settings.cacheSec': 'Host cache (s)',
      'settings.cacheSecHint': 'Default 40 s; keep below the card refresh interval',
      'settings.timeoutSec': 'Upstream timeout (s)',
      'settings.timeoutSecHint': 'Volcano Ark / Command Code / DeepSeek official usage request timeout',
      'settings.cpaBaseUrl': 'CPA base URL',
      'settings.cpaBaseUrlHint': 'Your own CLIProxyAPI management address for Google AI Pro and Claude Pro quotas (empty = not queried; e.g. https://cpa.example.com)',
      'settings.cpaStaleSec': 'CPA snapshot age limit (s)',
      'settings.cpaStaleSecHint': 'A CPA quota snapshot (Claude / Google) older than this counts as stale and the card numbers are dimmed (default 1200 s). The plugin only reads the snapshot; it never triggers a probe. The Google snapshot is event-driven with a ~1h cooldown, so on a quiet account it can be older than this — raise the value if the dimming bothers you (shared with the Claude card).',
      'settings.credentialFile': 'Credentials file',
      'settings.credentialFileHint': 'Credentials document filename (relative to DSH home); default .credentials.yaml',
      'settings.save': 'Save',
      'settings.saving': 'Saving…',
      'settings.discard': 'Discard',
      'settings.saved': 'Saved',
      'settings.failed': 'Save failed',
      'settings.readonly': 'Settings document is not writable (read-only environment).',
    };

    const SETTINGS_NS = 'dsh-balance-monitor';

    /**
     * Settings namespace defaults — must mirror lib/config.js DEFAULTS.
     * The settings service resolves the namespace with schemastery (which
     * fills nothing for absent keys), so the panel shows these when the
     * stored document has no value — same defaults the host applies.
     */
    const DEFAULTS = {
      'ui.showCard': true,
      'ui.pollMs': 60000,
      'ui.warnThreshold': 30,
      'ui.dangerThreshold': 70,
      'network.cacheMs': 40000,
      'network.timeoutMs': 20000,
      'network.cpaStaleMs': 1200000,
      'credentials.file': '.credentials.yaml',
    };

    /** Read one dotted path from a settings snapshot value. */
    const readPath = (value, path) => {
      let node = value;
      for (const key of path) {
        if (node === null || node === undefined || typeof node !== 'object') return undefined;
        node = node[key];
      }
      return node;
    };

    /** A settings-scope-backed value reader: snapshot → value with defaults. */
    const makeScopeReader = (scope, DEFAULTS) => {
      const get = (path) => {
        if (!scope) return DEFAULTS[path.join('.')];
        const snap = scope.getSnapshot();
        const value = snap && snap.status === 'ready' ? snap.value : undefined;
        const stored = readPath(value, path);
        return stored !== undefined ? stored : DEFAULTS[path.join('.')];
      };
      return get;
    };


    /**
     * Channel registry: provider id → { type, label }.
     * `type` selects the card component; providers not present here render
     * the "unsupported channel" placeholder.
     */
    const CHANNELS = {
      'deepseek-official': { type: 'balance' },
      'deepseek-account': { type: 'balance' },
      'huoshan': { type: 'ark-plan' },
      'commandcode': { type: 'cmdcode-plan' },
      'vercel-ai-gateway': { type: 'vercel-plan' },
      'vercel-via-cpa': { type: 'vercel-plan' },
      'cliproxy': { type: 'cpa-plan' },
      'claude-official': { type: 'claude-plan' },
    };

    const symbolOf = (currency) => (currency === 'USD' ? '$' : '¥');

    const fmt = (n, currency) => `${symbolOf(currency)}${n.toFixed(2)}`;

    /**
     * Compact form for the collapsed 36px rail: stair-stepped precision,
     * always floored so the shown value never overstates the balance.
     * ≤5 glyphs ("¥" + 4) fits the rail at 11px; the exact value lives in
     * the tooltip.
     *   < 10        → ¥1.69 (2 decimals, exact)
     *   10–99       → ¥12.3 (1 decimal)
     *   100–9999    → ¥123 / ¥1000 (integer)
     *   ≥ 10000     → ¥12k (integer k)
     */
    const compact = (n, currency) => {
      const s = symbolOf(currency);
      if (n >= 10000) return `${s}${Math.floor(n / 1000)}k`;
      if (n >= 100) return `${s}${Math.floor(n)}`;
      if (n >= 10) return `${s}${Math.floor(n * 10) / 10}`;
      return `${s}${n.toFixed(2)}`;
    };

    const cardStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: 4,
      width: '100%',
      minWidth: 0,
      padding: '8px 10px',
      borderRadius: 12,
      boxSizing: 'border-box',
    };

    const rowStyle = {
      display: 'flex',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 8,
      minWidth: 0,
    };

    const labelStyle = {
      fontSize: 12,
      lineHeight: '16px',
      color: 'var(--dsw-alias-label-tertiary)',
      whiteSpace: 'nowrap',
    };

    const valueStyle = (stale) => ({
      fontSize: 14,
      lineHeight: '18px',
      fontWeight: 600,
      color: 'var(--dsw-alias-label-primary)',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      opacity: stale ? 0.55 : 1,
    });

    // Bottom row: three equal spend-window cells (今日 / 7日 / 30日),
    // separated from the balance row by a hairline.
    const periodRowStyle = {
      display: 'flex',
      alignItems: 'stretch',
      justifyContent: 'space-between',
      gap: 6,
      minWidth: 0,
      paddingTop: 3,
      borderTop: '1px solid var(--dsw-alias-border-l2)',
    };

    const periodCellStyle = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: 0,
      minWidth: 0,
      flex: '1 1 0',
    };

    const periodLabelStyle = {
      fontSize: 10,
      lineHeight: '12px',
      color: 'var(--dsw-alias-label-tertiary)',
      whiteSpace: 'nowrap',
    };

    const periodValueStyle = (stale) => ({
      fontSize: 12,
      lineHeight: '15px',
      fontWeight: 600,
      color: 'var(--dsw-alias-label-primary)',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      opacity: stale ? 0.55 : 1,
    });

    const railStyle = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 36,
      height: 36,
      borderRadius: 999,
      fontSize: 11,
      fontWeight: 600,
      color: 'var(--dsw-alias-label-secondary)',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      userSelect: 'none',
    };

    const sourceOf = (snap) => (snap && snap.spentSource === 'official' ? 'official' : 'estimate');

    /** One spend-window cell: label on top, value below. */
    function PeriodCell({ label, value, currency, stale, title }) {
      return jsxs('div', {
        style: periodCellStyle,
        title,
        children: [
          jsx('span', { style: periodLabelStyle, children: label }),
          jsx('span', {
            style: periodValueStyle(stale),
            children: value != null && Number.isFinite(value) ? fmt(value, currency) : '—',
          }),
        ],
      });
    }

    function BalanceCard({ wide, t, refresh, pollMs }) {
      const [snap, setSnap] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refresh();
          if (result && result.ok && result.value) setSnap(result.value);
          else setSnap(null);
        } catch {
          // keep the last known numbers
        }
      }, [refresh]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      if (!wide) {
        return jsx(
          'div',
          {
            style: railStyle,
            title: snap ? `${t('balance.label')} ${fmt(snap.total, snap.currency)}` : t('unavailable'),
            children: snap ? compact(snap.total, snap.currency) : '—',
          },
        );
      }

      const stale = snap ? snap.stale === true : false;
      const source = sourceOf(snap);
      const sourceTip = source === 'official' ? t('tip.official') : t('tip.estimate');
      const tokenExpired = snap ? snap.platformTokenExpired === true : false;

      return jsxs('div', {
        style: cardStyle,
        title: snap ? sourceTip : undefined,
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', { style: labelStyle, children: t('balance.label') }),
              jsx('strong', {
                style: valueStyle(stale),
                children: snap ? fmt(snap.total, snap.currency) : '—',
              }),
            ],
          }),
          jsxs('div', {
            style: periodRowStyle,
            children: [
              jsx(PeriodCell, {
                label: t('period.today'),
                value: snap ? snap.spent : null,
                currency: snap ? snap.currency : 'CNY',
                stale,
                title: sourceTip,
              }),
              jsx(PeriodCell, {
                label: t('period.7d'),
                value: snap ? snap.spent7d : null,
                currency: snap ? snap.currency : 'CNY',
                stale,
                title: sourceTip,
              }),
              jsx(PeriodCell, {
                label: t('period.30d'),
                value: snap ? snap.spent30d : null,
                currency: snap ? snap.currency : 'CNY',
                stale,
                title: sourceTip,
              }),
            ],
          }),
          tokenExpired ? jsx('div', {
            style: {
              fontSize: 10.5,
              lineHeight: '13px',
              color: 'var(--dsw-alias-state-error-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            },
            title: t('tip.tokenExpired'),
            children: t('tip.tokenExpired'),
          }) : null,
        ],
      });
    }

    /**
     * Unsupported-channel placeholder: same footprint as the balance card so
     * the footer stays stable, but shows the channel name and a notice.
     */
    function UnsupportedCard({ wide, t, name }) {
      if (!wide) {
        return jsx(
          'div',
          {
            style: railStyle,
            title: `${name} · ${t('channel.unsupported')}`,
            children: '—',
          },
        );
      }
      return jsxs('div', {
        style: cardStyle,
        title: `${name} · ${t('channel.unsupported')}`,
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', {
                style: { ...labelStyle, overflow: 'hidden', textOverflow: 'ellipsis' },
                children: name,
              }),
              jsx('strong', { style: valueStyle(false), children: '—' }),
            ],
          }),
          jsx('div', {
            style: {
              fontSize: 11,
              lineHeight: '14px',
              color: 'var(--dsw-alias-label-tertiary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            },
            children: t('channel.unsupported'),
          }),
        ],
      });
    }

    // ---- Volcano Ark Agent Plan card --------------------------------------

    const ARK_LEVEL_ORDER = ['5h', 'weekly', 'monthly'];

    const arkColorOf = (percentUsed, warn, danger) => {
      if (percentUsed >= danger) return '#e5484d';
      if (percentUsed >= warn) return '#f5a524';
      return '#46a758';
    };

    /** Reset countdown: epoch-ms → `04h 52m` / `00h 05m` / `2d 09h 50m`.
     *  Hours and minutes are always zero-padded to 2 digits so the digits
     *  line up when right-aligned; the day prefix appears only when > 0. */
    const fmtReset = (ts) => {
      if (!ts) return '—';
      const diff = ts - Date.now();
      if (diff <= 0) return '已重置';
      const totalMin = Math.floor(diff / 60000);
      const d = Math.floor(totalMin / 1440);
      const h = Math.floor((totalMin % 1440) / 60);
      const m = totalMin % 60;
      const pad = (n) => String(n).padStart(2, '0');
      const parts = [];
      if (d > 0) parts.push(`${d}d`);
      parts.push(`${pad(h)}h`);
      parts.push(`${pad(m)}m`);
      return parts.join(' ');
    };

    /** Used percent label: one decimal under 1% so light usage isn't shown as 0%. */
    const fmtPct = (p) => (p > 0 && p < 1 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`);

    function ArkPlanCard({ wide, t, refreshArk, pollMs, warn, danger }) {
      const [state, setState] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refreshArk();
          if (result && result.ok && result.value) setState(result.value);
        } catch {
          // keep the last known numbers
        }
      }, [refreshArk]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      const quota = state ? state.quota : [];
      const rows = ARK_LEVEL_ORDER
        .map((level) => quota.find((q) => q.level === level))
        .filter(Boolean);
      const stale = state ? state.stale === true : false;
      // Collapsed rail shows the 5h window (the near-term quota the user
      // cares about most); fall back to the most-used window if 5h is absent.
      const railRow = (quota.find((q) => q.level === '5h') ?? (rows.length > 0
        ? rows.reduce((a, b) => (a.percentUsed > b.percentUsed ? a : b))
        : null)) || null;

      if (!wide) {
        return jsx(
          'div',
          {
            style: railStyle,
            title: railRow
              ? `${t('ark.label')} · ${t(`ark.period.${railRow.level}`) || railRow.level} ${Math.round(railRow.percentUsed)}%`
              : t('ark.label'),
            children: railRow ? `${Math.round(railRow.percentUsed)}%` : '—',
          },
        );
      }

      return jsxs('div', {
        style: cardStyle,
        title: t('ark.label'),
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', { style: labelStyle, children: t('ark.label') }),
            ],
          }),
          jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
            children: rows.map((item) => {
              const label = t(`ark.period.${item.level}`) || item.level;
              const p = item.percentUsed;
              return jsxs('div', {
                key: item.level,
                style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                children: [
                  jsx('span', {
                    style: { flex: 'none', width: 22, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
                    children: label,
                  }),
                  jsxs('div', {
                    style: { flex: 'none', width: 84, height: 4, borderRadius: 2, background: 'var(--dsw-alias-track-bg, rgba(128,128,128,0.25))', overflow: 'hidden' },
                    children: [
                      jsx('div', {
                        style: { height: '100%', width: p + '%', borderRadius: 2, background: arkColorOf(p, warn, danger), transition: 'width .3s', opacity: stale ? 0.55 : 1 },
                      }),
                    ],
                  }),
                  jsx('span', {
                    style: { flex: 'none', minWidth: 34, textAlign: 'right', fontSize: 11, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)', opacity: stale ? 0.55 : 1 },
                    children: Math.round(item.percentUsed) + '%',
                  }),
                  jsx('span', {
                    style: { flex: 'none', marginLeft: 'auto', fontSize: 10, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
                    children: fmtReset(item.resetAt),
                  }),
                ],
              });
            }),
          }),
        ],
      });
    }

    // ---- Google AI Pro card (cliproxy → CPA) -------------------------------

    /**
     * Quota for the reversed Google AI Pro (Antigravity) channel. The host RPC
     * returns one entry per model group (`gemini` / `claude_gpt`), each with a
     * 5h and a weekly window carrying the *remaining* share; the card renders
     * consumption (used %) so it reads like the Ark / Command Code cards.
     */
    function CpaPlanCard({ wide, t, refreshCpa, pollMs, warn, danger }) {
      const [state, setState] = useState(null);
      const [errorCode, setErrorCode] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refreshCpa();
          if (result && result.ok && result.value) {
            setState(result.value);
            setErrorCode(null);
          } else if (result && result.ok === false && result.error) {
            setErrorCode(result.error.code || 'other');
          }
        } catch {
          // keep the last known numbers
        }
      }, [refreshCpa]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      const groups = state && Array.isArray(state.groups) ? state.groups : [];
      const stale = state ? state.stale === true : false;
      const plan = groups.find((g) => g.plan)?.plan ?? null;

      // One row per group × window, rendered with the same "used %" semantics
      // as the Ark / Command Code cards. CPA reports what is *left*, so the
      // bar value is `100 - remaining` — the number, the fill and the colour
      // then read exactly like the sibling cards.
      const rows = [];
      for (const g of groups) {
        for (const w of Array.isArray(g.windows) ? g.windows : []) {
          const remaining = Math.max(0, Math.min(100, w.remaining));
          rows.push({
            key: `${g.id}:${w.level}`,
            group: g.id,
            level: w.level,
            percentUsed: 100 - remaining,
            resetAt: w.resetAt,
          });
        }
      }
      // Collapsed rail mirrors the Ark card: the 5h window of the active model
      // group, else any 5h window, else the most-used one.
      const activeGroup = state && typeof state.activeModelGroup === 'string' ? state.activeModelGroup : null;
      const railRow = rows.find((r) => r.level === '5h' && r.group === activeGroup)
        ?? rows.find((r) => r.level === '5h')
        ?? (rows.length > 0 ? rows.reduce((a, b) => (a.percentUsed > b.percentUsed ? a : b)) : null);

      if (!wide) {
        return jsx('div', {
          style: railStyle,
          title: railRow
            ? `${t('cpa.label')} · ${t(`ark.period.${railRow.level}`) || railRow.level} ${Math.round(railRow.percentUsed)}%`
            : (errorCode ? `${t('cpa.label')} · ${t(`cpa.error.${errorCode}`) || t('cpa.error.other')}` : t('cpa.label')),
          children: railRow ? `${Math.round(railRow.percentUsed)}%` : '—',
        });
      }

      // No rows yet: if the host reported why (today: an unconfigured base URL
      // or rejected credentials) say so instead of leaving an empty card, so a
      // missing `network.cpaBaseUrl` is self-explanatory in the sidebar.
      if (rows.length === 0 && errorCode) {
        return jsxs('div', {
          style: cardStyle,
          title: `${t('cpa.label')} · ${t(`cpa.error.${errorCode}`) || t('cpa.error.other')}`,
          children: [
            jsxs('div', {
              style: rowStyle,
              children: [
                jsx('span', { style: { ...labelStyle, overflow: 'hidden', textOverflow: 'ellipsis' }, children: t('cpa.label') }),
                jsx('strong', { style: valueStyle(false), children: '—' }),
              ],
            }),
            jsx('div', {
              style: {
                fontSize: 11,
                lineHeight: '14px',
                color: 'var(--dsw-alias-label-tertiary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
              children: t(`cpa.error.${errorCode}`) || t('cpa.error.other'),
            }),
          ],
        });
      }

      return jsxs('div', {
        style: cardStyle,
        title: plan ? `${t('cpa.label')} · ${plan.toUpperCase()}` : t('cpa.label'),
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', {
                style: labelStyle,
                children: plan ? `${t('cpa.label')} · ${plan.toUpperCase()}` : t('cpa.label'),
              }),
            ],
          }),
          jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
            children: rows.map((item) => {
              const groupShort = t(`cpa.short.${item.group}`) || item.group;
              const period = t(`ark.period.${item.level}`) || item.level;
              return jsxs('div', {
                key: item.key,
                style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                children: [
                  jsx('span', {
                    style: { flex: 'none', width: 64, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                    title: t(`cpa.group.${item.group}`) || item.group,
                    children: `${groupShort} ${period}`,
                  }),
                  jsxs('div', {
                    style: { flex: 'none', width: 62, height: 4, borderRadius: 2, background: 'var(--dsw-alias-track-bg, rgba(128,128,128,0.25))', overflow: 'hidden' },
                    children: [
                      jsx('div', {
                        style: { height: '100%', width: item.percentUsed + '%', borderRadius: 2, background: arkColorOf(item.percentUsed, warn, danger), transition: 'width .3s', opacity: stale ? 0.55 : 1 },
                      }),
                    ],
                  }),
                  jsx('span', {
                    style: { flex: 'none', minWidth: 34, textAlign: 'right', fontSize: 11, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)', opacity: stale ? 0.55 : 1 },
                    children: `${Math.round(item.percentUsed)}%`,
                  }),
                  jsx('span', {
                    style: { flex: 'none', marginLeft: 'auto', fontSize: 10, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
                    children: fmtReset(item.resetAt),
                  }),
                ],
              });
            }),
          }),
        ],
      });
    }

    // ---- Claude Pro official card (claude-official → CPA /v0/claude/quota) ---
    function ClaudePlanCard({ wide, t, refreshClaude, pollMs, warn, danger }) {
      const [state, setState] = useState(null);
      const [errorCode, setErrorCode] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refreshClaude();
          if (result && result.ok && result.value) {
            setState(result.value);
            setErrorCode(null);
          } else if (result && result.ok === false && result.error) {
            setErrorCode(result.error.code || 'other');
          }
        } catch {
          // keep the last known numbers
        }
      }, [refreshClaude]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      const groups = state && Array.isArray(state.groups) ? state.groups : [];
      const stale = state ? state.stale === true : false;
      const plan = state && state.plan ? state.plan : 'pro';

      const rows = [];
      for (const g of groups) {
        for (const w of Array.isArray(g.windows) ? g.windows : []) {
          const remaining = Math.max(0, Math.min(100, w.remaining));
          const percentUsed = typeof w.utilization === 'number' ? w.utilization : (100 - remaining);
          const resetAt = typeof w.resetAt === 'string' ? (Date.parse(w.resetAt) || null) : (w.resetAt || null);
          rows.push({
            key: `${g.id}:${w.level}`,
            group: g.id,
            level: w.level,
            percentUsed,
            resetAt,
          });
        }
      }

      const railRow = rows.find((r) => r.level === '5h')
        ?? (rows.length > 0 ? rows.reduce((a, b) => (a.percentUsed > b.percentUsed ? a : b)) : null);

      if (!wide) {
        return jsx('div', {
          style: railStyle,
          title: railRow
            ? `${t('claude.label')} · ${t(`claude.period.${railRow.level}`) || railRow.level} ${Math.round(railRow.percentUsed)}%`
            : (errorCode ? `${t('claude.label')} · ${t(`claude.error.${errorCode}`) || t('claude.error.other')}` : t('claude.label')),
          children: railRow ? `${Math.round(railRow.percentUsed)}%` : '—',
        });
      }

      if (rows.length === 0 && errorCode) {
        return jsxs('div', {
          style: cardStyle,
          title: `${t('claude.label')} · ${t(`claude.error.${errorCode}`) || t('claude.error.other')}`,
          children: [
            jsxs('div', {
              style: rowStyle,
              children: [
                jsx('span', { style: { ...labelStyle, overflow: 'hidden', textOverflow: 'ellipsis' }, children: t('claude.label') }),
                jsx('strong', { style: valueStyle(false), children: '—' }),
              ],
            }),
            jsx('div', {
              style: {
                fontSize: 11,
                lineHeight: '14px',
                color: 'var(--dsw-alias-label-tertiary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
              children: t(`claude.error.${errorCode}`) || t('claude.error.other'),
            }),
          ],
        });
      }

      return jsxs('div', {
        style: cardStyle,
        title: plan ? `${t('claude.label')} · ${plan.toUpperCase()}` : t('claude.label'),
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', {
                style: labelStyle,
                children: plan ? `${t('claude.label')} · ${plan.toUpperCase()}` : t('claude.label'),
              }),
            ],
          }),
          jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
            children: rows.map((item) => {
              const period = t(`claude.period.${item.level}`) || item.level;
              return jsxs('div', {
                key: item.key,
                style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                children: [
                  jsx('span', {
                    style: { flex: 'none', width: 64, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                    title: period,
                    children: period,
                  }),
                  jsxs('div', {
                    style: { flex: 'none', width: 62, height: 4, borderRadius: 2, background: 'var(--dsw-alias-track-bg, rgba(128,128,128,0.25))', overflow: 'hidden' },
                    children: [
                      jsx('div', {
                        style: { height: '100%', width: item.percentUsed + '%', borderRadius: 2, background: arkColorOf(item.percentUsed, warn, danger), transition: 'width .3s', opacity: stale ? 0.55 : 1 },
                      }),
                    ],
                  }),
                  jsx('span', {
                    style: { flex: 'none', minWidth: 34, textAlign: 'right', fontSize: 11, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)', opacity: stale ? 0.55 : 1 },
                    children: `${Math.round(item.percentUsed)}%`,
                  }),
                  jsx('span', {
                    style: { flex: 'none', marginLeft: 'auto', fontSize: 10, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
                    children: fmtReset(item.resetAt),
                  }),
                ],
              });
            }),
          }),
        ],
      });
    }

    // ---- Vercel AI Gateway Token Pass card ---------------------------------
    //
    // Monthly and 5-hour allowances are shown as used percentages (the same
    // language as Vercel's dashboard). granted/remaining are internal
    // allowance units, not list-price dollars — only fall back to the amount
    // when granted is absent and no percentage can be computed.

    function VercelPlanCard({ wide, t, refreshVercel, pollMs, warn, danger }) {
      const [state, setState] = useState(null);
      const [errorCode, setErrorCode] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refreshVercel();
          if (result && result.ok && result.value) {
            setState(result.value);
            setErrorCode(null);
          } else if (result && result.ok === false && result.error) {
            setErrorCode(result.error.code || 'other');
          }
        } catch {
          // keep the last known numbers
        }
      }, [refreshVercel]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      const stale = state ? state.stale === true : false;
      const tp = state && state.tokenPass ? state.tokenPass : null;
      const win = tp && tp.window ? tp.window : null;
      const monthlyPct = tp && typeof tp.usedPercent === 'number' ? tp.usedPercent : null;
      const winPct = win && typeof win.usedPercent === 'number' ? win.usedPercent : null;
      const errText = (code) => {
        if (code === 'unconfigured') return t('vercel.error.unconfigured');
        if (code === 'unauthorized') return t('vercel.error.unauthorized');
        return t('vercel.error.other');
      };
      const railPct = winPct !== null ? winPct : monthlyPct;

      if (!wide) {
        let railTitle = t('vercel.label');
        if (railPct !== null) {
          const period = winPct !== null ? t('vercel.period.5h') : t('vercel.period.monthly');
          railTitle += ` · ${period} ${fmtPct(railPct)}`;
        } else if (state && !tp) {
          railTitle += ` · ${t('vercel.noPass')}`;
        } else if (!state && errorCode) {
          railTitle += ` · ${errText(errorCode)}`;
        }
        return jsx('div', {
          style: railStyle,
          title: railTitle,
          children: railPct !== null ? fmtPct(railPct) : '—',
        });
      }

      if (!state && errorCode) {
        const message = errText(errorCode);
        return jsxs('div', {
          style: cardStyle,
          title: `${t('vercel.label')} · ${message}`,
          children: [
            jsxs('div', {
              style: rowStyle,
              children: [
                jsx('span', { style: { ...labelStyle, overflow: 'hidden', textOverflow: 'ellipsis' }, children: t('vercel.label') }),
                jsx('strong', { style: valueStyle(false), children: '—' }),
              ],
            }),
            jsx('div', {
              style: { fontSize: 11, lineHeight: '14px', color: 'var(--dsw-alias-label-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
              children: message,
            }),
          ],
        });
      }

      // No active subscription: show the ordinary AI Gateway credit balance.
      if (state && !tp) {
        const credits = typeof state.balance === 'number' ? fmt(state.balance, 'USD') : '—';
        return jsxs('div', {
          style: cardStyle,
          title: `${t('vercel.gatewayLabel')} · ${t('vercel.noPass')}`,
          children: [
            jsxs('div', {
              style: rowStyle,
              children: [
                jsx('span', { style: labelStyle, children: t('vercel.gatewayLabel') }),
                jsx('strong', { style: valueStyle(stale), children: credits }),
              ],
            }),
            jsx('div', {
              style: { fontSize: 10, lineHeight: '14px', color: 'var(--dsw-alias-label-tertiary)' },
              children: `${t('vercel.noPass')} · ${t('vercel.credits')}`,
            }),
          ],
        });
      }

      const rows = [];
      if (tp) {
        if (win) {
          rows.push({
            key: '5h',
            label: t('vercel.period.5h'),
            pct: winPct,
            valueText: null,
            resetAt: win.resetAt,
          });
        }
        rows.push({
          key: 'monthly',
          label: t('vercel.period.monthly'),
          pct: monthlyPct,
          valueText: monthlyPct === null && typeof tp.remaining === 'number' ? fmt(tp.remaining, 'USD') : null,
          resetAt: tp.resetAt,
        });
      }

      return jsxs('div', {
        style: cardStyle,
        title: t('vercel.label'),
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', { style: labelStyle, children: t('vercel.label') }),
            ],
          }),
          jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
            children: rows.map((item) => {
              const hasPct = typeof item.pct === 'number';
              const p = hasPct ? item.pct : 0;
              return jsxs('div', {
                key: item.key,
                style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                children: [
                  jsx('span', {
                    style: { flex: 'none', width: 42, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
                    children: item.label,
                  }),
                  hasPct ? jsxs('div', {
                    style: { flex: 'none', width: 66, height: 4, borderRadius: 2, background: 'var(--dsw-alias-track-bg, rgba(128,128,128,0.25))', overflow: 'hidden' },
                    children: [
                      jsx('div', {
                        style: { height: '100%', width: p + '%', borderRadius: 2, background: arkColorOf(p, warn, danger), transition: 'width .3s', opacity: stale ? 0.55 : 1 },
                      }),
                    ],
                  }) : null,
                  jsx('span', {
                    style: { flex: 'none', minWidth: 38, textAlign: 'right', fontSize: 11, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)', opacity: stale ? 0.55 : 1 },
                    children: hasPct ? fmtPct(p) : (item.valueText || '—'),
                  }),
                  jsx('span', {
                    style: { flex: 'none', marginLeft: 'auto', fontSize: 10, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
                    children: fmtReset(item.resetAt),
                  }),
                ],
              });
            }),
          }),
          state && typeof state.balance === 'number' ? jsx('div', {
            style: { fontSize: 10, lineHeight: '14px', color: 'var(--dsw-alias-label-tertiary)', textAlign: 'right' },
            children: `${t('vercel.credits')} ${fmt(state.balance, 'USD')}`,
          }) : null,
        ],
      });
    }

    // ---- Command Code card -------------------------------------------------

    const CMD_LEVEL_ORDER = ['5h', 'weekly', 'monthly'];
    /** planId → short display name; unknown ids fall back to the raw id. */
    const CMD_PLAN_NAMES = {
      'individual-goat': 'GOAT',
      'individual-pro': 'Pro',
      'individual-max': 'Max',
      'individual-go': 'Go',
      'team-goat': 'GOAT Team',
      'team-pro': 'Pro Team',
      'team-max': 'Max Team',
      'team-go': 'Go Team',
      'provider': 'Provider',
    };

    function CmdCodeCard({ wide, t, refreshCmdCode, pollMs, warn, danger }) {
      const [state, setState] = useState(null);

      const tick = useCallback(async () => {
        try {
          const result = await refreshCmdCode();
          if (result && result.ok && result.value) setState(result.value);
        } catch {
          // keep the last known numbers
        }
      }, [refreshCmdCode]);

      useEffect(() => {
        tick();
        const timer = window.setInterval(tick, pollMs);
        const onVisible = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          window.clearInterval(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, [tick, pollMs]);

      const quota = state ? state.quota : [];
      const rows = CMD_LEVEL_ORDER
        .map((level) => quota.find((q) => q.level === level))
        .filter(Boolean);
      const stale = state ? state.stale === true : false;
      const planName = state && state.plan
        ? (CMD_PLAN_NAMES[state.plan] || state.plan)
        : null;
      // Collapsed rail shows the 5h window; fall back to the most-used window.
      const railRow = (quota.find((q) => q.level === '5h') ?? (rows.length > 0
        ? rows.reduce((a, b) => (a.percentUsed > b.percentUsed ? a : b))
        : null)) || null;

      if (!wide) {
        return jsx(
          'div',
          {
            style: railStyle,
            title: railRow
              ? `${t('cmd.label')} · ${t(`ark.period.${railRow.level}`) || railRow.level} ${Math.round(railRow.percentUsed)}%`
              : t('cmd.label'),
            children: railRow ? `${Math.round(railRow.percentUsed)}%` : '—',
          },
        );
      }

      return jsxs('div', {
        style: cardStyle,
        title: t('cmd.label'),
        children: [
          jsxs('div', {
            style: rowStyle,
            children: [
              jsx('span', { style: labelStyle, children: planName ? `${t('cmd.label')} · ${planName}` : t('cmd.label') }),
            ],
          }),
          jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
            children: rows.map((item) => {
              const label = t(`ark.period.${item.level}`) || item.level;
              const p = item.percentUsed;
              return jsxs('div', {
                key: item.level,
                style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 },
                children: [
                  jsx('span', {
                    style: { flex: 'none', width: 22, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
                    children: label,
                  }),
                  jsxs('div', {
                    style: { flex: 'none', width: 84, height: 4, borderRadius: 2, background: 'var(--dsw-alias-track-bg, rgba(128,128,128,0.25))', overflow: 'hidden' },
                    children: [
                      jsx('div', {
                        style: { height: '100%', width: p + '%', borderRadius: 2, background: arkColorOf(p, warn, danger), transition: 'width .3s', opacity: stale ? 0.55 : 1 },
                      }),
                    ],
                  }),
                  jsx('span', {
                    style: { flex: 'none', minWidth: 34, textAlign: 'right', fontSize: 11, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)', opacity: stale ? 0.55 : 1 },
                    children: Math.round(item.percentUsed) + '%',
                  }),
                  jsx('span', {
                    style: { flex: 'none', marginLeft: 'auto', fontSize: 10, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
                    children: fmtReset(item.resetAt),
                  }),
                ],
              });
            }),
          }),
        ],
      });
    }

    /** Re-render whenever the settings scope value changes (live config). */
    function useScopeVersion(scope) {
      const [, force] = useState(0);
      useEffect(() => {
        if (!scope) return undefined;
        return scope.subscribe(() => force((n) => n + 1));
      }, [scope]);
    }

    /** One field spec of the settings form. */
    const FIELDS = [
      // ---- 显示 ----
      { path: ['ui', 'showCard'], type: 'toggle', group: 'display', labelKey: 'settings.showCard', hintKey: 'settings.showCardHint' },
      { path: ['ui', 'warnThreshold'], type: 'number', group: 'display', labelKey: 'settings.warnThreshold', hintKey: 'settings.warnThresholdHint' },
      { path: ['ui', 'dangerThreshold'], type: 'number', group: 'display', labelKey: 'settings.dangerThreshold', hintKey: 'settings.dangerThresholdHint' },
      // ---- 刷新 ----
      { path: ['ui', 'pollMs'], type: 'secMs', group: 'refresh', labelKey: 'settings.pollSec', hintKey: 'settings.pollSecHint' },
      // ---- 网络 ----
      { path: ['network', 'cacheMs'], type: 'secMs', group: 'network', labelKey: 'settings.cacheSec', hintKey: 'settings.cacheSecHint' },
      { path: ['network', 'timeoutMs'], type: 'secMs', group: 'network', labelKey: 'settings.timeoutSec', hintKey: 'settings.timeoutSecHint' },
      { path: ['network', 'cpaBaseUrl'], type: 'text', group: 'network', labelKey: 'settings.cpaBaseUrl', hintKey: 'settings.cpaBaseUrlHint' },
      { path: ['network', 'cpaStaleMs'], type: 'secMs', group: 'network', labelKey: 'settings.cpaStaleSec', hintKey: 'settings.cpaStaleSecHint' },
      // ---- 凭证 ----
      { path: ['credentials', 'file'], type: 'text', group: 'credentials', labelKey: 'settings.credentialFile', hintKey: 'settings.credentialFileHint' },
    ];

    const GROUPS = [
      { id: 'display', labelKey: 'settings.group.display' },
      { id: 'refresh', labelKey: 'settings.group.refresh' },
      { id: 'network', labelKey: 'settings.group.network' },
      { id: 'credentials', labelKey: 'settings.group.credentials' },
    ];

    const pathKey = (path) => path.join('.');

    /**
     * Settings page (settings.section slot): edits the dsh-balance-monitor
     * namespace through ctx.settingsScope — staged drafts + Save/Discard,
     * exactly like the official plugin cards and memory-lite.
     */
    function SettingsPage({ t, connection, scope, remote }) {
      // `t` is injected by the slot's locale mechanism (locale: NS), same as
      // the sidebar cards; the dictionary fallback keeps rendering sane if a
      // host ever mounts the slot without locale wiring.
      const dict = zh;
      const tr = (key) => (t ? t(key) : dict[key]);
      const [draft, setDraft] = useState({});
      const [saving, setSaving] = useState(false);
      const [saved, setSaved] = useState(false);
      const [failed, setFailed] = useState(false);
      // Channel-credential state: status map from /credential-status +
      // per-ref password drafts and save feedback.
      const [credStatus, setCredStatus] = useState(null); // { credentials: {...}, arkRegion }
      const [credDrafts, setCredDrafts] = useState({}); // ref -> typed value
      const [credSaving, setCredSaving] = useState(null); // ref currently saving
      const [credSaved, setCredSaved] = useState({}); // ref -> true after save
      const [credFailed, setCredFailed] = useState({}); // ref -> error message
      const [, force] = useState(0);

      useEffect(() => {
        if (!scope) return undefined;
        return scope.subscribe(() => force((n) => n + 1));
      }, [scope]);

      // Fetch credential status (configured/writable/managedByDsh + arkRegion).
      useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const result = await connection.rpc.call('/api', 'credential-status/snapshot', {});
            if (alive && result && result.ok && result.value) setCredStatus(result.value);
          } catch {
            if (alive) setCredStatus(null);
          }
        })();
        return () => { alive = false; };
      }, [connection]);

      const snapshot = scope ? scope.getSnapshot() : null;
      const value = snapshot && snapshot.status === 'ready' ? snapshot.value : undefined;
      const writable = snapshot ? snapshot.writable : false;

      const setField = (key, val) => {
        setDraft((d) => ({ ...d, [key]: val }));
        setSaved(false);
        setFailed(false);
      };

      const fieldValue = (spec) => {
        const key = pathKey(spec.path);
        if (draft[key] !== undefined) return draft[key];
        let stored = readPath(value, spec.path);
        if (stored === undefined) stored = DEFAULTS[key];
        // Seconds-unit fields display in seconds (the document stores ms).
        if (spec.type === 'secMs' && typeof stored === 'number') return stored / 1000;
        return stored;
      };

      const save = async () => {
        if (!scope || Object.keys(draft).length === 0) return;
        setSaving(true);
        setFailed(false);
        try {
          const ops = Object.entries(draft).map(([key, val]) => {
            const path = key.split('.');
            const spec = FIELDS.find((f) => pathKey(f.path) === key);
            if (spec && (spec.type === 'number' || spec.type === 'secMs')) {
              if (val === '' || val === null || val === undefined) {
                return { op: 'unset', path };
              }
              const n = Number(val);
              if (!Number.isFinite(n)) return null;
              // Seconds-unit fields store milliseconds in the document.
              return { op: 'set', path, value: spec.type === 'secMs' ? Math.round(n * 1000) : n };
            }
            if (spec && spec.type === 'text' && (val === '' || val === null || val === undefined)) {
              return { op: 'unset', path };
            }
            return { op: 'set', path, value: val };
          }).filter(Boolean);
          if (ops.length === 0) { setSaving(false); return; }
          // dsh-settings >= 0.1.2: the bound scope owns namespace writes
          // (scope.mutate); connection.api.settings.mutate was removed.
          const revision = scope.getSnapshot().revision;
          if (typeof scope.mutate === 'function') {
            await scope.mutate(ops, revision === undefined ? undefined : revision);
          } else {
            throw new Error('no settings write channel available');
          }
          setDraft({}); setSaved(true);
        } catch {
          setFailed(true);
        } finally {
          setSaving(false);
        }
      };

      /** Save one credential ref through the official credentials seam. */
      const saveCredential = async (ref) => {
        const val = credDrafts[ref];
        if (!val) return;
        setCredSaving(ref);
        setCredFailed((f) => ({ ...f, [ref]: false }));
        setCredSaved((s) => ({ ...s, [ref]: false }));
        try {
          // dsh 0.1.2 removed connection.api.credentials.set; credential
          // writes go through ctx.remote.credentials.set(ref, value).
          if (!remote || typeof remote.credentials?.set !== 'function') {
            throw new Error('credentials remote unavailable');
          }
          const response = await remote.credentials.set(ref, val);
          if (!response.ok) {
            setCredFailed((f) => ({ ...f, [ref]: true }));
          } else {
            setCredDrafts((d) => ({ ...d, [ref]: '' }));
            setCredSaved((s) => ({ ...s, [ref]: true }));
            setCredStatus((st) => {
              if (!st) return st;
              const credentials = { ...st.credentials, [ref]: { ...(st.credentials[ref] || {}), configured: true } };
              return { ...st, credentials };
            });
          }
        } catch {
          setCredFailed((f) => ({ ...f, [ref]: true }));
        } finally {
          setCredSaving(null);
        }
      };

      const discard = () => {
        setDraft({});
        setSaved(false);
        setFailed(false);
      };

      // ---- render ----
      const renderGroup = (group) => {
        const fields = FIELDS.filter((f) => f.group === group.id);
        if (fields.length === 0) return null;
        const children = fields.map((spec) => jsx(FieldRow, {
          key: pathKey(spec.path),
          spec,
          t: tr,
          value: fieldValue(spec),
          onChange: setField,
        }));
        return jsx('div', { key: group.id, style: { marginBottom: 20 }, children: [
          jsx('div', { style: { fontSize: 13, fontWeight: 600, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)', margin: '0 0 10px' }, children: tr(group.labelKey) }),
          ...children,
        ]});
      };

      // ---- Channel credentials section ----
      // One status badge row + optional writable password box per credential.
      const credView = (ref) => (credStatus && credStatus.credentials ? credStatus.credentials[ref] : null);
      const statusText = (ref) => {
        const view = credView(ref);
        if (!view) return tr('settings.cc.missing');
        return view.configured ? tr('settings.cc.configured') : tr('settings.cc.missing');
      };
      const statusColor = (ref) => {
        const view = credView(ref);
        return view && view.configured
          ? 'var(--dsw-alias-state-success-primary)'
          : 'var(--dsw-alias-state-warning-primary, #d29922)';
      };
      const isManaged = (ref) => {
        const view = credView(ref);
        return view ? view.managedByDsh === true : false;
      };
      // One read-only row: label + status badge (+ "DSH model config" tag).
      const statusRow = (labelKey, ref, noteKey) => jsxs('div', {
        key: ref,
        style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' },
        children: [
          jsx('span', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-primary)', minWidth: 130 }, children: tr(labelKey) }),
          jsx('span', { style: { fontSize: 11.5, color: statusColor(ref), fontWeight: 500 }, children: statusText(ref) }),
          noteKey ? jsx('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }, children: tr(noteKey) }) : null,
        ],
      });
      // One writable password row: label + input + save button + feedback.
      const credInputRow = (labelKey, ref, hintKey) => {
        const draftVal = credDrafts[ref] || '';
        const busy = credSaving === ref;
        const done = credSaved[ref] === true;
        const err = credFailed[ref] === true;
        return jsxs('div', {
          key: ref,
          style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' },
          children: [
            jsx('span', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-primary)', minWidth: 130 }, children: tr(labelKey) }),
            jsx('input', {
              type: 'password',
              value: draftVal,
              placeholder: statusText(ref),
              onChange: (e) => {
                setCredDrafts((d) => ({ ...d, [ref]: e.target.value }));
                setCredSaved((s) => ({ ...s, [ref]: false }));
                setCredFailed((f) => ({ ...f, [ref]: false }));
              },
              style: { flex: 1, minWidth: 160, maxWidth: 260, padding: '5px 10px', borderRadius: 6, border: '1px solid rgba(128,128,128,0.35)', background: 'transparent', color: 'inherit', fontSize: 12.5, fontFamily: 'ui-monospace, Menlo, monospace' },
            }),
            jsx('button', {
              type: 'button',
              onClick: () => { void saveCredential(ref); },
              disabled: !draftVal || busy,
              style: { padding: '5px 14px', borderRadius: 6, border: '1px solid rgba(128,128,128,0.35)', background: 'transparent', color: 'inherit', cursor: draftVal && !busy ? 'pointer' : 'default', fontSize: 12.5, whiteSpace: 'nowrap' },
              children: busy ? tr('settings.saving') : tr('settings.cc.save'),
            }),
            done ? jsx('span', { style: { fontSize: 11, color: 'var(--dsw-alias-state-success-primary)' }, children: tr('settings.saved') + ' ✓' }) : null,
            err ? jsx('span', { style: { fontSize: 11, color: 'var(--dsw-alias-state-error-primary)' }, children: tr('settings.failed') }) : null,
            hintKey ? jsx('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)', flexBasis: '100%' }, children: tr(hintKey) }) : null,
          ],
        });
      };
      // DeepSeek block: read-only API key + writable platform token (3-part hint).
      const dsBlock = jsxs('div', { key: 'ds', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.deepseek') }),
        statusRow('settings.cc.deepseek.apiKey', 'DEEPSEEK_API_KEY', 'settings.cc.deepseek.apiKeyNote'),
        credInputRow('settings.cc.deepseek.token', 'DEEPSEEK_PLATFORM_TOKEN', null),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.deepseek.tokenHint1') }),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.deepseek.tokenHint2') }),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.deepseek.tokenHint3') }),
      ]});
      // Ark block: writable AK/SK + read-only region.
      const arkBlock = jsxs('div', { key: 'ark', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.ark') }),
        credInputRow('settings.cc.ark.ak', 'ARK_ACCESS_KEY_ID', null),
        credInputRow('settings.cc.ark.sk', 'ARK_SECRET_ACCESS_KEY', null),
        jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }, children: [
          jsx('span', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-primary)', minWidth: 130 }, children: tr('settings.cc.ark.region') }),
          jsx('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums' }, children: credStatus ? credStatus.arkRegion : '—' }),
          jsx('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }, children: tr('settings.cc.ark.regionNote') }),
        ]}),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.ark.hint') }),
      ]});
      // Command Code block: read-only API key.
      const cmdBlock = jsxs('div', { key: 'cmd', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.cmd') }),
        statusRow('settings.cc.cmd.apiKey', 'COMMANDCODE_API_KEY', 'settings.cc.cmd.apiKeyNote'),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.cmd.hint') }),
      ]});

      // Google AI Pro block (cliproxy → CPA): two writable credentials.
      const cpaBlock = jsxs('div', { key: 'cpa', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.cpa') }),
        credInputRow('settings.cc.cpa.basic', 'CPA_BASIC_AUTH', null),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.cpa.hint') }),
      ]});

      // Claude Pro block (claude-official → CPA cache endpoint): shares cpaBaseUrl.
      const claudeBlock = jsxs('div', { key: 'claude', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.claude') }),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.claude.hint') }),
      ]});

      // Vercel AI Gateway block: read-only API key (already owned by the model config).
      const vercelBlock = jsxs('div', { key: 'vercel', style: { marginBottom: 14, borderTop: '1px solid var(--dsw-alias-border-l2)', paddingTop: 10 }, children: [
        jsx('div', { style: { fontSize: 12.5, fontWeight: 600, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, children: tr('settings.cc.vercel') }),
        statusRow('settings.cc.vercel.apiKey', 'VERCEL_AI_GATEWAY_API_KEY', 'settings.cc.vercel.apiKeyNote'),
        jsx('div', { style: { fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', margin: '2px 0 4px' }, children: tr('settings.cc.vercel.hint') }),
      ]});

      const channelCredentialsSection = jsx('div', { key: 'channelCredentials', style: { marginBottom: 20 }, children: [
        jsx('div', { style: { fontSize: 13, fontWeight: 600, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)', margin: '0 0 10px' }, children: tr('settings.group.channelCredentials') }),
        jsx('div', { style: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: '0 0 10px' }, children: tr('settings.cc.intro') }),
        dsBlock,
        arkBlock,
        cmdBlock,
        vercelBlock,
        cpaBlock,
        claudeBlock,
      ]});

      const footer = jsx('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }, children: [
        jsx('button', {
          type: 'button',
          onClick: () => { void save(); },
          disabled: Object.keys(draft).length === 0 || saving || !writable,
          style: {
            height: 30, padding: '0 16px', borderRadius: 8,
            border: '1px solid var(--dsw-alias-state-business-primary)',
            background: 'var(--dsw-alias-state-business-primary)',
            color: 'var(--dsw-alias-label-primary-inverted)',
            fontSize: 13, fontWeight: 500,
            cursor: Object.keys(draft).length > 0 && !saving && writable ? 'pointer' : 'default',
          },
          children: saving ? tr('settings.saving') : tr('settings.save'),
        }),
        jsx('button', {
          type: 'button',
          onClick: discard,
          disabled: Object.keys(draft).length === 0 || saving || !writable,
          style: {
            height: 30, padding: '0 16px', borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l2)',
            background: 'transparent',
            color: 'var(--dsw-alias-label-primary)',
            fontSize: 13,
            cursor: Object.keys(draft).length > 0 && !saving && writable ? 'pointer' : 'default',
          },
          children: tr('settings.discard'),
        }),
        saved ? jsx('span', { style: { fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' }, children: tr('settings.saved') }) : null,
        failed ? jsx('span', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' }, children: tr('settings.failed') }) : null,
      ]});

      if (!writable) {
        return jsx('div', { style: { fontSize: 13, color: 'var(--dsw-alias-label-tertiary)' }, children: tr('settings.readonly') });
      }

      return jsx('div', { children: [
        jsx('div', { style: { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-secondary)', margin: '0 0 14px' }, children: tr('settings.intro') }),
        ...GROUPS.map(renderGroup).filter(Boolean),
        channelCredentialsSection,
        footer,
      ]});
    }

    /** One labelled field row (label + control + hint). */
    function FieldRow({ spec, t, value, onChange }) {
      const label = t(spec.labelKey);
      const hint = spec.hintKey ? t(spec.hintKey) : null;
      const input = spec.type === 'toggle'
        ? jsx('input', {
            type: 'checkbox',
            checked: value === true,
            onChange: (e) => onChange(pathKey(spec.path), e.target.checked),
            style: { width: 16, height: 16, accentColor: 'var(--dsw-alias-state-business-primary)', cursor: 'pointer' },
          })
        : spec.type === 'number' || spec.type === 'secMs'
          ? jsx('input', {
              type: 'number',
              value: value === undefined || value === null ? '' : value,
              onChange: (e) => onChange(pathKey(spec.path), e.target.value),
              style: { width: 120, padding: '4px 8px', borderRadius: 6, border: '1px solid rgba(128,128,128,0.35)', background: 'transparent', color: 'inherit', fontSize: 12.5, fontVariantNumeric: 'tabular-nums' },
            })
          : jsx('input', {
              type: 'text',
              value: value === undefined || value === null ? '' : value,
              onChange: (e) => onChange(pathKey(spec.path), e.target.value),
              style: { width: 200, padding: '4px 8px', borderRadius: 6, border: '1px solid rgba(128,128,128,0.35)', background: 'transparent', color: 'inherit', fontSize: 12.5 },
            });
      return jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }, children: [
        jsx('div', { style: { flex: '1 1 220px', minWidth: 0 }, children: [
          jsx('div', { style: { fontSize: 12.5, lineHeight: '18px', color: 'var(--dsw-alias-label-primary)' }, children: label }),
          hint ? jsx('div', { style: { fontSize: 11, lineHeight: '15px', color: 'var(--dsw-alias-label-tertiary)' }, children: hint }) : null,
        ]}),
        input,
      ]});
    }

    /**
     * the balance card for registered channels, the unsupported placeholder
     * otherwise, and nothing while there is no current session (or the
     * provider is not yet known). Provider is tracked by subscribing to the
     * sessions list (session switches land instantly) plus a light poll
     * (in-session model switches) plus the adapters-updated remote event.
     * dsh 0.1.2 removed connection.api.sessions.models; the provider fact now
     * comes from the host /session-provider RPC (agentDefaultModel, which DSH
     * keeps in sync with session model switches via saveSelection).
     */
    function ChannelCard({ wide, t, refresh, refreshArk, refreshCmdCode, refreshVercel, refreshCpa, refreshClaude, sessions, connection, remote, queryProvider, scope, cfg }) {
      useScopeVersion(scope);
      const showCard = cfg(['ui', 'showCard']);
      const pollMs = cfg(['ui', 'pollMs']);
      const providerPollMs = 1000;
      const warn = cfg(['ui', 'warnThreshold']);
      const danger = cfg(['ui', 'dangerThreshold']);
      const [state, setState] = useState(null); // { sessionId, provider, name } | null

      useEffect(() => {
        let alive = true;
        let sessionId = null;

        const check = async () => {
          const next = activeSessionId(sessions, sessionId);
          if (next !== sessionId) sessionId = next;
          if (!sessionId) {
            if (alive) setState(null);
            return;
          }
          try {
            const value = await queryProvider(sessionId);
            if (!alive || !value) return;
            const provider = value.provider;
            const name = value.name || provider;
            setState({ sessionId, provider, name });
          } catch {
            // keep the last known provider; the next poll retries
          }
        };

        check();
        const stopList = sessions.list.subscribe(check);
        const timer = window.setInterval(check, providerPollMs);
        const stopRemote = remote ? remote.$on('llm/adapters-updated', check) : null;
        return () => {
          alive = false;
          stopList && stopList();
          window.clearInterval(timer);
          if (stopRemote) stopRemote();
        };
      }, []);

      if (!showCard) return null;
      if (!state || !state.provider) return null;
      if (CHANNELS[state.provider]) {
        const ch = CHANNELS[state.provider];
        if (ch.type === 'balance') return jsx(BalanceCard, { wide, t, refresh, pollMs });
        if (ch.type === 'ark-plan') return jsx(ArkPlanCard, { wide, t, refreshArk, pollMs, warn, danger });
        if (ch.type === 'cmdcode-plan') return jsx(CmdCodeCard, { wide, t, refreshCmdCode, pollMs, warn, danger });
        if (ch.type === 'vercel-plan') return jsx(VercelPlanCard, { wide, t, refreshVercel, pollMs, warn, danger });
        if (ch.type === 'cpa-plan') return jsx(CpaPlanCard, { wide, t, refreshCpa, pollMs, warn, danger });
        if (ch.type === 'claude-plan') return jsx(ClaudePlanCard, { wide, t, refreshClaude, pollMs, warn, danger });
      }
      return jsx(UnsupportedCard, { wide, t, name: state.name });
    }

    // Services required across both dsh <= 0.1.5 and dsh >= 0.1.7. Settings
    // services (configForms in 0.1.7, settingsScope in 0.1.5) are resolved
    // dynamically inside resolveScope to preserve dual-engine compatibility.
    const inject = ['connection', 'slots', 'locale', 'sessions', 'remote', 'remote.credentials'];

    function createFallbackScope() {
      return {
        getSnapshot: () => ({ status: 'unavailable', value: {}, revision: 0, writable: false }),
        subscribe: () => () => {},
        mutate: async () => false,
      };
    }

    function resolveScope(ctx, defaultId, fallbackId) {
      if (!ctx || typeof ctx.get !== 'function') return createFallbackScope();

      // Branch 1: dsh >= 0.1.7 (configForms)
      const configForms = ctx.get('configForms');
      if (configForms && typeof configForms.get === 'function') {
        try {
          const desc = typeof configForms.describe === 'function' ? configForms.describe() : null;
          const snap = desc && typeof desc.getSnapshot === 'function' ? desc.getSnapshot() : null;
          const served = (snap && snap.view && Array.isArray(snap.view.namespaces))
            ? snap.view.namespaces.map((n) => n.ns)
            : [];
          if (fallbackId && served.includes(fallbackId) && !served.includes(defaultId)) {
            return configForms.get(fallbackId);
          }
        } catch (_) {}
        return configForms.get(defaultId);
      }

      // Branch 2: dsh <= 0.1.5 (settingsScope)
      const settingsScope = ctx.get('settingsScope');
      if (settingsScope && typeof settingsScope.bind === 'function') {
        return settingsScope.bind({ namespace: fallbackId || defaultId });
      }

      return createFallbackScope();
    }

    /**
     * Resolve the session the main view currently shows, across dsh versions.
     *
     * dsh <= 0.1.5 kept the active id directly on the list snapshot (`current`).
     * dsh >= 0.1.7 removed that field — retention is per row instead, and the
     * session on screen is the row whose `retainedBy.mainView` count is
     * positive. Without the fallback the card finds no session at all and
     * silently renders nothing.
     * @param sessions - the `sessions` client service.
     * @param previous - id the caller already follows, kept while still held.
     * @returns the active session id, or null when none is addressable.
     */
    function activeSessionId(sessions, previous) {
      let snap = null;
      try { snap = sessions.list.getSnapshot(); } catch { return null; }
      if (!snap) return null;
      // dsh <= 0.1.5 shape.
      if (typeof snap.current === 'string') return snap.current.length > 0 ? snap.current : null;
      // dsh >= 0.1.7 shape.
      const byId = snap.byId && typeof snap.byId === 'object' ? snap.byId : null;
      if (!byId) return null;
      const isMainView = (row) => !!row && (row.retainedBy?.mainView ?? 0) > 0;
      if (previous && isMainView(byId[previous])) return previous;
      for (const row of Object.values(byId)) {
        if (isMainView(row) && typeof row.id === 'string') return row.id;
      }
      return null;
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'balance-monitor: dictionaries',
      );

      const connection = ctx.get('connection');
      const sessions = ctx.get('sessions');
      const remote = ctx.get('remote');
      const scope = resolveScope(ctx, 'balance-monitor', SETTINGS_NS);
      const cfg = makeScopeReader(scope, DEFAULTS);
      const refresh = () => connection.rpc.call('/api', 'balance/snapshot', {});
      const refreshArk = () => connection.rpc.call('/api', 'ark-quota/snapshot', {});
      const refreshCmdCode = () => connection.rpc.call('/api', 'cmdcode-quota/snapshot', {});
      const refreshVercel = () => connection.rpc.call('/api', 'vercel-quota/snapshot', {});
      const refreshCpa = () => connection.rpc.call('/api', 'cpa-quota/snapshot', {});
      const refreshClaude = () => connection.rpc.call('/api', 'claude-quota/snapshot', {});
      // dsh 0.1.2 removed connection.api.sessions.models; the current model
      // channel is resolved host-side per session via our own RPC (pass the
      // active session id so the card follows whichever session is selected).
      const queryProvider = async (sessionId) => {
        const result = await connection.rpc.call('/api', 'session-provider/snapshot', { sessionId });
        return result && result.ok && result.value ? result.value : null;
      };

      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
        {
          name: 'sidebar.footer.action',
          id: 'balance-monitor',
          locale: NS,
          inject: () => ({ refresh, refreshArk, refreshCmdCode, refreshVercel, refreshCpa, refreshClaude, sessions, connection, remote, queryProvider, scope, cfg }),
        },
        ChannelCard,
      ));

      ctx.slots.inject('settings.section', () => ctx.slots.register(
        {
          name: 'settings.section',
          id: 'balance-monitor',
          order: 90,
          label: () => (ctx.locale.getLocale().active === 'zh' ? '余额监控' : 'Balance Monitor'),
          locale: NS,
          inject: () => ({ connection, scope, remote }),
        },
        SettingsPage,
      ));
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
