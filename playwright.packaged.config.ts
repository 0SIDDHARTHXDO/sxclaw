import { defineConfig } from 'playwright/test'

if (!process.env.SXCLAW_PACKAGED_EXECUTABLE) {
  throw new Error('Set SXCLAW_PACKAGED_EXECUTABLE to the actual packaged SXCLAW executable.')
}

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: [
    'editor-comparison.spec.ts', 'hosted-agent.spec.ts',
    'ide-qualification.spec.ts', 'password-recovery.spec.ts', 'account-buttons.spec.ts',
    'package-libraries.spec.ts', 'desktop-file-inspection.spec.ts', 'source-control-project.spec.ts', 'app-surfaces.spec.ts', 'memory-controls.spec.ts', 'computer-use-surface.spec.ts', 'desktop-operator-session.spec.ts', 'fair-desktop.spec.ts', 'operator-pointer.spec.ts', 'operator-workspace.spec.ts', 'operator-narration.spec.ts', 'operator-border.spec.ts', 'windows-everyday-tasks.spec.ts', 'team-delivery.spec.ts', 'desktop-media-review.spec.ts', 'build-dag.spec.ts',
    'schedule-ui.spec.ts', 'diagnostics.spec.ts', 'cloud.spec.ts', 'permissions-access.spec.ts',
    'checkpoint-review.spec.ts', 'diagnostics-ownership.spec.ts',
    'full-extension-workbench.spec.ts', 'publisher-activation.spec.ts',
    'extension-storage.spec.ts', 'extension-declarative-host.spec.ts',
    'extension-dock.spec.ts', 'extension-kilo.spec.ts', 'vsix-formatter.spec.ts', 'html-vsix-recovery.spec.ts',
    'remote-terminal.spec.ts', 'ssh-workspace.spec.ts', 'compose-preview.spec.ts', 'mixed-orders.spec.ts',
    'local-vsix-picker.spec.ts', 'local-runtime-command.spec.ts', 'notebook-workflow.spec.ts', 'workspace-scale.spec.ts', 'android-archive.spec.ts', 'solution-scale.spec.ts',
    'real-extensions.spec.ts', 'windows-release-update.spec.ts',
    'live-extension-registry.spec.ts',
    'window-disposal.spec.ts',
    'chat-history-layout.spec.ts',
    'product-layout.spec.ts',
    'designer.spec.ts', 'framework-designer.spec.ts', 'native-profile.spec.ts', 'motion-preference.spec.ts', 'live-ai-qualification.spec.ts',
    'monorepo-qualification.spec.ts', 'warehouse-project.spec.ts', 'provider-editor-acceptance.spec.ts',
    'code-journeys.spec.ts', 'editor-workflows.spec.ts', 'editorconfig.spec.ts', 'ai-coding.spec.ts', 'ai-typing-stream.spec.ts',
    'extensions.spec.ts', 'extension-ui.spec.ts', 'extension-runtime.spec.ts',
    'extension-runtime-perf.spec.ts', 'extension-marketplace.spec.ts',
    'multi-window.spec.ts', 'terminal.spec.ts', 'tasks.spec.ts',
    'debug.spec.ts', 'python-debug.spec.ts', 'dotnet-debug.spec.ts', 'flutter-desktop-debug.spec.ts', 'device-preview.spec.ts', 'run-file.spec.ts',
    'compiled-refusal.spec.ts', 'session-w-dotnet.spec.ts',
    'session-x-android.spec.ts', 'session-y-flutter.spec.ts',
    'session-v-ctest.spec.ts', 'toolchain-selection.spec.ts',
    'session-u-editor-restore.spec.ts', 'accessibility.spec.ts', 'obsidian-theme.spec.ts',
    'marketplace-scale.spec.ts', 'performance-instrumented.spec.ts',
    'typing-benchmark.spec.ts', 'soak.spec.ts', 'packaged-startup.spec.ts',
    'agent-response.spec.ts', 'preview.spec.ts', 'preview-multi-window.spec.ts', 'soak-100.spec.ts',
    'model-setup-and-toolchains.spec.ts', 'reliability-controls.spec.ts', 'project-setup-review.spec.ts',
    'crash-recovery.spec.ts', 'privacy-notice.spec.ts', 'privacy-site.spec.ts',
    'stability-workload.spec.ts', 'performance.spec.ts', 'environment-install.spec.ts', 'project-resume.spec.ts',
    'toolchain-selection.spec.ts', 'session-v-ctest.spec.ts', 'professional-projects.spec.ts',
    'ai-build-integration.spec.ts',
    'native-launch-profile.spec.ts', 'native-multi-window.spec.ts', 'native-debug.spec.ts', 'session-u-presets.spec.ts',
    'development-ownership.spec.ts',
    'languages.spec.ts', 'lsp.spec.ts', 'lsp-features.spec.ts', 'format.spec.ts', 'lint.spec.ts', 'adaptive-ide.spec.ts', 'new-project.spec.ts'
  ],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['line'], ['json', { outputFile: process.env.SXCLAW_PACKAGED_REPORT ?? 'docs/implementation/session-ab-evidence/packaged-tests.json' }]],
  outputDir: process.env.SXCLAW_PACKAGED_RESULTS ?? 'docs/implementation/session-ab-evidence/packaged-test-results',
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' }
})
