export const EMBEDDING_DIM = 256

export function fixtureEmbedding(text: string): number[] {
  const out = new Array<number>(EMBEDDING_DIM).fill(0)
  const source = text.toLowerCase()
  for (let index = 0; index < source.length; index += 1) {
    const slot = (source.charCodeAt(index) * 17 + index * 31) % EMBEDDING_DIM
    out[slot] = (out[slot] ?? 0) + ((source.charCodeAt(index) % 23) - 11) / 11
  }
  const norm = Math.sqrt(out.reduce((sum, value) => sum + value * value, 0)) || 1
  return out.map((value) => Number((value / norm).toFixed(6)))
}

export type LlmMode = 'openai' | 'anthropic' | 'gemini' | 'fixture'

export function resolveMode(): LlmMode {
  const explicit = process.env.LLM_PROVIDER
  if (explicit === 'fixture') return 'fixture'
  if (explicit === 'openai' && process.env.OPENAI_API_KEY) return 'openai'
  if (explicit === 'anthropic' && process.env.ANTHROPIC_API_KEY) return 'anthropic'
  if (explicit === 'gemini' && process.env.GEMINI_API_KEY) return 'gemini'
  if (!explicit && process.env.OPENAI_API_KEY) return 'openai'
  if (!explicit && process.env.ANTHROPIC_API_KEY) return 'anthropic'
  if (!explicit && process.env.GEMINI_API_KEY) return 'gemini'
  return 'fixture'
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs = 45_000): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 600)
    throw new Error(`The language model returned ${response.status}. ${detail}`)
  }
  return response.json()
}

// schema, when given, is an OpenAPI-style response schema. Gemini enforces it; the other providers rely on the prompt.
export async function completeJson(
  system: string,
  user: string,
  options: { timeoutMs?: number; schema?: Record<string, unknown> } = {},
): Promise<string> {
  const mode = resolveMode()
  const timeoutMs = options.timeoutMs ?? 45_000
  if (mode === 'openai') {
    const payload = await withRetry(() => postJson(
      'https://api.openai.com/v1/chat/completions',
      { authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}` },
      {
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
      timeoutMs,
    ))
    const text = (payload as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content
    if (!text) throw new Error('The language model returned an empty reply.')
    return text
  }
  if (mode === 'gemini') {
    const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite'
    const payload = await withRetry(() => postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          ...(options.schema ? { responseSchema: options.schema } : {}),
        },
      },
      timeoutMs,
    ))
    const parts = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates?.[0]?.content?.parts ?? []
    const text = parts.map((part) => part.text).filter(Boolean).join('\n')
    if (!text) throw new Error('The language model returned an empty reply.')
    return text
  }
  const payload = await withRetry(() => postJson(
    'https://api.anthropic.com/v1/messages',
    {
      'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01',
    },
    {
      model: process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
      max_tokens: 1600,
      temperature: 0.2,
      system,
      messages: [{ role: 'user', content: user }],
    },
    timeoutMs,
  ))
  const blocks = (payload as { content?: Array<{ type?: string; text?: string }> }).content ?? []
  const text = blocks
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('\n')
  if (!text) throw new Error('The language model returned an empty reply.')
  return text
}

export type Embedding = { vector: number[]; model: string }

const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001'
const GEMINI_BATCH = 20

export function embeddingMode(): 'openai' | 'gemini' | 'fixture' {
  const mode = resolveMode()
  if (mode === 'openai') return 'openai'
  if (mode === 'gemini') return 'gemini'
  if (mode === 'anthropic' && process.env.OPENAI_API_KEY) return 'openai'
  return 'fixture'
}

function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1
  return vector.map((value) => value / norm)
}

// How a failed model request should be handled: wait out a per-minute rate limit, retry a hung or dropped
// request or a server error, or give up (a daily quota only resets at midnight Pacific).
export function retryKind(error: unknown): 'rate-limit' | 'transient' | null {
  if (!(error instanceof Error)) return null
  const status = Number(/returned (\d{3})\b/.exec(error.message)?.[1] ?? 0)
  if (status === 429) return /PerDay/i.test(error.message) ? null : 'rate-limit'
  if ([500, 502, 503, 504].includes(status)) return 'transient'
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'transient'
  if (/fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i.test(error.message)) return 'transient'
  return null
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      const kind = retryKind(error)
      if (attempt >= 6 || !kind) throw error
      // Rate limits are per minute, so wait long enough for the window to roll over.
      const wait = kind === 'rate-limit' ? Math.min(65_000, 15_000 * (attempt + 1)) : 2_000 * 2 ** attempt
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

// Embeds many texts at once. Order is kept. Gemini vectors are cut to EMBEDDING_DIM and renormalized.
export async function embedTexts(texts: string[]): Promise<Embedding[]> {
  const mode = embeddingMode()
  if (mode === 'fixture') return texts.map((text) => ({ vector: fixtureEmbedding(text), model: 'fixture-hash' }))
  if (mode === 'gemini') {
    const out: Embedding[] = []
    for (let start = 0; start < texts.length; start += GEMINI_BATCH) {
      const chunk = texts.slice(start, start + GEMINI_BATCH)
      const payload = await withRetry(() =>
        postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBEDDING_MODEL}:batchEmbedContents`,
          { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
          {
            requests: chunk.map((text) => ({
              model: `models/${GEMINI_EMBEDDING_MODEL}`,
              content: { parts: [{ text: text.slice(0, 8000) }] },
              outputDimensionality: EMBEDDING_DIM,
              taskType: 'SEMANTIC_SIMILARITY',
            })),
          },
        ),
      )
      const embeddings = (payload as { embeddings?: Array<{ values?: number[] }> }).embeddings ?? []
      if (embeddings.length !== chunk.length) throw new Error('The embedding model returned the wrong number of vectors.')
      for (const embedding of embeddings) {
        if (!embedding.values || embedding.values.length !== EMBEDDING_DIM) throw new Error('The embedding model returned an unexpected vector.')
        out.push({ vector: normalize(embedding.values), model: GEMINI_EMBEDDING_MODEL })
      }
    }
    return out
  }
  const payload = await withRetry(() =>
    postJson(
      'https://api.openai.com/v1/embeddings',
      { authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}` },
      { model: 'text-embedding-3-small', input: texts.map((text) => text.slice(0, 8000)), dimensions: EMBEDDING_DIM },
    ),
  )
  const data = (payload as { data?: Array<{ embedding?: number[]; index?: number }> }).data ?? []
  const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  if (ordered.length !== texts.length) throw new Error('The embedding model returned the wrong number of vectors.')
  return ordered.map((item) => {
    if (!item.embedding || item.embedding.length !== EMBEDDING_DIM) throw new Error('The embedding model returned an unexpected vector.')
    return { vector: item.embedding, model: 'text-embedding-3-small' }
  })
}

export async function embedText(text: string): Promise<Embedding> {
  const [embedding] = await embedTexts([text])
  if (!embedding) throw new Error('The embedding model returned no vector.')
  return embedding
}
