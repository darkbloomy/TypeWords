import { onMounted, watchEffect } from 'vue'
import { useSettingStore } from '../stores/setting'
import { useBaseStore } from '../stores/base'
import { useRuntimeStore } from '../stores/runtime'
import { ref } from 'vue'

import { ENV, PronunciationApi, SoundFileOptions } from '../config/env'
import { withAppBaseURL } from '../utils/base-url'
import { Toast } from '@/base'

/**
 * 获取当前浏览器的 OS+浏览器 组合 key，用于 ttsVoiceMap 的索引
 * 返回如 "mac+chrome" / "windows+edge" / "ios+safari" 等固定组合
 */
export function getBrowserKey(): string {
  if (typeof navigator === 'undefined') return 'unknown+unknown'
  const ua = navigator.userAgent

  let os = 'unknown'
  if (/iPad|iPhone|iPod/.test(ua)) {
    os = 'ios'
  } else if (/Android/.test(ua)) {
    os = 'android'
  } else if (/Macintosh|Mac OS X/.test(ua)) {
    os = 'mac'
  } else if (/Windows/.test(ua)) {
    os = 'windows'
  } else if (/Linux/.test(ua)) {
    os = 'linux'
  }

  let browser = 'unknown'
  if (/Edg\//.test(ua)) {
    browser = 'edge'
  } else if (/OPR\/|Opera/.test(ua)) {
    browser = 'opera'
  } else if (/Chrome\//.test(ua)) {
    browser = 'chrome'
  } else if (/Firefox\//.test(ua)) {
    browser = 'firefox'
  } else if (/Safari\//.test(ua)) {
    browser = 'safari'
  }

  return `${os}+${browser}`
}

export function useSound(audioSrcList?: string[], audioFileLength?: number) {
  let audioList = ref<HTMLAudioElement[]>([])
  let audioLength = ref(1)
  let index = ref(0)

  onMounted(() => {
    if (audioSrcList) setAudio(audioSrcList, audioFileLength)
  })

  //这里同一个音频弄好几份是为了快速打字是，可同时发音
  function setAudio(audioSrcList2: string[], audioFileLength2?: number) {
    //@ts-ignore
    if (import.meta.server) return
    if (audioFileLength2) audioLength.value = audioFileLength2
    audioList.value = []
    for (let i = 0; i < audioLength.value; i++) {
      audioSrcList2.map(src => audioList.value.push(new Audio(ENV.RESOURCE_URL + src)))
    }
    index.value = 0
  }

  function play(volume: number = 100) {
    index.value++
    if (audioList.value.length > 1 && audioList.value.length !== audioLength.value) {
      let htmlAudioElement = audioList.value[index.value % audioList.value.length]
      if (htmlAudioElement) {
        htmlAudioElement.volume = volume / 100
        void htmlAudioElement.play().catch(() => {})
      }
    } else {
      let htmlAudioElement1 = audioList.value[index.value % audioLength.value]
      if (htmlAudioElement1) {
        htmlAudioElement1.volume = volume / 100
        void htmlAudioElement1.play().catch(() => {})
      }
    }
  }

  return { play, setAudio }
}

let keyboardPlayFn: ((volume: number) => void) | null = null
export function usePlayKeyboardAudio() {
  const settingStore = useSettingStore()

  if (!keyboardPlayFn) {
    const { play, setAudio } = useSound()

    watchEffect(() => {
      if (!settingStore.keyboardSound) return
      if (!SoundFileOptions.find(v => v.label === settingStore.keyboardSoundFile)) {
        settingStore.keyboardSoundFile = '机械键盘2'
      }
      let urlList = getAudioFileUrl(settingStore.keyboardSoundFile)
      setAudio(urlList, urlList.length === 1 ? 4 : 1)
    })

    keyboardPlayFn = play
  }

  function playAudio() {
    if (settingStore.keyboardSound) {
      keyboardPlayFn!(settingStore.keyboardSoundVolume)
    }
  }

  return playAudio
}

let playBeep = null
export function usePlayBeep() {
  const settingStore = useSettingStore()
  if (!playBeep) {
    const { play } = useSound([`/sound/beep.wav`], 1)
    playBeep = play
  }

  function playAudio() {
    if (settingStore.effectSound) {
      playBeep(settingStore.effectSoundVolume)
    }
  }

  return playAudio
}

export function usePlayCorrect() {
  const settingStore = useSettingStore()
  const { play } = useSound([`/sound/correct.wav`], 1)

  function playAudio() {
    if (settingStore.effectSound) {
      play(settingStore.effectSoundVolume)
    }
  }

  return playAudio
}

const activeWordPlayCountMap = new Map<string, number>()
let resetWordPlayCountTimer = -1

export function resetActiveWordPlayCount(word: string) {
  if (!word) return
  activeWordPlayCountMap.delete(word.trim().toLowerCase())
}

let cachedWordAudio: HTMLAudioElement | null = null
let cachedTtsAudio: HTMLAudioElement | null = null
let wordPlaybackGeneration = 0
let ttsPlaybackGeneration = 0

function getCachedWordAudio(): HTMLAudioElement | null {
  if (!cachedWordAudio && typeof Audio !== 'undefined') {
    cachedWordAudio = new Audio()
  }
  return cachedWordAudio
}

function getCachedTtsAudio(): HTMLAudioElement | null {
  if (!cachedTtsAudio && typeof Audio !== 'undefined') {
    cachedTtsAudio = new Audio()
  }
  return cachedTtsAudio
}

function stopAudioElement(audio: HTMLAudioElement | null) {
  if (!audio) return
  audio.onended = null
  audio.onerror = null
  audio.onplay = null
  audio.pause()
  audio.currentTime = 0
}

function getGermanTtsUrl(text: string): string {
  return withAppBaseURL(`/api/tts?lang=de&text=${encodeURIComponent(text)}`)
}

export function cancelWordPracticeAudio() {
  wordPlaybackGeneration++
  ttsPlaybackGeneration++
  if (typeof speechSynthesis !== 'undefined') {
    speechSynthesis.pause()
    speechSynthesis.cancel()
  }
  stopAudioElement(getCachedWordAudio())
  stopAudioElement(getCachedTtsAudio())
}

function getCurrentDictLanguage(): string {
  const baseStore = useBaseStore()
  const runtimeStore = useRuntimeStore()
  const pathname = typeof window !== 'undefined' ? window.location.pathname : ''
  const editLang = runtimeStore.editDict?.id ? runtimeStore.editDict.language : ''
  const studyLang = baseStore.sdict?.id ? baseStore.sdict.language : ''

  if (/(^|\/)dict(\/|$)/.test(pathname)) {
    return editLang || studyLang || 'en'
  }

  const routeMatch = pathname.match(/(?:^|\/)(?:practice-words|words-test)\/([^/]+)/)
  if (routeMatch?.[1]) {
    let routeDictId = routeMatch[1]
    try {
      routeDictId = decodeURIComponent(routeMatch[1])
    } catch {}
    const matched = baseStore.word.bookList.find(
      v => String(v.id) === routeDictId || String(v.enName) === routeDictId
    )
    if (matched?.language) return matched.language
  }

  return studyLang || editLang || 'en'
}

export function usePlayWordAudio() {
  const settingStore = useSettingStore()
  const ttsPlay = useTTsPlayAudio()

  onMounted(() => {
    // @ts-ignore SSR guard
    if (import.meta.server) return
    getCachedWordAudio()
  })

  function playAudio(word: string, handle: boolean = true, onEnd?: () => void, onPlay?: () => void) {
    const wordAudio = getCachedWordAudio()
    if (!word || !wordAudio) return
    cancelWordPracticeAudio()
    const generation = ++wordPlaybackGeneration
    let playbackRate = settingStore.wordSoundSpeed
    if (handle) {
      const key = word.trim().toLowerCase()
      const count = activeWordPlayCountMap.get(key) ?? 0
      if (count % 3 !== 0) {
        playbackRate = playbackRate * 0.75
        Toast.success('0.75倍速播放')
      } else {
        Toast.closeAll()
      }
      activeWordPlayCountMap.set(key, count + 1)

      //5秒后重置，以免隔了很久播放，还是0.75倍
      clearTimeout(resetWordPlayCountTimer)
      resetWordPlayCountTimer = setTimeout(() => {
        activeWordPlayCountMap.set(key, 0)
      }, 5000)
    }
    // console.log('playAudio-handle', handle, playbackRate)
    const isGerman = getCurrentDictLanguage() === 'de'
    let url = `${PronunciationApi}${word}&type=2`
    if (isGerman) {
      url = getGermanTtsUrl(word)
    } else if (settingStore.soundType === 'uk') {
      url = `${PronunciationApi}${word}&type=1`
    }
    let onended = () => {
      if (generation !== wordPlaybackGeneration) return
      onEnd?.()
    }
    let fallbackTriggered = false
    const fallbackToTts = () => {
      if (fallbackTriggered || generation !== wordPlaybackGeneration) return
      fallbackTriggered = true
      wordAudio.onerror = null
      wordAudio.onended = null
      wordAudio.onplay = null
      ttsPlay(word, {
        lang: isGerman ? 'de-DE' : undefined,
        rate: playbackRate,
        volume: settingStore.wordSoundVolume / 100,
        skipRemote: true,
        onPlay,
        onEnd: onended,
      })
    }
    wordAudio.onended = onended
    wordAudio.onplay = () => {
      if (generation !== wordPlaybackGeneration) return
      onPlay?.()
    }
    wordAudio.onerror = fallbackToTts
    wordAudio.src = url
    wordAudio.volume = settingStore.wordSoundVolume / 100
    wordAudio.playbackRate = playbackRate
    void wordAudio.play().catch((err: any) => {
      if (generation !== wordPlaybackGeneration) return
      if (err?.name === 'AbortError' || err?.name === 'NotAllowedError') return
      fallbackToTts()
    })
  }

  return playAudio
}

function normalizeVoiceLang(lang?: string): string {
  return (lang ?? '').replace(/_/g, '-').toLowerCase()
}

function getVoicesAsync(targetLang?: string): Promise<SpeechSynthesisVoice[]> {
  return new Promise(resolve => {
    const targetPrefix = targetLang ? normalizeVoiceLang(targetLang).split('-')[0] : ''
    const hasExpectedVoices = (list: SpeechSynthesisVoice[]) => {
      if (!list.length) return false
      if (!targetPrefix) return true
      return list.some(v => normalizeVoiceLang(v.lang).startsWith(targetPrefix))
    }

    const initial = speechSynthesis.getVoices()
    if (hasExpectedVoices(initial)) return resolve(initial)

    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged)
      resolve(speechSynthesis.getVoices())
    }
    const onVoicesChanged = () => {
      const updated = speechSynthesis.getVoices()
      if (hasExpectedVoices(updated)) finish()
    }
    const timer = setTimeout(finish, 800)
    speechSynthesis.addEventListener('voiceschanged', onVoicesChanged)
  })
}

export interface TTsPlayOptions {
  rate?: number
  volume?: number
  pitch?: number
  lang?: string
  skipRemote?: boolean
  onPlay?: () => void
  onEnd?: () => void
}

export function useTTsPlayAudio() {
  const settingStore = useSettingStore()

  function play(text: string, options: TTsPlayOptions = {}) {
    if (!text) return
    const generation = ++ttsPlaybackGeneration
    stopAudioElement(getCachedTtsAudio())
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.cancel() // 防止 Chrome 队列卡死
    }
    const targetLang = options.lang ?? (getCurrentDictLanguage() === 'de' ? 'de-DE' : 'en-US')
    const playViaWebSpeech = () => {
      if (generation !== ttsPlaybackGeneration) return
      if (typeof speechSynthesis === 'undefined') {
        options.onEnd?.()
        return
      }
      let msg = new SpeechSynthesisUtterance(text)
      msg.rate = options.rate ?? settingStore.wordSoundSpeed
      msg.volume = options.volume ?? settingStore.wordSoundVolume / 100
      msg.pitch = options.pitch ?? 1
      msg.lang = targetLang
      msg.onstart = () => {
        if (generation !== ttsPlaybackGeneration) return
        options.onPlay?.()
      }
      msg.onend = () => {
        if (generation !== ttsPlaybackGeneration) return
        options.onEnd?.()
      }
      msg.onerror = () => {
        if (generation !== ttsPlaybackGeneration) return
        options.onEnd?.()
      }
      getVoicesAsync(targetLang).then((voices: SpeechSynthesisVoice[]) => {
        if (generation !== ttsPlaybackGeneration) return
        if (normalizeVoiceLang(targetLang).startsWith('de')) {
          msg.lang = 'de-DE'
          const deVoices = voices.filter(v => normalizeVoiceLang(v.lang).startsWith('de'))
          if (deVoices.length) {
            msg.voice =
              deVoices.find(v => normalizeVoiceLang(v.lang) === 'de-de' && !v.localService) ??
              deVoices.find(v => normalizeVoiceLang(v.lang) === 'de-de') ??
              deVoices[0]
          }
          if (speechSynthesis.paused) speechSynthesis.resume()
          speechSynthesis.speak(msg)
          return
        }
        // 优先使用用户在当前浏览器配置的声色
        const browserKey = getBrowserKey()
        const savedVoiceName = settingStore?.ttsVoiceMap?.find(v => v.key === browserKey)?.voice
        if (savedVoiceName) {
          const savedVoice = voices.find(v => v.name === savedVoiceName)
          if (savedVoice) {
            msg.voice = savedVoice
            speechSynthesis.speak(msg)
            return
          }
        }
        // 回退：优先找 Emma / US，否则取第一个英文声色
        let voiceList = voices.filter(v => v.lang === 'en-US')
        if (voiceList && voiceList.length) {
          msg.voice = voiceList.find(v => v.name.includes('US') || v.name.includes('Emma')) ?? voiceList[0]
        }
        speechSynthesis.speak(msg)
      })
    }

    if (!options.skipRemote && normalizeVoiceLang(targetLang).startsWith('de')) {
      const ttsAudio = getCachedTtsAudio()
      if (ttsAudio) {
        let fallbackTriggered = false
        const fallbackToSpeech = () => {
          if (fallbackTriggered || generation !== ttsPlaybackGeneration) return
          fallbackTriggered = true
          ttsAudio.onerror = null
          ttsAudio.onended = null
          ttsAudio.onplay = null
          playViaWebSpeech()
        }
        ttsAudio.onplay = () => {
          if (generation !== ttsPlaybackGeneration) return
          options.onPlay?.()
        }
        ttsAudio.onended = () => {
          if (generation !== ttsPlaybackGeneration) return
          options.onEnd?.()
        }
        ttsAudio.onerror = fallbackToSpeech
        ttsAudio.src = getGermanTtsUrl(text)
        ttsAudio.volume = options.volume ?? settingStore.wordSoundVolume / 100
        ttsAudio.playbackRate = options.rate ?? settingStore.wordSoundSpeed
        void ttsAudio.play().catch((err: any) => {
          if (generation !== ttsPlaybackGeneration || err?.name === 'AbortError') return
          if (err?.name === 'NotAllowedError') {
            options.onEnd?.()
            return
          }
          fallbackToSpeech()
        })
        return
      }
    }

    playViaWebSpeech()
  }

  return play
}

export function usePlayAudio(url: string) {
  void new Audio(url).play().catch(() => {})
}

export function getAudioFileUrl(name: string) {
  if (name === '机械键盘') {
    return [
      `/sound/key-sounds/jixie/机械0.mp3`,
      `/sound/key-sounds/jixie/机械1.mp3`,
      `/sound/key-sounds/jixie/机械2.mp3`,
      `/sound/key-sounds/jixie/机械3.mp3`,
    ]
  } else {
    return [`/sound/key-sounds/${name}.mp3`]
  }
}
