/** Talking instead of typing: it listens until the user pauses, sends what was said, reads the answer aloud and listens again. */
import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.ts'
import type { OpenedConversation } from '../live/conversation.ts'
import { errorText } from '../ui/Empty.tsx'
import { Icon } from '../ui/Icon.tsx'
import { useModal } from '../ui/useModal.ts'
import { Avatar, type Mood } from './Avatar.tsx'
import { madeIn } from './media.ts'
import css from './VoiceChat.module.css'

type Phase = 'starting' | 'listening' | 'writing' | 'thinking' | 'speaking' | 'paused'
const WORDS: Record<Phase, string> = { starting: 'One moment…', listening: 'Listening', writing: 'Got it…', thinking: 'Thinking', speaking: 'Speaking. Tap to interrupt', paused: 'Paused. Tap to talk' }
const MOODS: Record<Phase, Mood> = { starting: 'idle', listening: 'waiting', writing: 'thinking', thinking: 'thinking', speaking: 'writing', paused: 'idle' }
/** How loud speech is at least, how long a pause ends it, and when to give up on silence. */
const LOUD = 0.018, PAUSE_MS = 1300, SILENCE_MS = 25_000, LONGEST_MS = 90_000

export function VoiceChat({ agentId, id, name, open, answer, onClose }: { agentId: string; id: string; name: string; open: OpenedConversation; /** The newest stored answer. */ answer: { id: string; text: string } | undefined; onClose: () => void }) {
  const dialog = useModal(), [phase, set] = useState<Phase>('starting'), [problem, tell] = useState(''), [said, show] = useState(''), ring = useRef<HTMLDivElement>(null)
  const now = useRef<{ stop: () => void }>(null), sent = useRef<{ before: string | undefined; seen: boolean }>(null), gone = useRef(false)
  const pause = (why = '') => { now.current?.stop(); now.current = null; tell(why); set('paused') }

  const listen = async () => {
    now.current?.stop(); tell(''); set('starting')
    if (!navigator.mediaDevices || !('MediaRecorder' in window)) return pause('This browser only allows the microphone on a secure address (https) or on this computer itself.')
    let sound: MediaStream
    try { sound = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }) } catch { return pause('The microphone is not available. Allow it for this page in the browser.') }
    const close = () => { for (const t of sound.getTracks()) t.stop() }
    if (gone.current) return close()
    const recorder = new MediaRecorder(sound), parts: Blob[] = [], audio = new AudioContext(), meter = audio.createAnalyser(), wave = new Float32Array(1024)
    meter.fftSize = 1024; audio.createMediaStreamSource(sound).connect(meter)
    let keep = false, spoke = 0, frame = 0
    const began = performance.now(), end = (send: boolean) => { keep = send; cancelAnimationFrame(frame); void audio.close().catch(() => {}); if (recorder.state === 'recording') recorder.stop(); close(); ring.current?.style.setProperty('--loud', '0') }
    const hear = () => {
      meter.getFloatTimeDomainData(wave)
      const loud = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length), t = performance.now()
      ring.current?.style.setProperty('--loud', String(Math.min(1, loud * 9)))
      if (loud > LOUD) spoke = t
      if (spoke ? t - spoke > PAUSE_MS || t - began > LONGEST_MS : t - began > SILENCE_MS) { now.current = null; end(spoke > 0); if (!spoke) pause() } else frame = requestAnimationFrame(hear)
    }
    recorder.ondataavailable = e => parts.push(e.data)
    recorder.onstop = () => { if (keep && !gone.current) void send(new Blob(parts, { type: recorder.mimeType || 'audio/webm' })) }
    now.current = { stop: () => end(false) }
    recorder.start(); set('listening'); hear()
  }
  const send = async (sound: Blob) => {
    set('writing')
    try {
      const text = (await api.transcribe(sound)).trim()
      if (gone.current) return
      if (!text) return void listen()
      show(text); sent.current = { before: answer?.id, seen: false }; set('thinking')
      await api.send(agentId, id, { requestId: crypto.randomUUID(), text, attachmentIds: [] })
    } catch (error) { sent.current = null; if (!gone.current) pause(errorText(error)) }
  }
  const speak = async (text: string) => {
    const words = madeIn(text).text.trim()
    show(words)
    if (!words) return void listen()
    try {
      const { sound } = await api.speak(words)
      if (gone.current) return
      const audio = new Audio(sound)
      now.current = { stop: () => { audio.onended = null; audio.pause() } }
      audio.onended = () => { now.current = null; void listen() }
      await audio.play(); set('speaking')
    } catch (error) { if (!gone.current) pause(errorText(error)) }
  }

  const begin = useRef(listen); begin.current = listen
  useEffect(() => { gone.current = false; const first = setTimeout(() => void begin.current(), 0); return () => { clearTimeout(first); gone.current = true; now.current?.stop() } }, [])
  // The answer is read aloud once its turn is over. The stored one stands in when the live one is already gone.
  useEffect(() => {
    const mine = sent.current, running = open.state?.running
    if (!mine || phase !== 'thinking') return
    if (running || open.finishing) mine.seen = true
    if (running || !mine.seen) return
    const text = open.finishing?.text ?? (answer && answer.id !== mine.before ? answer.text : undefined)
    if (open.failure) { sent.current = null; pause(`${name} could not answer. Close this to see why.`) } else if (text !== undefined) { sent.current = null; void speak(text) }
  })
  const waiting = phase === 'thinking' && !!(open.state?.decisions.length || open.state?.connect)
  const press = () => { if (phase === 'listening') pause(); else if (phase === 'speaking' || phase === 'paused') void listen() }
  return (
    <dialog ref={dialog} className={css.voice} aria-label={`Voice chat with ${name}`} onCancel={e => { e.preventDefault(); onClose() }}>
      <button type="button" className={css.face} aria-label={phase === 'listening' ? 'Pause' : 'Talk'} onClick={press}><div ref={ring} className={css.ring} data-phase={phase}><Avatar id={agentId} size={132} mood={MOODS[phase]} /></div></button>
      <p className={css.state} role="status">{waiting ? `${name} needs your answer in the chat` : WORDS[phase]}</p>
      {problem ? <p className={css.problem} role="alert">{problem}</p> : <p className={css.said}>{said}</p>}
      <div className={css.buttons}>
        <button type="button" aria-label={phase === 'paused' ? 'Talk' : 'Pause'} title={phase === 'paused' ? 'Talk' : 'Pause'} disabled={phase === 'starting' || phase === 'writing' || phase === 'thinking'} onClick={() => phase === 'paused' ? void listen() : pause()}><Icon name={phase === 'paused' ? 'mic' : 'stop'} size={20} /></button>
        <button type="button" data-end aria-label="End voice chat" title="End voice chat" onClick={onClose}><Icon name="close" size={20} /></button>
      </div>
    </dialog>
  )
}
