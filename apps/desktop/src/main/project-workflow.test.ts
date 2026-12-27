import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { codeProjectDescriptorSchema } from '../../../../packages/shared-contracts/src/code-workspace'
import { detectProjects } from '../../../../packages/environment/src/project-detection'
import { projectTemplateFiles } from './code-project-templates'

it.each([
  ['node-ts', 'node'], ['web-fullstack','node'], ['web-fair','node'], ['web-records','node'], ['python', 'python'], ['cpp-cmake', 'cpp'],
  ['csharp-framework', 'csharp'], ['java-maven', 'java'], ['android-kotlin', 'android'],
  ['flutter-app', 'flutter'], ['go-mod', 'go'], ['rust-cargo', 'rust'],
  ['php-composer', 'php'], ['ruby-bundler', 'ruby'], ['web-static', 'web']
] as const)('a generated %s project is detected as %s from actual files', (template, kind) => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-workflow-'))
  try {
    for (const file of projectTemplateFiles(template, 'sample')) {
      const path = join(root, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.content)
    }
    const projects = detectProjects(root).projects
    expect(projects.map(project => project.kind)).toContain(kind)
    for (const project of projects) expect(codeProjectDescriptorSchema.safeParse(project).success, JSON.stringify(project)).toBe(true)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
