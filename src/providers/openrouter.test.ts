import { describe, it, expect } from 'vitest'
import { createOpenRouter } from './openrouter'

describe('OpenRouter Provider (openrouter.ts)', () => {
  it('wirft einen verständlichen Fehler, wenn kein Modell ausgewählt ist', async () => {
    const provider = createOpenRouter({
      apiKey: 'test-key',
      modelId: '',
      fallbackModelIds: [],
    })

    await expect(
      provider.chat({ messages: [{ role: 'user', content: 'Hallo' }] }),
    ).rejects.toThrow('Es wurde noch kein Modell ausgewählt.')
  })

  it('versucht Fallback-Modelle bei HTTP 429', async () => {
    const calls: string[] = []
    const mockFetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) ?? '{}')
      calls.push(body.model)
      if (body.model === 'm1') {
        return new Response(JSON.stringify({ error: { message: 'Rate limit' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Erfolg aus m2' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as unknown as typeof fetch

    const provider = createOpenRouter({
      apiKey: 'test-key',
      modelId: 'm1',
      fallbackModelIds: ['m2'],
      fetchImpl: mockFetch,
    })

    const result = await provider.chat({
      messages: [{ role: 'user', content: 'Test' }],
    })

    expect(calls).toEqual(['m1', 'm2'])
    expect(result.content).toBe('Erfolg aus m2')
    expect(result.modelId).toBe('m2')
  })

  it('übersetzt HTTP 401 in eine verständliche deutsche Meldung', async () => {
    const mockFetch = (async () => {
      return new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const provider = createOpenRouter({
      apiKey: 'bad-key',
      modelId: 'm1',
      fallbackModelIds: [],
      fetchImpl: mockFetch,
    })

    await expect(
      provider.chat({ messages: [{ role: 'user', content: 'Test' }] }),
    ).rejects.toThrow('Der API-Key ist falsch')
  })
})