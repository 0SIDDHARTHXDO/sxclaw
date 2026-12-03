// The final path segment (file or folder name) of a workspace path, shared by the
// CODE editor tabs + close/conflict dialogs (CodeEditorHost), the split-pane tabs
// (CodeSplitPane) and the debug panel's breakpoint/session/frame rows
// (CodeDebugPanel) so a path renders the same leaf name everywhere. Replaces three
// byte-identical `path.split('/').pop() ?? path` copies.
//
// Hardened over those copies for two edges they got wrong:
//   - a trailing separator: the old `.pop()` on "src/app/" returned "" (empty tab
//     label); this returns the last non-empty segment ("app");
//   - a Windows-style separator: the old split only broke on "/", so a native
//     path such as a debug adapter's program ("C:\\proj\\app.exe") came back whole;
//     this splits on both separators and returns "app.exe".
export function baseName(path: string): string {
  // Trim trailing separators so "a/b/" reads as "b", not "".
  const trimmed = path.replace(/[\\/]+$/, '')
  const segments = trimmed.split(/[\\/]/)
  const leaf = segments[segments.length - 1]
  return leaf !== undefined && leaf.length > 0 ? leaf : path
}
