import type { CodeTask } from '@openassist/shared-contracts'

// Use MSBuild's query mode, never /t:Build. Evaluation can load SDK resolvers
// and imported project logic, so these are explicit trusted tasks, never discovery.
export function evaluationTasks(manifest:string, id:string, engine?:string):CodeTask[] {
  if (!/^[^/\\;\x00-\x1f]+[.](?:csproj|fsproj|vbproj|vcxproj)$/iu.test(manifest) || manifest.length>255) return []
  const native = /\.vcxproj$/iu.test(manifest)
  if (native && !engine) return []
  const properties = ['MSBuildProjectName','Configuration','Platform','OutputType','TargetFramework','TargetFrameworks','TargetPath',
    'ConfigurationType','PlatformToolset','WindowsTargetPlatformVersion','RuntimeIdentifier','UseWPF','UseWindowsForms','RootNamespace']
  return ['Debug','Release'].map(configuration=>{
    const argv = [...(engine ? [engine] : ['dotnet','msbuild']), './'+manifest, '-nologo','-nr:false',
      '-p:Configuration='+configuration, '-getProperty:'+properties.join(','), '-getItem:ProjectReference,PackageReference']
    return {id:'evaluate:'+id+':'+configuration, label:('Inspect '+configuration+' · '+manifest).slice(0,120),
      source:engine?'compiler':'dotnet',argv,commandPreview:argv.map(a=>a.includes(' ')?JSON.stringify(a):a).join(' ').slice(0,400)}
  })
}
