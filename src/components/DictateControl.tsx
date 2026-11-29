import { useEffect, useRef, useState } from 'react'
import type { Transcript } from '../core/annotations'
import { formatDuration } from '../core/recording'
import type { AutoTranscribeState } from '../hooks/useTranscription'
import {
  useVoiceRecorder,
  type Recording,
  type VoiceRecorder,
} from '../hooks/useVoiceRecorder'
import type { TranscribeFn } from './TranscribeDialog'
import './DictateControl.css'

export interface DictateControlProps {
  recorder: VoiceRecorder
  /** Opens the consent dialog, or sends under a standing consent. */
  transcribe: TranscribeFn
  /** The document's standing consent: Stop then sends the take at once. */
  autoTranscribe?: AutoTranscribeState | null
  /** The anchored passage, offered to the provider as a vocabulary hint. */
  quote: string | null
  /**
   * Receives the raw transcript of a new take, never an empty one, and the
   * take itself (its replay URL is revoked right after: keep the blob).
   */
  onTranscript: (transcript: Transcript, take: Recording) => void
  /** True while a take is being recorded or transcribed. */
  onBusyChange?: (busy: boolean) => void
  /** Accessible name of the start button. */
  label?: string
  /** Tooltip of the start button: what happens to the transcript. */
  hint?: string
}

/**
 * Dictation for an existing text box: record a take, stop, and its raw
 * transcript is handed to the caller. Stop opens the same consent dialog as
 * Transcribe… (or sends at once under the document's standing consent), so
 * nothing leaves the device without the disclosure. The take goes to the
 * caller with its transcript, which decides what to keep. A cancelled or
 * failed transcription keeps the take here, to send again or discard.
 */
export function DictateControl({
  recorder,
  transcribe,
  autoTranscribe = null,
  quote,
  onTranscript,
  onBusyChange,
  label = 'Dictate',
  hint = 'Speak instead of typing: the transcript replaces the text in the box',
}: DictateControlProps) {
  const [transcribing, setTranscribing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const controller = useRef<AbortController | null>(null)
  const { state } = recorder

  const busy =
    transcribing ||
    state.status === 'requesting' ||
    state.status === 'recording'
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])

  // Closing the editor cancels a request still running.
  useEffect(() => () => controller.current?.abort(), [])

  async function run(take: Recording, automatic: boolean) {
    const mine = new AbortController()
    controller.current = mine
    setTranscribing(true)
    setError(null)
    try {
      const transcript = await transcribe(
        {
          audio: take.blob,
          mimeType: take.mimeType,
          durationMs: take.durationMs,
          quote,
        },
        { automatic, signal: mine.signal },
      )
      // Null: cancelled in the dialog or here; the take stays on hand.
      if (!transcript || mine.signal.aborted) return
      if (transcript.raw.trim() === '') {
        throw new Error(
          'The transcript came back empty; the text was left as it was',
        )
      }
      onTranscript(transcript, take)
      recorder.discard()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (controller.current === mine) controller.current = null
      setTranscribing(false)
    }
  }

  async function stop() {
    const take = await recorder.stop()
    if (take) await run(take, autoTranscribe?.active === true)
  }

  function cancel() {
    controller.current?.abort()
  }

  function discard() {
    setError(null)
    recorder.discard()
  }

  return (
    <div className="dictate-control">
      {error && (
        <p role="alert" className="dictate-control-error">
          {error}
        </p>
      )}
      <DictateState
        state={state}
        elapsedMs={recorder.elapsedMs}
        transcribing={transcribing}
        autoTranscribe={autoTranscribe}
        label={label}
        hint={hint}
        onStart={() => {
          setError(null)
          void recorder.start()
        }}
        onStop={() => void stop()}
        onSend={(take) => void run(take, false)}
        onCancel={cancel}
        onDiscard={discard}
      />
    </div>
  )
}

/** DictateControl with its own recorder; the microphone opens on tap only. */
export function Dictate(props: Omit<DictateControlProps, 'recorder'>) {
  const recorder = useVoiceRecorder()
  return <DictateControl recorder={recorder} {...props} />
}

function DictateState({
  state,
  elapsedMs,
  transcribing,
  autoTranscribe,
  label,
  hint,
  onStart,
  onStop,
  onSend,
  onCancel,
  onDiscard,
}: {
  state: VoiceRecorder['state']
  elapsedMs: number
  transcribing: boolean
  autoTranscribe: AutoTranscribeState | null
  label: string
  hint: string
  onStart: () => void
  onStop: () => void
  onSend: (take: Recording) => void
  onCancel: () => void
  onDiscard: () => void
}) {
  switch (state.status) {
    case 'idle':
      return (
        <button type="button" aria-label={label} title={hint} onClick={onStart}>
          🎤 Dictate
        </button>
      )
    case 'requesting':
      return (
        <>
          <span aria-live="polite">Waiting for microphone access…</span>
          <button type="button" onClick={onDiscard}>
            Cancel
          </button>
        </>
      )
    case 'recording':
      return (
        <>
          <span className="dictate-control-live" aria-live="polite">
            ● Recording {formatDuration(elapsedMs)}
          </span>
          <button type="button" onClick={onStop}>
            ■ Stop
          </button>
          <span className="dictate-control-note">
            {autoTranscribe?.active
              ? `Stop sends this take to ${autoTranscribe.consent?.host ?? 'the transcription provider'} (auto-transcribe is on).`
              : 'Stop asks before anything is sent.'}
          </span>
        </>
      )
    case 'recorded':
      return transcribing ? (
        <>
          <span aria-live="polite">Transcribing…</span>
          <button type="button" onClick={onCancel}>
            Cancel transcription
          </button>
        </>
      ) : (
        <>
          <span>New take {formatDuration(state.recording.durationMs)}</span>
          <button type="button" onClick={() => onSend(state.recording)}>
            Transcribe…
          </button>
          <button type="button" onClick={onDiscard}>
            Discard take
          </button>
        </>
      )
    case 'error':
      return (
        <>
          <p role="alert" className="dictate-control-error">
            {state.message}
          </p>
          <button type="button" onClick={onDiscard}>
            Dismiss
          </button>
        </>
      )
  }
}
