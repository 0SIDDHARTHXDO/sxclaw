/**
 * Display metadata for project templates (single source shared by the New Project
 * dialog and the Smart Entry launcher). Copy lives in the locale file.
 */

import type { CodeProjectTemplate } from '@openassist/shared-contracts'
import type { en } from '../locales/en'

type LocalizedText = Record<keyof typeof en, string>

export type ProjectFamily = 'general' | 'native' | 'mobile'
export const TEMPLATE_WORKFLOW: Record<CodeProjectTemplate, { family: ProjectFamily; language: string; tools: string; entry: string }> = {
  'node-ts': { family: 'general', language: 'TypeScript', tools: 'Node.js · npm · TypeScript', entry: 'src/index.ts' },
  python: { family: 'general', language: 'Python', tools: 'Python · pip · debugpy', entry: 'main.py' },
  'cpp-cmake': { family: 'native', language: 'C++', tools: 'C/C++ compiler · CMake · Ninja · LLDB-DAP / GDB', entry: 'src/main.cpp' },
  'csharp-console': { family: 'native', language: 'C#', tools: '.NET SDK · NetCoreDbg', entry: 'Program.cs' },
  'csharp-framework': { family: 'native', language: 'C#', tools: '.NET Framework compiler · Windows', entry: 'Program.cs' },
  'java-maven': { family: 'general', language: 'Java', tools: 'JDK · Maven · JDT LS', entry: 'src/main/java/com/example/App.java' },
  'android-kotlin': { family: 'mobile', language: 'Kotlin', tools: 'JDK · Android SDK · Gradle · ADB', entry: 'app/build.gradle.kts' },
  'flutter-app': { family: 'mobile', language: 'Dart', tools: 'Flutter SDK · target device', entry: 'lib/main.dart' },
  'go-mod': { family: 'general', language: 'Go', tools: 'Go · gopls', entry: 'main.go' },
  'rust-cargo': { family: 'general', language: 'Rust', tools: 'Rust · Cargo · rust-analyzer', entry: 'src/main.rs' },
  'php-composer': { family: 'general', language: 'PHP', tools: 'PHP · Composer', entry: 'src/index.php' },
  'ruby-bundler': { family: 'general', language: 'Ruby', tools: 'Ruby · Bundler', entry: 'lib/app.rb' },
  'web-static': { family: 'general', language: 'HTML · CSS · JavaScript', tools: 'Built-in preview · optional HTML/CSS language servers', entry: 'index.html' },
  'web-records': { family: 'general', language: 'JavaScript · SQL', tools: 'Node.js 24+ · SQLite', entry: 'app.json' },
  'web-fair': { family: 'general', language: 'JavaScript · SQL', tools: 'Node.js 24+ · SQLite', entry: 'server.cjs' },
  'web-fullstack': { family: 'general', language: 'JavaScript · SQL', tools: 'Node.js 24+ · SQLite · npm', entry: 'server.cjs' },
  empty: { family: 'general', language: '—', tools: '—', entry: 'README.md' }
}

export const TEMPLATE_ORDER: readonly CodeProjectTemplate[] = [
  'node-ts',
  'python',
  'cpp-cmake',
  'csharp-console',
  'csharp-framework',
  'java-maven',
  'android-kotlin',
  'flutter-app',
  'go-mod',
  'rust-cargo',
  'php-composer',
  'ruby-bundler',
  'web-static',
  'web-fullstack',
  'web-records',
  'web-fair',
  'empty'
]

export function templateCopy(template: CodeProjectTemplate, text: LocalizedText): { name: string; desc: string } {
  switch (template) {
    case 'node-ts':
      return { name: text.codeTemplateNodeTsName, desc: text.codeTemplateNodeTsDesc }
    case 'python':
      return { name: text.codeTemplatePythonName, desc: text.codeTemplatePythonDesc }
    case 'csharp-console':
      return { name: text.codeTemplateCsharpName, desc: text.codeTemplateCsharpDesc }
    case 'csharp-framework':
      return { name: text.codeTemplateCsharpFrameworkName, desc: text.codeTemplateCsharpFrameworkDesc }
    case 'cpp-cmake':
      return { name: text.codeTemplateCppName, desc: text.codeTemplateCppDesc }
    case 'java-maven':
      return { name: text.codeTemplateJavaName, desc: text.codeTemplateJavaDesc }
    case 'android-kotlin':
      return { name: text.codeTemplateAndroidName, desc: text.codeTemplateAndroidDesc }
    case 'flutter-app':
      return { name: text.codeTemplateFlutterName, desc: text.codeTemplateFlutterDesc }
    case 'go-mod':
      return { name: text.codeTemplateGoName, desc: text.codeTemplateGoDesc }
    case 'rust-cargo':
      return { name: text.codeTemplateRustName, desc: text.codeTemplateRustDesc }
    case 'php-composer':
      return { name: text.codeTemplatePhpName, desc: text.codeTemplatePhpDesc }
    case 'ruby-bundler':
      return { name: text.codeTemplateRubyName, desc: text.codeTemplateRubyDesc }
    case 'web-static':
      return { name: text.codeTemplateWebName, desc: text.codeTemplateWebDesc }
    case 'web-records':
      return { name: 'App builder · Records', desc: 'Define sections and fields. Generate searchable forms, a local API, SQLite storage and tests. Use sample data.' }
    case 'web-fair':
      return { name: 'District Science Fair', desc: 'Test last-seat registration, duplicate retries and a waiting list. Runs locally with SQLite and sample schools.' }
    case 'web-fullstack':
      return { name: 'Full-stack web app', desc: 'A responsive project board with a Node API, SQLite, tests, CI and a Dockerfile. Run npm run dev for a local preview.' }
    case 'empty':
      return { name: text.codeTemplateEmptyName, desc: text.codeTemplateEmptyDesc }
  }
}
