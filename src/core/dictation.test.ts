import { describe, expect, it } from 'vitest'
import { appendDictation } from './dictation'

describe('appendDictation', () => {
  it('fills an empty or blank box', () => {
    expect(appendDictation('', ' why is that? ')).toBe('why is that?')
    expect(appendDictation('  \n', 'why?')).toBe('why?')
  })

  it('goes after typed text with one space', () => {
    expect(appendDictation('Still unclear. ', 'Why the minimum?')).toBe(
      'Still unclear. Why the minimum?',
    )
    expect(appendDictation('Still unclear.', 'Why?')).toBe(
      'Still unclear. Why?',
    )
  })

  it('leaves the box as it was when nothing was dictated', () => {
    expect(appendDictation('typed', '   ')).toBe('typed')
  })
})
