import { describe, expect, it } from 'vitest'
import { isAllowedVerificationUrl, sanitizeNotice } from '../src/notices.js'

describe('authorization notice sanitization', () => {
  it('accepts only the official github.com HTTPS origin', () => {
    expect(isAllowedVerificationUrl('https://github.com/login/device?x=1')).toBe('https://github.com/login/device?x=1')
    for (const bad of [
      'http://github.com/login/device',
      'https://www.github.com/login/device',
      'https://github.com:4443/login/device',
      'https://user:pass@github.com/login/device',
      'https://evil.example/login/device',
      'javascript:alert(1)',
    ]) expect(isAllowedVerificationUrl(bad)).toBeUndefined()
  })

  it('redacts token-like notice text and drops unsafe links while keeping short codes', () => {
    const safe = sanitizeNotice({ message: 'Use access_token=secret now', url: 'https://evil.example/device', code: 'ABCD-1234' })
    expect(safe.message).toContain('[redacted]')
    expect(safe.message).not.toContain('secret')
    expect(safe.url).toBeUndefined()
    expect(safe.code).toBe('ABCD-1234')
  })
})
