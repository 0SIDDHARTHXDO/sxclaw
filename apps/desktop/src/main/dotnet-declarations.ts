// Keep passive solution discovery independent of debugger and process-launch dependencies.
export interface DotnetProjectInfo {
  readonly targetFrameworks: readonly string[]
  readonly assemblyName: string | null
  readonly outputType: string | null
}

const decodeXml = (value: string): string =>
  value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .trim()

export const tagValues = (xml: string, tag: string): string[] => {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([^<]*)</${tag}>`, 'giu')
  const values: string[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    const value = decodeXml(match[1] ?? '')
    if (value.length > 0) values.push(value)
  }
  return values
}

/** Literal framework and output declarations for discovery and debugging. Conditions need MSBuild evaluation. */
export function parseDotnetProject(xml: string): DotnetProjectInfo {
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/gu, '')
  const plural = tagValues(withoutComments, 'TargetFrameworks')
  const singular = tagValues(withoutComments, 'TargetFramework')
  const frameworks: string[] = []
  for (const value of plural.length > 0 ? plural : singular) {
    for (const part of value.split(';')) {
      const framework = part.trim()
      if (framework.length === 0 || framework.length > 64) continue
      if (!/^[A-Za-z0-9._-]+$/u.test(framework)) continue
      if (!frameworks.includes(framework)) frameworks.push(framework)
    }
  }
  const assembly = tagValues(withoutComments, 'AssemblyName')[0] ?? null
  const webSdk = /<Project\b[^>]*?\sSdk\s*=\s*["']Microsoft\.NET\.Sdk\.Web(?:\/[^"']+)?["']/iu.test(withoutComments)
  const outputType = tagValues(withoutComments, 'OutputType')[0] ?? (webSdk ? 'Exe' : null)
  return { targetFrameworks: frameworks, assemblyName: assembly, outputType }
}
