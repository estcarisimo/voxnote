import { useEffect, useId, useRef, useState } from 'react'
import {
  isNote,
  quoteOf,
  type Annotation,
  type AnnotationKind,
  type Answer,
  type Comment,
  type Highlight,
  type Note,
  type Transcript,
  type Visibility,
} from '../core/annotations'
import { ANSWER_LENGTH_LABELS, answerLabel } from '../core/ask'
import { cleanUpLabel } from '../core/cleanUp'
import { appendDictation } from '../core/dictation'
import { HIGHLIGHT_PALETTE, type HighlightColor } from '../core/palette'
import { ColorDots } from './ColorDots'
import { Dictate } from './DictateControl'
import type { Retake } from '../hooks/useAnnotations'
import type { AutoTranscribeState } from '../hooks/useTranscription'
import type { Recording } from '../hooks/useVoiceRecorder'
import type { TranscribeFn } from './TranscribeDialog'
import { formatDuration } from '../core/recording'
import {
  EMPTY_FILTER,
  filterAnnotations,
  groupAnnotations,
  isFilterActive,
  isGroupBy,
  KIND_LABELS,
  placeAbbreviation,
  VISIBILITY_LABELS,
  type GroupBy,
  type ReviewFilter,
} from '../core/review'
import './AnnotationList.css'

interface AnnotationListProps {
  annotations: readonly Annotation[]
  selectedId: string | null
  onSelect: (annotation: Annotation) => void
  onDelete: (annotation: Annotation) => void
  /** Rejecting keeps the editor open with the error shown. */
  onUpdateBody: (note: Note, body: string) => Promise<void>
  /** Rejecting leaves the toggle as it was, with the error shown. */
  onUpdateVisibility: (
    annotation: Annotation,
    visibility: Visibility,
  ) => Promise<void>
  /** Recolors a highlight; rejecting leaves the dots as they were. */
  onUpdateColor: (highlight: Highlight, color: HighlightColor) => Promise<void>
  onLoadAudio: (note: Note) => Promise<Blob | null>
  /** Consent-gated transcription of a stored voice note; rejects on failure. */
  onTranscribe: (note: Note) => Promise<void>
  /** Consent-gated clean-up of a note's raw transcript; absent if unavailable. */
  onCleanUp?: (note: Note) => Promise<void>
  /** Consent-gated question about a comment's passage; absent if unavailable. */
  /** With a question, a follow-up in the thread; without, the body is asked. */
  onAsk?: (comment: Comment, question?: string) => Promise<boolean>
  /** Deletes one kept answer; rejecting leaves it with the error shown. */
  onDeleteAnswer?: (comment: Comment, answer: Answer) => Promise<void>
  /** Transcripts still on their way to notes saved before they arrived. */
  arrivals?: Readonly<Record<string, TranscriptArrival>>
  /**
   * Offers dictation in the edit box: the consent-gated transcription the
   * composer uses. Without it, or without onReplaceRecording, the editor is
   * typed only.
   */
  transcribe?: TranscribeFn | null
  /** The document's standing consent to transcribe on Stop. */
  autoTranscribe?: AutoTranscribeState | null
  /**
   * Saves a take dictated in the edit box as the note's recording, with its
   * raw transcript and the edited text; rejecting keeps the editor open.
   */
  onReplaceRecording?: (note: Note, take: Retake) => Promise<void>
}

/** Dictation offered while editing a note's text. */
interface Dictation {
  transcribe: TranscribeFn
  autoTranscribe: AutoTranscribeState | null
  onReplaceRecording: (note: Note, take: Retake) => Promise<void>
}

/** A transcript requested on Stop for a note saved before it returned. */
export type TranscriptArrival =
  { status: 'pending' } | { status: 'error'; message: string }

const KIND_CHIPS: readonly AnnotationKind[] = [
  'suggestion',
  'comment',
  'highlight',
]

/**
 * The review sidebar: the document's annotations grouped by kind, visibility
 * or page, narrowed by a filter, each one a tap away from its passage.
 */
export function AnnotationList({
  annotations,
  selectedId,
  onSelect,
  onDelete,
  onUpdateBody,
  onUpdateVisibility,
  onUpdateColor,
  onLoadAudio,
  onTranscribe,
  onCleanUp,
  onAsk,
  onDeleteAnswer,
  arrivals,
  transcribe,
  autoTranscribe,
  onReplaceRecording,
}: AnnotationListProps) {
  const [groupBy, setGroupBy] = useState<GroupBy>('kind')
  const [filter, setFilter] = useState<ReviewFilter>(EMPTY_FILTER)
  const dictation: Dictation | null =
    transcribe && onReplaceRecording
      ? {
          transcribe,
          autoTranscribe: autoTranscribe ?? null,
          onReplaceRecording,
        }
      : null

  if (annotations.length === 0) {
    return (
      <aside className="annotation-list" aria-label="Annotations">
        <p className="annotation-list-empty">
          No annotations yet. Select text, or switch to the region tool and drag
          over a figure, then choose Highlight, Comment, Voice or Suggest.
        </p>
      </aside>
    )
  }

  const shown = filterAnnotations(annotations, filter)
  const groups = groupAnnotations(shown, groupBy)
  const active = isFilterActive(filter)

  return (
    <aside className="annotation-list" aria-label="Annotations">
      <ReviewToolbar
        filter={filter}
        groupBy={groupBy}
        shown={shown.length}
        total={annotations.length}
        onFilter={setFilter}
        onGroupBy={setGroupBy}
      />
      {shown.length === 0 ? (
        <p className="annotation-list-empty">
          No annotations match the filter.{' '}
          <button
            type="button"
            className="annotation-list-link"
            onClick={() => setFilter(EMPTY_FILTER)}
          >
            Clear filter
          </button>
        </p>
      ) : (
        groups.map((group) => (
          <ReviewGroupSection
            key={group.key}
            label={group.label}
            // A single-group listing needs no heading.
            headed={groups.length > 1 || active || groupBy === 'page'}
            annotations={group.annotations}
            selectedId={selectedId}
            onSelect={onSelect}
            onDelete={onDelete}
            onUpdateBody={onUpdateBody}
            onUpdateVisibility={onUpdateVisibility}
            onUpdateColor={onUpdateColor}
            onLoadAudio={onLoadAudio}
            onTranscribe={onTranscribe}
            onCleanUp={onCleanUp}
            onAsk={onAsk}
            onDeleteAnswer={onDeleteAnswer}
            arrivals={arrivals}
            dictation={dictation}
          />
        ))
      )}
    </aside>
  )
}

function ReviewToolbar({
  filter,
  groupBy,
  shown,
  total,
  onFilter,
  onGroupBy,
}: {
  filter: ReviewFilter
  groupBy: GroupBy
  shown: number
  total: number
  onFilter: (filter: ReviewFilter) => void
  onGroupBy: (groupBy: GroupBy) => void
}) {
  const groupId = useId()
  const active = isFilterActive(filter)

  function toggleKind(kind: AnnotationKind) {
    const kinds = filter.kinds.includes(kind)
      ? filter.kinds.filter((k) => k !== kind)
      : [...filter.kinds, kind]
    onFilter({ ...filter, kinds })
  }

  function toggleVisibility(visibility: Visibility) {
    onFilter({
      ...filter,
      visibility: filter.visibility === visibility ? null : visibility,
    })
  }

  return (
    <div className="annotation-list-toolbar">
      <input
        type="search"
        className="annotation-list-search"
        aria-label="Search annotations"
        placeholder="Search quotes, notes, transcripts"
        value={filter.query}
        onChange={(e) => onFilter({ ...filter, query: e.target.value })}
      />
      <div
        className="annotation-list-chips"
        role="group"
        aria-label="Filter by kind"
      >
        {KIND_CHIPS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="annotation-list-chip"
            aria-pressed={filter.kinds.includes(kind)}
            onClick={() => toggleKind(kind)}
          >
            {KIND_LABELS[kind]}
          </button>
        ))}
      </div>
      <div
        className="annotation-list-chips"
        role="group"
        aria-label="Filter by visibility"
      >
        {(['author-facing', 'private'] as const).map((visibility) => (
          <button
            key={visibility}
            type="button"
            className="annotation-list-chip"
            aria-pressed={filter.visibility === visibility}
            onClick={() => toggleVisibility(visibility)}
          >
            {VISIBILITY_LABELS[visibility]}
          </button>
        ))}
        <button
          type="button"
          className="annotation-list-chip"
          aria-pressed={filter.untranscribedOnly}
          onClick={() =>
            onFilter({
              ...filter,
              untranscribedOnly: !filter.untranscribedOnly,
            })
          }
        >
          🎤 Untranscribed
        </button>
        <button
          type="button"
          className="annotation-list-chip"
          aria-pressed={filter.answeredOnly}
          onClick={() =>
            onFilter({ ...filter, answeredOnly: !filter.answeredOnly })
          }
        >
          💬 Questions
        </button>
      </div>
      <div className="annotation-list-meta">
        <label htmlFor={groupId}>Group by</label>
        <select
          id={groupId}
          value={groupBy}
          onChange={(e) => {
            const value: unknown = e.target.value
            if (!isGroupBy(value)) {
              throw new Error(`Unknown grouping "${String(value)}"`)
            }
            onGroupBy(value)
          }}
        >
          <option value="kind">kind</option>
          <option value="visibility">visibility</option>
          <option value="page">page</option>
        </select>
        <span className="annotation-list-count" aria-live="polite">
          {active ? `${shown} of ${total}` : `${total}`}
        </span>
        {active && (
          <button
            type="button"
            className="annotation-list-link"
            onClick={() => onFilter(EMPTY_FILTER)}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}

function ReviewGroupSection({
  label,
  headed,
  annotations,
  selectedId,
  onSelect,
  onDelete,
  onUpdateBody,
  onUpdateVisibility,
  onUpdateColor,
  onLoadAudio,
  onTranscribe,
  onCleanUp,
  onAsk,
  onDeleteAnswer,
  arrivals,
  dictation,
}: {
  label: string
  headed: boolean
  annotations: readonly Annotation[]
  selectedId: string | null
  onSelect: (annotation: Annotation) => void
  onDelete: (annotation: Annotation) => void
  onUpdateBody: (note: Note, body: string) => Promise<void>
  onUpdateVisibility: (a: Annotation, visibility: Visibility) => Promise<void>
  onUpdateColor: (h: Highlight, color: HighlightColor) => Promise<void>
  onLoadAudio: (note: Note) => Promise<Blob | null>
  onTranscribe: (note: Note) => Promise<void>
  onCleanUp?: (note: Note) => Promise<void>
  onAsk?: (comment: Comment, question?: string) => Promise<boolean>
  onDeleteAnswer?: (comment: Comment, answer: Answer) => Promise<void>
  arrivals?: Readonly<Record<string, TranscriptArrival>>
  dictation: Dictation | null
}) {
  const headingId = useId()
  return (
    <section
      className="annotation-list-group"
      aria-labelledby={headed ? headingId : undefined}
      aria-label={headed ? undefined : label}
    >
      {headed && (
        <h3 id={headingId} className="annotation-list-heading">
          {label}
          <span className="annotation-list-count" aria-hidden="true">
            {annotations.length}
          </span>
        </h3>
      )}
      <ul>
        {annotations.map((a) => (
          <li
            key={a.id}
            className={a.id === selectedId ? 'is-selected' : undefined}
          >
            {isNote(a) ? (
              <NoteItem
                note={a}
                onSelect={onSelect}
                onDelete={onDelete}
                onUpdateBody={onUpdateBody}
                onUpdateVisibility={onUpdateVisibility}
                onLoadAudio={onLoadAudio}
                onTranscribe={onTranscribe}
                onCleanUp={onCleanUp}
                onAsk={onAsk}
                onDeleteAnswer={onDeleteAnswer}
                arrival={arrivals?.[a.id]}
                dictation={dictation}
              />
            ) : (
              <HighlightItem
                annotation={a}
                onSelect={onSelect}
                onDelete={onDelete}
                onUpdateVisibility={onUpdateVisibility}
                onUpdateColor={onUpdateColor}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Flips an annotation between private and for the author. The change is
 * written first; the label follows the stored value, never a guess.
 */
function VisibilityToggle({
  annotation: a,
  onUpdateVisibility,
}: {
  annotation: Annotation
  onUpdateVisibility: (a: Annotation, visibility: Visibility) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const next: Visibility =
    a.visibility === 'private' ? 'author-facing' : 'private'

  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      await onUpdateVisibility(a, next)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="annotation-list-visibility"
        data-visibility={a.visibility}
        // The visible text is the accessible name and states the stored
        // value; the title says what a tap does. Exports do not filter on
        // visibility yet, so "private" is a label, not a guarantee.
        title={
          a.visibility === 'private'
            ? 'A note to yourself; exports still include it. Tap to mark it for the author.'
            : 'Meant for the author. Tap to mark it as a note to yourself.'
        }
        disabled={busy}
        onClick={() => void toggle()}
      >
        {a.visibility === 'private' ? '🔒 Private' : '✉ For author'}
      </button>
      {error && (
        <p role="alert" className="annotation-list-error">
          {error}
        </p>
      )}
    </>
  )
}

function anchorLabel(a: Annotation): string {
  return quoteOf(a.anchor) ?? 'Region (figure, chart or equation)'
}

function HighlightItem({
  annotation: a,
  onSelect,
  onDelete,
  onUpdateVisibility,
  onUpdateColor,
}: {
  annotation: Highlight
  onSelect: (a: Annotation) => void
  onDelete: (a: Annotation) => void
  onUpdateVisibility: (a: Annotation, visibility: Visibility) => Promise<void>
  onUpdateColor: (h: Highlight, color: HighlightColor) => Promise<void>
}) {
  const [recoloring, setRecoloring] = useState(false)
  const [colorError, setColorError] = useState<string | null>(null)

  async function recolor(color: HighlightColor) {
    setRecoloring(true)
    setColorError(null)
    try {
      await onUpdateColor(a, color)
    } catch (err: unknown) {
      setColorError(err instanceof Error ? err.message : String(err))
    } finally {
      setRecoloring(false)
    }
  }

  return (
    <div className="annotation-list-comment">
      <button
        type="button"
        className="annotation-list-item"
        onClick={() => onSelect(a)}
      >
        <span className="annotation-list-page">
          <span
            className="annotation-list-swatch"
            style={{ background: HIGHLIGHT_PALETTE[a.color].hex }}
            aria-hidden="true"
          />
          {placeAbbreviation(a.anchor)} ·{' '}
          {HIGHLIGHT_PALETTE[a.color].label.toLowerCase()}
        </span>
        <span className="annotation-list-text">{anchorLabel(a)}</span>
      </button>
      <div className="annotation-list-actions">
        {colorError && (
          <p role="alert" className="annotation-list-error">
            {colorError}
          </p>
        )}
        <ColorDots
          value={a.color}
          onChange={(color) => void recolor(color)}
          label={`Color of the highlight on page ${a.anchor.page}`}
          disabled={recoloring}
        />
        <VisibilityToggle
          annotation={a}
          onUpdateVisibility={onUpdateVisibility}
        />
        <button
          type="button"
          className="annotation-list-delete"
          aria-label={`Delete highlight on page ${a.anchor.page}`}
          onClick={() => onDelete(a)}
        >
          ×
        </button>
      </div>
    </div>
  )
}

function NoteItem({
  note: c,
  onSelect,
  onDelete,
  onUpdateBody,
  onUpdateVisibility,
  onLoadAudio,
  onTranscribe,
  onCleanUp,
  onAsk,
  onDeleteAnswer,
  arrival,
  dictation,
}: {
  note: Note
  onSelect: (a: Annotation) => void
  onDelete: (a: Annotation) => void
  onUpdateBody: (note: Note, body: string) => Promise<void>
  onUpdateVisibility: (a: Annotation, visibility: Visibility) => Promise<void>
  onLoadAudio: (note: Note) => Promise<Blob | null>
  onTranscribe: (note: Note) => Promise<void>
  onCleanUp?: (note: Note) => Promise<void>
  onAsk?: (comment: Comment, question?: string) => Promise<boolean>
  onDeleteAnswer?: (comment: Comment, answer: Answer) => Promise<void>
  arrival?: TranscriptArrival
  dictation: Dictation | null
}) {
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState<string | null>(null)
  // Ask needs a passage: a comment on text. The first question is the
  // body; once there are answers, follow-ups are typed in the thread.
  const onPassage =
    onAsk !== undefined && c.kind === 'comment' && quoteOf(c.anchor) !== null
  const askable =
    onPassage && c.kind === 'comment' && !c.answers && c.body.trim() !== ''

  async function askAbout() {
    if (!onAsk || c.kind !== 'comment') return
    setAsking(true)
    setAskError(null)
    try {
      await onAsk(c)
    } catch (err: unknown) {
      setAskError(err instanceof Error ? err.message : String(err))
    } finally {
      setAsking(false)
    }
  }
  const [cleaningUp, setCleaningUp] = useState(false)
  const [cleanUpError, setCleanUpError] = useState<string | null>(null)

  async function cleanUp() {
    if (!onCleanUp) return
    setCleaningUp(true)
    setCleanUpError(null)
    try {
      await onCleanUp(c)
    } catch (err: unknown) {
      setCleanUpError(err instanceof Error ? err.message : String(err))
    } finally {
      setCleaningUp(false)
    }
  }
  const [transcribing, setTranscribing] = useState(false)
  const [transcribeError, setTranscribeError] = useState<string | null>(null)

  async function transcribe() {
    setTranscribing(true)
    setTranscribeError(null)
    try {
      await onTranscribe(c)
    } catch (err: unknown) {
      setTranscribeError(err instanceof Error ? err.message : String(err))
    } finally {
      setTranscribing(false)
    }
  }
  return (
    <div className="annotation-list-comment">
      <button
        type="button"
        className="annotation-list-item"
        onClick={() => onSelect(c)}
      >
        <span className="annotation-list-page">
          {placeAbbreviation(c.anchor)} · {c.kind}
          {c.voice && ` · 🎤 ${formatDuration(c.voice.durationMs)}`}
        </span>
        {c.kind === 'suggestion' ? (
          <del className="annotation-list-original">{c.original}</del>
        ) : (
          <span className="annotation-list-quote">{anchorLabel(c)}</span>
        )}
        {!editing && (
          <span className="annotation-list-text">
            {c.body.trim() === '' ? (
              <em>Voice note, not transcribed yet</em>
            ) : c.kind === 'suggestion' ? (
              <ins className="annotation-list-proposed">{c.body}</ins>
            ) : (
              c.body
            )}
          </span>
        )}
        {c.cleanUp && (
          <span className="annotation-list-cleaned">
            ✨ Polished with {cleanUpLabel(c.cleanUp)}
            {c.cleanUp.editedAfter && ', then edited'}
          </span>
        )}
      </button>
      {c.kind === 'comment' && c.answers && (
        <AnswerList
          comment={c}
          answers={c.answers}
          dictation={dictation}
          onDeleteAnswer={onDeleteAnswer}
          onFollowUp={
            onPassage && onAsk
              ? (question) => onAsk(c as Comment, question)
              : undefined
          }
        />
      )}
      {editing ? (
        <BodyEditor
          comment={c}
          dictation={dictation}
          onSave={async (body, take) => {
            if (take && dictation) {
              await dictation.onReplaceRecording(c, { ...take, body })
            } else {
              await onUpdateBody(c, body)
            }
            setEditing(false)
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="annotation-list-actions">
          {transcribeError && (
            <p role="alert" className="annotation-list-error">
              {transcribeError}
            </p>
          )}
          {arrival?.status === 'error' && (
            <p role="alert" className="annotation-list-error">
              {arrival.message}
            </p>
          )}
          {cleanUpError && (
            <p role="alert" className="annotation-list-error">
              {cleanUpError}
            </p>
          )}
          {askError && (
            <p role="alert" className="annotation-list-error">
              {askError}
            </p>
          )}
          {c.voice && <AudioPlayer comment={c} onLoadAudio={onLoadAudio} />}
          {c.voice && !c.voice.transcript && (
            <button
              type="button"
              onClick={() => void transcribe()}
              disabled={transcribing || arrival?.status === 'pending'}
            >
              {transcribing || arrival?.status === 'pending'
                ? 'Transcribing…'
                : 'Transcribe…'}
            </button>
          )}
          {onCleanUp && c.voice?.transcript && (
            <button
              type="button"
              onClick={() => void cleanUp()}
              disabled={cleaningUp}
            >
              {cleaningUp ? 'Polishing…' : 'Polish…'}
            </button>
          )}
          {askable && (
            <button
              type="button"
              title="Ask a model about the passage, with this comment as the question"
              onClick={() => void askAbout()}
              disabled={asking}
            >
              {asking ? 'Asking…' : 'Ask…'}
            </button>
          )}
          <VisibilityToggle
            annotation={c}
            onUpdateVisibility={onUpdateVisibility}
          />
          <button type="button" onClick={() => setEditing(true)}>
            Edit
          </button>
          <button
            type="button"
            className="annotation-list-delete"
            aria-label={`Delete ${c.kind} on page ${c.anchor.page}`}
            onClick={() => onDelete(c)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The answers kept on a comment, labeled as a model's, collapsed by
 * default so the review stays the reviewer's words.
 */
function AnswerList({
  comment,
  answers,
  dictation,
  onDeleteAnswer,
  onFollowUp,
}: {
  comment: Comment
  answers: readonly Answer[]
  /** Offers voice for the follow-up box; null keeps it typed only. */
  dictation: Dictation | null
  onDeleteAnswer?: (comment: Comment, answer: Answer) => Promise<void>
  /**
   * Asks the next question of the thread; resolves true once an answer to
   * it was kept. Absent when Ask is unavailable.
   */
  onFollowUp?: (question: string) => Promise<boolean>
}) {
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [followUp, setFollowUp] = useState('')
  const [asking, setAsking] = useState(false)
  const [dictating, setDictating] = useState(false)

  async function ask() {
    const question = followUp.trim()
    if (!onFollowUp || question === '' || dictating) return
    setAsking(true)
    setError(null)
    try {
      // Cancel or Discard keeps what was typed, to ask again or edit.
      if (await onFollowUp(question)) setFollowUp('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setAsking(false)
    }
  }

  async function remove(answer: Answer) {
    if (!onDeleteAnswer) return
    setDeleting(answer.id)
    setError(null)
    try {
      await onDeleteAnswer(comment, answer)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeleting(null)
    }
  }

  return (
    <details className="annotation-list-answers">
      <summary>
        💬 Thread:{' '}
        {answers.length === 1 ? '1 answer' : `${answers.length} answers`} from a
        model, not part of your review
      </summary>
      {error && (
        <p role="alert" className="annotation-list-error">
          {error}
        </p>
      )}
      <ol>
        {answers.map((answer) => (
          <li key={answer.id}>
            <p className="annotation-list-answer-question">
              <strong>Q:</strong> {answer.question}
            </p>
            <p className="annotation-list-answer-text">{answer.text}</p>
            <p className="annotation-list-answer-meta">
              {answerLabel(answer)} · {answer.createdAt} (UTC)
              {answer.length &&
                ` · ${ANSWER_LENGTH_LABELS[answer.length].toLowerCase()}`}
              {answer.context.surroundingChars > 0 &&
                ` · with ${answer.context.surroundingChars} characters of context`}
              {onDeleteAnswer && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="annotation-list-link"
                    disabled={deleting === answer.id}
                    onClick={() => void remove(answer)}
                  >
                    Delete answer
                  </button>
                </>
              )}
            </p>
          </li>
        ))}
      </ol>
      {onFollowUp && (
        <div className="annotation-list-followup">
          <textarea
            aria-label="Follow-up question"
            rows={2}
            value={followUp}
            placeholder="Still unclear? Type or dictate a follow-up."
            disabled={asking}
            onChange={(e) => setFollowUp(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void ask()
            }}
          />
          <button
            type="button"
            disabled={asking || dictating || followUp.trim() === ''}
            onClick={() => void ask()}
          >
            {asking ? 'Asking…' : 'Ask…'}
          </button>
        </div>
      )}
      {onFollowUp && dictation && (
        <Dictate
          label="Dictate a follow-up question"
          hint="Speak instead of typing: the transcript goes after any text in the box"
          transcribe={dictation.transcribe}
          autoTranscribe={dictation.autoTranscribe}
          quote={quoteOf(comment.anchor)}
          onBusyChange={setDictating}
          onTranscript={(t) =>
            setFollowUp((prev) => appendDictation(prev, t.raw))
          }
        />
      )}
    </details>
  )
}

function BodyEditor({
  comment,
  dictation,
  onSave,
  onCancel,
}: {
  comment: Note
  dictation: Dictation | null
  /** With a dictated take, the take becomes the note's recording. */
  onSave: (body: string, take?: Omit<Retake, 'body'>) => Promise<void>
  onCancel: () => void
}) {
  const [body, setBody] = useState(comment.body)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A take being recorded or transcribed: saving now would race it.
  const [dictating, setDictating] = useState(false)
  // The take whose text replaced the box; Save stores it with its raw
  // transcript as the note's recording.
  const [dictated, setDictated] = useState<{
    transcript: Transcript
    take: Recording
  } | null>(null)
  const unchanged =
    comment.kind === 'suggestion' && body.trim() === comment.original.trim()
  const canSave =
    !saving &&
    !dictating &&
    !unchanged &&
    (body.trim() !== '' || comment.voice !== undefined || dictated !== null)

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError(null)
    try {
      if (dictated) {
        const { take, transcript } = dictated
        await onSave(body, {
          voice: {
            mimeType: take.mimeType,
            durationMs: Math.round(take.durationMs),
            recordedAt: take.recordedAt,
            transcript,
          },
          audio: take.blob,
        })
      } else {
        await onSave(body)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <div className="annotation-list-editor">
      <textarea
        aria-label={
          comment.kind === 'suggestion' ? 'Edit replacement' : 'Edit comment'
        }
        rows={3}
        value={body}
        autoFocus
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !dictating) onCancel()
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
        }}
      />
      {dictation && (
        <Dictate
          label={
            comment.kind === 'suggestion'
              ? 'Dictate the replacement'
              : 'Dictate the comment'
          }
          transcribe={dictation.transcribe}
          autoTranscribe={dictation.autoTranscribe}
          quote={quoteOf(comment.anchor)}
          onBusyChange={setDictating}
          onTranscript={(transcript, take) => {
            setBody(transcript.raw)
            setDictated({ transcript, take })
          }}
        />
      )}
      {dictated && (
        <p className="annotation-list-note" role="status">
          The text above is your new take, transcribed by{' '}
          {dictated.transcript.provider}.{' '}
          {comment.voice
            ? 'Save replaces the saved recording and its transcript with it.'
            : `Save attaches it as the ${labelFor(comment)}’s recording.`}{' '}
          Cancel keeps the {labelFor(comment)} as it was.
        </p>
      )}
      {comment.voice?.transcript && (
        <details className="annotation-list-raw">
          <summary>
            Raw transcript ({comment.voice.transcript.provider})
          </summary>
          <p>{comment.voice.transcript.raw}</p>
          {comment.cleanUp && (
            <p>
              The text was polished with {cleanUpLabel(comment.cleanUp)} on{' '}
              {comment.cleanUp.createdAt} (UTC).
            </p>
          )}
        </details>
      )}
      {error && (
        <p role="alert" className="annotation-list-error">
          {error}
        </p>
      )}
      <div className="annotation-list-actions">
        <button type="button" onClick={onCancel} disabled={saving || dictating}>
          Cancel
        </button>
        <button
          type="button"
          className="is-primary"
          disabled={!canSave}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

function labelFor(note: Note): string {
  return note.kind === 'suggestion' ? 'suggestion' : 'comment'
}

/** Loads the recording on demand and plays it; nothing is fetched remotely. */
function AudioPlayer({
  comment,
  onLoadAudio,
}: {
  comment: Note
  onLoadAudio: (note: Note) => Promise<Blob | null>
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!url) return
    return () => URL.revokeObjectURL(url)
  }, [url])

  async function load() {
    try {
      const blob = await onLoadAudio(comment)
      if (!blob) throw new Error('The recording is missing from local storage')
      // The item may be gone by now (deleted while loading): don't create a
      // URL nobody will revoke.
      if (mounted.current) setUrl(URL.createObjectURL(blob))
    } catch (err: unknown) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
  }

  if (error) {
    return (
      <p role="alert" className="annotation-list-error">
        {error}
      </p>
    )
  }
  if (url) return <audio controls autoPlay src={url} />
  return (
    <button type="button" onClick={() => void load()}>
      ▶ Play
    </button>
  )
}
