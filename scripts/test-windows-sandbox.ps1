# Creates a disposable offline guest. It does not install an app on the host.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$PreviousDirectory,
    [Parameter(Mandatory=$true)][string]$CandidateDirectory,
    [ValidateSet("Any","10","11")][string]$RequiredWindows="Any",
    [ValidatePattern("^[a-fA-F0-9]{40}$")][string]$PublisherThumbprint
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$hostBuild=[int](Get-ItemPropertyValue -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name CurrentBuildNumber)
if(($RequiredWindows -eq '11' -and $hostBuild -lt 22000) -or ($RequiredWindows -eq '10' -and $hostBuild -ge 22000)){
    throw "This host cannot run a Windows $RequiredWindows sandbox. Host build $hostBuild."
}
if($PublisherThumbprint){
    & "$PSScriptRoot/verify-windows-publisher.ps1" -ReleaseDirectory $CandidateDirectory -PublisherThumbprint $PublisherThumbprint
}
$windows=Join-Path $env:windir 'System32\WindowsSandbox.exe'
if(!(Test-Path -LiteralPath $windows)){throw 'Install Windows Sandbox on the test computer first.'}
if(Get-Process -Name WindowsSandbox -ErrorAction SilentlyContinue){throw 'Close the existing sandbox before starting another test.'}
$run=Join-Path ([IO.Path]::GetTempPath()) ('sxclaw-validation-'+[guid]::NewGuid().ToString('N'))
$folder=(New-Item -ItemType Directory -Path (Join-Path $run 'input') -Force).FullName
$results=(New-Item -ItemType Directory -Path (Join-Path $run 'results')).FullName
$versions=@{requiredWindows=$RequiredWindows}
foreach($key in 'previous','candidate'){
    $path=if($key -eq 'previous'){$PreviousDirectory}else{$CandidateDirectory}
    $feed=Get-Content -LiteralPath (Join-Path $path 'latest.yml')
    $lines=@($feed | Where-Object {$_ -match '^version: \d+\.\d+\.\d+$'})
    $digests=@($feed | Where-Object {$_ -match '^sha512: [a-zA-Z0-9+/]{86}==$'})
    if($lines.Count -ne 1 -or $digests.Count -ne 1){throw 'Expected a local Electron release folder.'}
    $v=$lines[0].Substring(9)
    $versions[$key]=$v
    $name="SXCLAW-Setup-$v-x64.exe"
    $file=Join-Path $path $name
    $expected=[BitConverter]::ToString([Convert]::FromBase64String($digests[0].Substring(8))).Replace('-','')
    if((Get-FileHash -LiteralPath $file -Algorithm SHA512).Hash -ne $expected){throw "Digest mismatch for $v"}
    $copy=Join-Path $folder $name
    Copy-Item -LiteralPath $file -Destination $copy
    if((Get-FileHash -LiteralPath $copy -Algorithm SHA512).Hash -ne $expected){throw 'Staged installer changed during copy.'}
    if($key -eq 'candidate' -and $PublisherThumbprint){
        $null=& "$PSScriptRoot/verify-release-signature.ps1" -File $copy -Thumbprint $PublisherThumbprint
    }
    (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash|Set-Content -Encoding ASCII -LiteralPath "$copy.sha256"
}
if([version]$versions.candidate -le [version]$versions.previous){throw 'Candidate must be newer.'}
$versions|ConvertTo-Json|Set-Content -LiteralPath "$folder\versions.json" -Encoding ASCII
Copy-Item -LiteralPath "$PSScriptRoot\windows-sandbox-guest.ps1" -Destination "$folder\verify.ps1"
$xmlInput=[System.Security.SecurityElement]::Escape($folder)
$xmlResults=[System.Security.SecurityElement]::Escape($results)
@"
<Configuration>
  <MemoryInMB>4096</MemoryInMB>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <MappedFolders>
    <MappedFolder><HostFolder>$xmlInput</HostFolder><SandboxFolder>C:\InstallerChecks</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder>
    <MappedFolder><HostFolder>$xmlResults</HostFolder><SandboxFolder>C:\TestOutput</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand><Command>powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File C:\InstallerChecks\verify.ps1</Command></LogonCommand>
</Configuration>
"@ | Set-Content -LiteralPath "$run\Installer.wsb" -Encoding utf8
Write-Output "Evidence folder $results"
Start-Process -FilePath $windows -ArgumentList ('"'+$run+'\Installer.wsb"') -WindowStyle Hidden
$deadline=(Get-Date).AddMinutes(30)
while((Get-Date) -lt $deadline){
    Start-Sleep -Seconds 5
    $log=Get-ChildItem -LiteralPath $results -File -Recurse -Filter run.txt|Select-Object -First 1
    if(!$log){continue}
    $text=Get-Content -LiteralPath $log.FullName -Raw
    if($text -match 'FAILED '){throw $text}
    if($text -match 'INSTALLER TEST PASSED'){Write-Output $text;return}
}
throw "No terminal result within 30 minutes. Inspect $results."
