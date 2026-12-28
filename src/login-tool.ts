import type { Context } from '@deepseek-ai/cordis'
import type { AuthorizationInteraction, AuthorizationNotice, AuthorizationPrompt } from '@deepseek-ai/dsh-authorization'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { GITHUB_COPILOT_PROVIDER_ID, GITHUB_COPILOT_RECORD_KEY } from './constants.js'
import { credentialStoreFrom } from './credential-store.js'
import { sanitizeNotice } from './notices.js'
import { safeMessage } from './redact.js'

export interface LoginToolOptions {
  /** How long a login tool call waits for the human to finish the device code before cancelling. */
  readonly loginWindowMs: number
}

const LOGIN_METHOD = 'oauth'

/** Tool names registered by this module in the current process (dedupe across loader double-apply). */
const registeredTools = new Set<string>()

function renderNotice(notice: AuthorizationNotice): string {
  const safe = sanitizeNotice(notice)
  let text = safe.message
  if (safe.url !== undefined) text += `\n  打开: ${safe.url}`
  if (safe.code !== undefined) text += `\n  代码: ${safe.code}`
  return text
}

function answer(prompt: AuthorizationPrompt): string {
  if (prompt.kind === 'select') return prompt.options[0]?.id ?? ''
  // GitHub Copilot asks for an optional GitHub Enterprise domain; empty means
  // github.com. Enterprise is not supported (security whitelist), so the
  // prompt is always answered with the public endpoint.
  return ''
}

export function registerLoginTools(ctx: Context, options: LoginToolOptions): (() => void) | undefined {
  // The dsh 0.1.1-rc.2 loader can apply this package twice in one tree (bundle
  // entry + bundle-patch insert entry). Tool registration must be idempotent:
  // the second apply skips tools the first already registered.
  const names = ['github_copilot_login', 'github_copilot_status', 'github_copilot_logout'] as const
  if (names.every(name => registeredTools.has(name))) return undefined
  const disposers: (() => void)[] = []

  const login = defineTool({
    name: 'github_copilot_login',
    description: [
      'Start the GitHub Copilot OAuth sign-in (device code) and register the github-copilot model route.',
      'Run this when the user wants to use their GitHub Copilot subscription in dsh.',
      'The tool prints a verification URL and code; the user must open it and authorize.',
      'Only github.com is supported (GitHub Enterprise is not).',
    ].join(' '),
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    async execute(_args, _exec) {
      // V1 of the security review: no enterprise host is ever accepted; the
      // device flow stays on github.com. (refresh-token exfiltration bypass is
      // also blocked at the credential-store validation layer.)
      try {
        const current = await credentialStoreFrom(ctx).read(GITHUB_COPILOT_PROVIDER_ID)
        if (current !== undefined) {
          return 'GitHub Copilot 已登录。如需重新登录，请先注销（github_copilot_logout）。'
        }
        const described = await ctx.credentials.describeRecord(GITHUB_COPILOT_RECORD_KEY)
        if (described?.configured === true) {
          // An invalid record is not a usable sign-in; replace it instead of blocking recovery.
          await ctx.credentials.deleteRecord(GITHUB_COPILOT_RECORD_KEY)
        }
        const inFlight = (await ctx.authorization.list())
          .some(entry => entry.key === GITHUB_COPILOT_RECORD_KEY && entry.inFlight)
        if (inFlight) {
          return '已有一个 GitHub Copilot 登录正在进行，请先在浏览器完成上一步，或稍后重试。'
        }
      } catch (error: unknown) {
        return `GitHub Copilot 登录失败：${safeMessage(error)}`
      }
      const notices: string[] = []
      const interaction: AuthorizationInteraction = {
        notify(notice: AuthorizationNotice): void {
          notices.push(renderNotice(notice))
        },
        async prompt(prompt: AuthorizationPrompt): Promise<string> {
          return answer(prompt)
        },
      }
      let outcome: { status: 'authorized' | 'cancelled' } | 'timeout'
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const beginPromise = ctx.authorization.begin({
          key: GITHUB_COPILOT_RECORD_KEY,
          method: LOGIN_METHOD,
          interaction,
        })
        const timeoutPromise = new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), options.loginWindowMs)
        })
        outcome = await Promise.race([beginPromise, timeoutPromise])
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = undefined
        }
        if (outcome === 'timeout') {
          // Give an authorization that completed at the window edge a moment to settle.
          const grace = await Promise.race([
            beginPromise.then(
              value => ({ settled: true as const, value }),
              (error: unknown) => ({ settled: true as const, error }),
            ),
            new Promise<{ settled: false }>(resolve => setTimeout(() => resolve({ settled: false }), 500)),
          ])
          if (grace.settled) {
            if ('error' in grace) throw grace.error
            outcome = grace.value
          } else {
            await ctx.authorization.cancel(GITHUB_COPILOT_RECORD_KEY)
            // A flow can return cancelled while a commit already in progress lands shortly after.
            const afterCancel = await Promise.race([
              beginPromise.then(
                value => ({ settled: true as const, value }),
                () => ({ settled: true as const, cancelled: true as const }),
              ),
              new Promise<{ settled: false }>(resolve => setTimeout(() => resolve({ settled: false }), 200)),
            ])
            outcome = afterCancel.settled && 'value' in afterCancel && afterCancel.value.status === 'authorized'
              ? afterCancel.value
              : 'timeout'
          }
        }
      } catch (error: unknown) {
        // V2: never surface raw provider errors (may embed tokens or
        // attacker-controlled bodies) into the model context.
        const message = safeMessage(error)
        const head = notices.length > 0 ? notices[0] : '已发起 GitHub Copilot 登录。'
        const rest = notices.slice(1).map((n, i) => (i === 0 ? `- ${n}` : n))
        return [head, ...rest, '', `GitHub Copilot 登录失败：${message}`].join('\n')
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
      if (outcome === 'timeout') {
        const head = notices.length > 0 ? notices[0] : '已发起 GitHub Copilot 登录。'
        const rest = notices.slice(1).map((n, i) => (i === 0 ? `- ${n}` : n))
        return [
          head,
          ...rest,
          '',
          `已等待 ${Math.round(options.loginWindowMs / 1000)} 秒未完成授权，已取消。可再次调用 github_copilot_login 重试。`,
        ].join('\n')
      }
      const lines: string[] = notices.length > 0 ? [...notices] : ['已发起 GitHub Copilot 登录。']
      lines.push('')
      lines.push(outcome.status === 'authorized'
        ? '✅ 登录成功，github-copilot 模型路由已可用（模型选择器中选择 GitHub Copilot 下的模型）。'
        : '登录已取消。')
      return lines.join('\n')
    },
  })
  disposers.push(ctx.tools.register(login))

  const status = defineTool({
    name: 'github_copilot_status',
    description: 'Report whether GitHub Copilot is signed in, when the grant expires, and which models are available.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    async execute() {
      try {
        const current = await credentialStoreFrom(ctx).read(GITHUB_COPILOT_PROVIDER_ID)
        if (current === undefined) {
          const described = await ctx.credentials.describeRecord(GITHUB_COPILOT_RECORD_KEY)
          if (described?.configured === true) {
            return 'GitHub Copilot 的本地授权记录无效，已忽略。请先执行 github_copilot_logout，再重新登录。'
          }
          return `GitHub Copilot 未登录（provider: ${GITHUB_COPILOT_PROVIDER_ID}）。使用 github_copilot_login 登录。`
        }
        const expires = current.type === 'oauth' && typeof current.expires === 'number' ? current.expires : undefined
        const available = (current as { availableModelIds?: unknown }).availableModelIds
        const models = Array.isArray(available)
          ? available.filter((id): id is string => typeof id === 'string')
          : []
        const expiryText = expires === undefined || expires <= 0
          ? '未知'
          : new Date(expires).toLocaleString()
        return [
          'GitHub Copilot 已登录（OAuth grant）。',
          `  Token 过期时间: ${expiryText}`,
          `  已确认可用模型: ${models.length > 0 ? models.join(', ') : '（等待模型清单）'}`,
          '登录失效时请求会自动刷新；若刷新失败，请用 github_copilot_logout 后重新登录。',
        ].join('\n')
      } catch (error: unknown) {
        return `GitHub Copilot 状态查询失败：${safeMessage(error)}`
      }
    },
  })
  disposers.push(ctx.tools.register(status))

  const logout = defineTool({
    name: 'github_copilot_logout',
    description: 'Remove the stored GitHub Copilot OAuth grant locally (no remote revocation; revoke access on GitHub if needed).',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
    },
    async execute() {
      try {
        let active = false
        try {
          active = (await ctx.authorization.list())
            .some(entry => entry.key === GITHUB_COPILOT_RECORD_KEY && entry.inFlight)
        } catch { /* best effort */ }
        try { ctx.authorization.cancel(GITHUB_COPILOT_RECORD_KEY) } catch { /* best effort */ }
        if (active) await new Promise(resolve => setTimeout(resolve, 500))
        await ctx.credentials.deleteRecord(GITHUB_COPILOT_RECORD_KEY)
        return 'GitHub Copilot 已在本机登出（本地授权已移除）。如需彻底撤销，请访问 GitHub Settings → Applications。'
      } catch (error: unknown) {
        return `GitHub Copilot 登出失败：${safeMessage(error)}`
      }
    },
  })
  disposers.push(ctx.tools.register(logout))

  for (const name of names) registeredTools.add(name)

  return () => {
    for (const name of names) registeredTools.delete(name)
    for (const dispose of disposers.splice(0)) dispose()
  }
}
