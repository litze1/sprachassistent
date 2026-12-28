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

  it('sendet ein models-Array in Prioritätsreihenfolge (eingebauter Fallback)', async () => {
    const calls: string[][] = []
    const mockFetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) ?? '{}')
      calls.push(body.models)
      return new Response(
        JSON.stringify({
          model: 'm2',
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

    expect(calls).toEqual([['m1', 'm2']])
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

  it('erkennt Tageslimit aus der 429-Antwort', async () => {
    const mockFetch = (async () => {
      return new Response(JSON.stringify({ error: { message: 'Daily limit reached' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '1' },
      })
    }) as unknown as typeof fetch

    const provider = createOpenRouter({
      apiKey: 'test-key',
      modelId: 'm1',
      fallbackModelIds: [],
      fetchImpl: mockFetch,
    })

    await expect(
      provider.chat({ messages: [{ role: 'user', content: 'Test' }] }),
    ).rejects.toThrow('Tageslimit')
  })
})