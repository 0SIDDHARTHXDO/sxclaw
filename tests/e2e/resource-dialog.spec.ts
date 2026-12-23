import { pickDropdown } from './custom-select'
import {execFile} from 'node:child_process'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {test,expect} from 'playwright/test'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'

test('C++ resource designer round trips a native Windows dialog',async({},info)=>{
  test.skip(process.platform!=='win32' || process.env.SXCLAW_REAL_MSVC!=='1')
  test.setTimeout(200000)
  const root=await mkdtemp(join(tmpdir(),'sx-dialog-'))
  const rc=join(root,'Invoice.rc')
  await writeFile(rc,[
    '#include <windows.h>',
    '100 DIALOGEX 0, 0, 215, 96',
    'STYLE WS_POPUP | WS_CAPTION | DS_SETFONT',
    'CAPTION "Invoice"',
    'FONT 9, "Segoe UI"',
    'BEGIN',
    '    LTEXT "Order number", 201, 12, 32, 70, 14',
    '    EDITTEXT 202, 86, 32, 105, 15, ES_AUTOHSCROLL',
    '    PUSHBUTTON "Send", 203, 120, 64, 70, 16, WS_TABSTOP // leave this style',
    'END',''
  ].join('\r\n'))
  await writeFile(join(root,'CMakeLists.txt'),'cmake_minimum_required(VERSION 3.23)\nproject(Invoice LANGUAGES CXX RC)\nadd_executable(Invoice main.cpp Invoice.rc)\n')
  await writeFile(join(root,'main.cpp'),[
    '#include <windows.h>','#include <iostream>',
    'INT_PTR CALLBACK proc(HWND,UINT,WPARAM,LPARAM){return FALSE;}',
    'int main(){',
    ' HWND win=CreateDialogParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(100),nullptr,proc,0);',
    ' if(!win || !GetDlgItem(win,204))return 2;',
    ' char value[100]{}; GetDlgItemTextA(win,203,value,sizeof(value));',
    ' RECT box{}; GetWindowRect(GetDlgItem(win,203),&box);',
    ' RECT units{0,0,90,16}; MapDialogRect(win,&units);',
    ' std::cout << value << std::endl;',
    ' DestroyWindow(win);',
    ' return abs((box.right-box.left)-units.right)>1?3:0;',
    '}'
  ].join('\n'))
  const r=await launchApp()
  try{
    const {page}=r
    await enterApp(page);await enterCode(page);await openFolder(page,root)
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    const close=page.locator('.trustflow-dialog').getByRole('button',{name:'Close',exact:true})
    await page.addLocatorHandler(close,()=>close.click())
    await page.locator('.code-tree').getByText('Invoice.rc',{exact:true}).click()
    await page.getByRole('button',{name:'Dialog layout',exact:true}).click()
    const ui=page.getByRole('region',{name:'Windows dialog layout'})
    await ui.getByTitle('PUSHBUTTON · 203').click()
    await ui.getByLabel('Caption').fill('Post invoice')
    await ui.getByLabel('width',{exact:true}).fill('90')
    await ui.getByRole('button',{name:'Apply to RC'}).click()
    await expect(ui.getByTitle('PUSHBUTTON · 203')).toHaveText('Post invoice')
    await ui.getByText('Add control',{exact:true}).click()
    await pickDropdown(ui.getByLabel('Control type'), 'AUTOCHECKBOX')
    await ui.getByLabel('Control ID').fill('203')
    await expect(ui.getByRole('button',{name:'Insert control'})).toBeDisabled()
    await ui.getByLabel('Control ID').fill('204')
    await ui.getByRole('button',{name:'Insert control'}).click()
    await expect(ui.getByTitle('AUTOCHECKBOX · 204')).toBeVisible()
    const check=ui.getByTitle('AUTOCHECKBOX · 204')
    const bounds=(await check.boundingBox())!
    await page.mouse.move(bounds.x+20,bounds.y+8)
    await page.mouse.down()
    await page.mouse.move(bounds.x+28,bounds.y+12,{steps:5})
    await page.mouse.up()
    await check.press('Alt+ArrowRight')
    await expect(ui.getByLabel('width',{exact:true})).toHaveValue('69')
    await page.screenshot({path:info.outputPath('dialog.png')})
    await page.locator('.code-save-button').click()
    await expect.poll(()=>readFile(rc,'utf8')).toContain('WS_TABSTOP // leave this style')
    await expect.poll(()=>readFile(rc,'utf8')).toContain('AUTOCHECKBOX "Text", 204, 12, 10, 69, 15')
    const run=promisify(execFile)
    const options={cwd:root,windowsHide:true,timeout:65000}
    await run('cmake.exe',['-S','.','-B','build','-G','Visual Studio 17 2022','-A','x64'],options)
    await run('cmake.exe',['--build','build','--config','Debug'],options)
    expect((await run(join(root,'build','Debug','Invoice.exe'),[],options)).stdout.trim()).toBe('Post invoice')
  }finally{
    await closeApp(r)
    await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:300})
  }
})
