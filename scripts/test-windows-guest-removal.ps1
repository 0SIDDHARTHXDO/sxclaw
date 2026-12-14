# Exercise only the wait helper. Never start an installer or read the host app state.
& {
    $ErrorActionPreference='Stop'
    $src=Join-Path $PSScriptRoot 'windows-sandbox-guest.ps1'
    $t=$null;$issues=$null
    $ast=[System.Management.Automation.Language.Parser]::ParseFile($src,[ref]$t,[ref]$issues)
    if($issues){throw $issues}
    $fn=$ast.Find({ param($a) $a -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $a.Name -eq 'Wait-GuestRemoval' },$true)
    . ([scriptblock]::Create($fn.Extent.Text))
    function Test-Path([string]$LiteralPath,[string]$ErrorAction){
        $count.calls++
        if($mode -eq 'denied' -or ($mode -eq 'transient' -and $count.calls -eq 1)){throw [System.UnauthorizedAccessException]::new('simulated denied')}
        if($mode -eq 'other'){throw 'simulate other failure'}
        return ($mode -eq 'left' -and $LiteralPath -match '\.lnk$')
    }
    foreach($mode in 'clean','transient','denied','left','other'){
        $count=@{calls=0};$out='pass'
        try{Wait-GuestRemoval 'C:\test\SXCLAW.exe' 1}catch{$out=$_.Exception.Message}
        "$mode => $out (checks: $($count.calls))"
        switch ($mode) {
            clean {if($out -ne 'pass' -or $count.calls -ne 3){throw 'clean'}}
            transient {if($out -ne 'pass' -or $count.calls -ne 4){throw 'transient'}}
            denied {if($out -notmatch 'simulated denied' -or $count.calls -ne 2){throw 'denied'}}
            left {if($out -notmatch 'Uninstall left' -or $count.calls -ne 6){throw 'left'}}
            other {if($out -notmatch 'simulate other' -or $count.calls -ne 1){throw 'other'}}
        }
    }
}
