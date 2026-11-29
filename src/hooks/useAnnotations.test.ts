// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  createHighlight,
  type Annotation,
  type TextAnchor,
} from '../core/annotations'
import type { AnnotationStore, AudioRecord } from '../core/store'
import { useAnnotations } from './useAnnotations'

// An in-memory store: this test is about React state, not IndexedDB.
vi.mock('../core/store', () => ({
  openAnnotationStore: async (): Promise<AnnotationStore> => {
    const rows = new Map<string, Annotation>()
    const audio = new Map<string, AudioRecord>()
    return {
      list: async (documentId) =>
        [...rows.values()].filter((a) => a.documentId === documentId),
      put: async (annotation, record) => {
        rows.set(annotation.id, annotation)
        if (record) audio.set(record.id, record)
      },
      putMany: async (annotations) => {
        for (const a of annotations) rows.set(a.id, a)
      },
      nameDocument: async () => {},
      listDocuments: async () => [],
      getAudio: async (id) => audio.get(id) ?? null,
      delete: async (id) => {
        rows.delete(id)
      },
      close: () => {},
    }
  },
}))

const anchor: TextAnchor = {
  type: 'text',
  page: 1,
  quote: 'q',
  rects: [{ x: 0, y: 0, width: 1, height: 1 }],
}

describe('useAnnotations', () => {
  it('attaches a transcript to a note saved a moment ago, even through the previous render’s callbacks', async () => {
    const { result } = renderHook(() => useAnnotations('doc-a'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    // Callbacks from before the save, as a transcript arriving early holds.
    const before = result.current
    const transcript = {
      raw: 'llegó antes del render',
      provider: 'openai/gpt-transcribe',
      transcribedAt: '2026-10-30T10:00:04.000Z',
    }
    await act(async () => {
      const note = await before.addNote({
        kind: 'comment',
        anchor,
        body: '',
        voice: {
          mimeType: 'audio/webm',
          durationMs: 1000,
          recordedAt: '2026-10-30T10:00:00.000Z',
        },
        audio: new Blob(['opus'], { type: 'audio/webm' }),
      })
      const updated = await before.setTranscript(note.id, transcript)
      expect(updated.body).toBe('llegó antes del render')
    })
    expect(result.current.annotations).toHaveLength(1)
    const [saved] = result.current.annotations
    expect(saved.kind === 'comment' && saved.voice?.transcript).toEqual(
      transcript,
    )
  })

  it('runs writes one at a time, so an edit and a late transcript both survive', async () => {
    const { result } = renderHook(() => useAnnotations('doc-a'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    let noteId = ''
    await act(async () => {
      const note = await result.current.addNote({
        kind: 'comment',
        anchor,
        body: '',
        voice: {
          mimeType: 'audio/webm',
          durationMs: 1000,
          recordedAt: '2026-10-30T10:00:00.000Z',
        },
        audio: new Blob(['opus'], { type: 'audio/webm' }),
      })
      noteId = note.id
    })
    const transcript = {
      raw: 'texto crudo',
      provider: 'openai/gpt-transcribe',
      transcribedAt: '2026-10-30T10:00:04.000Z',
    }
    const same = result.current
    await act(async () => {
      // Both start from the same render, as an edit racing a delivery would.
      await Promise.all([
        same.setTranscript(noteId, transcript),
        same.updateBody(noteId, 'my own words'),
      ])
    })
    const [saved] = result.current.annotations
    expect(saved.kind === 'comment' && saved.body).toBe('my own words')
    expect(saved.kind === 'comment' && saved.voice?.transcript).toEqual(
      transcript,
    )
  })

  it('replaces a note’s recording with a new take and its transcript', async () => {
    const { result } = renderHook(() => useAnnotations('doc-a'))
    await waitFor(() => expect(result.current.ready).toBe(true))
    const retake = {
      mimeType: 'audio/mp4',
      durationMs: 2000,
      recordedAt: '2026-11-29T17:00:00.000Z',
      transcript: {
        raw: 'a new take',
        provider: 'openai/gpt-transcribe',
        transcribedAt: '2026-11-29T17:00:03.000Z',
      },
    }
    const newAudio = new Blob(['mp4'], { type: 'audio/mp4' })
    await act(async () => {
      const note = await result.current.addNote({
        kind: 'comment',
        anchor,
        body: 'old words',
        voice: {
          mimeType: 'audio/webm',
          durationMs: 1000,
          recordedAt: '2026-11-29T16:00:00.000Z',
        },
        audio: new Blob(['opus'], { type: 'audio/webm' }),
      })
      await result.current.replaceRecording(note.id, {
        voice: retake,
        audio: newAudio,
        body: 'A new take.',
      })
    })
    const [saved] = result.current.annotations
    expect(saved.kind === 'comment' && saved.voice).toEqual(retake)
    expect(saved.kind === 'comment' && saved.body).toBe('A new take.')
    expect(await result.current.getAudio(saved.id)).toBe(newAudio)
  })

  it('reloads the list after an import written through writeAndReload', async () => {
    const { result } = renderHook(() =>
      useAnnotations('doc-b', { name: 'b.pdf', kind: 'pdf' }),
    )
    await waitFor(() => expect(result.current.ready).toBe(true))
    const imported = createHighlight({ documentId: 'doc-b', anchor })
    await act(async () => {
      const n = await result.current.writeAndReload(async (store) => {
        await store.putMany([imported])
        return 1
      })
      expect(n).toBe(1)
    })
    expect(result.current.annotations).toEqual([imported])
  })
})
