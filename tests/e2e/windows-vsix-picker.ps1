param([Parameter(Mandatory)][int] $OwnerProcessId, [string] $PackagePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class VsixPickerControls {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr handle, uint message, IntPtr argument, string value);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr handle, uint message, IntPtr first, IntPtr second);
}
'@
$element = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]
$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
    $handle = (Get-Process -Id $OwnerProcessId).MainWindowHandle
    if ($handle -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 150; continue }
    $owner = $element::FromHandle($handle)
    $dialog = $owner.FindFirst($scope::Subtree, [Windows.Automation.PropertyCondition]::new($element::NameProperty, 'Install extension package'))
    if ($dialog) {
        $buttonId = '2'
        if ($PackagePath) {
            $controls = $dialog.FindAll($scope::Descendants, [Windows.Automation.PropertyCondition]::new($element::AutomationIdProperty, '1148'))
            if ($controls.Count) {
                $edit = $controls | Where-Object { $_.Current.ClassName -eq 'Edit' } | Select-Object -First 1
                if ($edit) {
                    [void][VsixPickerControls]::SendMessage([IntPtr]$edit.Current.NativeWindowHandle, 0x000C, [IntPtr]::Zero, $PackagePath)
                    $buttonId = '1'
                }
            }
        }
        if (!$PackagePath -or $buttonId -eq '1') {
            $buttons = $dialog.FindAll($scope::Descendants, [Windows.Automation.PropertyCondition]::new($element::ClassNameProperty, 'Button'))
            $button = $buttons | Where-Object { $_.Current.AutomationId -eq $buttonId } | Select-Object -First 1
            if ($button -and $button.Current.IsEnabled) {
                if (![VsixPickerControls]::PostMessage([IntPtr]$button.Current.NativeWindowHandle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) {
                    throw 'Windows could not activate the selected file chooser button.'
                }
                exit 0
            }
        }
    }
    Start-Sleep -Milliseconds 150
} while ([DateTime]::UtcNow -lt $deadline)
throw 'The Windows VSIX chooser did not expose the requested control in the test app.'
