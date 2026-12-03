export type SearchPartition = 'fiction' | 'backstage' | 'memory' | 'skill'
export interface SearchInput { path: string; query: string; offset?: number; limit?: number }
export interface SearchHit { path: string; line: number; text: string; match?: { start: number; length: number } }
interface SearchError { path: string; message: string; code?: string }
export interface SearchResponse {
  path: string; query: string; hits: SearchHit[]; errors: SearchError[]
  pagination: { total: number; offset: number; limit: number; reached_end: boolean }
}

export function compileSearchQuery(query: string): RegExp {
  if (typeof query !== 'string' || !query.length) throw new Error('query 不能为空')
  try { return new RegExp(query, 'u') }
  catch (error) {
    const prefix = `Invalid regular expression: /${query}/u: `
    const detail = error instanceof SyntaxError && error.message.startsWith(prefix)
      ? error.message.slice(prefix.length) : ''
    throw new Error(detail ? `query 的正则表达式无效（${detail}）` : 'query 的正则表达式无效，请检查括号、转义和量词')
  }
}
