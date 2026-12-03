import { describe, expect, it } from 'vitest'
import { TEMPLATE_ORDER, TEMPLATE_WORKFLOW, templateCopy } from './project-template-copy'
import { projectTemplateFiles } from '../../../desktop/src/main/code-project-templates'
import { en } from '../locales/en'
import { hi } from '../locales/hi'

describe('project workflow catalog', () => {
  it('opens a real generated entry point for every offline scaffold', () => {
    for (const template of TEMPLATE_ORDER) {
      // .NET SDK owns Program.cs for this template.
      if (template === 'csharp-console') continue
      expect(projectTemplateFiles(template, 'test-app').map(file => file.path), template)
        .toContain(TEMPLATE_WORKFLOW[template].entry)
    }
  })
  it('provides localized copy and one workflow per template', () => {
    expect(Object.keys(TEMPLATE_WORKFLOW).sort()).toEqual([...TEMPLATE_ORDER].sort())
    for (const template of TEMPLATE_ORDER) for (const locale of [en, hi]) {
      expect(templateCopy(template, locale).name.length).toBeGreaterThan(0)
      expect(TEMPLATE_WORKFLOW[template].tools.length).toBeGreaterThan(0)
    }
  })
})
