import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

// Compile the shipped bridge with an alternate entry point. No automation
// instance is opened in this test. The real debugger path is in mixed-orders.
test.runIf(process.platform === 'win32' && process.env.SXCLAW_TEST_MIXED_BRIDGE === '1')(
  'retries only rejected DTE requests and reports which operation ran out of time', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'sxclaw-dte-'))
    const options = { cwd: folder, encoding: 'utf8' as const, windowsHide: true, timeout: 20000 }
    try {
      const finder = join(process.env['ProgramFiles(x86)']!, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
      const install = execFileSync(finder, ['-latest', '-version', '[17.0,19.0)', '-requires',
        'Microsoft.VisualStudio.Component.CoreEditor', '-property', 'installationPath'], options).trim()
      const interop = 'Microsoft.VisualStudio.Interop.dll'
      await copyFile(join(install, 'Common7', 'IDE', 'PublicAssemblies', interop), join(folder, interop))
      const compiler = join(process.env.SystemRoot!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
      const source = fileURLToPath(new URL('./mixed-debug/MixedAdapter.cs', import.meta.url))
      await writeFile(join(folder, 'Probe.cs'), `
using System;
using System.Reflection;
using System.Runtime.InteropServices;
class Probe {
    static int Run(Func<int> operation, int budget) {
        foreach (var method in typeof(MixedAdapter).GetMethods(BindingFlags.NonPublic | BindingFlags.Static)) {
            if (method.Name != "Call" || !method.IsGenericMethodDefinition) continue;
            return (int)method.MakeGenericMethod(typeof(int)).Invoke(null, new object[]{operation, "test launch", budget});
        }
        throw new Exception("Missing bridge call handler");
    }
    static int Main() {
        int calls=0;
        int value=Run(delegate {
            calls++;
            if (calls==1) throw new COMException("Rejected",unchecked((int)0x80010001));
            if (calls==2) throw new COMException("Busy",unchecked((int)0x8001010a));
            return 42;
        },5000);
        if (value!=42 || calls!=3) return 1;
        calls=0;
        try { Run(delegate {calls++;throw new COMException("Failed",unchecked((int)0x80004005));},500);return 2; }
        catch (TargetInvocationException e) { if (!(e.InnerException is COMException) || calls!=1) return 3; }
        calls=0;
        try { Run(delegate {calls++;throw new COMException("Busy",unchecked((int)0x80010001));},0);return 4; }
        catch (TargetInvocationException e) {
            if (!(e.InnerException is TimeoutException) || !e.InnerException.Message.Contains("test launch") || calls!=1) return 5;
        }
        Console.WriteLine("bridge checks passed");
        return 0;
    }
}`)
      execFileSync(compiler, ['/nologo', '/target:exe', '/main:Probe', '/out:Probe.exe',
        '/reference:System.Web.Extensions.dll', '/reference:' + interop, source, 'Probe.cs'], options)
      expect(execFileSync(join(folder, 'Probe.exe'), [], options)).toContain('bridge checks passed')
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 3 })
    }
  }, 70000)
