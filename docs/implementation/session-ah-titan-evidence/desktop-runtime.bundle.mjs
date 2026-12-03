// docs/implementation/session-ah-titan-evidence/desktop-runtime.mjs
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn as spawn2, spawnSync } from "node:child_process";

// packages/computer-use/src/windows-host.ts
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { randomUUID as randomUUID2 } from "node:crypto";

// packages/computer-use/src/world-model.ts
import { randomUUID } from "node:crypto";
function stampFrame(png, width, height, scaleFactor, monitorIndex = 0) {
  return {
    png,
    width,
    height,
    scaleFactor,
    frameId: randomUUID(),
    capturedAt: Date.now(),
    monitorIndex
  };
}

// packages/computer-use/src/windows-host.ts
var HOST_SCRIPT = `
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
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] p, int cb);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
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
  public static void Send(INPUT[] inputs) { SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))); }
}
"@

$elements = @{}
$nextId = 1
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
  # UIA hands back System.Windows.Rect.Empty \u2014 X = -inf, Width = +inf \u2014 for any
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
  $exe = Get-Exe $processId
  $name = ''
  if ($exe) { $name = [IO.Path]::GetFileName($exe) }
  return @{
    hwnd = [int64]$hwnd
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
      $g.DrawString('BLOCKED APP', $font, [System.Drawing.Brushes]::White, $rect.Location)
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

function Convert-Element($el) {
  $name = ''
  $aid = ''
  $cls = ''
  try { $name = $el.Current.Name } catch {}
  try { $aid = $el.Current.AutomationId } catch {}
  try { $cls = $el.Current.ClassName } catch {}
  $role = ''
  try { $role = $el.Current.ControlType.ProgrammaticName } catch {}
  $id = [string]$script:nextId
  $script:nextId++
  $script:elements[$id] = $el
  $rect = $null
  try { $rect = $el.Current.BoundingRectangle } catch {}
  $measurable = Test-RectUsable $rect
  # NOT $pid: PowerShell variable names are case-insensitive and $PID is a
  # read-only automatic variable holding the current process id. Assigning to
  # it throws, which killed this function \u2014 and with it element search and the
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
    if ($vp) { $value = $vp.Current.Value }
  } catch {}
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

function Invoke-Find($query) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $condition = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::IsControlElementProperty), $true
  $found = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  $q = [string]$query
  $out = @()
  $count = 0
  foreach ($el in $found) {
    if ($count -ge 40) { break }
    if ($q) {
      $name = ''
      $aid = ''
      $cls = ''
      $role = ''
      try { $name = $el.Current.Name } catch {}
      try { $aid = $el.Current.AutomationId } catch {}
      try { $cls = $el.Current.ClassName } catch {}
      try { $role = $el.Current.ControlType.ProgrammaticName } catch {}
      $blob = ($name + ' ' + $aid + ' ' + $cls + ' ' + $role)
      if (($blob -notmatch [regex]::Escape($q)) -and ($blob.ToLower().IndexOf($q.ToLower()) -lt 0)) { continue }
    }
    $out += Convert-Element $el
    $count++
  }
  return $out
}

$vk = @{
  enter = 0x0D; tab = 0x09; esc = 0x1B; escape = 0x1B; backspace = 0x08; delete = 0x2E; space = 0x20
  up = 0x26; down = 0x28; left = 0x25; right = 0x27; home = 0x24; end = 0x23
  a = 0x41; c = 0x43; s = 0x53; v = 0x56; x = 0x58; z = 0x5A; f4 = 0x73
  ctrl = 0x11; shift = 0x10; alt = 0x12; win = 0x5B
}

function Send-Key($combo) {
  $parts = $combo.ToLower().Split('+')
  $mods = @()
  $key = $parts[-1]
  foreach ($p in $parts[0..($parts.Length-2)]) {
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

function Assert-NotStopped {
  if ($stopped) { throw 'Actuation was emergency-stopped.' }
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
      'listWindows' {
        $windows = @()
        Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
          $w = Convert-Window $_.MainWindowHandle
          if ($w) { $windows += $w }
        }
        Out-Json $id $true $windows $null
      }
      'windowFromPoint' {
        $p = New-Object CuNative+POINT
        $p.X = [int]$req.x; $p.Y = [int]$req.y
        $hwnd = [CuNative]::WindowFromPoint($p)
        Out-Json $id $true (Convert-Window $hwnd) $null
      }
      'findElements' { Out-Json $id $true (Invoke-Find $req.query) $null }
      'invokeElement' {
        Assert-NotStopped
        $el = $script:elements[[string]$req.elementId]
        if ($null -eq $el) { throw 'Element id is stale. Call find_element again.' }
        $el.SetFocus()
        $invoked = $false
        try {
          $ip = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
          if ($ip) { $ip.Invoke(); $invoked = $true }
        } catch {}
        if (-not $invoked) {
          $r = $el.Current.BoundingRectangle
          if (-not (Test-RectUsable $r)) { throw 'Element has no measurable bounds; refusing to click an unmeasurable target.' }
          [void][CuNative]::SetCursorPos([int]($r.X + $r.Width/2), [int]($r.Y + $r.Height/2))
          [CuNative]::Send(@([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0)))
        }
        Out-Json $id $true @{ ok = $true; note = 'invoked' } $null
      }
      'focusWindow' {
        Assert-NotStopped
        $needle = [string]$req.title
        $hit = Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.ToLower().Contains($needle.ToLower()) } | Select-Object -First 1
        if (-not $hit) { throw "No window title contains $needle" }
        [void][CuNative]::ShowWindow($hit.MainWindowHandle, 9)
        [void][CuNative]::SetForegroundWindow($hit.MainWindowHandle)
        Out-Json $id $true @{ ok = $true; note = $hit.MainWindowTitle } $null
      }
      'openApplication' {
        Assert-NotStopped
        $name = [string]$req.name
        if ($name -match '[;&|<>\`$]') { throw 'Refusing shell metacharacters in application path.' }
        Start-Process -FilePath $name | Out-Null
        Out-Json $id $true @{ ok = $true; note = "started $name" } $null
      }
      'listProcesses' {
        $list = @()
        Get-Process | Select-Object -First 80 | ForEach-Object {
          $list += @{ pid = $_.Id; name = $_.ProcessName; exe = $(try { [IO.Path]::GetFileName($_.Path) } catch { $_.ProcessName }); elevated = $false }
        }
        Out-Json $id $true $list $null
      }
      'move' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.x, [int]$req.y)
        Out-Json $id $true @{ ok = $true } $null
      }
      'leftClick' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.x, [int]$req.y)
        $seq = @([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0))
        if ($req.double) { $seq += @([CuNative]::Mouse(2,0), [CuNative]::Mouse(4,0)) }
        [CuNative]::Send($seq)
        Out-Json $id $true @{ ok = $true } $null
      }
      'rightClick' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.x, [int]$req.y)
        [CuNative]::Send(@([CuNative]::Mouse(8,0), [CuNative]::Mouse(16,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'middleClick' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.x, [int]$req.y)
        [CuNative]::Send(@([CuNative]::Mouse(32,0), [CuNative]::Mouse(64,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'scroll' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.x, [int]$req.y)
        [CuNative]::Send(@([CuNative]::Mouse(0x0800, [int]$req.amount)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'drag' {
        Assert-NotStopped
        [void][CuNative]::SetCursorPos([int]$req.fromX, [int]$req.fromY)
        [CuNative]::Send(@([CuNative]::Mouse(2,0)))
        Start-Sleep -Milliseconds ([Math]::Max(40, [int]$req.durationMs / 8))
        [void][CuNative]::SetCursorPos([int]$req.toX, [int]$req.toY)
        Start-Sleep -Milliseconds 40
        [CuNative]::Send(@([CuNative]::Mouse(4,0)))
        Out-Json $id $true @{ ok = $true } $null
      }
      'typeText' {
        Assert-NotStopped
        $text = [string]$req.text
        if ($text.Length -gt 5000) { $text = $text.Substring(0,5000) }
        foreach ($ch in $text.ToCharArray()) {
          $code = [uint16][char]$ch
          [CuNative]::Send(@([CuNative]::UnicodeKey($code, 0), [CuNative]::UnicodeKey($code, 2)))
        }
        Out-Json $id $true @{ ok = $true } $null
      }
      'key' {
        Assert-NotStopped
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
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $fg = [CuNative]::GetForegroundWindow()
        $el = [System.Windows.Automation.AutomationElement]::FromHandle($fg)
        $name = ''
        try { $name = $el.Current.Name } catch {}
        $out = Invoke-Find ''
        $joined = ($out | ForEach-Object { $_.name } | Where-Object { $_ } | Select-Object -First 40) -join ' | '
        Out-Json $id $true @{ text = "$name :: $joined" } $null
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
        $row = Convert-Element $focused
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
`;
var PowerShellDesktopHost = class {
  #child = null;
  #buffer = "";
  #pending = /* @__PURE__ */ new Map();
  #ready = null;
  async capturePrimary(blocked = []) {
    const data = await this.#request("capture", {
      blocked
    });
    const png = Buffer.from(data.png, "base64");
    return stampFrame(png, data.width, data.height, Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1);
  }
  async captureMasked(blocked) {
    const data = await this.#request("capture", {
      blocked
    });
    const png = Buffer.from(data.png, "base64");
    return stampFrame(png, data.width, data.height, Number.isFinite(data.scaleFactor) ? data.scaleFactor : 1);
  }
  async listWindows() {
    const data = await this.#request("listWindows", {});
    return asWindows(data);
  }
  async windowFromPoint(point) {
    const data = await this.#request("windowFromPoint", { x: point.x, y: point.y });
    const windows = asWindows(data === null ? [] : [data]);
    return windows[0] ?? null;
  }
  async findElements(query) {
    const data = await this.#request("findElements", { query });
    return asElements(data);
  }
  async invokeElement(elementId) {
    const data = await this.#request("invokeElement", { elementId });
    return { ok: data.ok === true, note: data.note ?? "invoked" };
  }
  async focusWindow(titleSubstring) {
    const data = await this.#request("focusWindow", { title: titleSubstring });
    return { ok: data.ok === true, note: data.note ?? titleSubstring };
  }
  async openApplication(nameOrPath) {
    try {
      const data = await this.#request("openApplication", { name: nameOrPath });
      return { ok: data.ok === true, note: data.note ?? nameOrPath };
    } catch (error) {
      return { ok: false, note: error instanceof Error ? error.message : "Application launch failed." };
    }
  }
  async listProcesses() {
    const data = await this.#request("listProcesses", {});
    if (!Array.isArray(data)) return [];
    return data.flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const row = item;
      return [{
        pid: Number(row.pid) || 0,
        name: String(row.name ?? ""),
        exe: String(row.exe ?? ""),
        elevated: row.elevated === true
      }];
    });
  }
  async move(point) {
    await this.#request("move", { ...point });
  }
  async leftClick(point, double = false) {
    await this.#request("leftClick", { ...point, double });
  }
  async rightClick(point) {
    await this.#request("rightClick", { ...point });
  }
  async middleClick(point) {
    await this.#request("middleClick", { ...point });
  }
  async drag(from, to, durationMs) {
    await this.#request("drag", { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, durationMs });
  }
  async scroll(point, amount) {
    await this.#request("scroll", { x: point.x, y: point.y, amount: amount * 120 });
  }
  async typeText(text) {
    await this.#request("typeText", { text: text.slice(0, 5e3) });
  }
  async key(combo) {
    await this.#request("key", { combo });
  }
  async releaseHeld() {
    await this.#request("releaseHeld", {}).catch(() => void 0);
  }
  async clipboardRead() {
    const data = await this.#request("clipboardRead", {});
    return data.text ?? "";
  }
  async clipboardWrite(text) {
    await this.#request("clipboardWrite", { text });
  }
  async fileExists(path2) {
    const data = await this.#request("fileExists", { path: path2 });
    return data.exists === true;
  }
  async readFileHead(path2, maxBytes) {
    const data = await this.#request("readFileHead", { path: path2, maxBytes });
    return data.text ?? "";
  }
  async readText(_region) {
    const data = await this.#request("readText", {});
    return data.text ?? "";
  }
  /**
   * The element holding keyboard focus, or null when it cannot be determined.
   *
   * Null is a real answer here, not an error: a host without UI Automation, or
   * a foreground window that exposes no focused child, genuinely cannot say
   * whether the next keystroke lands in a credential field.
   */
  async focusedElement() {
    const data = await this.#request("focusedElement", {});
    if (data === null || data === void 0) return null;
    const elements = asElements([data]);
    return elements[0] ?? null;
  }
  async isWorkstationLocked() {
    const data = await this.#request("isLocked", {});
    return data.locked === true;
  }
  async emergencyStop() {
    const child2 = this.#child;
    await this.#request("emergencyStop", {}).catch(() => void 0);
    await this.releaseHeld();
    if (child2 !== null && !child2.killed) {
      child2.kill();
    }
    this.#child = null;
    this.#ready = null;
    for (const pending of this.#pending.values()) pending.reject(new Error("Actuation was emergency-stopped."));
    this.#pending.clear();
  }
  async dispose() {
    await this.releaseHeld();
    if (this.#child !== null && !this.#child.killed) this.#child.kill();
    this.#child = null;
    this.#ready = null;
  }
  async #ensure() {
    if (process.platform !== "win32") {
      throw new Error("Computer Use input injection is only implemented on Windows.");
    }
    if (this.#ready !== null && this.#child !== null && !this.#child.killed) {
      await this.#ready;
      return;
    }
    this.#ready = new Promise((resolve, reject) => {
      const child2 = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", HOST_SCRIPT], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"]
      });
      this.#child = child2;
      this.#buffer = "";
      child2.stdout.setEncoding("utf8");
      child2.stderr.setEncoding("utf8");
      child2.stdout.on("data", (chunk) => this.#onData(chunk));
      child2.on("error", reject);
      child2.on("close", () => {
        for (const pending of this.#pending.values()) pending.reject(new Error("Computer Use host exited."));
        this.#pending.clear();
        this.#child = null;
      });
      const timer = setTimeout(() => reject(new Error("Computer Use host did not start.")), 15e3);
      const readyId = "ready";
      this.#pending.set(readyId, {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject
      });
    });
    await this.#ready;
  }
  #onData(chunk) {
    this.#buffer += chunk;
    while (true) {
      const index = this.#buffer.indexOf("\n");
      if (index < 0) break;
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line.length === 0) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const pending = this.#pending.get(parsed.id);
      if (pending === void 0) continue;
      this.#pending.delete(parsed.id);
      pending.resolve(parsed);
    }
  }
  async #request(op, extra) {
    await this.#ensure();
    const child2 = this.#child;
    if (child2 === null) throw new Error("Computer Use host is not running.");
    const id = randomUUID2();
    const payload = JSON.stringify({ id, op, ...extra });
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`Computer Use host timed out on ${op}.`));
      }, 2e4);
      this.#pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
      child2.stdin.write(`${payload}
`, (error) => {
        if (error !== null && error !== void 0) {
          this.#pending.delete(id);
          clearTimeout(timer);
          reject(error);
        }
      });
    });
    if (!response.ok) throw new Error(response.error ?? `Computer Use ${op} failed.`);
    return response.data;
  }
};
function asWindows(data) {
  const rows = Array.isArray(data) ? data : data === null || data === void 0 ? [] : [data];
  return rows.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const row = item;
    const rectRaw = row.rect;
    const rect = typeof rectRaw === "object" && rectRaw !== null ? {
      x: Number(rectRaw.x) || 0,
      y: Number(rectRaw.y) || 0,
      width: Number(rectRaw.width) || 0,
      height: Number(rectRaw.height) || 0
    } : { x: 0, y: 0, width: 0, height: 0 };
    return [{
      hwnd: Number(row.hwnd) || 0,
      title: String(row.title ?? ""),
      className: String(row.className ?? ""),
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ""),
      rect,
      visible: row.visible !== false,
      cloaked: row.cloaked === true,
      elevated: row.elevated === true,
      tier: "full"
    }];
  });
}
function asElements(data) {
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const row = item;
    const rectRaw = row.rect;
    const rect = typeof rectRaw === "object" && rectRaw !== null ? {
      x: Number(rectRaw.x) || 0,
      y: Number(rectRaw.y) || 0,
      width: Number(rectRaw.width) || 0,
      height: Number(rectRaw.height) || 0
    } : { x: 0, y: 0, width: 0, height: 0 };
    return [{
      id: String(row.id ?? ""),
      name: String(row.name ?? ""),
      role: String(row.role ?? ""),
      automationId: String(row.automationId ?? ""),
      className: String(row.className ?? ""),
      hwnd: Number(row.hwnd) || 0,
      pid: Number(row.pid) || 0,
      exe: String(row.exe ?? ""),
      rect,
      enabled: row.enabled !== false,
      offscreen: row.offscreen === true,
      isPassword: row.isPassword === true,
      value: String(row.value ?? "")
    }];
  });
}

// docs/implementation/session-ah-titan-evidence/desktop-runtime.mjs
var evidence = path.resolve("docs/implementation/session-ah-titan-evidence/desktop-runtime-01");
fs.mkdirSync(evidence);
var root = fs.mkdtempSync(path.join(os.tmpdir(), "sxclaw-ah-desktop-"));
var receipt = path.join(root, "action.txt");
var label = `SXCLAW AH fixture ${crypto.randomUUID()}`;
var exe = path.join(root, "TitanFixture.exe");
var compiler = "C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe";
var compiled = spawnSync(compiler, ["/nologo", "/target:winexe", "/reference:System.Windows.Forms.dll", `/out:${exe}`, path.resolve("docs/implementation/session-ah-titan-evidence/TitanFixture.cs")], { encoding: "utf8", windowsHide: true });
fs.writeFileSync(path.join(evidence, "compiler.log"), `${compiled.stdout}
${compiled.stderr}`);
if (compiled.status !== 0) throw new Error("Fixture compilation failed; no desktop action performed");
var child = spawn2(exe, [receipt, label], { stdio: "ignore" });
var host = new PowerShellDesktopHost();
var startedAt = (/* @__PURE__ */ new Date()).toISOString();
var report;
try {
  const deadline = Date.now() + 3e4;
  let target;
  while (Date.now() < deadline) {
    const elements = await host.findElements(label);
    target = elements.find((element) => element.pid === child.pid && element.name === label && element.role.toLowerCase().includes("button") && element.enabled && !element.offscreen && !element.isPassword);
    if (target) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!target) throw new Error("No exact owned visible fixture button; no action performed");
  const invoked = await host.invokeElement(target.id);
  if (!invoked.ok) throw new Error(invoked.note);
  const deadlineAfter = Date.now() + 5e3;
  while (!fs.existsSync(receipt) && Date.now() < deadlineAfter) await new Promise((resolve) => setTimeout(resolve, 100));
  const actual = fs.readFileSync(receipt, "utf8");
  if (actual !== "authorized-fixture-button-invoked") throw new Error("Fixture action receipt mismatch");
  report = { passed: true, startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString(), target: { pid: target.pid, role: target.role, matchedOwnedProcess: target.pid === child.pid }, action: "PowerShellDesktopHost.invokeElement", actual, scope: "Real Windows UIA invocation on an owned visible WinForms fixture. No screenshots, clipboard, private files, external network, model planning or full app permission path." };
} catch (error) {
  report = { passed: false, startedAt, finishedAt: (/* @__PURE__ */ new Date()).toISOString(), error: String(error) };
  process.exitCode = 1;
} finally {
  await host.dispose();
  if (child.exitCode === null) {
    const closed = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await closed;
  }
  fs.writeFileSync(path.join(evidence, "result.json"), JSON.stringify(report, null, 2) + "\n");
  fs.rmSync(root, { recursive: true });
}
console.log(JSON.stringify(report));
