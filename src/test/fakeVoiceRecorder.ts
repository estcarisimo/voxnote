import { useState } from 'react'
import type {
  RecorderState,
  Recording,
  VoiceRecorder,
} from '../hooks/useVoiceRecorder'

export const fakeRecording: Recording = {
  blob: new Blob(['opus'], { type: 'audio/webm' }),
  mimeType: 'audio/webm;codecs=opus',
  durationMs: 2500,
  recordedAt: '2026-11-29T17:00:00.000Z',
  url: 'blob:dictation',
}

/**
 * Stands in for useVoiceRecorder in component tests, with no microphone:
 * start records, stop returns `fakeRecording`, discard goes back to idle.
 */
export function useFakeVoiceRecorder(): VoiceRecorder {
  const [state, setState] = useState<RecorderState>({ status: 'idle' })
  return {
    state,
    elapsedMs: 0,
    start: async () => setState({ status: 'recording', startedAt: 0 }),
    stop: async () => {
      setState({ status: 'recorded', recording: fakeRecording })
      return fakeRecording
    },
    discard: () => setState({ status: 'idle' }),
    restore: () => {},
  }
}
