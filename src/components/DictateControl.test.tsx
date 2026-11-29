import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Transcript } from '../core/annotations'
import type { AutoTranscribeState } from '../hooks/useTranscription'
import type { Recording, VoiceRecorder } from '../hooks/useVoiceRecorder'
import { DictateControl } from './DictateControl'
import type { TranscribeFn } from './TranscribeDialog'

const take: Recording = {
  blob: new Blob(['audio'], { type: 'audio/webm' }),
  mimeType: 'audio/webm',
  durationMs: 4_000,
  recordedAt: '2026-11-29T17:00:00.000Z',
  url: 'blob:take',
}

const transcript: Transcript = {
  raw: 'The bound in section 3 needs a citation',
  provider: 'openai/gpt-4o-transcribe',
  transcribedAt: '2026-11-29T17:00:05.000Z',
}

function recorderWith(state: VoiceRecorder['state']): VoiceRecorder {
  return {
    state,
    elapsedMs: 0,
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => take),
    discard: vi.fn(),
    restore: vi.fn(),
  }
}

const autoOn: AutoTranscribeState = {
  active: true,
  consent: null,
  revoke: () => {},
}

describe('DictateControl', () => {
  it('starts the microphone only on tap', () => {
    const recorder = recorderWith({ status: 'idle' })
    render(
      <DictateControl
        recorder={recorder}
        transcribe={vi.fn<TranscribeFn>()}
        quote={null}
        onTranscript={() => {}}
        label="Dictate the comment"
      />,
    )
    expect(recorder.start).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Dictate the comment' }))
    expect(recorder.start).toHaveBeenCalledOnce()
  })

  it('stops, asks for consent through transcribe, and hands over the text', async () => {
    const recorder = recorderWith({ status: 'recording', startedAt: 0 })
    const transcribe = vi.fn<TranscribeFn>(async () => transcript)
    const onTranscript = vi.fn()
    const onBusyChange = vi.fn()
    render(
      <DictateControl
        recorder={recorder}
        transcribe={transcribe}
        quote="quoted words"
        onTranscript={onTranscript}
        onBusyChange={onBusyChange}
      />,
    )
    expect(onBusyChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByText('Stop asks before anything is sent.')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '■ Stop' }))
    })
    expect(transcribe).toHaveBeenCalledWith(
      {
        audio: take.blob,
        mimeType: 'audio/webm',
        durationMs: 4_000,
        quote: 'quoted words',
      },
      expect.objectContaining({ automatic: false }),
    )
    expect(onTranscript).toHaveBeenCalledWith(transcript, take)
    // The take was only input: it is dropped once its text arrived.
    expect(recorder.discard).toHaveBeenCalledOnce()
  })

  it('sends at once under the standing consent and says so while recording', async () => {
    const recorder = recorderWith({ status: 'recording', startedAt: 0 })
    const transcribe = vi.fn<TranscribeFn>(async () => transcript)
    render(
      <DictateControl
        recorder={recorder}
        transcribe={transcribe}
        autoTranscribe={autoOn}
        quote={null}
        onTranscript={() => {}}
      />,
    )
    expect(screen.getByText(/auto-transcribe is on/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '■ Stop' }))
    })
    expect(transcribe).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ automatic: true }),
    )
  })

  it('keeps the take when the dialog is cancelled, to send again', async () => {
    const recorder = recorderWith({ status: 'recorded', recording: take })
    const transcribe = vi
      .fn<TranscribeFn>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(transcript)
    const onTranscript = vi.fn()
    render(
      <DictateControl
        recorder={recorder}
        transcribe={transcribe}
        quote={null}
        onTranscript={onTranscript}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    })
    expect(onTranscript).not.toHaveBeenCalled()
    expect(recorder.discard).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    })
    expect(onTranscript).toHaveBeenCalledWith(transcript, take)
  })

  it('shows a failed or empty transcription and leaves the text alone', async () => {
    const recorder = recorderWith({ status: 'recorded', recording: take })
    const transcribe = vi
      .fn<TranscribeFn>()
      .mockRejectedValueOnce(new Error('401 from the provider'))
      .mockResolvedValueOnce({ ...transcript, raw: '  ' })
    const onTranscript = vi.fn()
    render(
      <DictateControl
        recorder={recorder}
        transcribe={transcribe}
        quote={null}
        onTranscript={onTranscript}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    })
    expect(screen.getByRole('alert').textContent).toBe('401 from the provider')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    })
    expect(screen.getByRole('alert').textContent).toMatch(/came back empty/)
    expect(onTranscript).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Discard take' }))
    expect(recorder.discard).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('cancels a transcription in flight, and on unmount', async () => {
    const recorder = recorderWith({ status: 'recorded', recording: take })
    const signals: AbortSignal[] = []
    const transcribe = vi.fn<TranscribeFn>(
      (_input, options) =>
        new Promise((resolve) => {
          const signal = options?.signal
          if (signal) {
            signals.push(signal)
            signal.addEventListener('abort', () => resolve(null))
          }
        }),
    )
    const { unmount } = render(
      <DictateControl
        recorder={recorder}
        transcribe={transcribe}
        quote={null}
        onTranscript={() => {}}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel transcription' }),
      )
    })
    expect(signals[0]?.aborted).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Transcribe…' }))
    unmount()
    expect(signals[1]?.aborted).toBe(true)
  })

  it('shows microphone errors and lets them be dismissed', () => {
    const recorder = recorderWith({
      status: 'error',
      message: 'Permission denied',
    })
    render(
      <DictateControl
        recorder={recorder}
        transcribe={vi.fn<TranscribeFn>()}
        quote={null}
        onTranscript={() => {}}
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe('Permission denied')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(recorder.discard).toHaveBeenCalledOnce()
  })
})
