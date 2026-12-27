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
function Save-GuestEvidence([string]$tag,[System.Diagnostics.Process]$instance) {
    # The Sandbox display can reconnect while a new Electron window is appearing.
    # Recreate the graphics context each time and report missing evidence separately.
    for ($attempt=1; $attempt -le 4; $attempt++) {
        $image=$null
        $graphics=$null
        try {
            $bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
            $image=New-Object System.Drawing.Bitmap($bounds.Width,$bounds.Height)
            $graphics=[System.Drawing.Graphics]::FromImage($image)
            if ($attempt % 2 -eq 1) {
                $graphics.CopyFromScreen($bounds.Location,[System.Drawing.Point]::Empty,$bounds.Size)
            } else {
                # A disconnected Sandbox desktop may have no display handle.
                # Only ask the verified test window for a fresh repaint.
                $instance.Refresh()
                if ($instance.HasExited -or $instance.MainWindowTitle -ne 'SXCLAW'){throw 'Missing QA window'}
                $dc=$graphics.GetHdc()
                try {
                    if(![GuestWindowEvidence]::PrintWindow($instance.MainWindowHandle,$dc,2)){throw 'App cannot repaint'}
                } finally { $graphics.ReleaseHdc($dc) }
                Record-Step "$tag captured from the QA window"
            }
            if(![GuestWindowEvidence]::HasImage($image)){throw 'Empty capture'}
            $image.Save((Join-Path $results.FullName "$tag.png"),[System.Drawing.Imaging.ImageFormat]::Png)
            return
        } catch {
            Record-Step "$tag screenshot attempt $attempt failed. $($_.Exception.GetBaseException().Message)"
        } finally {
            if ($graphics) { $graphics.Dispose() }
            if ($image) { $image.Dispose() }
        }
        if ($attempt -lt 4) { Start-Sleep -Seconds 2 }
    }
    $script:missingScreenshots += $tag
}
$script:missingScreenshots = @()
function Check-Launch([string]$exe,[string]$tag,[string]$testProfile) {
    $p=Start-Process -FilePath $exe -ArgumentList ('--user-data-dir="'+$testProfile+'"') -PassThru -WindowStyle Normal
    for($i=0;$i -lt (2 * $launchSeconds);$i++){
        Start-Sleep -Milliseconds 500
        $p.Refresh()
        if($p.HasExited){throw "App exited early $($p.ExitCode)"}
        if($p.MainWindowHandle -ne 0 -and $p.Responding -and $p.MainWindowTitle -eq 'SXCLAW'){break}
    }
    Start-Sleep -Seconds 6
    $p.Refresh()
    if($p.HasExited -or !$p.Responding -or $p.MainWindowHandle -eq 0){throw 'No responsive app window'}
    Record-Step "$tag window = $($p.MainWindowTitle)"
    Save-GuestEvidence $tag $p
    if($p.MainWindowTitle -ne 'SXCLAW'){throw "$tag did not open the SXCLAW window"}
    if(!$p.CloseMainWindow() -or !$p.WaitForExit(30000) -or $p.ExitCode -ne 0){
        throw "$tag application did not exit normally"
    }
    Record-Step "$tag exited normally"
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
    Add-Type -ReferencedAssemblies 'System.Drawing','System.Core' -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class GuestWindowEvidence {
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hwnd, IntPtr target, uint flags);
    public static bool HasImage(Bitmap image) {
        var colors = new System.Collections.Generic.HashSet<int>();
        for(int y=0;y<image.Height;y+=9)
            for(int x=0;x<image.Width;x+=7) {
                colors.Add(image.GetPixel(x,y).ToArgb());
                if(colors.Count>=8) return true;
            }
        return false;
    }
}
'@
    if(Test-Path 'HKCU:\Software\Classes\Directory\shell\SXCLAW'){throw 'Expected clean guest'}
    # Never start an older binary on the newer app's database. Fresh and
    # upgrade must be independent, and rollback requires the earlier schema.
    $id=[guid]::NewGuid().ToString('N')
    $fresh=Join-Path $env:TEMP "Fresh-$id"
    $profile=Join-Path $env:TEMP "Upgrade-$id"
    $rollback=Join-Path $env:TEMP "Rollback-$id"
    $exe=Install-Candidate $candidate
    Check-Launch $exe 'Fresh' $fresh
    if(!(Test-Path -LiteralPath "$fresh\db\app.db")){throw 'Fresh launch did not create its database'}
    Remove-GuestApp $exe
    $old=Install-Candidate $previous
    Check-Launch $old 'Previous' $profile
    if(!(Test-Path -LiteralPath "$profile\db\app.db")){throw 'Previous application database missing'}
    $sentinel=Join-Path $profile 'sandbox-only.txt'
    $value=[guid]::NewGuid().ToString('N')
    Set-Content -Path $sentinel -Value $value
    # Copy the closed, disposable pre-upgrade profile. No original data is removed.
    Copy-Item -LiteralPath $profile -Destination $rollback -Recurse -ErrorAction Stop
    $before=(Get-FileHash -LiteralPath "$profile\db\app.db").Hash
    if((Get-FileHash -LiteralPath "$rollback\db\app.db").Hash -ne $before){throw 'Rollback snapshot mismatch'}
    Record-Step 'Pre-upgrade database snapshot verified'
    $next=Install-Candidate $candidate
    if($next -ne $old){throw 'Upgrade path mismatch'}
    Check-Launch $next 'Upgrade' $profile
    Check-Launch $next 'Reopened' $profile
    if((Get-Content $sentinel) -ne $value){throw 'Profile sentinel changed on upgrade'}
    Record-Step 'Profile sentinel survived in-place upgrade'
    Remove-GuestApp $next
    $restored=Install-Candidate $previous
    if((Get-FileHash -LiteralPath "$rollback\db\app.db").Hash -ne $before){throw 'Rollback snapshot changed'}
    Check-Launch $restored 'Rollback' $rollback
    if((Get-Content "$rollback\sandbox-only.txt") -ne $value){throw 'Missing original profile marker after restore'}
    if((Get-Content $sentinel) -ne $value){throw 'Profile sentinel changed on reinstall'}
    Record-Step 'Previous version relaunched using verified pre-upgrade profile snapshot'
    Remove-GuestApp $restored
    if ($script:missingScreenshots.Count) {
        throw "Functional checks passed but missing screenshots for $($script:missingScreenshots -join ', ')"
    }
    Record-Step 'INSTALLER TEST PASSED'
} catch {Record-Step ("FAILED "+$_+" "+$_.ScriptStackTrace);exit 1}
