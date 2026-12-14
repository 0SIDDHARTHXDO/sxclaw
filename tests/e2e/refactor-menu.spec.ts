import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test,expect} from 'playwright/test'
import {launchApp,enterApp,enterCode,openFolder,closeApp} from './harness'

test('TypeScript selection offers real type and interface refactors, applies and undoes one',async()=>{
  const workspace=await mkdtemp(join(tmpdir(),'sxclaw-refactor-'))
  const path=join(workspace,'greet.ts')
  const type='{ name: string; id: number }'
  const prefix='export function greet(person: '
  const source=prefix+type+') { return person.name }\n'
  await writeFile(path,source)
  const running=await launchApp({env:{OPENASSIST_E2E_WORKSPACE:workspace}})
  const {page}=running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,workspace)
    await page.locator('.code-tree').getByText('greet.ts',{exact:true}).click()
    const editor=page.locator('.code-editor-body .monaco-editor').first()
    await expect(editor.locator('.view-lines')).toContainText('greet')
    await editor.click()
    await page.keyboard.press('Control+Home')
    for(const c of prefix)await page.keyboard.press('ArrowRight')
    for(const c of type)await page.keyboard.press('Shift+ArrowRight')
    await expect(editor.locator('.selected-text').first()).toBeVisible()
    await page.keyboard.press('Control+Shift+r')
    const action=page.getByText(/Extract to interface/i).first()
    await expect(action).toBeVisible()
    await expect(page.getByText(/Extract to type alias/i).first()).toBeVisible()
    // Monaco swallows the first pointer event after a keyboard menu opens.
    const bounds=await action.boundingBox()
    if(!bounds)throw Error('Missing refactor menu')
    await page.mouse.move(bounds.x+6,bounds.y+6,{steps:4})
    await action.click()
    await expect(editor.locator('.view-lines')).toContainText('interface')
    await page.keyboard.press('Control+s')
    await expect.poll(()=>readFile(path,'utf8')).toMatch(/interface\s+\w+/)
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+s')
    await expect.poll(()=>readFile(path,'utf8')).toBe(source)
  }finally{
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:8})
  }
})
