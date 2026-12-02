import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dexie from 'dexie'
import { strFromU8, unzipSync } from 'fflate'
import { clearAISettings, loadAISettings, normalizeBaseUrl, recognizePackage, saveAISettings, testAI } from '../src/lib/ai'
import { db } from '../src/lib/db'
import { exportBackup, exportCSV, exportJSON } from '../src/lib/backup'
import type { AISettings, Coffee } from '../src/lib/models'

// Reserved .invalid host and dummy credential; every request uses mocked fetch.
const config = (overrides: Partial<AISettings> = {}): AISettings => ({ baseUrl: 'https://ai.invalid/gateway', apiKey: 'test-only-credential', model: 'multimodal-default', visionModel: '', ...overrides })
const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0U8AAAAASUVORK5CYII='
const png = () => new Blob([Uint8Array.from(atob(imageBase64), x => x.charCodeAt(0))], { type: 'image/png' })
const response = (content = 'OK') => Response.json({ choices: [{ message: { content } }] })
const fetchMock = vi.fn<typeof fetch>()
const storage = new Dexie('coffee-ai-settings')
storage.version(1).stores({ settings: 'key' })
const settingsTable = storage.table('settings')

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function request(index = 0) {
  const [url, init] = fetchMock.mock.calls[index]
  return { url, init: init!, body: JSON.parse(String(init!.body)) }
}
async function failure(promise: Promise<unknown>): Promise<Error> {
  try { await promise } catch (error) { expect(error).toBeInstanceOf(Error); return error as Error }
  throw new Error('Expected the AI operation to reject')
}

beforeEach(async () => {
  fetchMock.mockReset().mockImplementation(async () => response())
  vi.stubGlobal('fetch', fetchMock)
  await clearAISettings()
  await saveAISettings(config())
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await clearAISettings()
  vi.unstubAllGlobals()
})
afterAll(async () => { storage.close(); await db.delete() })

describe('Base URL contract', () => {
  it.each([
    ['https://ai.invalid', 'https://ai.invalid/v1'],
    [' https://ai.invalid/// ', 'https://ai.invalid/v1'],
    ['https://ai.invalid/v1/', 'https://ai.invalid/v1'],
    ['https://ai.invalid/team/coffee', 'https://ai.invalid/team/coffee/v1'],
    ['https://ai.invalid/team/coffee/v1///', 'https://ai.invalid/team/coffee/v1'],
    ['http://localhost:8080/proxy', 'http://localhost:8080/proxy/v1'],
    ['http://127.0.0.1:8080/v1', 'http://127.0.0.1:8080/v1'],
    ['http://[::1]:8080', 'http://[::1]:8080/v1'],
  ])('normalizes %s without losing a gateway prefix', (input, expected) => {
    expect(normalizeBaseUrl(input)).toBe(expected)
  })
  it.each([
    '', 'not a URL', '/v1', 'ftp://ai.invalid', 'http://ai.invalid',
    'http://localhost.ai.invalid', 'https://user:secret@ai.invalid',
    'https://ai.invalid?key=secret', 'https://ai.invalid#secret',
    'https://ai.invalid?', 'https://ai.invalid#',
    'https://ai.invalid/v1/chat/completions/', 'https://ai.invalid/prefix/CHAT/COMPLETIONS',
  ])('rejects unsafe or completion URLs without echoing %s', input => {
    expect(() => normalizeBaseUrl(input)).toThrow(/^AI_BASE_URL:/)
    try { normalizeBaseUrl(input) } catch (error) { expect(String(error)).not.toContain('secret') }
  })
})

describe('mock Chat Completions requests', () => {
  it.each(['https://ai.invalid/prefix', 'https://ai.invalid/prefix/v1/'])('posts text to one /v1 with %s', async baseUrl => {
    await expect(testAI(config({ baseUrl }), false)).resolves.toContain('Text request succeeded')
    const { url, init, body } = request()
    expect(url).toBe('https://ai.invalid/prefix/v1/chat/completions')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-only-credential' } })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(body).toEqual({ model: 'multimodal-default', stream: false, messages: [{ role: 'user', content: 'Reply with OK.' }] })
    expect(JSON.stringify(body)).not.toContain(config().apiKey)
  })
  it.each(['', 'vision-override'])('tests a real image_url using visionModel=%j and preserves the text model', async visionModel => {
    const settings = config({ visionModel })
    await testAI(settings, false)
    await expect(testAI(settings, true)).resolves.toContain('Image request succeeded')
    expect(request(0).body.model).toBe(settings.model)
    const { body } = request(1)
    expect(body.model).toBe(visionModel || settings.model)
    expect(body).not.toHaveProperty('max_tokens')
    expect(body).not.toHaveProperty('max_completion_tokens')
    expect(body.messages[0].role).toBe('user')
    expect(body.messages[0].content[0].type).toBe('text')
    const image = body.messages[0].content[1]
    expect(image.type).toBe('image_url')
    expect(image.image_url.url).toMatch(/^data:image\/png;base64,/)
    const bytes = Uint8Array.from(atob(image.image_url.url.split(',')[1]), x => x.charCodeAt(0))
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
  it.each(['', 'vision-override'])('recognizes only the selected package with visionModel=%j and returns an unsaved draft', async visionModel => {
    fetchMock.mockResolvedValueOnce(response(JSON.stringify({ name: 'Coffee', country: null, weightG: '0', price: '0', extra: 'ignored' })))
    const result = await recognizePackage(config({ visionModel }), png())
    const { body } = request()
    expect(body.model).toBe(visionModel || 'multimodal-default')
    expect(body).not.toHaveProperty('max_tokens')
    expect(body).not.toHaveProperty('max_completion_tokens')
    expect(body.messages).toHaveLength(1)
    expect(body.messages[0].content).toHaveLength(2)
    expect(body.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: `data:image/png;base64,${imageBase64}` } })
    expect(body.messages[0].content[0].text).toContain('Unknown or unreadable must be null')
    expect(result.values).toMatchObject({ name: 'Coffee', country: null, region: null, weightG: '0', price: '0' })
    expect(result.values).not.toHaveProperty('extra')
    expect(result.issues.join(' ')).toMatch(/Verify every field/)
    expect(result.issues.join(' ')).toMatch(/Unknown fields ignored/)
    for (const table of db.tables) expect(await table.count()).toBe(0)
  })
})

describe('configuration and sanitized failures (C02/A11)', () => {
  it.each([
    { apiKey: '' }, { apiKey: '   ' }, { model: '' }, { model: '  ' },
    { apiKey: 'bad\r\nsecret' }, { apiKey: 'x'.repeat(4097) },
    { model: 'x'.repeat(201) }, { visionModel: 'x'.repeat(201) },
  ])('rejects incomplete/invalid config %j before fetch or storage writes', async overrides => {
    const previous = await loadAISettings()
    await expect(testAI(config(overrides), false)).rejects.toThrow(/^AI_CONFIG:/)
    await expect(saveAISettings(config(overrides))).rejects.toThrow(/^AI_CONFIG:/)
    expect(await loadAISettings()).toEqual(previous)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('rejects missing persisted settings without a request', async () => {
    await clearAISettings()
    expect(await loadAISettings()).toEqual({ baseUrl: '', apiKey: '', model: '', visionModel: '' })
    await expect(testAI(await loadAISettings(), false)).rejects.toThrow(/^AI_CONFIG:/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([401, 403, 400, 415, 422, 429, 500])('sanitizes HTTP %i, cancels its body, and can retry', async status => {
    const failed = new Response(`sensitive upstream body ${config().apiKey} https://private.invalid`, { status })
    const cancel = vi.spyOn(failed.body!, 'cancel')
    fetchMock.mockResolvedValueOnce(failed)
    const prefix = [401, 403].includes(status) ? 'AI_AUTH' : [400, 415, 422].includes(status) ? 'AI_REQUEST' : 'AI_HTTP'
    const error = await failure(testAI(config(), true))
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toMatch(new RegExp(`^${prefix}_${status}:`))
    expect(error.message).not.toMatch(/test-only-credential|sensitive|private\.invalid/)
    expect(cancel).toHaveBeenCalledOnce()
    await expect(testAI(config(), false)).resolves.toContain('Text request succeeded')
  })
  it.each([
    ['offline', new TypeError('Failed to fetch test-only-credential https://private.invalid')],
    ['CORS', new TypeError('CORS blocked: test-only-credential https://private.invalid')],
  ])('uses the same generic sanitized error for %s without guessing its cause', async (_, failure) => {
    const logs = ['log', 'warn', 'error'].map(method => vi.spyOn(console, method as 'log').mockImplementation(() => {}))
    fetchMock.mockRejectedValueOnce(failure)
    await expect(testAI(config(), false)).rejects.toThrow('AI_NETWORK: 网络或浏览器限制，无法确定具体原因。请核对 HTTPS、端点及浏览器访问支持，或手工录入。')
    for (const log of logs) expect(log).not.toHaveBeenCalled()
  })
  it.each([
    ['invalid JSON', () => new Response('not json test-only-credential')],
    ['null envelope', () => Response.json(null)],
    ['missing choices', () => Response.json({ error: 'test-only-credential' })],
    ['empty choices', () => Response.json({ choices: [] })],
    ['missing message', () => Response.json({ choices: [{}] })],
    ['empty content', () => response('  ')],
    ['non-string content', () => Response.json({ choices: [{ message: { content: [] } }] })],
    ['oversize content', () => response('x'.repeat(16001))],
    ['echoed key', () => response(`echo ${config().apiKey}`)],
    ['oversize declared body', () => new Response('{}', { headers: { 'content-length': String(128 * 1024 + 1) } })],
    ['oversize streamed body', () => new Response('x'.repeat(128 * 1024 + 1))],
    ['invalid UTF-8', () => new Response(new Uint8Array([0xff]))],
    ['missing response body', () => new Response(null)],
  ])('rejects %s without leaking response details', async (_, makeResponse) => {
    fetchMock.mockResolvedValueOnce(makeResponse())
    const error = await failure(testAI(config(), false))
    expect(error.message).toMatch(/^AI_PARSE:/)
    expect(error.message).not.toContain(config().apiKey)
  })
  it('rejects an escaped echoed key', async () => {
    const settings = config({ apiKey: 'dummy-"quoted"-\\credential' })
    fetchMock.mockResolvedValueOnce(response(JSON.stringify({ name: settings.apiKey })))
    await expect(recognizePackage(settings, png())).rejects.toThrow(/^AI_PARSE:/)
  })
  it.each(['not JSON', 'null', '[]'])('rejects invalid package draft %s', async content => {
    fetchMock.mockResolvedValueOnce(response(content))
    await expect(recognizePackage(config(), png())).rejects.toThrow(/^AI_PARSE:/)
  })
  it.each([
    new Blob([], { type: 'image/png' }), new Blob(['text'], { type: 'text/plain' }),
    new Blob(['not a png'], { type: 'image/png' }),
    new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/png' }),
  ])('rejects invalid or oversized images before fetch', async image => {
    await expect(recognizePackage(config(), image)).rejects.toThrow(/^AI_IMAGE:/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('timeout, cancellation and clear races', () => {
  it.each(['fetch', 'response body'])('times out a stalled %s even when transport ignores abort', async stage => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const late = deferred<Response>()
    let bodyController!: ReadableStreamDefaultController<Uint8Array>
    let bodyCancelled = false
    fetchMock.mockImplementationOnce(() => stage === 'fetch' ? late.promise : Promise.resolve(new Response(new ReadableStream<Uint8Array>({
      start(controller) { bodyController = controller }, cancel() { bodyCancelled = true },
    }))))
    const outcome = failure(testAI(config(), false))
    const signal = request().init.signal!
    await vi.advanceTimersByTimeAsync(29_999)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await outcome).message).toMatch(/^AI_TIMEOUT:/)
    expect(signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    if (stage === 'fetch') late.resolve(response())
    else {
      // A transport ignoring AbortSignal must still release the pending body reader.
      if (!bodyCancelled) bodyController.close()
      expect(bodyCancelled).toBe(true)
    }
    await Promise.resolve()
  })
  it('clears multiple active requests, wipes known inputs, and rejects late package drafts', async () => {
    const late = deferred<Response>()
    fetchMock.mockImplementation(() => late.promise)
    const loaded = await loadAISettings()
    const input = config()
    const text = failure(testAI(loaded, false))
    const image = failure(recognizePackage(input, png()))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await clearAISettings()
    expect((await text).message).toMatch(/^AI_ABORT:/)
    expect((await image).message).toMatch(/^AI_ABORT:/)
    for (const call of fetchMock.mock.calls) expect(call[1]!.signal!.aborted).toBe(true)
    expect(loaded.apiKey).toBe('')
    expect(input.apiKey).toBe('')
    late.resolve(response(JSON.stringify({ name: 'Late draft' })))
    await expect(testAI(config(), false)).rejects.toThrow(/^AI_CONFIG:/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(await settingsTable.count()).toBe(0)
    await saveAISettings(config())
    fetchMock.mockImplementation(async () => response())
    await expect(testAI(await loadAISettings(), false)).resolves.toContain('Text request succeeded')
  })
  it('does not start recognition when cleared during image reading', async () => {
    const image = png()
    const settings = config()
    const bytes = deferred<ArrayBuffer>()
    vi.spyOn(image, 'arrayBuffer').mockReturnValue(bytes.promise)
    const outcome = failure(recognizePackage(settings, image))
    await clearAISettings()
    bytes.resolve(await png().arrayBuffer())
    expect((await outcome).message).toMatch(/^AI_ABORT:/)
    expect(settings.apiKey).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('wipes inputs of queued saves and prevents a clear from resurrecting credentials', async () => {
    const input = config()
    const save = saveAISettings(input)
    const clear = clearAISettings()
    await Promise.all([save, clear])
    expect(input.apiKey).toBe('')
    expect(await settingsTable.count()).toBe(0)
    expect((await loadAISettings()).apiKey).toBe('')
  })
  it('keeps a save explicitly made after clear and serializes it after deletion', async () => {
    const clear = clearAISettings()
    const next = config({ apiKey: 'next-test-only-credential' })
    await Promise.all([clear, saveAISettings(next)])
    expect(await loadAISettings()).toEqual({ ...next, baseUrl: 'https://ai.invalid/gateway/v1' })
    expect((await settingsTable.get('config')).value.apiKey).toBe(next.apiKey)
  })
})

describe('independent credential storage', () => {
  it('persists normalized copies without putting keys into business data or exports; clear preserves coffee records', async () => {
    const input = config({ baseUrl: ' https://ai.invalid/prefix/v1/ ', apiKey: ' test-only-credential ', model: ' multimodal-default ', visionModel: ' vision-override ' })
    await saveAISettings(input)
    expect(input.apiKey).toBe(' test-only-credential ')
    const loaded = await loadAISettings()
    expect(loaded).toEqual(config({ baseUrl: 'https://ai.invalid/prefix/v1', visionModel: 'vision-override' }))
    expect((await settingsTable.get('config')).value).toEqual(loaded)
    loaded.apiKey = 'edited-in-memory'
    expect((await loadAISettings()).apiKey).toBe('test-only-credential')
    const coffee: Coffee = { id: 'coffee', datasetId: 'dataset', revision: 1, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', deletedAt: null, name: 'Saved coffee', roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: '', roast: '', merchantFlavor: '', link: '', notes: '', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null }
    await db.coffees.put(coffee)
    for (const table of db.tables) expect(JSON.stringify(await table.toArray())).not.toContain('test-only-credential')
    for (const blob of [await exportJSON(), await exportCSV()]) expect(await blob.text()).not.toContain('test-only-credential')
    const archive = unzipSync(new Uint8Array(await (await exportBackup()).arrayBuffer()))
    for (const bytes of Object.values(archive)) expect(strFromU8(bytes)).not.toContain('test-only-credential')
    await clearAISettings()
    expect(input.apiKey).toBe('')
    expect(loaded.apiKey).toBe('')
    expect(await settingsTable.count()).toBe(0)
    expect(await db.coffees.get(coffee.id)).toEqual(coffee)
    expect(await db.settings.get('datasetId')).toBeDefined()
  })
})
