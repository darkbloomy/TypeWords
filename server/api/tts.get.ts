import { createError, defineEventHandler, getQuery, setHeader } from 'h3'

const ALLOWED_LANGS = new Set(['de', 'de-DE'])

export default defineEventHandler(async event => {
  const query = getQuery(event)
  const text = typeof query.text === 'string' ? query.text.trim() : ''
  const lang = typeof query.lang === 'string' && ALLOWED_LANGS.has(query.lang) ? query.lang : 'de'

  if (!text || text.length > 200) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid TTS text' })
  }

  const upstreamUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(text)}`
  let response: Response
  try {
    response = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Upstream TTS failed' })
  }

  if (!response.ok) {
    throw createError({ statusCode: response.status || 502, statusMessage: 'Upstream TTS failed' })
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (!contentType.startsWith('audio/')) {
    throw createError({ statusCode: 502, statusMessage: 'Invalid upstream TTS content type' })
  }

  const audioBuffer = new Uint8Array(await response.arrayBuffer())
  setHeader(event, 'Content-Type', 'audio/mpeg')
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Cache-Control', 'public, max-age=86400')
  return audioBuffer
})
