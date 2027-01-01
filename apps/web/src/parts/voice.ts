/** Speaking instead of typing, and listening instead of reading. Hermes turns sound into words and back, with the voice services it is set up for. */
import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.ts'
import { errorText } from '../ui/Empty.tsx'

const LONGEST_MS = 120_000
/** Press once to speak, once more to stop. The words come back as text, so that the user reads them before anything is sent. */
export function useDictation(write: (words: string) => void) {
  const [state, set] = useState<'off' | 'listening' | 'writing'>('off'), [problem, tell] = useState(''), recorder = useRef<MediaRecorder>(null), gone = useRef(false), last = useRef(write)
  last.current = write
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (recorder.current?.state === 'recording') recorder.current.stop() } }, [])
  const listen = async () => {
    tell('')
    if (!navigator.mediaDevices || !('MediaRecorder' in window)) return tell('This browser only allows the microphone on a secure address (https) or on this computer itself.')
    let sound: MediaStream
    try { sound = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { return tell('The microphone is not available. Allow it for this page in the browser.') }
    const r = recorder.current = new MediaRecorder(sound), parts: Blob[] = [], end = setTimeout(() => r.state === 'recording' && r.stop(), LONGEST_MS)
    r.ondataavailable = e => parts.push(e.data)
    r.onstop = async () => {
      clearTimeout(end); for (const t of sound.getTracks()) t.stop()
      if (gone.current) return
      set('writing')
      try { const words = (await api.transcribe(new Blob(parts, { type: r.mimeType || 'audio/webm' }))).trim(); if (!gone.current) { if (words) last.current(words); else tell('Nothing was heard.') } } catch (error) { if (!gone.current) tell(errorText(error)) }
      if (!gone.current) set('off')
    }
    if (gone.current) { for (const t of sound.getTracks()) t.stop(); return }
    r.start(); set('listening')
  }
  return { state, problem, press: () => { if (state === 'listening') recorder.current!.stop(); else if (state === 'off') void listen() } }
}

let playing: { audio: HTMLAudioElement; done: () => void } | undefined
const hush = () => { playing?.audio.pause(); playing?.done(); playing = undefined }
/** Reads one message aloud. A second press, or another message, ends it. */
export function useReadAloud(text: string) {
  const [state, set] = useState<'off' | 'loading' | 'playing'>('off'), [problem, tell] = useState(''), mine = useRef(0)
  useEffect(() => () => { mine.current = -1 }, [])
  const press = async () => {
    if (state !== 'off') { mine.current++; if (state === 'playing') hush(); set('off'); return }
    hush(); tell(''); set('loading'); const n = ++mine.current, over = () => { if (mine.current === n) set('off') }
    try {
      const { sound } = await api.speak(text); if (mine.current !== n) return
      const audio = new Audio(sound); playing = { audio, done: over }; audio.onended = hush; audio.onerror = hush; await audio.play(); set('playing')
    } catch (error) { if (mine.current === n) { tell(errorText(error)); over() } }
  }
  return { state, problem, press: () => void press() }
}
