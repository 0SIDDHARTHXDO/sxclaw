/**
 * First source location in build output (PRD UX-07 navigation). Two shapes are
 * recognised — compiler `file(line,col)` and `file:line:col` — and nothing else is
 * guessed: a clickable location is only offered when the text really contains one.
 */
export interface BuildLocation {
  readonly file: string
  readonly line: number
}

export const firstBuildLocation = (output: string): BuildLocation | null => {
  const paren = /(?:^|\s)([\w./\\-]+\.[A-Za-z0-9]+)\((\d+)[,:](\d+)\)/u.exec(output)
  if (paren !== null && paren[1] !== undefined) {
    return { file: paren[1].replace(/\\/gu, '/'), line: Number(paren[2]) }
  }
  const colon = /(?:^|\s)([\w./\\-]+\.[A-Za-z0-9]+):(\d+):(\d+)/u.exec(output)
  if (colon !== null && colon[1] !== undefined) {
    return { file: colon[1].replace(/\\/gu, '/'), line: Number(colon[2]) }
  }
  return null
}
