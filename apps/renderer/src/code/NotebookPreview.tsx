import type { CodeNotebookResult } from '@openassist/shared-contracts'
import { useEffect, useMemo, useState, useRef } from 'react'
import type { editor } from 'monaco-editor'

function lines(value: unknown): string {
  if (typeof value === 'string') return value
  return Array.isArray(value) && value.every(line => typeof line === 'string') ? value.join('') : ''
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function outputText(output: unknown): string {
  if (!record(output)) return ''
  if (output.output_type === 'stream') return lines(output.text)
  if (output.output_type === 'error') return [output.ename, output.evalue].filter(value => typeof value === 'string').join(' · ')
  if (record(output.data)) return lines(output.data['text/plain']) || '[Rich output]'
  return ''
}

function readCells(source: string) {
  try {
    const document: unknown = JSON.parse(source)
    if (!record(document) || document.nbformat !== 4 || !Array.isArray(document.cells)) return null
    return document.cells.map((cell: unknown) => {
      if (!record(cell)) return null
      return {
        type: typeof cell.cell_type === 'string' ? cell.cell_type : 'Unknown',
        source: lines(cell.source),
        output: Array.isArray(cell.outputs) ? cell.outputs.map(outputText).filter(Boolean).join('\n') : ''
      }
    })
  } catch { return null }
}

type CellResult = Extract<CodeNotebookResult, {ok:true}>['data']

export function NotebookPreview({ model, path, hash, dirty }: { model: editor.ITextModel; path: string; hash: string | undefined; dirty:boolean }) {
  const [source, setSource] = useState(() => model.getValue())
  const [outputs, setOutputs] = useState<Record<number,CellResult>>({})
  const [active, setActive] = useState<number | null>(null)
  const [variables, setVariables] = useState<string[]>([])
  const [message,setMessage] = useState('')
  const generation = useRef(0)
  useEffect(() => {
    const update = () => {
      generation.current++
      setSource(model.getValue())
      setOutputs({})
    }
    update()
    const subscription = model.onDidChangeContent(update)
    return () => { generation.current++; subscription.dispose() }
  }, [model])
  const cells = useMemo(() => readCells(source), [source])
  const [limit, setLimit] = useState(30)
  const run = async (index:number) => {
    if (active !== null || dirty || !hash) return
    const current = generation.current
    setActive(index)
    setMessage('Running cell ' + (index+1) + '…')
    try {
      const result = await window.desktopApi.codetasks.notebook({action:'run',path,hash,index})
      if (generation.current !== current) return
      if (!result.ok) {setMessage(result.error.message); return}
      const data = result.data
      setOutputs(previous=>({...previous,[index]:data}))
      setVariables(data.variables ?? [])
      setMessage(data.status==='error' ? 'Cell failed. Check its output.' : 'Cell '+(index+1)+' finished.')
    } catch { setMessage('Could not run the cell. Check the Python kernel in Tasks.') }
    finally { setActive(null) }
  }
  const control = async (action:'stop'|'interrupt') => {
    try {
      const result = await window.desktopApi.codetasks.notebook({action,path})
      if (!result.ok) { setMessage(result.error.message); return }
      if (action==='stop') {
        generation.current++
        setVariables([])
        setOutputs({})
        setMessage('Kernel stopped. Run any cell to start a fresh session.')
      } else setMessage('Interrupt requested. If Python stays busy, Reset kernel stops it and clears variables.')
    } catch { setMessage('Check the kernel in Tasks.') }
  }
  return <section className="ide-form-layout sx-notebook" aria-label="Notebook cells">
    <header><strong>Notebook cells</strong><span>{cells ? cells.length : 0}</span>
      {active !== null && <button className="code-text-button" onClick={()=>void control('interrupt')}>Interrupt</button>}
      <button className="code-text-button" title="Clear variables and start fresh on the next run" onClick={()=>void control('stop')}>Reset kernel</button>
    </header>
    <p>Run cell uses a shared Python kernel for this notebook. It stops after 10 idle minutes. Run current file creates a separate executed copy.</p>
    <p role="status">{dirty ? 'Save the notebook before running a cell.' : message}</p>
    {variables.length>0 && <details><summary>Variables ({variables.length})</summary><p>{variables.join(' · ')}</p></details>}
    {cells === null ? <p role="status">Check the notebook JSON. This preview reads nbformat version 4.</p> :
      cells.slice(0, limit).map((cell,i) => {
        if (!cell) return null
        const result = outputs[i]
        const output = result ? result.text.trimEnd() : cell.output
        return <article key={i}>
          <strong>{i+1} · {cell.type}</strong>
          {cell.type==='code' && <button type="button" className="code-text-button" disabled={active !== null || dirty || !hash} onClick={()=>void run(i)}>
            {active===i ? 'Running…' : 'Run cell'}
          </button>}
          <pre>{cell.source}</pre>
          {output && <pre aria-label="Cell output" className="sx-notebook-output" data-error={result?.status==='error'}>{output}</pre>}
          {result?.png && <img alt={'Plot from cell '+(i+1)} src={'data:image/png;base64,'+result.png}/>}
        </article>
      })}
    {cells && cells.length > limit && <button className="code-text-button" onClick={() => setLimit(limit + 30)}>Show more cells</button>}
  </section>
}
