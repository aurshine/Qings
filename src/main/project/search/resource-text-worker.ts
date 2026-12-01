import { parentPort, workerData } from 'node:worker_threads'
import { compileSearchQuery, type SearchHit } from '../../../shared/search'
import { contentLines } from '../vfs'
import { characterCount } from '../../../shared/character-count'

if (workerData.operation === 'count') {
  parentPort!.on('message', (source: string) => parentPort!.postMessage(characterCount(source)))
} else runSearch()

function runSearch() {
  const { query, offset, limit } = workerData as { query: string; offset: number; limit: number }
  const pattern = compileSearchQuery(query)
  const hits: SearchHit[] = []
  let total = 0, bytes = 0
  const MAX_RESULT_BYTES = 64 * 1024 * 1024

  parentPort!.on('message', (source: { address: string; content: string } | null) => {
    if (!source) { parentPort!.postMessage({ hits, total }); return }
    let line = 0
    for (const part of contentLines(source.content)) {
      line++
      const text = part.replace(/(?:\r\n|\r|\n)$/, '')
      const match = pattern.exec(text)
      if (!match) continue
      total++
      if (total < offset || (limit > 0 && hits.length >= limit)) continue
      bytes += Buffer.byteLength(text) + Buffer.byteLength(source.address) + 128
      if (bytes > MAX_RESULT_BYTES) { parentPort!.postMessage({ error: '结果页过大，请减小 limit 后重试' }); return }
      hits.push({ path: source.address, line, text, match: { start: match.index, length: match[0].length } })
    }
    parentPort!.postMessage({})
  })
}
