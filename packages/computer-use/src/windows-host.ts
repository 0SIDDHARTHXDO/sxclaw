import { Buffer } from 'node:buffer'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type {
  DesktopHost,
  Point,
  ProcessInfo,
  Rect,
  ScreenFrame,
  UiElement,
  WindowInfo
} from './types'
import { stampFrame } from './world-model'

/**
 * The PowerShell host program, as one string.
 *
 * Exported for testing only. A static test reads it to assert that no
 * assignment targets a PowerShell automatic variable — see
 * `windows-host-script.test.ts` for why that check exists and what it cost.
 */
export const HOST_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class CuNative {
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  public const uint MOUSEEVENTF_WHEEL = 0x0800;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {
    public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT {
    public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo;
  }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] p, int cb);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr h);
  [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);

  // The consent dialog owns the foreground input queue. Join it only for this
  // specific activation, detach immediately and let the caller verify the HWND.
  private delegate bool WindowVisitor(IntPtr hwnd, IntPtr context);
  [DllImport("user32.dll")] private static extern bool EnumWindows(WindowVisitor visit, IntPtr context);
  [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
  [DllImport("dwmapi.dll", EntryPoint="DwmGetWindowAttribute")] public static extern int FrameBounds(IntPtr hwnd, int attr, out RECT value, int size);
  public static IntPtr[] VisibleWindows() {
    var windows = new System.Collections.Generic.List<IntPtr>();
    EnumWindows(delegate(IntPtr hwnd, IntPtr unused) {
      int cloaked;
      if (IsWindowVisible(hwnd) && (DwmGetWindowAttribute(hwnd, 14, out cloaked, 4) != 0 || cloaked == 0)) windows.Add(hwnd);
      return true;
    }, IntPtr.Zero);
    return windows.ToArray();
  }

  public static void ActivateReviewedWindow(IntPtr target) {
    var foreground = GetForegroundWindow();
    if (foreground == target) return;
    uint processId;
    var foregroundThread = GetWindowThreadProcessId(foreground, out processId);
    var currentThread = GetCurrentThreadId();
    var attached = foregroundThread != 0 && foregroundThread != currentThread &&
      AttachThreadInput(currentThread, foregroundThread, true);
    try {
      BringWindowToTop(target);
      SetForegroundWindow(target);
    } finally {
      if (attached) AttachThreadInput(currentThread, foregroundThread, false);
    }
  }
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("dwmapi.dll")] public static extern int DwmFlush();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern uint SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32.dll")] public static extern bool CloseClipboard();
  public static INPUT Mouse(uint flags, int data) {
    INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = unchecked((uint)data); return i;
  }
  public static INPUT Key(ushort vk, uint flags) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.dwFlags = flags; return i;
  }
  public static INPUT UnicodeKey(ushort scan, uint flags) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = 0; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags | 0x0004; return i;
  }
  public static void Send(INPUT[] inputs) {
    if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) != inputs.Length)
      throw new InvalidOperationException("Windows did not deliver the requested input (error " + Marshal.GetLastWin32Error() + ").");
  }
}
"@

# UIA bounding rectangles and Electron screen pixels use physical coordinates.
# Pin this host thread to per-monitor-v2 before GetWindowRect/SetCursorPos; do not
# mix DPI-virtualized window bounds with physical screenshot click coordinates.
try { [void][CuNative]::SetThreadDpiAwarenessContext([IntPtr](-4)) }
catch { [void][CuNative]::SetProcessDPIAware() }

$script:elements = @{}
$script:nextId = 1
$stopped = $false

function Out-Json($id, $ok, $data, $error) {
  $payload = @{ id = $id; ok = $ok }
  if ($null -ne $data) { $payload.data = $data }
  if ($null -ne $error) { $payload.error = $error }
  [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress -Depth 8))
  [Console]::Out.Flush()
}

function Get-Exe($processId) {
  try { return (Get-Process -Id $processId -ErrorAction Stop).Path } catch { return '' }
}

function Get-Elevated($processId) {
  try {
    $proc = Get-Process -Id $processId -ErrorAction Stop
    try {
      if (-not $proc.Path) { return $true }
      $null = [IO.File]::OpenRead($proc.Path).Dispose()
      return $false
    } catch [UnauthorizedAccessException] {
      return $true
    } catch {
      return $false
    }
  } catch { return $false }
}

function Test-RectUsable($rect) {
  # UIA hands back System.Windows.Rect.Empty — X = -inf, Width = +inf — for any
  # element it has not laid out yet (collapsed panes, virtualized list rows,
  # detached windows). Casting that to [int] throws "Value was either too large
  # or too small for an Int32" and takes the whole element query down with it,
  # which is how one unlaid-out node in a window could break find_elements.
  # A rect we cannot measure is also a rect we must never aim a click at.
  if ($null -eq $rect) { return $false }
  foreach ($v in @($rect.X, $rect.Y, $rect.Width, $rect.Height)) {
    if ([double]::IsNaN($v) -or [double]::IsInfinity($v)) { return $false }
  }
  return $true
}

function Convert-Window($hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return $null }
  $sb = New-Object System.Text.StringBuilder 512
  [void][CuNative]::GetWindowText($hwnd, $sb, $sb.Capacity)
  $title = $sb.ToString()
  $cb = New-Object System.Text.StringBuilder 256
  [void][CuNative]::GetClassName($hwnd, $cb, $cb.Capacity)
  $class = $cb.ToString()
  $processId = [uint32]0
  [void][CuNative]::GetWindowThreadProcessId($hwnd, [ref]$processId)
  $rect = New-Object CuNative+RECT
  [void][CuNative]::GetWindowRect($hwnd, [ref]$rect)
  $captureRect = New-Object CuNative+RECT
  if ([CuNative]::FrameBounds($hwnd, 9, [ref]$captureRect, 16) -ne 0) { $captureRect = $rect }
  $exe = Get-Exe $processId
  $name = ''
  if ($exe) { $name = [IO.Path]::GetFileName($exe) }
  return @{
    hwnd = [int64]$hwnd
    captureRect = @{ x = $captureRect.Left; y = $captureRect.Top; width = $captureRect.Right - $captureRect.Left; height = $captureRect.Bottom - $captureRect.Top }
    title = $title
    className = $class
    pid = [int]$processId
    exe = $(if ($name) { $name } else { '' })
    rect = @{ x = $rect.Left; y = $rect.Top; width = [Math]::Max(0, $rect.Right - $rect.Left); height = [Math]::Max(0, $rect.Bottom - $rect.Top) }
    visible = [CuNative]::IsWindowVisible($hwnd)
    cloaked = $false
    elevated = [bool](Get-Elevated $processId)
    tier = 'full'
  }
}

function Invoke-Capture($blocked) {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  if ($blocked) {
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::Black)
    $font = New-Object System.Drawing.Font 'Segoe UI', 12
    foreach ($b in $blocked) {
      $rect = New-Object System.Drawing.Rectangle ([int]$b.x), ([int]$b.y), ([int]$b.width), ([int]$b.height)
      $g.FillRectangle($brush, $rect)
      $g.DrawString('BLOCKED APP', $font, [System.Drawing.Brushes]::White, [single]$rect.X, [single]$rect.Y)
    }
    $brush.Dispose(); $font.Dispose()
  }
  $cursor = New-Object CuNative+POINT
  [void][CuNative]::GetCursorPos([ref]$cursor)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(220, 255, 80, 0)), 2
  $g.DrawEllipse($pen, $cursor.X - 8, $cursor.Y - 8, 16, 16)
  $g.DrawLine($pen, $cursor.X - 12, $cursor.Y, $cursor.X + 12, $cursor.Y)
  $g.DrawLine($pen, $cursor.X, $cursor.Y - 12, $cursor.X, $cursor.Y + 12)
  $pen.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $ms.ToArray()
  $g.Dispose(); $bmp.Dispose(); $ms.Dispose()
  return @{
    png = [Convert]::ToBase64String($bytes)
    width = $bounds.Width
    height = $bounds.Height
    scaleFactor = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width / [Math]::Max(1, [System.Windows.Forms.SystemInformation]::PrimaryMonitorSize.Width)
    cursorX = $cursor.X
    cursorY = $cursor.Y
  }
}

# The standard Windows file chooser may expose its filename combo with no
# accessible name. Its documented control ID (cmb13) identifies it in #32770.
function Get-ControlName($el, $isFileDialog) {
  $name = $el.Current.Name
  if (!$name -and $isFileDialog -and $el.Current.AutomationId -eq '1148' -and $el.Current.ClassName -eq 'ComboBoxEx32') { return 'File name' }
  return $name
}

function Convert-Element($el, $owner, $isFileDialog) {
  $name = ''
  $aid = ''
  $cls = ''
  try { $name = Get-ControlName $el $isFileDialog } catch {}
  try { $aid = $el.Current.AutomationId } catch {}
  try { $cls = $el.Current.ClassName } catch {}
  $role = ''
  try { $role = $el.Current.ControlType.ProgrammaticName } catch {}
  $id = [string]$script:nextId
  $script:nextId++
  $script:elements[$id] = @{ element = $el; owner = $owner; label = $name; aid = $aid; role = $role; dialog = $isFileDialog }
  if ($script:elements.Count -gt 1024) { $script:elements.Remove([string]([int]$id - 1024)) }
  $rect = $null
  try { $rect = $el.Current.BoundingRectangle } catch {}
  $measurable = Test-RectUsable $rect
  if ($measurable) { $script:elements[$id].bounds = $rect }
  # NOT $pid: PowerShell variable names are case-insensitive and $PID is a
  # read-only automatic variable holding the current process id. Assigning to
  # it throws, which killed this function — and with it element search and the
  # focusedElement op that backs the password-field guard.
  $targetPid = 0
  try { $targetPid = $el.Current.ProcessId } catch {}
  $hwnd = 0
  try { $hwnd = $el.Current.NativeWindowHandle } catch {}
  $isPassword = $false
  try { $isPassword = $el.Current.IsPassword } catch {}
  $enabled = $false
  try { $enabled = $el.Current.IsEnabled } catch {}
  $isOffscreen = $true
  try { $isOffscreen = $el.Current.IsOffscreen } catch {}
  $value = ''
  try {
    $vp = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    if ($vp -and !$isPassword) { $value = $vp.Current.Value }
  } catch {}
  if ($role -eq 'ControlType.Hyperlink' -and $value) { $script:elements[$id].link = $value }
  return @{
    id = $id
    name = $name
    role = $role
    automationId = $aid
    className = $cls
    hwnd = [int64]$hwnd
    pid = [int]$targetPid
    exe = [IO.Path]::GetFileName((Get-Exe $targetPid))
    rect = $(if ($measurable) { @{ x = [int]$rect.X; y = [int]$rect.Y; width = [int]$rect.Width; height = [int]$rect.Height } } else { @{ x = 0; y = 0; width = 0; height = 0 } })
    enabled = $enabled
    # An unmeasurable rect is reported as offscreen, not merely zeroed: the
    # grounder filters offscreen elements and scores them 0, so an element UIA
    # has not laid out can never be chosen as a click target.
    offscreen = $(if ($measurable) { $isOffscreen } else { $true })
    isPassword = $isPassword
    value = $(if ($isPassword) { '' } else { $value })
  }
}

# Fetch labels in one UIA round trip per scan. Do not cache field values,
# authorization or click geometry. Convert-Element and dispatch read live state.
function Get-ScanElements($root, $condition, $textOnly) {
  $cache = New-Object System.Windows.Automation.CacheRequest
  $cache.Add([System.Windows.Automation.AutomationElement]::NameProperty)
  $cache.Add([System.Windows.Automation.AutomationElement]::IsPasswordProperty)
  if (!$textOnly) {
    $cache.Add([System.Windows.Automation.AutomationElement]::AutomationIdProperty)
    $cache.Add([System.Windows.Automation.AutomationElement]::ClassNameProperty)
    $cache.Add([System.Windows.Automation.AutomationElement]::ControlTypeProperty)
  }
  $cache.Push()
  try {
    $items = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  } finally { $cache.Pop() }
  return ,$items
}

function Invoke-Find($query, $expectedHwnd, $labelsOnly = $false) {
  $handle = [CuNative]::GetForegroundWindow()
  if ($handle -eq [IntPtr]::Zero) { return ,@() }
  if ($null -ne $expectedHwnd -and $handle.ToInt64() -ne [int64]$expectedHwnd) { throw 'The active window changed. Inspect the screen again.' }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
  $condition = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::IsControlElementProperty), $true
  $isFileDialog = $root.Current.ClassName -eq '#32770'
  $found = Get-ScanElements $root $condition $false
  $q = [string]$query
  $out = @()
  $count = 0
  foreach ($el in $found) {
    if ($count -ge 40) { break }
    if ($labelsOnly) {
      try {
        $kind = $el.Cached.ControlType.ProgrammaticName -replace '^ControlType[.]', ''
        if ($kind -notmatch '^(Button|CheckBox|ComboBox|Hyperlink|TabItem|MenuItem|RadioButton|SplitButton|TreeItem|ListItem)$') { continue }
        if ($el.Cached.IsPassword -or $el.Current.IsOffscreen -or !(Test-RectUsable $el.Current.BoundingRectangle)) { continue }
        $label = [string]$el.Cached.Name
        if (!$label.Trim() -or ($q -and ($kind + ' ' + $label).IndexOf($q, [StringComparison]::OrdinalIgnoreCase) -lt 0)) { continue }
        $out += @{ name = $label.Substring(0, [Math]::Min(120,$label.Length)); role = $kind; enabled = $el.Current.IsEnabled }
        $count++
      } catch { continue }
      continue
    }
    if ($q) {
      $name = ''
      $aid = ''
      $cls = ''
      $role = ''
      try { $name = $el.Cached.Name } catch {}
      try { $aid = $el.Cached.AutomationId } catch {}
      try { $cls = $el.Cached.ClassName } catch {}
      try { $role = $el.Cached.ControlType.ProgrammaticName } catch {}
      if (!$name -and $isFileDialog -and $aid -eq '1148' -and $cls -eq 'ComboBoxEx32') { $name = 'File name' }
      $blob = ($name + ' ' + $aid + ' ' + $cls + ' ' + $role)
      if (($blob -notmatch [regex]::Escape($q)) -and ($blob.ToLower().IndexOf($q.ToLower()) -lt 0)) { continue }
    }
    $out += Convert-Element $el $handle $isFileDialog
    $count++
  }
  # Preserve the array when UI Automation finds exactly one control.
  return ,$out
}

$vk = @{
  enter = 0x0D; tab = 0x09; esc = 0x1B; escape = 0x1B; backspace = 0x08; delete = 0x2E; space = 0x20
  up = 0x26; down = 0x28; left = 0x25; right = 0x27; home = 0x24; end = 0x23
  pageup = 0x21; pagedown = 0x22
  w = 0x57; d = 0x44; k = 0x4B; j = 0x4A; l = 0x4C; t = 0x54; f = 0x46; o = 0x4F; a = 0x41; c = 0x43; s = 0x53; v = 0x56; x = 0x58; z = 0x5A; y = 0x59; i = 0x49; m = 0x4D; f4 = 0x73
  ctrl = 0x11; shift = 0x10; alt = 0x12; win = 0x5B
}

function Send-Key($combo) {
  $parts = $combo.ToLower().Split('+')
  $mods = @()
  $key = $parts[-1]
  for ($index = 0; $index -lt $parts.Length - 1; $index++) {
    $p = $parts[$index]
    if ($vk.ContainsKey($p)) { $mods += [uint16]$vk[$p] }
  }
  if (-not $vk.ContainsKey($key)) { throw "Key $key is not allowlisted." }
  $inputs = @()
  foreach ($m in $mods) { $inputs += [CuNative]::Key($m, 0) }
  $inputs += [CuNative]::Key([uint16]$vk[$key], 0)
  $inputs += [CuNative]::Key([uint16]$vk[$key], 2)
  for ($i = $mods.Length - 1; $i -ge 0; $i--) { $inputs += [CuNative]::Key($mods[$i], 2) }
  [CuNative]::Send($inputs)
}

# Chromium can put the renderer in a child HWND with a different PID.
# Resolve only same-executable children of the actual hit, never an owned
# top-level popup, another app, or an unidentified process.
function Get-PointWindow([int]$x, [int]$y) {
  $p = New-Object CuNative+POINT
  $p.X = $x; $p.Y = $y
  $handle = [CuNative]::WindowFromPoint($p)
  if ($handle -eq [IntPtr]::Zero) { return $null }
  $root = [CuNative]::GetAncestor($handle,2)
  if ($root -eq $handle) { return Convert-Window $handle }
  $child = Convert-Window $handle
  $parent = Convert-Window $root
  if (!$child -or !$parent -or $child.elevated -or $parent.elevated) { return $null }
  if ($child.pid -eq $parent.pid) { return $parent }
  $path = Get-Exe $child.pid
  if ($child.className -eq 'Chrome_RenderWidgetHostHWND' -and $path -and $path -eq (Get-Exe $parent.pid)) { return $parent }
  return $null
}

function Assert-KeyboardTarget($expected) {
  if ($null -ne $expected -and [CuNative]::GetForegroundWindow().ToInt64() -ne [int64]$expected) {
    throw 'The active window changed. Inspect the screen again before sending keyboard input.'
  }
}

function Assert-NotStopped {
  if ($stopped) { throw 'Actuation was emergency-stopped.' }
}

function Move-ReviewedPointer([int]$x,[int]$y,$expected) {
  Assert-NotStopped
  $owner = [CuNative]::GetForegroundWindow()
  if ($owner -eq [IntPtr]::Zero -or ($null -ne $expected -and $owner.ToInt64() -ne [long]$expected)) {
    throw 'Focus changed before pointer movement. Inspect the intended window again.'
  }
  $pos = New-Object CuNative+POINT
  if (![CuNative]::GetCursorPos([ref]$pos)) { throw 'Windows could not locate the pointer.' }
  $dx = $x - $pos.X; $dy = $y - $pos.Y
  $frames = [Math]::Min(7,[int][Math]::Ceiling([Math]::Sqrt($dx*$dx + $dy*$dy) / 48))
  $lastX = $pos.X; $lastY = $pos.Y
  for ($i=1; $i -le $frames; $i++) {
    $p = $i / $frames; $t = $p*$p*(3-2*$p)
    $nextX = [int]($x - $dx*(1-$t)); $nextY = [int]($y - $dy*(1-$t))
    Assert-PointerPosition $lastX $lastY $owner
    if (![CuNative]::SetCursorPos($nextX,$nextY)) { throw 'Windows could not move the pointer.' }
    $lastX = $nextX; $lastY = $nextY
    Start-Sleep -Milliseconds 10
  }
  Assert-PointerPosition $x $y $owner
  return $owner
}

function Assert-PointerPosition([int]$x,[int]$y,[IntPtr]$owner) {
  Assert-NotStopped
  $now = New-Object CuNative+POINT
  if ([CuNative]::GetForegroundWindow() -ne $owner -or ![CuNative]::GetCursorPos([ref]$now) -or
      $now.X -ne $x -or $now.Y -ne $y) { throw 'Pointer or focus changed. Recheck the screen before clicking.' }
}

function Assert-PointerTarget([int]$x,[int]$y,[IntPtr]$owner) {
  $hit = Get-PointWindow $x $y
  if (!$hit -or $hit.elevated -or $hit.hwnd -ne $owner.ToInt64()) {
    throw 'Another window covers this control. Inspect the screen again.'
  }
  Assert-PointerPosition $x $y $owner
}

[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::Out.WriteLine((@{ id = 'ready'; ok = $true; data = 'ready' } | ConvertTo-Json -Compress))
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim().Length -eq 0) { continue }
  $req = $line | ConvertFrom-Json
  $id = $req.id
  try {
    switch ($req.op) {
      'ping' { Out-Json $id $true @{ pong = $true } $null }
      'emergencyStop' { $stopped = $true; Out-Json $id $true @{ stopped = $true } $null }
      'capture' {
        $blocked = @()
        if ($req.blocked) { $blocked = $req.blocked }
        Out-Json $id $true (Invoke-Capture $blocked) $null
      }
      'foregroundWindow' {
        $handle = [CuNative]::GetForegroundWindow()
        $front = Convert-Window $handle
        if ([CuNative]::GetForegroundWindow() -ne $handle) { $front = $null }
        Out-Json $id $true $front $null
      }
      'listWindows' {
        $windows = @()
        $foreground = [CuNative]::GetForegroundWindow()
        $front = Convert-Window $foreground
        $ordered = @([CuNative]::VisibleWindows())
        # Never treat the transparent perimeter as an opaque full-monitor
        # occluder. Both its native handle and owner must match this app.
        if ($req.perimeter -and $req.owner) {
          $edge = [IntPtr]([int64]$req.perimeter)
          $owner = [uint32]0
          [void][CuNative]::GetWindowThreadProcessId($edge, [ref]$owner)
          if ($owner -eq $req.owner -and $edge -ne $foreground) {
            $ordered = @($ordered | Where-Object { $_ -ne $edge })
          }
        }
        if ($front) {
          # EnumWindows returns top-level windows in Z order. Keep obscuring rectangles
          # for an independent thumbnail of the foreground application.
          $above = @()
          foreach ($handle in $ordered) {
            if ($handle -eq $foreground) { $front['occludedBy'] = $above; break }
            if ([CuNative]::IsIconic($handle)) { continue }
            $bounds = New-Object CuNative+RECT
            if (-not [CuNative]::GetWindowRect($handle, [ref]$bounds)) { break }
            $above += @{x=$bounds.Left;y=$bounds.Top;width=$bounds.Right-$bounds.Left;height=$bounds.Bottom-$bounds.Top}
          }
          $windows += $front
        }
        $ordered | Where-Object { $_ -ne $foreground } | ForEach-Object {
          $w = Convert-Window $_
          if ($w) { $windows += $w }
        }
        Out-Json $id $true $windows $null
      }
      'windowFromPoint' {
        Out-Json $id $true (Get-PointWindow $req.x $req.y) $null
      }
      'inspectControls' { Out-Json $id $true (Invoke-Find $req.query $req.expectedHwnd $true) $null }
      'findElements' { Out-Json $id $true (Invoke-Find $req.query $req.expectedHwnd) $null }
      { $_ -in 'invokeElement','fillField' } {
        Assert-NotStopped
        $entry = $script:elements[[string]$req.elementId]
        if (!$entry -or [CuNative]::GetForegroundWindow() -ne $entry.owner) { throw 'The control is stale. Find it again in the active window.' }
        $el = $entry.element
        if ($el.Current.IsOffscreen -or !$el.Current.IsEnabled) { throw 'The control is no longer available.' }
        $pattern = $null
        if (!$entry.bounds -or !$entry.bounds.Equals($el.Current.BoundingRectangle)) {
          throw 'Control moved. Wait for it to stabilize and locate it again.'
        }
        if ($el.Current.IsPassword -or (Get-ControlName $el $entry.dialog) -cne $entry.label -or
            $el.Current.AutomationId -cne $entry.aid -or $el.Current.ControlType.ProgrammaticName -cne $entry.role) {
          throw 'Control identity changed. Inspect the screen again.'
        }
        if ($entry.ContainsKey('link')) {
          $currentLink = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
          if (!$currentLink -or $currentLink.Current.Value -cne $entry.link) {
            throw 'Link destination changed. Inspect the result again.'
          }
        }
        if ($req.op -eq 'fillField') {
          if ($entry.dialog -or !$entry.label -or $el.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit -or
              $entry.owner.ToInt64() -ne [long]$req.expectedHwnd -or
              !$el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern) -or
              $pattern.Current.IsReadOnly -or $pattern.Current.Value -cne '') { throw 'Choose an empty, writable input.' }
          # Only HTML document fields, never the browser address bar, console or a native dialog.
          $node = $el
          $document = $false
          for ($i = 0; $i -lt 48; $i++) {
            $node = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($node)
            if (!$node) { break }
            if ($node.Current.ControlType -eq [System.Windows.Automation.ControlType]::Document) { $document = $true; break }
          }
          Assert-NotStopped
          if (!$document -or [CuNative]::GetForegroundWindow() -ne $entry.owner -or $el.Current.IsPassword -or
              $el.Current.Name -cne $entry.label -or $pattern.Current.Value -cne '') { throw 'The web form is no longer ready.' }
          try {
            $pattern.SetValue([string]$req.text)
            # Browser accessibility caches update asynchronously. Never repeat SetValue.
            $matched = $false
            foreach ($delay in 60,100,180,300,400) {
              Start-Sleep -Milliseconds $delay
              Assert-NotStopped
              if ([CuNative]::GetForegroundWindow() -ne $entry.owner -or $el.Current.IsPassword -or
                  $el.Current.Name -cne $entry.label) { break }
              if ($pattern.Current.Value -ceq [string]$req.text) { $matched = $true; break }
            }
          } catch { throw 'Could not verify the form value. Inspect before retrying.' }
          Out-Json $id $true @{ verified = $matched } $null
          break
        }
        # Match the rounded rectangle in the observation, including odd widths.
        $r = $entry.bounds
        if (-not (Test-RectUsable $r)) { throw 'Element has no measurable bounds.' }
        $cx = [int]$r.X + [Math]::Ceiling([int]$r.Width/2)
        $cy = [int]$r.Y + [Math]::Ceiling([int]$r.Height/2)
        $owner = Move-ReviewedPointer $cx $cy $entry.owner.ToInt64()
        # Hover can open a flyout inside the same HWND. Require a hit on the
        # reviewed control or a child such as its icon before pressing.
        $pos = [System.Windows.Point]::new($cx,$cy)
        # Chromium may return a cached control on the first accessibility hit
        # after layout. Prime the provider, then require two consistent hits.
        [void][System.Windows.Automation.AutomationElement]::FromPoint($pos)
        foreach ($delay in 68,32) {
          Start-Sleep -Milliseconds $delay
          Assert-PointerPosition $cx $cy $owner
          $hit = [System.Windows.Automation.AutomationElement]::FromPoint($pos)
          for ($depth=0; $hit -and $depth -lt 12; $depth++) {
            if ([System.Windows.Automation.Automation]::Compare($hit,$el)) { break }
            if ($hit.Current.IsPassword -or $hit.Current.ControlType.ProgrammaticName -notmatch '^ControlType[.](Text|Image|Group|Pane)$') {
              throw 'Another control covers the target. The visible action changed.'
            }
            $hit = [System.Windows.Automation.TreeWalker]::RawViewWalker.GetParent($hit)
          }
          if (!$hit -or $depth -ge 12) { throw 'Control changed under the pointer. Locate it again.' }
          # Chromium can cache a stale destination when only the href changes.
          # Focus after the first hit, then recheck the hit and value before pressing.
          if ($delay -eq 68 -and $entry.ContainsKey('link') -and $el.Current.IsKeyboardFocusable) {
            $el.SetFocus()
            Start-Sleep -Milliseconds 80
            Assert-PointerPosition $cx $cy $owner
            if (!$el.Current.HasKeyboardFocus) { throw 'Link focus changed. Inspect the result again.' }
          }
        }
        if (!$r.Equals($el.Current.BoundingRectangle) -or $el.Current.IsOffscreen -or
            !$el.Current.IsEnabled -or $el.Current.IsPassword -or
            (Get-ControlName $el $entry.dialog) -cne $entry.label -or $el.Current.AutomationId -cne $entry.aid -or
            $el.Current.ControlType.ProgrammaticName -cne $entry.role) { throw 'Control changed under the pointer. Locate it again.' }
        if ($entry.ContainsKey('link') -and $currentLink.Current.Value -cne $entry.link) {
          throw 'Link destination changed under the pointer. Inspect the result again.'
        }
        Assert-PointerTarget $cx $cy $owner
        [CuNative]::Send(@([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0)))
        Out-Json $id $true @{ ok = $true; note = 'Clicked visible control.' } $null
      }
      'focusWindow' {
        Assert-NotStopped
        $needle = [string]$req.title
        if (-not $needle.Trim()) { throw 'Enter the window title.' }
        $matchesFound = @([CuNative]::VisibleWindows() | ForEach-Object {
          $title = New-Object System.Text.StringBuilder 512
          [void][CuNative]::GetWindowText($_, $title, $title.Capacity)
          if ((-not $req.expectedHwnd -or $_.ToInt64() -eq [long]$req.expectedHwnd) -and $title.ToString().IndexOf($needle, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $_ }
        })
        if ($matchesFound.Count -ne 1) { throw 'Choose one visible window with a unique title.' }
        $targetHandle = $matchesFound[0]
        $hit = Convert-Window $targetHandle
        if ($null -eq $hit -or $hit.elevated -or ($req.expectedPid -and $hit.pid -ne $req.expectedPid)) { throw 'This window cannot receive desktop input.' }
        # A restored Chrome window can transiently report foreground before its
        # compositor and the closing approval dialog have finished switching.
        $beforeFocus = [CuNative]::GetForegroundWindow()
        if ([CuNative]::IsIconic($targetHandle)) { [void][CuNative]::ShowWindow($targetHandle, 9) }
        $stable = 0
        for ($check = 0; $check -lt 24; $check++) {
          Assert-NotStopped
          $currentPid = [uint32]0
          [void][CuNative]::GetWindowThreadProcessId($targetHandle, [ref]$currentPid)
          if ($currentPid -ne $hit.pid -or ![CuNative]::IsWindowVisible($targetHandle)) { throw 'The reviewed window closed or was replaced.' }
          $currentTitle = New-Object System.Text.StringBuilder 512
          [void][CuNative]::GetWindowText($targetHandle, $currentTitle, $currentTitle.Capacity)
          if ($currentTitle.ToString() -cne $hit.title) { throw 'The reviewed window title changed. Inspect the target again.' }
          $activeHandle = [CuNative]::GetForegroundWindow()
          if ($activeHandle -eq $targetHandle -and ![CuNative]::IsIconic($targetHandle)) {
            if (++$stable -ge 4) { break }
          } else {
            $stable = 0
            if (($check -eq 0 -or $check -eq 8) -and ($activeHandle -eq $beforeFocus -or $activeHandle -eq [IntPtr]::Zero)) {
              [CuNative]::ActivateReviewedWindow($targetHandle)
            }
          }
          Start-Sleep -Milliseconds 50
        }
        [void][CuNative]::DwmFlush()
        if ([CuNative]::IsIconic($targetHandle)) { throw 'The requested window is still minimized. Restore it before continuing.' }
        if ($stable -lt 4 -or [CuNative]::GetForegroundWindow() -ne $targetHandle) { throw 'Windows kept another window in focus. Select the requested window and retry.' }
        Out-Json $id $true @{ ok = $true; note = $hit.title } $null
      }
      'openApplication' {
        Assert-NotStopped
        $name = [string]$req.name
        if ($name -match '[;&|<>\`$]') { throw 'Refusing shell metacharacters in application path.' }
        if ($name -match '^[a-zA-Z0-9][a-zA-Z0-9 _.()-]*$') {
          if (!$name.EndsWith('.exe',[StringComparison]::OrdinalIgnoreCase)) { $name += '.exe' }
          $paths = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths')
          $candidates = @()
          foreach ($parent in $paths) {
            $entry = Get-Item -LiteralPath (Join-Path $parent $name) -ErrorAction SilentlyContinue
            if ($entry) { $candidates += [Environment]::ExpandEnvironmentVariables(([string]$entry.GetValue('')).Trim('"')) }
          }
          if ($name -ieq 'wordpad.exe') { $candidates += Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Windows NT\\Accessories\\wordpad.exe' }
          $command = Get-Command -Name $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
          if ($command) { $candidates += $command.Source }
          $path = $candidates | Where-Object { $_ -and [IO.Path]::GetFileName($_) -ieq $name -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
          # Packaged apps may have a Start entry without an App Paths entry or execution alias.
          if (!$path) {
            $displayName = [IO.Path]::GetFileNameWithoutExtension($name)
            $entries = @(Get-StartApps -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $displayName -and $_.AppID -match '^[A-Za-z0-9._-]+![A-Za-z0-9._-]+$' })
            if ($entries.Count -eq 1) {
              $appId = $entries[0].AppID
              $family,$idPart = $appId.Split('!')
              $package = Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq $family } | Select-Object -First 1
              if ($package) {
                $declared = (Get-AppxPackageManifest $package).Package.Applications.Application | Where-Object { $_.Id -eq $idPart }
                if ($declared -and [IO.Path]::GetFileName([string]$declared.Executable) -ieq $name) {
                  Start-Process -FilePath (Join-Path $env:WINDIR 'explorer.exe') -ArgumentList ('shell:AppsFolder\' + $appId) | Out-Null
                  Out-Json $id $true @{ ok = $true; note = "started $name" } $null
                  continue
                }
              }
            }
          }
          if (!$path) { throw "Windows could not locate $name. Open it from Start and continue with its window, or choose an installed alternative." }
          $name = $path
        }
        Start-Process -FilePath $name | Out-Null
        Out-Json $id $true @{ ok = $true; note = "started $name" } $null
      }
      'listProcesses' {
        $list = @([Diagnostics.Process]::GetProcesses() | ForEach-Object {
          try { @{ pid = $_.Id; name = $_.ProcessName; exe = $_.ProcessName + '.exe'; elevated = $false } }
          catch [InvalidOperationException] { }
          finally { $_.Dispose() }
        })
        Out-Json $id $true $list $null
      }
      'move' {
        [void](Move-ReviewedPointer $req.x $req.y $req.expectedHwnd)
        Out-Json $id $true @{ ok = $true } $null
      }
      'leftClick' {
        $owner = Move-ReviewedPointer $req.x $req.y $req.expectedHwnd
        Assert-PointerTarget $req.x $req.y $owner
        $seq = @([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0))
        if ($req.double) { $seq += @([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0)) }
        [CuNative]::Send($seq)
        Out-Json $id $true @{ ok = $true } $null
      }
      'rightClick' {
        $owner = Move-ReviewedPointer $req.x $req.y $req.expectedHwnd
        Assert-PointerTarget $req.x $req.y $owner
        [CuNative]::Send(@([CuNative]::Mouse(8,0), [CuNative]::Mouse(16,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'middleClick' {
        $owner = Move-ReviewedPointer $req.x $req.y $req.expectedHwnd
        Assert-PointerTarget $req.x $req.y $owner
        [CuNative]::Send(@([CuNative]::Mouse(32,0), [CuNative]::Mouse(64,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'scroll' {
        $owner = Move-ReviewedPointer $req.x $req.y $req.expectedHwnd
        Assert-PointerTarget $req.x $req.y $owner
        [CuNative]::Send(@([CuNative]::Mouse(0x0800, [int]$req.amount)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'drag' {
        Assert-NotStopped
        if ($req.fromHwnd) {
          $endHit = Get-PointWindow $req.toX $req.toY
          $startHit = Get-PointWindow $req.fromX $req.fromY
          if (!$startHit -or !$endHit -or $startHit.elevated -or $endHit.elevated -or
              $startHit.hwnd -ne $req.fromHwnd -or $startHit.pid -ne $req.fromPid -or
              $endHit.hwnd -ne $req.toHwnd -or $endHit.pid -ne $req.toPid -or
              [CuNative]::GetForegroundWindow().ToInt64() -ne $req.fromHwnd) {
            throw 'The drag target moved or another window is covering it. Check both endpoints again.'
          }
        }
        if (-not [CuNative]::SetCursorPos([int]$req.fromX, [int]$req.fromY)) { throw 'Windows refused the drag start.' }
        Start-Sleep -Milliseconds 45
        Assert-NotStopped
        Assert-KeyboardTarget $req.fromHwnd
        [CuNative]::Send(@([CuNative]::Mouse(2,0)))
        try {
          Start-Sleep -Milliseconds 45
          $duration = [Math]::Min(2000, [Math]::Max(100, [int]$req.durationMs))
          $steps = [int][Math]::Ceiling($duration / 25)
          for ($step = 1; $step -le $steps; $step++) {
            if ($req.fromHwnd -and [CuNative]::GetForegroundWindow().ToInt64() -ne $req.fromHwnd) {
              throw 'Focus changed during the drag. Inspect the result before continuing.'
            }
            $ratio = $step / $steps
            $nextX = [int][Math]::Round($req.fromX + ($req.toX - $req.fromX) * $ratio)
            $nextY = [int][Math]::Round($req.fromY + ($req.toY - $req.fromY) * $ratio)
            if (-not [CuNative]::SetCursorPos($nextX, $nextY)) { throw 'Windows stopped the drag.' }
            Start-Sleep -Milliseconds 25
          }
        } finally {
          [CuNative]::Send(@([CuNative]::Mouse(4,0)))
        }
        Out-Json $id $true @{ ok = $true } $null
      }
      'typeText' {
        Assert-NotStopped
        $text = [string]$req.text
        if ($text.Length -gt 5000) { $text = $text.Substring(0,5000) }
        Assert-KeyboardTarget $req.expectedHwnd
        $field = [System.Windows.Automation.AutomationElement]::FocusedElement
        if ($field -and $field.Current.IsPassword) { throw 'Typing into a credential field is blocked.' }
        # Use the native edit value for an empty field. For existing content,
        # normal keyboard insertion preserves the selection and caret.
        $valuePattern = $null
        if ($field -and $field.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit -and
            $field.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valuePattern) -and
            !$valuePattern.Current.IsReadOnly -and $valuePattern.Current.Value -ceq '') {
          Assert-KeyboardTarget $req.expectedHwnd
          if (!$field.Current.HasKeyboardFocus) { throw 'The text field lost focus. Inspect it again before typing.' }
          $valuePattern.SetValue($text)
          Out-Json $id $true @{ ok = $true } $null
          continue
        }
        foreach ($ch in $text.ToCharArray()) {
          Assert-KeyboardTarget $req.expectedHwnd
          $code = [uint16][char]$ch
          [CuNative]::Send(@([CuNative]::UnicodeKey($code, 0), [CuNative]::UnicodeKey($code, 2)))
        }
        Out-Json $id $true @{ ok = $true } $null
      }
      'key' {
        Assert-NotStopped
        Assert-KeyboardTarget $req.expectedHwnd
        if ($req.expectedHwnd) {
          $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]([int64]$req.expectedHwnd))
          $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
          if ($focused -and $root -and $focused.Current.ProcessId -eq $root.Current.ProcessId -and $focused.Current.IsKeyboardFocusable) { $focused.SetFocus() }
          Assert-KeyboardTarget $req.expectedHwnd
        }
        Send-Key ([string]$req.combo)
        Out-Json $id $true @{ ok = $true } $null
      }
      'releaseHeld' {
        foreach ($vkCode in 0x10,0x11,0x12,0x5B) {
          [CuNative]::Send(@([CuNative]::Key([uint16]$vkCode, 2)))
        }
        [CuNative]::Send(@([CuNative]::Mouse(4,0), [CuNative]::Mouse(16,0), [CuNative]::Mouse(64,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'clipboardRead' {
        $t = ''
        try { $t = [System.Windows.Forms.Clipboard]::GetText() } catch {}
        Out-Json $id $true @{ text = $t } $null
      }
      'clipboardWrite' {
        Assert-NotStopped
        [System.Windows.Forms.Clipboard]::SetText([string]$req.text)
        Out-Json $id $true @{ ok = $true } $null
      }
      'fileExists' {
        Out-Json $id $true @{ exists = [IO.File]::Exists([string]$req.path) } $null
      }
      'readFileHead' {
        $path = [string]$req.path
        $max = [int]$req.maxBytes
        if (-not [IO.File]::Exists($path)) { throw "missing $path" }
        $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
        try {
          $buf = New-Object byte[] ([Math]::Min($max, [Math]::Max(1, $fs.Length)))
          $n = $fs.Read($buf, 0, $buf.Length)
          $text = [Text.Encoding]::UTF8.GetString($buf, 0, $n)
          Out-Json $id $true @{ text = $text } $null
        } finally { $fs.Dispose() }
      }
      'readText' {
        $fg = [CuNative]::GetForegroundWindow()
        if ($fg -eq [IntPtr]::Zero) { throw 'There is no active window to read.' }
        Assert-KeyboardTarget $req.expectedHwnd
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($fg)
        $condition = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::IsOffscreenProperty), $false
        $controls = Get-ScanElements $root $condition $true
        $lines = New-Object 'System.Collections.Generic.List[string]'
        foreach ($el in $controls) {
          try {
            if ($el.Cached.IsPassword) { continue }
            $label = $el.Cached.Name
            if ($label -and ($lines.Count -eq 0 -or $lines[$lines.Count - 1] -cne $label)) {
              $lines.Add($label.Substring(0, [Math]::Min(600,$label.Length)))
              if ($lines.Count -gt 200) { $lines.RemoveAt(0) }
            }
          } catch [System.Windows.Automation.ElementNotAvailableException] { continue }
        }
        Assert-KeyboardTarget $fg.ToInt64()
        $joined = $lines -join [Environment]::NewLine
        Out-Json $id $true @{ text = $joined.Substring([Math]::Max(0,$joined.Length - 8000)) } $null
      }
      'focusedElement' {
        # Reports the element that owns keyboard focus, so the safety gate can
        # see IsPassword before any text is injected. Typing into a credential
        # field is a hard block, and this is the only place that signal exists.
        $fg = [CuNative]::GetForegroundWindow()
        if ($fg -eq [IntPtr]::Zero) { Out-Json $id $true $null $null; continue }
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($fg)
        if ($null -eq $root) { Out-Json $id $true $null $null; continue }
        $focused = $null
        try { $focused = [System.Windows.Automation.AutomationElement]::FocusedElement } catch {}
        if ($null -eq $focused) { Out-Json $id $true $null $null; continue }
        $row = Convert-Element $focused $fg
        # Never return the contents of a credential field, even to our own gate.
        if ($row.isPassword) { $row.value = '' }
        Out-Json $id $true $row $null
      }
      'isLocked' {
        $r = [IntPtr]::Zero
        $ok = [CuNative]::SendMessageTimeout([IntPtr]0xFFFF, 0x00, [IntPtr]::Zero, [IntPtr]::Zero, 2, 200, [ref]$r)
        Out-Json $id $true @{ locked = ($ok -eq 0) } $null
      }
      default { throw "Unknown op $($req.op)" }
    }
  } catch {
    Out-Json $id $false $null $_.Exception.Message
  }
}
`

interface HostResponse {
  readonly id: string
  readonly ok: boolean
  readonly data?: unknown
  readonly error?: string
}

export class PowerShellDesktopHost implements DesktopHost {
  constructor(private readonly perimeter?: () => number | undefined) {}
  #child: ChildProcessWithoutNullStreams | null = null
  #buffer = ''
  readonly #pending = new Map<string, { resolve: (value: HostResponse) => void; reject: (error: Error) => void }>()
  #ready: Promise<void> | null = null

  async capturePrimary(blocked: readonly Rect[] = []): Promise<ScreenFrame> {
    const data = await this.#request<{ png: string; width: number; height: number; scaleFactor: number }>('capture', {
      blocked
    })
    const png = Buffer.from(data.png, 'base64')
    return stampFrame(png, data.width, data.height, Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1)
  }

  async captureMasked(blocked: readonly Rect[]): Promise<ScreenFrame> {
    const data = await this.#request<{ png: string; width: number; height: number; scaleFactor: number }>('capture', {
      blocked
    })
    const png = Buffer.from(data.png, 'base64')
    return stampFrame(png, data.width, data.height, Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1)
  }

  async listWindows(): Promise<readonly WindowInfo[]> {
    const border = this.perimeter?.()
    const data = await this.#request<unknown>('listWindows', border ? {perimeter:border, owner:process.pid} : {})
    return asWindows(data)
  }

  async foregroundWindow(): Promise<WindowInfo | null> {
    const current = await this.#request<unknown>('foregroundWindow', {})
    return asWindows(current)[0] ?? null
  }

  async windowFromPoint(point: Point): Promise<WindowInfo | null> {
    const data = await this.#request<unknown>('windowFromPoint', { x: point.x, y: point.y })
    const windows = asWindows(data === null ? [] : [data])
    return windows[0] ?? null
  }

  async inspectControls(query: string, expectedHwnd: number) {
    const data = await this.#request<unknown>('inspectControls', { query, expectedHwnd })
    if (!Array.isArray(data)) throw Error('Could not inspect the control list. Retry with a narrower query.')
    return data.slice(0, 40).flatMap(item =>
      item && typeof item.name === 'string' && typeof item.role === 'string' && typeof item.enabled === 'boolean'
        ? [{name: String(item.name).slice(0, 120), role: String(item.role).slice(0, 32), enabled: Boolean(item.enabled)}]
        : [])
  }

  async findElements(query: string, expectedHwnd?: number): Promise<readonly UiElement[]> {
    const data = await this.#request<unknown>('findElements', { query, expectedHwnd })
    return asElements(data)
  }

  async fillField(elementId: string, text: string, expectedHwnd: number): Promise<boolean> {
    const response = await this.#request<{ verified: boolean }>('fillField', { elementId, text, expectedHwnd })
    return response.verified === true
  }

  async invokeElement(elementId: string): Promise<{ ok: boolean; note: string }> {
    const data = await this.#request<{ ok: boolean; note: string }>('invokeElement', { elementId })
    return { ok: data.ok === true, note: data.note ?? 'invoked' }
  }

  async focusWindow(titleSubstring: string, expected?: Pick<WindowInfo, 'hwnd' | 'pid'>): Promise<{ ok: boolean; note: string }> {
    const data = await this.#request<{ ok: boolean; note: string }>('focusWindow', { title: titleSubstring, expectedHwnd: expected?.hwnd, expectedPid: expected?.pid })
    return { ok: data.ok === true, note: data.note ?? titleSubstring }
  }

  async openApplication(nameOrPath: string): Promise<{ ok: boolean; note: string }> {
    try {
      const data = await this.#request<{ ok: boolean; note: string }>('openApplication', { name: nameOrPath })
      return { ok: data.ok === true, note: data.note ?? nameOrPath }
    } catch (error) {
      return { ok: false, note: error instanceof Error ? error.message : 'Application launch failed.' }
    }
  }

  async listProcesses(): Promise<readonly ProcessInfo[]> {
    const data = await this.#request<unknown>('listProcesses', {})
    if (!Array.isArray(data)) return []
    return data.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return []
      const row = item as Record<string, unknown>
      return [{
        pid: Number(row.pid) || 0,
        name: String(row.name ?? ''),
        exe: String(row.exe ?? ''),
        elevated: row.elevated === true
      }]
    })
  }

  async move(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('move', { ...point, expectedHwnd })
  }

  async leftClick(point: Point, double = false, expectedHwnd?: number): Promise<void> {
    await this.#request('leftClick', { ...point, double, expectedHwnd })
  }

  async rightClick(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('rightClick', { ...point, expectedHwnd })
  }

  async middleClick(point: Point, expectedHwnd?: number): Promise<void> {
    await this.#request('middleClick', { ...point, expectedHwnd })
  }

  async drag(from: Point, to: Point, durationMs: number, expected?: { from: WindowInfo; to: WindowInfo }): Promise<void> {
    await this.#request('drag', {
      fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, durationMs,
      fromHwnd: expected?.from.hwnd, fromPid: expected?.from.pid,
      toHwnd: expected?.to.hwnd, toPid: expected?.to.pid
    })
  }

  async scroll(point: Point, amount: number, expectedHwnd?: number): Promise<void> {
    await this.#request('scroll', { x: point.x, y: point.y, amount: amount * 120, expectedHwnd })
  }

  async typeText(text: string, expectedHwnd?: number): Promise<void> {
    await this.#request('typeText', { text: text.slice(0, 5_000), expectedHwnd })
  }

  async key(combo: string, expectedHwnd?: number): Promise<void> {
    await this.#request('key', { combo, expectedHwnd })
  }

  async releaseHeld(): Promise<void> {
    if (this.#child === null || this.#child.killed) return
    await this.#request('releaseHeld', {}, { existingOnly: true, timeoutMs: 500 }).catch(() => undefined)
  }

  async clipboardRead(): Promise<string> {
    const data = await this.#request<{ text: string }>('clipboardRead', {})
    return data.text ?? ''
  }

  async clipboardWrite(text: string): Promise<void> {
    await this.#request('clipboardWrite', { text })
  }

  async fileExists(path: string): Promise<boolean> {
    const data = await this.#request<{ exists: boolean }>('fileExists', { path })
    return data.exists === true
  }

  async readFileHead(path: string, maxBytes: number): Promise<string> {
    const data = await this.#request<{ text: string }>('readFileHead', { path, maxBytes })
    return data.text ?? ''
  }

  async readText(_region?: Rect, expectedHwnd?: number): Promise<string> {
    const data = await this.#request<{ text: string }>('readText', { expectedHwnd })
    return data.text ?? ''
  }

  /**
   * The element holding keyboard focus, or null when it cannot be determined.
   *
   * Null is a real answer here, not an error: a host without UI Automation, or
   * a foreground window that exposes no focused child, genuinely cannot say
   * whether the next keystroke lands in a credential field.
   */
  async focusedElement(): Promise<UiElement | null> {
    const data = await this.#request<unknown>('focusedElement', {})
    if (data === null || data === undefined) return null
    const elements = asElements([data])
    return elements[0] ?? null
  }

  async isWorkstationLocked(): Promise<boolean> {
    const data = await this.#request<{ locked: boolean }>('isLocked', {})
    return data.locked === true
  }

  async emergencyStop(): Promise<void> {
    const child = this.#child
    if (child === null || child.killed) return
    await this.#request('emergencyStop', {}, { existingOnly: true, timeoutMs: 500 }).catch(() => undefined)
    await this.releaseHeld()
    if (child !== null && !child.killed) {
      child.kill()
    }
    this.#child = null
    this.#ready = null
    for (const pending of this.#pending.values()) pending.reject(new Error('Actuation was emergency-stopped.'))
    this.#pending.clear()
  }

  async dispose(): Promise<void> {
    await this.releaseHeld()
    if (this.#child !== null && !this.#child.killed) this.#child.kill()
    this.#child = null
    this.#ready = null
  }

  async #ensure(): Promise<void> {
    if (process.platform !== 'win32') {
      throw new Error('Computer Use input injection is only implemented on Windows.')
    }
    if (this.#ready !== null && this.#child !== null && !this.#child.killed) {
      await this.#ready
      return
    }
    this.#ready = new Promise<void>((resolve, reject) => {
      // Send the bundled program on the private pipe. Windows limits the complete
      // command line to 32K characters, including quoting added by CreateProcess.
      const bootstrap = '& ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))))'
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', bootstrap], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      })
      this.#child = child
      this.#buffer = ''
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => this.#onData(chunk))
      child.on('error', reject)
      child.stdin.on('error', reject)
      child.on('close', () => {
        for (const pending of this.#pending.values()) pending.reject(new Error('Computer Use host exited.'))
        this.#pending.clear()
        this.#child = null
      })
      const timer = setTimeout(() => reject(new Error('Computer Use host did not start.')), 15_000)
      const readyId = 'ready'
      this.#pending.set(readyId, {
        resolve: () => {
          clearTimeout(timer)
          resolve()
        },
        reject
      })
      child.stdin.write(Buffer.from(HOST_SCRIPT, 'utf8').toString('base64') + '\n')
    })
    await this.#ready
  }

  #onData(chunk: string): void {
    this.#buffer += chunk
    while (true) {
      const index = this.#buffer.indexOf('\n')
      if (index < 0) break
      const line = this.#buffer.slice(0, index).trim()
      this.#buffer = this.#buffer.slice(index + 1)
      if (line.length === 0) continue
      let parsed: HostResponse
      try {
        parsed = JSON.parse(line) as HostResponse
      } catch {
        continue
      }
      const pending = this.#pending.get(parsed.id)
      if (pending === undefined) continue
      this.#pending.delete(parsed.id)
      pending.resolve(parsed)
    }
  }

  async #request<T>(op: string, extra: Record<string, unknown>, options: { existingOnly?: boolean; timeoutMs?: number } = {}): Promise<T> {
    if (options.existingOnly !== true) await this.#ensure()
    const child = this.#child
    if (child === null) throw new Error('Computer Use host is not running.')
    const id = randomUUID()
    const payload = JSON.stringify({ id, op, ...extra })
    const response = await new Promise<HostResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`Computer Use host timed out on ${op}.`))
      }, options.timeoutMs ?? 20_000)
      this.#pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      child.stdin.write(`${payload}\n`, (error) => {
        if (error !== null && error !== undefined) {
          this.#pending.delete(id)
          clearTimeout(timer)
          reject(error)
        }
      })
    })
    if (!response.ok) throw new Error(response.error ?? `Computer Use ${op} failed.`)
    return response.data as T
  }
}

function asWindows(data: unknown): WindowInfo[] {
  const rows = Array.isArray(data) ? data : data === null || data === undefined ? [] : [data]
  return rows.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const row = item as Record<string, unknown>
    const rectRaw = row.rect
    const rect =
      typeof rectRaw === 'object' && rectRaw !== null
        ? {
            x: Number((rectRaw as { x?: unknown }).x) || 0,
            y: Number((rectRaw as { y?: unknown }).y) || 0,
            width: Number((rectRaw as { width?: unknown }).width) || 0,
            height: Number((rectRaw as { height?: unknown }).height) || 0
          }
        : { x: 0, y: 0, width: 0, height: 0 }
    return [{
      hwnd: Number(row.hwnd) || 0,
      ...(row.captureRect && typeof row.captureRect === 'object' ? { captureRect: row.captureRect as Rect } : {}),
      ...(Array.isArray(row.occludedBy) ? { occludedBy: row.occludedBy as Rect[] } : {}),
      title: String(row.title ?? ''),
      className: String(row.className ?? ''),
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ''),
      rect,
      visible: row.visible !== false,
      cloaked: row.cloaked === true,
      elevated: row.elevated === true,
      tier: 'full'
    }]
  })
}

function asElements(data: unknown): UiElement[] {
  if (!Array.isArray(data)) return []
  return data.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const row = item as Record<string, unknown>
    const rectRaw = row.rect
    const rect =
      typeof rectRaw === 'object' && rectRaw !== null
        ? {
            x: Number((rectRaw as { x?: unknown }).x) || 0,
            y: Number((rectRaw as { y?: unknown }).y) || 0,
            width: Number((rectRaw as { width?: unknown }).width) || 0,
            height: Number((rectRaw as { height?: unknown }).height) || 0
          }
        : { x: 0, y: 0, width: 0, height: 0 }
    return [{
      id: String(row.id ?? ''),
      name: String(row.name ?? ''),
      role: String(row.role ?? ''),
      automationId: String(row.automationId ?? ''),
      className: String(row.className ?? ''),
      hwnd: Number(row.hwnd) || 0,
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ''),
      rect,
      enabled: row.enabled !== false,
      offscreen: row.offscreen === true,
      isPassword: row.isPassword === true,
      value: String(row.value ?? '')
    }]
  })
}
