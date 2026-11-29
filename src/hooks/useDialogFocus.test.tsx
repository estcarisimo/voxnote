import { fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useDialogFocus } from './useDialogFocus'

function Dialog({ name, onEscape }: { name: string; onEscape: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, onEscape)
  return (
    <div ref={ref} role="dialog" aria-label={name}>
      <button type="button">{name} button</button>
    </div>
  )
}

describe('useDialogFocus', () => {
  it('lets only the topmost of stacked dialogs answer Escape', () => {
    const closeAsk = vi.fn()
    const closeConsent = vi.fn()
    const { rerender } = render(
      <>
        <Dialog name="Ask" onEscape={closeAsk} />
        <Dialog name="Consent" onEscape={closeConsent} />
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeConsent).toHaveBeenCalledTimes(1)
    expect(closeAsk).not.toHaveBeenCalled()

    // The consent dialog closed: the Ask dialog answers again.
    rerender(<Dialog name="Ask" onEscape={closeAsk} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeAsk).toHaveBeenCalledTimes(1)
    expect(closeConsent).toHaveBeenCalledTimes(1)
  })

  it('moves focus into the newest dialog', () => {
    const { getByText } = render(
      <>
        <Dialog name="Ask" onEscape={() => {}} />
        <Dialog name="Consent" onEscape={() => {}} />
      </>,
    )
    expect(document.activeElement).toBe(getByText('Consent button'))
  })
  it('keeps Tab inside the dialog when focus fell outside it', () => {
    const { getByText } = render(<Dialog name="Ask" onEscape={() => {}} />)
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(getByText('Ask button'))
  })

  it('returns focus to the dialog below when the opener is gone', () => {
    function Stack({ consent }: { consent: boolean }) {
      return (
        <>
          <Dialog name="Ask" onEscape={() => {}} />
          {consent && <Dialog name="Consent" onEscape={() => {}} />}
        </>
      )
    }
    // The opener: a button that is removed while the consent dialog is up.
    const opener = document.createElement('button')
    document.body.append(opener)
    const { rerender, getByText } = render(<Stack consent={false} />)
    opener.focus()
    rerender(<Stack consent />)
    opener.remove()
    rerender(<Stack consent={false} />)
    expect(document.activeElement).toBe(getByText('Ask button'))
  })
})
