import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import type { Credential } from '@earendil-works/pi-ai'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-attachment'
import {
  resolveRetryPolicy,
  type GenerateOptions,
  type LlmModelInfo,
  type LlmResolvedModelInfo,
  type PreparedAdapterCall,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiAdapterOptions, ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { GITHUB_COPILOT_PROVIDER_ID } from './constants.js'
import { authContextFrom, credentialStoreFrom } from './credential-store.js'
import type { CopilotModelPreferences } from './protocol.js'

/**
 * pi-ai's github-copilot dynamic-header pass calls `msg.content.some(...)`,
 * which throws on string content. Normalize every message to the array shape
 * before the request reaches pi-ai.
 */
export function normalizeStringContent<T extends { content: unknown }>(messages: readonly T[]): T[] {
  return messages.map((message) => {
    if (typeof message.content === 'string') {
      return {
        ...message,
        content: [{ type: 'text' as const, text: message.content }],
      } as T
    }
    return message
  })
}

const NO_PREFERENCES: CopilotModelPreferences = { mode: 'account', selected: [], defaultEfforts: {} }

/**
 * PiAiAdapter that canonicalizes string message content to the block-array
 * shape pi-ai's GitHub Copilot header handling requires, applies the plugin's
 * account/user model visibility policy, and injects per-model default
 * reasoning effort. The harness dispatch path goes through `prepareCall()`
 * (which closes over the internal stream), so both entry points must be
 * wrapped.
 */
class NormalizedPiAiAdapter extends PiAiAdapter {
  constructor(
    options: PiAiAdapterOptions,
    private readonly readPreferences: () => CopilotModelPreferences,
    private readonly readCredential: () => Promise<Credential | undefined>,
  ) {
    super(options)
  }

  private applyDefaultEffort(info: LlmResolvedModelInfo): LlmResolvedModelInfo {
    const wanted = this.readPreferences().defaultEfforts[info.id]
    if (wanted === undefined || wanted === '' || info.reasoning === undefined) return info
    const effort = info.reasoning.efforts.find(candidate => candidate.id === wanted)
    if (effort === undefined) return info
    return { ...info, reasoning: { ...info.reasoning, defaultEffort: effort.id } }
  }

  private async filterModels(models: readonly LlmModelInfo[]): Promise<LlmModelInfo[]> {
    const preferences = this.readPreferences()
    let available: Set<string> | undefined
    try {
      const credential = await this.readCredential() as (Credential & { availableModelIds?: unknown }) | undefined
      const ids = credential?.availableModelIds
      if (Array.isArray(ids) && ids.length > 0 && ids.every((id): id is string => typeof id === 'string')) {
        available = new Set(ids)
      }
    } catch {
      // A credential read failure must not hide the catalog; the request path reports auth errors.
    }
    const selected = preferences.mode === 'custom' ? new Set(preferences.selected) : undefined
    return models.filter(model => (available === undefined || available.has(model.id))
      && (selected === undefined || selected.has(model.id)))
  }

  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return this.filterModels(await super.listModels(provider))
  }

  override resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    return super.resolveModel(provider, model, signal).then(info => this.applyDefaultEffort(info))
  }

  override prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    return super.prepareCall(provider, model, signal).then(call => ({
      ...call,
      model: this.applyDefaultEffort(call.model),
      stream: (options: GenerateOptions) => call.stream({
        ...options,
        messages: normalizeStringContent(options.messages),
      }),
    }))
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return super.stream({
      ...options,
      messages: normalizeStringContent(options.messages),
    })
  }
}

/**
 * Register the github-copilot route backed by pi-ai's Copilot catalog. The
 * request-level apiKey resolves to undefined on purpose: authentication then
 * comes from the provider's native OAuth auth, which the injected credential
 * store feeds from the harness grant record — so pi-ai's OAuth refresh works.
 * Model visibility is filtered by this adapter because dsh-llm-pi-ai's
 * `listModels()` reads the provider catalog without a credential.
 */
export function createGitHubCopilotAdapter(
  ctx: Context,
  streamIdleTimeoutMs: number,
  readPreferences: () => CopilotModelPreferences = () => NO_PREFERENCES,
): PiAiAdapter {
  // dsh 0.1.5-rc.1 made `modelErrors` a required member of the resolved profile
  // (`PiAiAdapter.modelOf` reads it before dispatch). Without it the whole
  // github-copilot catalog fails with "Cannot read properties of undefined
  // (reading 'get')". The field is additive, so older 0.1.x hosts ignore it.
  // dsh 0.2.2 made the retained-image budget a required member of the resolved
  // profile as well: the adapter reads `maxRequestImages` and
  // `imageOffloadCountQuantum` before dispatch, and a request carrying more
  // retained images than the bound fails with IMAGE_OFFLOAD_REQUIRED naming how
  // many of the oldest occurrences to offload. A profile this plugin builds
  // itself never passes through `resolvePiAiProviderProfile`, so the host's
  // defaults are not applied for it. The values below mirror those defaults;
  // the fields are additive, so hosts before 0.2.2 ignore them.
  //
  // dsh 0.3.0 reshaped the image budget: the resolved profile no longer carries
  // `requestImageMaxBytes` (the config-level per-image cap) — it is resolved to
  // `maxImageBytes` — and a new required `requestImageBudgetCount` divides the
  // request-level `maxRequestImageBytes` into per-image shares (default 20).
  // Both are set to the host's own defaults (1 MiB per image, 20 shares);
  // older hosts ignore the extra members.
  const profile: ResolvedPiAiProviderProfile = {
    provider: GITHUB_COPILOT_PROVIDER_ID,
    displayName: 'GitHub Copilot',
    streamIdleTimeoutMs,
    maxRequestImageBytes: 20_971_520,
    maxRequestImages: 50,
    imageOffloadCountQuantum: 10,
    requestImageBudgetCount: 20,
    requestImagePixelBudget: 4_194_304,
    maxImageBytes: 1_048_576,
    retryPolicy: resolveRetryPolicy(undefined, 'dsh-oauth-copilot retryPolicy'),
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    piProvider: githubCopilotProvider(),
  }
  const profiles = new Map<string, ResolvedPiAiProviderProfile>([[GITHUB_COPILOT_PROVIDER_ID, profile]])
  const store = credentialStoreFrom(ctx)
  return new NormalizedPiAiAdapter({
    profiles: () => profiles,
    resolveApiKey: async () => undefined,
    auth: {
      credentials: store,
      authContext: authContextFrom(ctx),
    },
    resolveAttachments: () => ctx.get('attachments'),
  }, readPreferences, () => store.read(GITHUB_COPILOT_PROVIDER_ID))
}
