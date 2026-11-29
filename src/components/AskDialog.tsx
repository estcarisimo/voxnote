import { useRef, useState } from 'react'
import type { Answer } from '../core/annotations'
import {
  ANSWER_LENGTH_LABELS,
  ANSWER_LENGTHS,
  answerLabel,
  ASK_INSTRUCTIONS,
  ASK_PROMPT_VERSION,
  buildAskInput,
  describeAskUpload,
  MAX_QUESTION_CHARS,
  type AnswerLength,
  type AskRequest,
} from '../core/ask'
import { appendDictation } from '../core/dictation'
import { useDialogFocus } from '../hooks/useDialogFocus'
import type { AskInput, AskOutcome } from '../hooks/useAsk'
import type { TextModelProvider } from '../providers/llm'
import { Dictate } from './DictateControl'
import type { TranscribeFn } from './TranscribeDialog'
import type { AutoTranscribeState } from '../hooks/useTranscription'
import './Dialog.css'

interface AskDialogProps {
  input: AskInput
  provider: TextModelProvider
  model: string
  language: string
  /** The length picked last time; the reviewer can change it here. */
  length: AnswerLength
  onLengthChange: (length: AnswerLength) => void
  /** Runs the request; resolves with a checked answer or rejects. */
  onConfirm: (request: AskRequest) => Promise<Answer>
  /** Keep, with a follow-up question to ask next or null. */
  onKeep: (outcome: AskOutcome) => void
  /** Cancel, Discard, or Escape; while sending, the caller aborts. */
  onCancel: () => void
  /** Offers voice for the follow-up box; absent keeps it typed only. */
  transcribe?: TranscribeFn | null
  /** The document's standing consent to transcribe on Stop. */
  autoTranscribe?: AutoTranscribeState | null
}

/**
 * Two steps. Consent: nothing leaves the device until "Send" is tapped, and
 * the text above it says what is sent, where, to which model, and with which
 * prompt. Answer: shown with who wrote it; only Keep stores it beside the
 * comment, and the comment's text never changes. A follow-up typed or
 * dictated under the answer keeps it and opens the next question of the
 * thread, which goes through this same consent step.
 */
export function AskDialog({
  input,
  provider,
  model,
  language,
  length,
  onLengthChange,
  onConfirm,
  onKeep,
  onCancel,
  transcribe = null,
  autoTranscribe = null,
}: AskDialogProps) {
  const [includeSurrounding, setIncludeSurrounding] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [followUp, setFollowUp] = useState('')
  const [dictating, setDictating] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, onCancel)

  const request: AskRequest = {
    question: input.question,
    quote: input.quote,
    length,
  }
  if (language) request.language = language
  if (includeSurrounding && input.surrounding) {
    request.surrounding = { text: input.surrounding, place: input.place }
  }
  if (input.earlier.length > 0) request.earlier = input.earlier

  async function send() {
    setSending(true)
    setError(null)
    try {
      setAnswer(await onConfirm(request))
    } catch (err: unknown) {
      // An abort came from Cancel: the dialog is already closing.
      if (err instanceof Error && err.name === 'AbortError') return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  const thread =
    input.earlier.length > 0 ? (
      <details className="dialog-thread">
        <summary>
          Earlier in this thread ({input.earlier.length}{' '}
          {input.earlier.length === 1 ? 'question' : 'questions'})
        </summary>
        <ol>
          {input.earlier.map((e, i) => (
            <li key={i}>
              <p>
                <strong>Q:</strong> {e.question}
              </p>
              <p>{e.text}</p>
            </li>
          ))}
        </ol>
      </details>
    ) : null

  if (answer) {
    const next = followUp.trim()
    return (
      <div className="dialog-backdrop">
        <div
          ref={dialogRef}
          className="dialog is-wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ask-title"
        >
          <h2 id="ask-title">Answer from {answerLabel(answer)}</h2>
          {thread}
          <p className="dialog-note">
            <strong>Your question:</strong> {answer.question}
          </p>
          <section aria-label="Answer" className="dialog-answer">
            {answer.text}
          </section>
          <p className="dialog-note">
            Written by a model, not by you, and it can be wrong. Keep stores it
            under the comment, marks the comment private and leaves its text as
            it is; the Markdown report and the annotated PDF leave answers out.
            Discard stores nothing.
          </p>
          <label className="dialog-field">
            Follow-up question (optional)
            <textarea
              rows={2}
              value={followUp}
              maxLength={MAX_QUESTION_CHARS}
              placeholder="Still unclear? Type or dictate the next question."
              onChange={(e) => setFollowUp(e.target.value)}
            />
          </label>
          {transcribe && (
            <Dictate
              label="Dictate a follow-up question"
              hint="Speak instead of typing: the transcript goes after any text in the box"
              transcribe={transcribe}
              autoTranscribe={autoTranscribe}
              quote={input.quote}
              onBusyChange={setDictating}
              onTranscript={(t) =>
                setFollowUp((prev) => appendDictation(prev, t.raw))
              }
            />
          )}
          <div className="dialog-actions">
            <button type="button" onClick={onCancel}>
              Discard
            </button>
            {next === '' ? (
              <button
                type="button"
                className="is-primary"
                // Not while dictating: the follow-up on its way would be lost.
                disabled={dictating}
                onClick={() => onKeep({ answer, followUp: null })}
              >
                Keep
              </button>
            ) : (
              // A typed follow-up is never dropped by a plain Keep: clear the
              // box to keep the answer without asking it.
              <button
                type="button"
                className="is-primary"
                disabled={dictating}
                onClick={() => onKeep({ answer, followUp: next })}
              >
                Keep and ask…
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-title"
      >
        <h2 id="ask-title">
          {input.earlier.length > 0
            ? `Ask ${provider.name} a follow-up?`
            : `Ask ${provider.name} about this passage?`}
        </h2>
        <p className="dialog-note">
          <strong>Question:</strong> {input.question}
        </p>
        {thread}
        <fieldset className="dialog-choice" disabled={sending}>
          <legend>Answer length</legend>
          {ANSWER_LENGTHS.map((l) => (
            <label key={l}>
              <input
                type="radio"
                name="answer-length"
                value={l}
                checked={length === l}
                onChange={() => onLengthChange(l)}
              />{' '}
              {ANSWER_LENGTH_LABELS[l]}
            </label>
          ))}
        </fieldset>
        <p className="dialog-disclosure">
          {describeAskUpload(provider, request, model)}
        </p>
        <p className="dialog-note">
          The model is asked to explain the passage, to say when it cannot tell,
          and not to judge the manuscript or write review text. You read the
          answer before anything is stored.
        </p>
        {input.surrounding ? (
          <label className="dialog-check">
            <input
              type="checkbox"
              checked={includeSurrounding}
              disabled={sending}
              onChange={(e) => setIncludeSurrounding(e.target.checked)}
            />
            <span>
              Also send the text around the passage ({input.surrounding.length}{' '}
              characters from {input.place}). Helps when a term is defined
              nearby; it sends more of the document.
            </span>
          </label>
        ) : (
          <p className="dialog-note">
            The text around the passage could not be found on {input.place}, so
            only the passage is offered.
          </p>
        )}
        <details className="dialog-prompt">
          <summary>Prompt (version {ASK_PROMPT_VERSION})</summary>
          <h3>Instructions</h3>
          <pre>{ASK_INSTRUCTIONS}</pre>
          <h3>Message</h3>
          <pre>{buildAskInput(request)}</pre>
        </details>
        {error && (
          <p role="alert" className="dialog-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            {sending ? 'Cancel request' : 'Cancel'}
          </button>
          <button
            type="button"
            className="is-primary"
            onClick={() => void send()}
            disabled={sending}
          >
            {sending ? 'Asking…' : `Send to ${provider.name}`}
          </button>
        </div>
      </div>
    </div>
  )
}
