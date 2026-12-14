import {test,expect} from 'playwright/test'
import {launchApp,closeApp,enterApp} from './harness'

test('Microsoft installer handoff is cancellable and catalog link stays scoped to Visual Studio',async({},info)=>{
  test.skip(process.env.SXCLAW_TEST_INSTALLED_VS!=='1'||process.platform!=='win32')
  const app=await launchApp()
  try{
    const {page}=app
    await enterApp(page)
    await app.app.evaluate(({shell,dialog})=>{
      const old=shell.openExternal
      shell.openExternal=async url=>{
        shell.openExternal=old
        const target=new URL(url)
        if(target.hostname!=='marketplace.visualstudio.com'||target.searchParams.get('target')!=='VS'||
          target.searchParams.get('term')!=='C++ forms')throw Error('Invalid search URL')
      }
      const file=dialog.showOpenDialog
      dialog.showOpenDialog=(async (...args:unknown[])=>{
        dialog.showOpenDialog=file
        const request=args.at(-1) as {filters?:{extensions:string[]}[]}
        if(request.filters?.[0]?.extensions?.[0]!=='vsix')throw Error('Unexpected file filter')
        return {canceled:true,filePaths:[]}
      }) as typeof file
    })
    const outcome=await page.evaluate(async()=>{
      const api=window.desktopApi.codetasks.desktopLibraries!
      const search=await api({action:'marketplace',query:'C++ forms'})
      const cancelled=await api({action:'installVsix'})
      const scan=await api({action:'inventory'})
      return {search,cancelled,manifests:scan.installed?.length}
    })
    expect(outcome.cancelled.message).toBe('Cancelled.')
    expect(outcome.search.message).toContain('Opened')
    expect(outcome.manifests).toBeGreaterThan(0)
    await info.attach('VS handoff checks',{body:JSON.stringify(outcome),contentType:'application/json'})
  }finally{await closeApp(app)}
})
