/** Shared sanitization for authorization notices shown to humans or models. */

import type { AuthorizationNotice } from '@deepseek-ai/dsh-authorization'
import type { CopilotLoginNoticeView } from './protocol.js'
import { safeMessage } from './redact.js'

/** Only the official github.com origin is a valid device-verification link. */
export function isAllowedVerificationUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === '') return undefined
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return undefined
    if (url.origin !== 'https://github.com') return undefined
    if (url.username !== '' || url.password !== '') return undefined
    return url.href
  } catch {
    return undefined
  }
}

export function sanitizeNotice(notice: AuthorizationNotice): CopilotLoginNoticeView {
  const message = safeMessage(notice.message)
  const url = isAllowedVerificationUrl(notice.url)
  const code = typeof notice.code === 'string' && notice.code.length > 0 && notice.code.length <= 64
    ? notice.code
    : undefined
  return {
    message,
    ...url === undefined ? {} : { url },
    ...code === undefined ? {} : { code },
  }
}
