import {
  checkExplanation,
  MAX_EXPLANATION_WORDS,
  templateExplanation,
  usableTags,
  type BridgeBook,
  type BridgeConnection,
} from '@bookbound/shared'
import { completeJson, resolveMode } from '@bookbound/shared/llm'
import { withDeadline } from './deadline'

// Retries included: past this, the explanation is put together from the tags instead.
const EXPLAIN_BUDGET_MS = 6_000

export const EXPLAIN_PROMPT = `You write the reason one book leads to another for BookBound. Return JSON only:
{"explanation":"","cited":[""]}
explanation: at most ${MAX_EXPLANATION_WORDS} words, plain and specific.
Name at least one connection from the list you are given, using its phrases word for word.
You may name one real difference between the books, using a phrase from either book's tags word for word.
cited lists every tag phrase your explanation uses, copied exactly.
Use only the tags, evidence and descriptions you are given. Do not reveal plot beyond the descriptions.
Do not praise either book. Never write "you'll love", "masterpiece", "must-read" or anything like it.
Do not address the reader as "you".`

type ExplainInput = {
  anchor: BridgeBook & { description: string | null }
  target: BridgeBook & { description: string | null }
  connections: BridgeConnection[]
  looser: boolean
}

export type Explanation = { text: string; source: 'model' | 'template' }

function describe(book: ExplainInput['anchor']) {
  return {
    title: book.title,
    authors: book.authors,
    description: (book.description ?? '').slice(0, 1200),
    tags: usableTags(book).map((tag) => ({ axis: tag.axis, phrase: tag.phrase, evidence: tag.evidence })),
  }
}

export async function explainBridge(input: ExplainInput): Promise<Explanation> {
  const fallback = templateExplanation(input.anchor, input.target, input.connections, input.looser)
  if (resolveMode() === 'fixture') return { text: fallback.text, source: 'template' }
  try {
    const asked = completeJson(
      EXPLAIN_PROMPT,
      JSON.stringify({
        from: describe(input.anchor),
        to: describe(input.target),
        connections: input.connections.map((connection) => ({
          axis: connection.axis,
          fromPhrase: connection.anchorPhrase,
          toPhrase: connection.targetPhrase,
        })),
        looser: input.looser,
      }),
      { timeoutMs: EXPLAIN_BUDGET_MS },
    )
    const raw = await withDeadline(asked, EXPLAIN_BUDGET_MS, null)
    if (raw === null) throw new Error('The explanation took too long.')
    const parsed = parseExplanation(raw)
    const text = input.looser && !/looser link/i.test(parsed.text) ? `A looser link. ${parsed.text}` : parsed.text
    // A phrase listed as cited but not used in the text makes no claim; the ones that are used are checked strictly.
    const used = parsed.cited.filter((phrase) => text.toLowerCase().includes(phrase.toLowerCase()))
    const check = checkExplanation(text, used, input.anchor, input.target, input.connections)
    if (!check.ok) {
      console.warn(`Bridge explanation rejected: ${check.reason}`)
      return { text: fallback.text, source: 'template' }
    }
    return { text, source: 'model' }
  } catch (error) {
    console.warn(`Bridge explanation fell back to tags: ${error instanceof Error ? error.message : 'unknown error'}`)
    return { text: fallback.text, source: 'template' }
  }
}

export function parseExplanation(raw: string): { text: string; cited: string[] } {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const value = JSON.parse(fenced?.[1] ?? trimmed) as unknown
  if (!value || typeof value !== 'object') throw new Error('The explanation was not an object.')
  const record = value as Record<string, unknown>
  const text = typeof record.explanation === 'string' ? record.explanation.trim() : ''
  const cited = Array.isArray(record.cited) ? record.cited.filter((item): item is string => typeof item === 'string') : []
  return { text, cited }
}
