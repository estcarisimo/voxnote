import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

/**
 * The open dialogs, oldest first. Only the last one answers Escape and Tab:
 * a consent dialog opened over the Ask dialog closes alone.
 */
const openDialogs: HTMLElement[] = []

/**
 * Keeps keyboard focus inside a modal dialog: moves focus into it on mount,
 * cycles Tab within it, closes on Escape, and restores focus afterwards.
 * With dialogs stacked, only the topmost one does any of this.
 *
 * `onEscape` is read through a ref: callers pass a fresh closure on every
 * render, and re-running the effect for that would yank focus back to the
 * first control each time the parent re-renders.
 */
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  onEscape: () => void,
): void {
  const onEscapeRef = useRef(onEscape)
  useEffect(() => {
    onEscapeRef.current = onEscape
  }, [onEscape])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement as HTMLElement | null
    openDialogs.push(dialog)
    const focusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
    const initial = focusable()[0]
    if (initial) initial.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== dialog) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onEscapeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (active === last || !dialog.contains(active))
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const index = openDialogs.lastIndexOf(dialog)
      if (index !== -1) openDialogs.splice(index, 1)
      // The control that opened this dialog may be gone (a Stop button that
      // became Dictate): then focus goes to the dialog now on top, if any.
      if (previous?.isConnected) {
        previous.focus()
      } else {
        const below = openDialogs[openDialogs.length - 1]
        below?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
      }
    }
  }, [ref])
}
