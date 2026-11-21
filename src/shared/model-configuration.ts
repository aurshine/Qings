interface ModelConfiguration {
  id: string
  api?: string
  baseUrl?: string
  [option: string]: unknown
}

/** Options beyond the settings form's fields are preserved and validated by the model adapter. */
export interface ProviderConfiguration {
  api?: string
  baseUrl?: string
  models?: ModelConfiguration[]
  [option: string]: unknown
}
