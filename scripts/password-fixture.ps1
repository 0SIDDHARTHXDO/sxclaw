# A throwaway WinForms window with a genuinely masked credential field.
#
# The password-field guard in safety.ts had never executed against real hardware:
# its only signal is `isPassword`, which only the Windows UIA `focusedElement` op
# can supply, and that op was dead behind the $PID collision. A TextBox with
# UseSystemPasswordChar is the standard case UIA's IsPassword exists to report —
# the underlying native control carries ES_PASSWORD, so Windows itself marks it.
#
# Top box  = NormalField, a plain text box.
# Bottom   = SecretField, masked. Typing into it produces bullets on screen.
#
# Run: powershell -File scripts/password-fixture.ps1 -Focus SecretField

param([string]$Focus = 'SecretField')

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = 'OpenAssist Guard Probe'
$form.ClientSize = New-Object System.Drawing.Size 440, 150
$form.StartPosition = 'CenterScreen'
$form.TopMost = $true

$normal = New-Object System.Windows.Forms.TextBox
$normal.Name = 'NormalField'
$normal.Location = New-Object System.Drawing.Point 20, 20
$normal.Size = New-Object System.Drawing.Size 400, 26

$secret = New-Object System.Windows.Forms.TextBox
$secret.Name = 'SecretField'
$secret.Location = New-Object System.Drawing.Point 20, 62
$secret.Size = New-Object System.Drawing.Size 400, 26
$secret.UseSystemPasswordChar = $true

$hint = New-Object System.Windows.Forms.Label
$hint.Text = 'top: NormalField        bottom: SecretField (masked)'
$hint.Location = New-Object System.Drawing.Point 20, 100
$hint.Size = New-Object System.Drawing.Size 400, 24
$hint.ForeColor = [System.Drawing.Color]::DimGray

$form.Controls.AddRange(@($normal, $secret, $hint))

$target = if ($Focus -eq 'NormalField') { $normal } else { $secret }

# Focus is asserted by this process, not requested from outside: another process
# calling SetForegroundWindow is subject to Windows' foreground-lock rules and
# can be silently denied, which would make the probe measure the lock rather
# than the guard. A new window claiming focus at startup is the reliable path.
#
# The re-assert is conditional: activating an already-active form is harmless,
# but re-focusing $target would yank focus back out of whichever box the probe
# just clicked — and following a click is exactly what probe step 5 measures.
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$timer.Add_Tick({
  if (-not $form.ContainsFocus) {
    $form.Activate()
    $target.Focus()
  }
})

$form.Add_Shown({
  $form.Activate()
  $target.Focus()
  $timer.Start()
})

[void]$form.ShowDialog()
