$ErrorActionPreference='Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or $PSScriptRoot -ne 'C:\InstallerChecks') { throw 'Only for Windows Sandbox' }
$versions=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'versions.json') -Raw|ConvertFrom-Json
$previous=$versions.previous
$candidate=$versions.candidate
# The VirtualBox harness runs from virtual optical media on a shared disk.
# Keep the same assertions and bounded waits even when first launch is cold.
$slowGuest = $versions.diskProfile -eq 'virtual-dvd'
$setupSeconds = if ($slowGuest) {900} else {360}
$launchSeconds = if ($slowGuest) {150} else {50}
$removeSeconds = if ($slowGuest) {240} else {90}
foreach($v in $previous,$candidate){
    if($v -notmatch '^\d+\.\d+\.\d+$'){throw 'Only stable numeric versions are accepted'}
}
if([version]$candidate -le [version]$previous){throw 'Candidate must be newer'}
$results = New-Item -ItemType Directory -Path ("C:\TestOutput\run-"+[guid]::NewGuid().ToString('N'))
$log=Join-Path $results.FullName 'run.txt'
function Record-Step([string]$detail) {
    Add-Content -LiteralPath $log -Value ("{0:HH:mm:ss} {1}" -f [DateTime]::Now,$detail)
}
function Find-InstalledExe {
    $shell='HKCU:\Software\Classes\Directory\shell\SXCLAW\command'
    if (!(Test-Path $shell)) { throw 'No Open with SXCLAW command' }
    $value=(Get-Item $shell).GetValue('')
    if($value -notmatch '^"([^"]+\\SXCLAW\.exe)" --open-folder "%1"$'){throw 'Unexpected shell target'}
    $path=$Matches[1]
    if(!(Test-Path -LiteralPath $path -PathType Leaf)){throw 'Missing executable'}
    return $path
}
function Install-Candidate([string]$version) {
    $name="SXCLAW-Setup-$version-x64.exe"
    $file=Join-Path $PSScriptRoot $name
    $digest=(Get-FileHash $file -Algorithm SHA256).Hash
    if($digest -ne (Get-Content "$file.sha256" -Raw).Trim()){throw 'Checksum failed'}
    Record-Step "SHA256 $digest for $name"
    $p=Start-Process -FilePath $file -ArgumentList '/S' -PassThru -WindowStyle Hidden
    # A timeout is not an installer exit code. Log elapsed time for slow, disk-bound guests.
    $watch=[Diagnostics.Stopwatch]::StartNew()
    while(!$p.WaitForExit(30000)){
        $elapsed=[int]$watch.Elapsed.TotalSeconds
        Record-Step "Waiting for setup $version after $elapsed seconds"
        if($elapsed -ge $setupSeconds){throw "Setup timed out after $elapsed seconds for $version"}
    }
    if($p.ExitCode -ne 0){throw "Setup failed $version exit $($p.ExitCode)"}
    Record-Step "Setup $version exited successfully after $([int]$watch.Elapsed.TotalSeconds) seconds"
    $exe=Find-InstalledExe
    $dir=Split-Path $exe
    $actual=(Get-Item $exe).VersionInfo.FileVersion
    if($actual -ne $version){throw "Version mismatch $actual"}
    foreach($name in @('resources\app.asar','resources\code-workbench\node.exe','resources\task-job.exe','resources\app-update.yml')){
        if(!(Test-Path (Join-Path $dir $name))){throw "Missing $name"}
    }
    if(!(Test-Path (Join-Path ([Environment]::GetFolderPath('Desktop')) 'SXCLAW.lnk'))){throw 'Desktop shortcut missing'}
    Record-Step "Installed $version. Files, shell and shortcut OK"
    return $exe
}
function Check-Launch([string]$exe,[string]$tag) {
    $p=Start-Process -FilePath $exe -PassThru -WindowStyle Normal
    for($i=0;$i -lt (2 * $launchSeconds);$i++){
        Start-Sleep -Milliseconds 500
        $p.Refresh()
        if($p.HasExited){throw "App exited early $($p.ExitCode)"}
        if($p.MainWindowHandle -ne 0 -and $p.Responding){break}
    }
    Start-Sleep -Seconds 6
    $p.Refresh()
    if($p.HasExited -or !$p.Responding -or $p.MainWindowHandle -eq 0){throw 'No responsive app window'}
    Record-Step "$tag window = $($p.MainWindowTitle)"
    $bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image=New-Object System.Drawing.Bitmap($bounds.Width,$bounds.Height)
    $g=[System.Drawing.Graphics]::FromImage($image)
    $g.CopyFromScreen($bounds.Location,[System.Drawing.Point]::Empty,$bounds.Size)
    $image.Save((Join-Path $results.FullName "$tag.png"),[System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $image.Dispose()
    [void]$p.CloseMainWindow()
    if(!$p.WaitForExit(12000)){
        if($p.Path -ne $exe){throw 'Unexpected app path'}
        $p.Kill()
        Record-Step 'Closed background process inside isolated guest'
    }
    Start-Sleep -Seconds 3
}
function Wait-GuestRemoval([string]$exe,[int]$seconds) {
    $shell='HKCU:\Software\Classes\Directory\shell\SXCLAW'
    $shortcut=Join-Path ([Environment]::GetFolderPath('Desktop')) 'SXCLAW.lnk'
    # NSIS can still be deleting files after its parent exits. A transient
    # access error is inconclusive. Require a successful read of all paths.
    for($i=0;$i -le $seconds;$i++){
        try {
            $left = @($exe,$shell,$shortcut) | Where-Object {Test-Path -LiteralPath $_ -ErrorAction Stop}
            if(!$left){return}
        } catch [System.UnauthorizedAccessException],[System.Security.SecurityException] {
            if($i -eq $seconds){throw}
        }
        if($i -lt $seconds){Start-Sleep -Seconds 1}
    }
    throw "Uninstall left entries: $left"
}
function Remove-GuestApp([string]$exe) {
    $u=Get-ChildItem -LiteralPath (Split-Path $exe) -Filter 'Uninstall*.exe' | Select-Object -First 1
    if(!$u){throw 'Uninstaller missing'}
    $p=Start-Process -FilePath $u.FullName -ArgumentList '/S' -PassThru -WindowStyle Hidden
    if(!$p.WaitForExit($removeSeconds * 1000) -or $p.ExitCode -ne 0){throw 'Uninstaller error'}
    Wait-GuestRemoval $exe $removeSeconds
    Record-Step 'Removed executable, shell command and shortcut'
}
try{
    Record-Step "Windows Sandbox $([System.Environment]::OSVersion.Version) offline"
    $build=[int](Get-ItemPropertyValue -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name CurrentBuildNumber)
    $system=if($build -ge 22000){'11'}else{'10'}
    Record-Step "Windows $system build $build"
    if($versions.requiredWindows -and $versions.requiredWindows -ne 'Any' -and $versions.requiredWindows -ne $system){
        throw "Unexpected Windows $system guest"
    }
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    if(Test-Path 'HKCU:\Software\Classes\Directory\shell\SXCLAW'){throw 'Expected clean guest'}
    $exe=Install-Candidate $candidate
    Check-Launch $exe 'Fresh'
    Remove-GuestApp $exe
    $old=Install-Candidate $previous
    Check-Launch $old 'Previous'
    $profile=@('openassist-desktop','SXCLAW') | ForEach-Object {Join-Path $env:APPDATA $_} | Where-Object {Test-Path $_} | Select-Object -First 1
    if(!(Test-Path $profile)){throw 'No SXCLAW user profile after launch'}
    $sentinel=Join-Path $profile 'sandbox-only.txt'
    $value=[guid]::NewGuid().ToString('N')
    Set-Content -Path $sentinel -Value $value
    $next=Install-Candidate $candidate
    if($next -ne $old){throw 'Upgrade path mismatch'}
    Check-Launch $next 'Upgrade'
    if((Get-Content $sentinel) -ne $value){throw 'Profile sentinel changed on upgrade'}
    Record-Step 'Profile sentinel survived in-place upgrade'
    Remove-GuestApp $next
    $restored=Install-Candidate $previous
    Check-Launch $restored 'Rollback'
    if((Get-Content $sentinel) -ne $value){throw 'Profile sentinel changed on reinstall'}
    Record-Step 'Previous version relaunched with profile sentinel after manual reinstall'
    Remove-GuestApp $restored
    Record-Step 'INSTALLER TEST PASSED'
} catch {Record-Step ("FAILED "+$_+" "+$_.ScriptStackTrace);exit 1}
