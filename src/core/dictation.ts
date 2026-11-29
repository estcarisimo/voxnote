/**
 * Adds dictated text to what is already in a text box: it fills an empty box
 * and goes after typed text, separated by one space. The dictated words are
 * not changed beyond trimming the ends.
 */
export function appendDictation(current: string, dictated: string): string {
  const text = dictated.trim()
  if (text === '') return current
  const before = current.trimEnd()
  return before === '' ? text : `${before} ${text}`
}
