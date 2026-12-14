import { useMemo } from 'react'

export function readEvaluation(output:string) {
  const boundary = output.indexOf('{')
  if (boundary < 0) return null
  try {
    const data = JSON.parse(output.slice(boundary)) as {
      Properties?: Record<string,unknown>
      Items?: Record<string, Array<{Identity?:unknown;Version?:unknown}>>
    }
    if (!data.Properties || typeof data.Properties.MSBuildProjectName !== 'string') return null
    const properties = Object.entries(data.Properties).filter((entry):entry is [string,string] =>
      typeof entry[1] === 'string' && !!entry[1])
    const references = ['ProjectReference','PackageReference'].flatMap(key =>
      (data.Items?.[key] ?? []).filter(item=>typeof item.Identity==='string').map(item=>({
        kind:key==='ProjectReference'?'Project':'Package',name:String(item.Identity),version:typeof item.Version==='string'?item.Version:''
      })))
    return {properties,references}
  } catch { return null }
}

export function ProjectEvaluation({output}:{output:string}) {
  const info = useMemo(()=>readEvaluation(output),[output])
  if (!info) return <><p role="status">Could not read complete MSBuild metadata. Check the output and the selected SDK.</p><pre className="code-tasks-output-pre">{output}</pre></>
  return <section className="sx-evaluation" aria-label="Evaluated project">
    <strong>MSBuild evaluation</strong>
    <dl>{info.properties.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    <details open={info.references.length>0}><summary>Direct references ({info.references.length})</summary>
      <ul>{info.references.map(({kind,name,version},index)=><li key={index}>{kind} · {name} {version}</li>)}</ul>
    </details>
    <details><summary>Raw MSBuild output</summary><pre className="code-tasks-output-pre">{output}</pre></details>
  </section>
}
