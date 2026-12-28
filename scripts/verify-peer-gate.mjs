#!/usr/bin/env node
/**
 * Recompute the dsh plugin compatibility gate for this package.
 *
 * Mirrors `evaluatePluginCompatibility` in
 * `@deepseek-ai/dsh-app-boot/lib/index.js`: only peers whose name is
 * `@deepseek-ai/dsh` or starts with `@deepseek-ai/dsh-` are checked, and
 * prereleases participate in the range (`includePrerelease: true`). A peer
 * outside its range makes the host skip the whole bundle, which removes the
 * github-copilot model entry from dsh entirely.
 *
 * Usage:
 *   node scripts/verify-peer-gate.mjs                # the known host versions
 *   node scripts/verify-peer-gate.mjs 0.4.0-rc.1 ...  # explicit host versions
 *
 * Every supported host is checked under both semver readings used against these
 * ranges: the host gate (`includePrerelease: true`) and plain `semver.satisfies`
 * (what npm and pnpm apply to peer ranges). Exits 1 when any supported host is
 * blocked, or any refused host passes either reading.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

/** semver comes from the checkout, or from the installed dsh host. */
function loadSemver() {
  const candidates = [
    'semver',
    '/usr/lib/node_modules/@deepseek-ai/dsh/node_modules/semver',
  ]
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {
      // try the next source
    }
  }
  throw new Error('semver not found: install it (npm i -D semver) or run where dsh is installed')
}

const semver = loadSemver()
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

/** The gate's own name filter. */
function isGated(name) {
  return name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-')
}

/** Evaluate one peer range under one semver reading. */
function satisfies(runtimeVersion, range, mode) {
  return semver.satisfies(runtimeVersion, range, mode === 'gate' ? { includePrerelease: true } : {})
}

/** Unmet peers under one semver reading. */
function blockedPeers(manifest, runtimeVersion, mode) {
  const blocked = {}
  for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (!isGated(name)) continue
    if (!satisfies(runtimeVersion, range, mode)) blocked[name] = range
  }
  return blocked
}

const gated = Object.keys(manifest.peerDependencies ?? {}).filter(isGated)
const hosts = process.argv.slice(2)
if (hosts.length === 0) hosts.push(
  '0.1.5-rc.1', '0.1.6-alpha.2', '0.1.7-rc.2',
  '0.2.0-rc.1', '0.2.0-rc.2',
  '0.2.1-alpha.5', '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5',
  '0.2.2-alpha.2', '0.2.2-alpha.3', '0.2.2-rc.1', '0.2.2-rc.5', '0.2.2',
  '0.2.3-alpha.4',
  '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0',
  '0.4.0-rc.1', '0.4.0',
)

console.log(`${manifest.name}@${manifest.version} — ${gated.length} gated peers`)
let failed = 0
for (const host of hosts) {
  if (semver.valid(host) === null) {
    console.log(`  dsh ${host.padEnd(14)} SKIP  (not a semantic version)`)
    continue
  }
  const gateBlocked = blockedPeers(manifest, host, 'gate')
  const peerBlocked = blockedPeers(manifest, host, 'plain')
  const problems = []
  if (Object.keys(gateBlocked).length > 0) {
    const detail = Object.entries(gateBlocked).map(([name, range]) => `${name}@${range}`).join(', ')
    problems.push(`gate: ${detail}`)
  }
  if (Object.keys(peerBlocked).length > 0) {
    const detail = Object.entries(peerBlocked).map(([name, range]) => `${name}@${range}`).join(', ')
    problems.push(`plain peers: ${detail}`)
  }
  if (problems.length === 0) {
    console.log(`  dsh ${host.padEnd(14)} PASS  gate + plain peers: all ${gated.length} gated peers satisfied`)
  } else {
    failed += 1
    console.log(`  dsh ${host.padEnd(14)} BLOCKED  ${problems.join('; ')}`)
  }
}

/**
 * Host lines the package must **refuse**. An upper bound written as `<0.5.0` looks right and
 * is not: the gate evaluates ranges with `includePrerelease: true`, so `0.5.0-rc.1` is *less
 * than* `0.5.0` and slips through. `<0.5.0-0` is the bound that actually excludes the whole
 * 0.5.0 line (including 0.5.0 stable). The lower bound `>=0.4.0-rc.1` excludes the 0.4.0 alpha
 * line (never adapted), just as `>=0.3.0-rc.1` excludes the 0.3.0 alpha line. This check exists
 * so neither bound can silently regress under either semver reading.
 */
const REFUSED = [
  '0.3.0-alpha.1', '0.4.0-0', '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3',
  '0.5.0-0', '0.5.0-rc.1', '0.5.0',
]

let wronglyAccepted = 0
for (const host of REFUSED) {
  const gateBlocked = Object.keys(blockedPeers(manifest, host, 'gate'))
  const peerBlocked = Object.keys(blockedPeers(manifest, host, 'plain'))
  const gateRefused = gateBlocked.length === gated.length
  const peerRefused = peerBlocked.length === gated.length
  if (gateRefused && peerRefused) {
    console.log(`  dsh ${host.padEnd(14)} REFUSED  gate + plain peers: all ${gated.length} gated peers out of range`)
  } else {
    wronglyAccepted += 1
    const problems = []
    if (!gateRefused) problems.push(`gate accepted ${gated.length - gateBlocked.length} peer(s)`)
    if (!peerRefused) problems.push(`plain peers accepted ${gated.length - peerBlocked.length} peer(s)`)
    console.log(`  dsh ${host.padEnd(14)} ACCEPTED  <-- must be refused (${problems.join('; ')})`)
  }
}
console.log('')
process.exit(failed === 0 && wronglyAccepted === 0 ? 0 : 1)
