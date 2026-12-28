// Local type augmentation for host seams this plugin consumes. The plugin is
// compiled against its own dependency tree, not the host's, so the shapes are
// restated here (same contract the host's dsh-system-prompt declares).

/** Host system-prompt seam: injects guidance sections into agent instructions. */
export interface SystemPromptService {
  section(section: {
    name: string
    order?: number
    text: string | ((context: unknown) => string)
  }): void
}

/** Host settings seam used only to suppress the generic auto-generated form. */
export interface SettingsServicePort {
  configure(presentation: { auto?: boolean }, owner: unknown): () => void
}

/** Host default-model seam: read and save the default model selection. */
export interface DefaultModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface DefaultModelServicePort {
  currentSelection(): DefaultModelSelection
  saveSelection(next: DefaultModelSelection): Promise<void>
}

/** Narrow Host Connection face used to register exact Fetch routes. */
export interface ConnectionRoute {
  path: string
  methods: readonly ('GET' | 'HEAD' | 'POST')[]
  requestBody: 'buffered' | 'streaming'
  fetch: (request: Request) => Promise<Response>
}

export interface ConnectionFetchPort {
  register(route: ConnectionRoute): () => Promise<void>
}

export interface ConnectionServicePort {
  fetch: ConnectionFetchPort
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    systemPrompt: SystemPromptService
    settings: SettingsServicePort
    agentDefaultModel: DefaultModelServicePort
    connection: ConnectionServicePort
  }

  interface Events {
    'loader/volatile-update'(paths: readonly (readonly string[])[]): void
  }
}
