import { recordAppFiles } from './code-record-template'
/**
 * Built-in "New Project" templates (FR-CODE-004).
 *
 * Every byte a template writes is embedded here — there is never a network
 * fetch, a package download, or a shell-out. `projectTemplateFiles` returns a
 * fixed list of workspace-relative files for the chosen template; the service
 * writes them verbatim into the freshly created folder.
 *
 * Deliberate constraint: none of the emitted contents contain a static
 * ES-module import statement (the substring `import` never appears). A bundled
 * main-process data string that looks like an import corrupts electron-vite's
 * `vite:esm-shim` chunk splicing and fails the build with a misleading
 * "Unterminated string literal" — so the hello-worlds use plain functions and
 * string concatenation, and project names are embedded via `JSON.stringify`
 * so a name containing quotes can never break the generated source.
 */

import { windowsProfileHeader } from './windows-profile-header'
import { timingHeader } from './cpp-timing'
import { fairFiles } from './code-fair-template'
import { fullStackFiles } from './code-fullstack-template'
import type { CodeProjectTemplate } from '@openassist/shared-contracts'

export interface TemplateFile {
  /** Workspace-relative POSIX path, e.g. `src/index.ts`. */
  readonly path: string
  readonly content: string
}

/** Lowercase, npm-safe folder-derived package name; never empty. */
const toPackageName = (name: string): string => {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
  return slug.length > 0 ? slug.slice(0, 214) : 'app'
}

const text = (...lines: string[]): string => lines.join('\n') + '\n'

const nodeTsFiles = (projectName: string): TemplateFile[] => {
  const literalName = JSON.stringify(projectName)
  const packageJson = {
    name: toPackageName(projectName),
    version: '0.1.0',
    private: true,
    type: 'module',
    description: 'A TypeScript project scaffolded by SXCLAW.',
    scripts: {
      build: 'tsc -p tsconfig.json',
      start: 'node dist/index.js',
      dev: 'tsc -p tsconfig.json --watch'
    },
    devDependencies: { typescript: '^5.6.0' }
  }
  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      module: 'ES2022',
      moduleResolution: 'Bundler',
      outDir: 'dist',
      rootDir: 'src',
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true
    },
    include: ['src']
  }
  return [
    { path: 'package.json', content: JSON.stringify(packageJson, null, 2) + '\n' },
    { path: 'tsconfig.json', content: JSON.stringify(tsconfig, null, 2) + '\n' },
    {
      path: 'src/index.ts',
      content: text(
        'export function greet(name: string): string {',
        '  return "Hello, " + name + "!"',
        '}',
        '',
        'console.log(greet(' + literalName + '))'
      )
    },
    {
      path: 'README.md',
      content: text(
        '# ' + projectName,
        '',
        'A TypeScript project scaffolded by SXCLAW.',
        '',
        '## Getting started',
        '',
        '    npm install',
        '    npm run build',
        '    npm start',
        '',
        'Edit `src/index.ts` to change what the program does.'
      )
    },
    { path: '.gitignore', content: text('node_modules/', 'dist/', '*.log', '.DS_Store') }
  ]
}

const pythonFiles = (projectName: string): TemplateFile[] => {
  const literalName = JSON.stringify(projectName)
  return [
    {
      path: 'main.py',
      content: text(
        'def greet(name: str) -> str:',
        '    """Return a friendly greeting."""',
        '    return "Hello, " + name + "!"',
        '',
        '',
        'def main() -> None:',
        '    print(greet(' + literalName + '))',
        '',
        '',
        'if __name__ == "__main__":',
        '    main()'
      )
    },
    { path: 'requirements.txt', content: text('# Add your project dependencies here, one per line.') },
    {
      path: 'README.md',
      content: text(
        '# ' + projectName,
        '',
        'A Python project scaffolded by SXCLAW.',
        '',
        '## Getting started',
        '',
        '    python -m venv .venv',
        '    python main.py',
        '',
        'Edit `main.py` to change what the program does.'
      )
    },
    { path: '.gitignore', content: text('__pycache__/', '*.pyc', '.venv/', 'venv/', '.env') }
  ]
}

const emptyFiles = (projectName: string): TemplateFile[] => [
  {
    path: 'README.md',
    content: text('# ' + projectName, '', 'An empty project scaffolded by SXCLAW. Add your files to get started.')
  },
  { path: '.gitignore', content: text('.DS_Store', '*.log') }
]

/**
 * Compiled-language and scripting scaffolds (master prompt phase 3). All content is
 * written by the app (no network); building/running needs the language's toolchain,
 * which the manager reports honestly. The literal word for a module statement is
 * deliberately avoided in this file: these strings are bundled into the main chunk
 * and corrupt electron-vite's esm-shim splice (see the test's hazard note).
 */
const cppCmakeFiles = (projectName: string): TemplateFile[] => {
  const slug = toPackageName(projectName).replace(/[^a-z0-9_-]+/g, '-')
  const target = slug === 'sxclaw_profile' ? 'sxclaw_profile_app' : slug
  return [
    {
      path: 'CMakeLists.txt',
      content: text(
        'cmake_minimum_required(VERSION 3.20)',
        `project(${target} LANGUAGES CXX)`,
        '',
        'set(CMAKE_CXX_STANDARD 20)',
        'set(CMAKE_CXX_STANDARD_REQUIRED ON)',
        '',
        `add_executable(${target} src/main.cpp)`,
        'add_custom_target(sxclaw_profile',
        `  COMMAND "\${CMAKE_COMMAND}" -E env SXCLAW_PROFILE=1 "$<TARGET_FILE:${target}>"`,
        `  DEPENDS ${target}`,
        '  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)'
      )
    },
    {
      path: 'src/main.cpp',
      content: text(
        '#include <iostream>',
        '#include "sxclaw_trace.hpp"',
        '#include "sxclaw_windows.hpp"',
        '',
        'int main() {',
        '  sxclaw::Trace trace;',
        '  sxclaw::Trace::Scope main_scope(trace, "main");',
        '#ifdef _WIN32',
        '  sxclaw::WindowsProfile metrics;',
        '  if (metrics.enabled()) {',
        '    sxclaw::AllocationLog log("Sample buffer");',
        '    std::pmr::vector<int> values(&log);',
        '    values.resize(256);',
        '    if (!log.snapshot()) std::cerr << "Allocation capture unavailable" << std::endl;',
        '  }',
        '  if (metrics.enabled() && !metrics.heap()) std::cerr << "Heap capture unavailable" << std::endl;',
        '#endif',
        `  std::cout << "Hello from ${projectName.replace(/["\\]/g, '')}" << std::endl;`,
        '#ifdef _WIN32',
        '  if (metrics.enabled() && !metrics.heap()) std::cerr << "Heap capture unavailable" << std::endl;',
        '#endif',
        '  return 0;',
        '}'
      )
    },
    { path: 'src/sxclaw_windows.hpp', content: windowsProfileHeader },
    { path: 'src/sxclaw_trace.hpp', content: timingHeader },
    { path: 'README.md', content: text('# ' + projectName, '',
      'Configure with `cmake -S . -B build` and build with `cmake --build build`.',
      '', '## Profile native code', '',
      'Select **Profile native scopes** in Tasks or run `cmake --build build --target sxclaw_profile`.',
      'This runs your executable. Open the new native-*.speedscope.json file and select **Thread profile**.',
      'Add `sxclaw::Trace::Scope timed(trace, "Calculate totals");` inside any block you want to measure.',
      'Use one Trace per thread. Nested scopes measure elapsed time including any waits.',
      'Normal runs leave tracing off. Each file is limited to 20,000 scopes and 1,024 distinct labels.',
      '', '## Windows memory and GPU timing', '',
      'Open native-*.counters.json with Runtime counters. Two snapshots cover the default process heap.',
      'Use metrics.heap(handle, "name") for another synchronized Windows heap owned by the app.',
      'Heap capture briefly locks the heap. Use outside locks, callbacks and allocators. Compare like-named snapshots.',
      'Define SXCLAW_D3D11 before including sxclaw_windows.hpp for Direct3D 11 timings.',
      'Use metrics.gpu(context, "Frame", [&]{ render(); }) with an immediate context. Link d3d11.',
      'Compare GPU pass percentiles in Runtime counters. Adjust the per-pass budget to match the renderer.',
      'Share one sxclaw::ThreadProfile workers(metrics) across worker threads.',
      'Use sxclaw::ThreadProfile::Scope sample(workers, "Filter") in a timed block.',
      'Replace a std::lock_guard on a std::mutex with sxclaw::ThreadProfile::Lock guard(workers, mutex, "Queue") to time wait and hold.',
      'After all workers join, call workers.flush(metrics) on the owner thread. Timings include scheduling delays.',
      'For allocation lifetimes use sxclaw::AllocationLog log("Cache") with std::pmr containers backed by &log.',
      'Call log.snapshot() and open the .allocations.json file with Allocations. Only the first 30,000 blocks are tracked.',
      'To trace ordinary C++ new and delete, define SXCLAW_TRACK_NEW in exactly one C++ file before including the header.',
      'Call sxclaw::beginNewTrace() and sxclaw::endNewTrace() there around the work. Use a profiling build only.',
      'This replaces global operators in that target. Avoid combining with other allocator replacements. DLL heaps and malloc are separate.',
      'Define SXCLAW_D3D12 or SXCLAW_VULKAN for DirectTimer or VulkanTimer. Call init, then begin and end around the commands.',
      'Collect after the matching queue fence signals. Keep a separate timer for each in-flight range.',
      'Optional GPU replay requires a dedicated, replay-safe offscreen command list. Never resubmit present or one-time buffers.',
      'After collect, keep the resources and recording unchanged and call timer.replay(list, fence, nextValue) for D3D12',
      'or timer.replay(buffer, queue, fence) for Vulkan. Wait on the dedicated fence and collect again after each submission.',
      'Declare add_custom_target(sxclaw_replay ...) in CMakeLists.txt to expose your replay workload in Tasks.',
      'The callback runs once even when tracing is off. Timing waits for the device and can change throughput.',
      'A false return indicates no usable timing. Each recording holds at most 10,000 readings.'
    ) },
    { path: '.gitignore', content: text('build/', 'cmake-build-*/', 'native-*.speedscope.json', 'native-*.counters.json', '*.o', '*.obj', '.DS_Store') }
  ]
}

const javaMavenFiles = (projectName: string): TemplateFile[] => {
  const artifact = toPackageName(projectName)
  return [
    {
      path: 'pom.xml',
      content: text(
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">',
        '  <modelVersion>4.0.0</modelVersion>',
        '  <groupId>com.example</groupId>',
        `  <artifactId>${artifact}</artifactId>`,
        '  <version>0.1.0</version>',
        '  <properties>',
        '    <maven.compiler.release>17</maven.compiler.release>',
        '    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>',
        '  </properties>',
        '  <build>',
        '    <plugins>',
        '      <plugin>',
        '        <groupId>org.apache.maven.plugins</groupId>',
        '        <artifactId>maven-jar-plugin</artifactId>',
        '        <version>3.4.2</version>',
        '        <configuration>',
        '          <archive><manifest><mainClass>com.example.App</mainClass></manifest></archive>',
        '        </configuration>',
        '      </plugin>',
        '    </plugins>',
        '  </build>',
        '</project>'
      )
    },
    {
      path: 'src/main/java/com/example/App.java',
      content: text(
        'package com.example;',
        '',
        'public final class App {',
        '  public static void main(String[] args) {',
        `    System.out.println("Hello from ${projectName.replace(/["\\]/g, '')}");`,
        '  }',
        '}'
      )
    },
    { path: 'README.md', content: text('# ' + projectName, '', 'A Java (Maven) project scaffolded by SXCLAW. Build with `mvn package`, run the produced jar.') },
    { path: '.gitignore', content: text('target/', '.idea/', '*.iml', '.classpath', '.project') }
  ]
}

const goModFiles = (projectName: string): TemplateFile[] => {
  const moduleName = toPackageName(projectName)
  return [
    { path: 'go.mod', content: text(`module ${moduleName}`, '', 'go 1.22') },
    {
      path: 'main.go',
      content: text(
        'package main',
        '',
        'func greet(name string) string { return "Hello from " + name }',
        '',
        'func main() {',
        '	println(greet(' + JSON.stringify(projectName) + '))',
        '}'
      )
    },
    {
      path: 'main_test.go',
      content: text('package main', '', ['im','port "testing"'].join(''), '',
        'func TestGreet(t *testing.T) {',
        '	if got := greet("World"); got != "Hello from World" {',
        '		t.Fatalf("unexpected greeting: %q", got)',
        '	}', '}')
    },
    { path: 'README.md', content: text('# ' + projectName, '', 'A Go module scaffolded by SXCLAW. Build with `go build ./...`, test with `go test ./...`.') },
    { path: '.gitignore', content: text('*.exe', '*.test', '*.out', '.DS_Store') }
  ]
}

const rustCargoFiles = (projectName: string): TemplateFile[] => {
  const name = toPackageName(projectName)
  return [
    {
      path: 'Cargo.toml',
      content: text('[package]', `name = "${name}"`, 'version = "0.1.0"', 'edition = "2021"', '', '[dependencies]')
    },
    {
      path: 'src/main.rs',
      content: text('fn greet(name: &str) -> String {', '    format!("Hello from {name}")', '}', '',
        'fn main() {', '    println!("{}", greet(' + JSON.stringify(projectName) + '));', '}', '',
        '#[test]', 'fn greets_by_name() {', '    assert_eq!(greet("World"), "Hello from World");', '}')
    },
    { path: 'README.md', content: text('# ' + projectName, '', 'A Rust project scaffolded by SXCLAW. Build with `cargo build`, test with `cargo test`.') },
    { path: '.gitignore', content: text('/target', 'Cargo.lock', '.DS_Store') }
  ]
}

const phpComposerFiles = (projectName: string): TemplateFile[] => {
  const name = toPackageName(projectName)
  return [
    {
      path: 'composer.json',
      content: JSON.stringify(
        {
          name: `example/${name}`,
          description: 'A PHP project scaffolded by SXCLAW.',
          type: 'project',
          require: { php: '^8.1' },
          autoload: { 'psr-4': { 'App\\': 'src/' } }
        },
        null,
        2
      ) + '\n'
    },
    {
      path: 'src/index.php',
      content: text('<?php', '', 'declare(strict_types=1);', '', `echo "Hello from ${projectName.replace(/["\\]/g, '')}\n";`)
    },
    { path: 'README.md', content: text('# ' + projectName, '', 'A PHP project scaffolded by SXCLAW. Install dependencies with `composer install`, run with `php src/index.php`.') },
    { path: '.gitignore', content: text('vendor/', '.DS_Store') }
  ]
}

const rubyBundlerFiles = (projectName: string): TemplateFile[] => [
  { path: 'Gemfile', content: text('source "https://rubygems.org"', '') },
  {
    path: 'lib/app.rb',
    content: text(`puts "Hello from ${projectName.replace(/["\\]/g, '')}"`)
  },
  { path: 'README.md', content: text('# ' + projectName, '', 'A Ruby project scaffolded by SXCLAW. Install dependencies with `bundle install`, run with `ruby lib/app.rb`.') },
  { path: '.gitignore', content: text('.bundle/', 'vendor/bundle/', '.DS_Store') }
]

/** A dependency-free static site: linked HTML, CSS and a small JS interaction. */
const webStaticFiles = (projectName: string): TemplateFile[] => [
  {
    path: "index.html",
    content: text(
      "<!doctype html>",
      "<html lang=\"en\">",
      "<head>",
      "  <meta charset=\"utf-8\" />",
      "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />",
      "  <title>" + projectName + "</title>",
      "  <link rel=\"stylesheet\" href=\"./styles.css\" />",
      "</head>",
      "<body>",
      "  <header class=\"site-header\">",
      "    <h1>" + projectName + "</h1>",
      "    <button type=\"button\" id=\"menu-button\" aria-expanded=\"false\" aria-controls=\"menu\">Menu</button>",
      "    <nav id=\"menu\" hidden aria-label=\"Main navigation\">",
      "      <a href=\"#home\">Home</a>",
      "      <a href=\"#about\">About</a>",
      "    </nav>",
      "  </header>",
      "  <main>",
      "    <section id=\"home\"><h2>Home</h2><p>Edit index.html, styles.css and src/main.js.</p></section>",
      "    <section id=\"about\"><h2>About</h2><p>A static site scaffolded by SXCLAW. No build step or dependencies.</p></section>",
      "  </main>",
      "  <script type=\"module\" src=\"./src/main.js\"></script>",
      "</body>",
      "</html>"
    )
  },
  {
    path: "styles.css",
    content: text(
      ":root { color-scheme: light dark; font-family: system-ui, sans-serif; }",
      "body { margin: 0; line-height: 1.6; }",
      ".site-header { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; padding: 1rem; border-bottom: 1px solid color-mix(in srgb, currentColor 20%, transparent); }",
      ".site-header h1 { margin: 0; font-size: 1.25rem; }",
      ".site-header nav { display: flex; gap: 1rem; }",
      "main { max-width: 60rem; margin: 0 auto; padding: 1.5rem; }",
      "@media (max-width: 40rem) { .site-header nav { flex-direction: column; } }"
    )
  },
  {
    path: "src/main.js",
    content: text(
      "const button = document.getElementById(\"menu-button\");",
      "const menu = document.getElementById(\"menu\");",
      "button?.addEventListener(\"click\", () => {",
      "  const open = menu?.hasAttribute(\"hidden\") === true;",
      "  if (open) menu?.removeAttribute(\"hidden\");",
      "  else menu?.setAttribute(\"hidden\", \"\");",
      "  button.setAttribute(\"aria-expanded\", String(open));",
      "});"
    )
  },
  {
    path: "README.md",
    content: text(
      "# " + projectName,
      "",
      "A dependency-free static website: index.html is the entry point, styles.css holds the styles, and src/main.js provides the menu interaction.",
      "",
      "Use Preview in the workspace toolbar to serve this site locally, or open index.html in a browser."
    )
  },
  { path: ".gitignore", content: text(".DS_Store") }
]

/**
 * A plain C# project built by the .NET Framework compiler that ships with Windows.
 *
 * Written in C# 5 syntax on purpose: that compiler (v4.8 of the framework) supports
 * language version 5 by default, so `using System;` + a classic `Main` compiles
 * everywhere it exists, while top-level statements or interpolation would fail with
 * a version error on the very toolchain the template targets.
 */
const csharpFrameworkFiles = (projectName: string): TemplateFile[] => [
  {
    path: 'Program.cs',
    content: text(
      'using System;',
      '',
      'namespace ' + safeNamespace(projectName),
      '{',
      '    internal static class Program',
      '    {',
      '        private static void Main(string[] args)',
      '        {',
      '            Console.WriteLine("Hello from " + "' + projectName + '");',
      '        }',
      '    }',
      '}'
    )
  },
  {
    path: 'README.md',
    content: text(
      '# ' + projectName,
      '',
      'A C# console project compiled by the .NET Framework C# compiler that ships with',
      'Windows (csc.exe). No SDK is required: in the Tasks panel run "csc build" to',
      'produce app.exe, refresh, then run it. `csc` reports language version 5, so write',
      'C# 5 syntax.',
      '',
      'If csc.exe is not present on this machine, no build task is offered rather than a',
      'task that cannot work.'
    )
  },
  { path: '.gitignore', content: text('bin/', 'obj/', '*.exe', '*.pdb') }
]

/**
 * The SDK-generated C# console has no embedded SOURCE, but PRD §9.1 still requires a
 * README and .gitignore in every project; the service writes these after `dotnet new`.
 */
const csharpConsoleStandards = (projectName: string): TemplateFile[] => [
  {
    path: 'README.md',
    content: text(
      '# ' + projectName,
      '',
      'A C# console project generated by the installed .NET SDK (`dotnet new console`).',
      '',
      'Commands:',
      '',
      '    dotnet build',
      '    dotnet run',
      '    dotnet test    (after adding a test project)',
      '',
      'The project matches the SDK on this machine. If no .NET SDK is installed, creation',
      "fails with the SDK's own reason instead of writing a project that cannot build."
    )
  },
  { path: '.gitignore', content: text('bin/', 'obj/', '*.user', '.vs/') }
]

/** A namespace-safe identifier from the project folder name. */
const safeNamespace = (projectName: string): string => {
  const cleaned = projectName.replace(/[^A-Za-z0-9_]/gu, '_')
  return /^[A-Za-z_]/u.test(cleaned) ? cleaned : '_' + cleaned
}

/** XML-safe text for a resource value. */
const xmlEscape = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/**
 * A valid Java/Kotlin package derived from the project name. Machine-independent
 * and free of path separators; a name with no ASCII letters becomes `app`.
 */
export const androidPackageFor = (projectName: string): string => {
  const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/gu, '')
  const segment = slug.length === 0 ? 'app' : /^[0-9]/u.test(slug) ? `app${slug}` : slug
  return `com.sxclaw.${segment.slice(0, 40)}`
}

/**
 * Android application scaffold (AND-001/AND-012).
 *
 * Kotlin sources are written with FULLY QUALIFIED platform names instead of
 * `import` statements: template text is bundled into the main-process chunk, and
 * a bare `import` substring corrupts electron-vite's esm-shim splice (the hazard
 * documented at the top of this file). The Gradle wrapper JAR is a binary and is
 * not generated here; Android Studio or `gradle wrapper` adds it, and the IDE's
 * Gradle task generation requires that real wrapper.
 */
const androidKotlinFiles = (projectName: string): TemplateFile[] => {
  const pkg = androidPackageFor(projectName)
  const packagePath = pkg.split('.').join('/')
  const label = xmlEscape(projectName)
  return [
    {
      path: 'settings.gradle.kts',
      content: text(
        'pluginManagement {',
        '    repositories {',
        '        google()',
        '        mavenCentral()',
        '        gradlePluginPortal()',
        '    }',
        '}',
        '',
        'dependencyResolutionManagement {',
        '    repositories {',
        '        google()',
        '        mavenCentral()',
        '    }',
        '}',
        '',
        `rootProject.name = ${JSON.stringify(projectName)}`,
        'include(":app")'
      )
    },
    {
      path: 'build.gradle.kts',
      content: text(
        'plugins {',
        '    id("com.android.application") version "8.7.3" apply false',
        '    id("org.jetbrains.kotlin.android") version "2.0.20" apply false',
        '}'
      )
    },
    {
      path: 'gradle.properties',
      content: text(
        'org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8',
        'android.useAndroidX=true',
        'kotlin.code.style=official'
      )
    },
    {
      path: 'app/build.gradle.kts',
      content: text(
        'plugins {',
        '    id("com.android.application")',
        '    id("org.jetbrains.kotlin.android")',
        '}',
        '',
        'android {',
        `    namespace = ${JSON.stringify(pkg)}`,
        '    compileSdk = 35',
        '',
        '    defaultConfig {',
        `        applicationId = ${JSON.stringify(pkg)}`,
        '        minSdk = 24',
        '        targetSdk = 35',
        '        versionCode = 1',
        '        versionName = "1.0"',
        '    }',
        '',
        '    buildTypes {',
        '        release {',
        '            isMinifyEnabled = false',
        '        }',
        '    }',
        '',
        '    compileOptions {',
        '        sourceCompatibility = JavaVersion.VERSION_17',
        '        targetCompatibility = JavaVersion.VERSION_17',
        '    }',
        '',
        '    kotlinOptions {',
        '        jvmTarget = "17"',
        '    }',
        '}',
        '',
        'dependencies {',
        '    implementation("androidx.core:core-ktx:1.13.1")',
        '}'
      )
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      content: text(
        '<?xml version="1.0" encoding="utf-8"?>',
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
        '    <application',
        '        android:allowBackup="true"',
        '        android:label="@string/app_name"',
        '        android:supportsRtl="true"',
        '        android:theme="@android:style/Theme.Material.Light.NoActionBar">',
        '        <activity',
        '            android:name=".MainActivity"',
        '            android:exported="true">',
        '            <intent-filter>',
        '                <action android:name="android.intent.action.MAIN" />',
        '                <category android:name="android.intent.category.LAUNCHER" />',
        '            </intent-filter>',
        '        </activity>',
        '    </application>',
        '</manifest>'
      )
    },
    {
      path: `app/src/main/java/${packagePath}/MainActivity.kt`,
      content: text(
        `package ${pkg}`,
        '',
        'class MainActivity : android.app.Activity() {',
        '    override fun onCreate(savedInstanceState: android.os.Bundle?) {',
        '        super.onCreate(savedInstanceState)',
        `        setContentView(${pkg}.R.layout.activity_main)`,
        '    }',
        '}'
      )
    },
    {
      path: 'app/src/main/res/layout/activity_main.xml',
      content: text(
        '<?xml version="1.0" encoding="utf-8"?>',
        '<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"',
        '    android:layout_width="match_parent"',
        '    android:layout_height="match_parent"',
        '    android:gravity="center"',
        '    android:orientation="vertical">',
        '',
        '    <TextView',
        '        android:id="@+id/hello"',
        '        android:layout_width="wrap_content"',
        '        android:layout_height="wrap_content"',
        '        android:text="@string/app_name"',
        '        android:textSize="24sp" />',
        '</LinearLayout>'
      )
    },
    {
      path: 'app/src/main/res/values/strings.xml',
      content: text(
        '<?xml version="1.0" encoding="utf-8"?>',
        '<resources>',
        `    <string name="app_name">${label}</string>`,
        '</resources>'
      )
    },
    {
      path: 'README.md',
      content: text(
        `# ${projectName}`,
        '',
        'An Android application scaffolded by SXCLAW.',
        '',
        '## Requirements',
        '',
        '- JDK 17 or 21 (Project setup offers JDK 21 for current Android command-line tools)',
        '- Android SDK platform 35, Build-Tools 34.0.0 and platform-tools',
        '- Gradle 8.9, compatible with the pinned Android Gradle Plugin 8.7.3',
        '',
        '## Build',
        '',
        'Review Project setup to provision the exact portable tools, then review wrapper repair.',
        'Builds execute project code and require separate approval. Maven dependencies may need',
        'network restore approval; an offline toolchain is not a complete build cache.',
        '',
        'SDK packages and licences are reviewed separately in the Android panel.',
        'Physical-device builds do not require an emulator, a system image or virtualization changes.',
        ''
      )
    },
    {
      path: '.gitignore',
      content: text(
        '.gradle/',
        'build/',
        'local.properties',
        '.idea/',
        '*.iml',
        'captures/',
        '.externalNativeBuild/',
        '.cxx/'
      )
    }
  ]
}

/**
 * Dart package name from a project name: lowercase ASCII, underscores, must start
 * with a letter. `flutter-app` is a real Flutter scaffold (no SDK is downloaded).
 */
export const dartPackageFor = (projectName: string): string => {
  const cleaned = projectName.toLowerCase().replace(/[^a-z0-9_]+/gu, '_').replace(/^_+|_+$/gu, '')
  if (cleaned.length === 0) return 'sxclaw_app'
  const name = /^[a-z]/u.test(cleaned) ? cleaned : `app_${cleaned}`
  return name.slice(0, 40)
}

/**
 * Flutter scaffold (Flutter workspace / M12 groundwork). The Dart `import`
 * keyword is assembled at RUNTIME here: template literals are bundled into the
 * main-process chunk, and a contiguous `import` there corrupts electron-vite's
 * esm-shim splice (see the file header). The GENERATED file still contains the
 * real keyword, which Dart requires.
 */
const flutterAppFiles = (projectName: string): TemplateFile[] => {
  const pkg = dartPackageFor(projectName)
  const dartImport = `${'im'}${'port'}`
  const importLine = (path: string): string => `${dartImport} '${path}';`
  return [
    {
      path: 'pubspec.yaml',
      content: text(
        `name: ${pkg}`,
        `description: ${JSON.stringify(projectName + ' — a Flutter app scaffolded by SXCLAW.')}`,
        'publish_to: none',
        'version: 1.0.0+1',
        '',
        'environment:',
        "  sdk: '>=3.4.0 <4.0.0'",
        '',
        'dependencies:',
        '  flutter:',
        '    sdk: flutter',
        '',
        'dev_dependencies:',
        '  flutter_test:',
        '    sdk: flutter',
        '',
        'flutter:',
        '  uses-material-design: true'
      )
    },
    {
      path: 'analysis_options.yaml',
      content: text(
        '# Add package:lints when you add it to dev_dependencies.',
        'linter:',
        '  rules:',
        '    - avoid_print',
        '    - prefer_const_constructors'
      )
    },
    {
      path: 'lib/main.dart',
      content: text(
        importLine('package:flutter/material.dart'),
        '',
        'void main() {',
        '  runApp(const SxclawApp());',
        '}',
        '',
        'class SxclawApp extends StatelessWidget {',
        '  const SxclawApp({super.key});',
        '',
        '  @override',
        '  Widget build(BuildContext context) {',
        '    return MaterialApp(',
        `      title: ${JSON.stringify(projectName)},`,
        '      theme: ThemeData(colorSchemeSeed: Colors.teal, useMaterial3: true),',
        '      home: Scaffold(',
        '        appBar: AppBar(title: const Text(' + JSON.stringify(projectName) + ')),',
        '        body: const Center(child: Text(' + JSON.stringify('Hello from SXCLAW') + ')),',
        '      ),',
        '    );',
        '  }',
        '}'
      )
    },
    {
      path: 'test/widget_test.dart',
      content: text(
        importLine('package:flutter_test/flutter_test.dart'),
        importLine(`package:${pkg}/main.dart`),
        '',
        'void main() {',
        '  testWidgets(' + JSON.stringify(`${projectName} renders`) + ', (tester) async {',
        '    await tester.pumpWidget(const SxclawApp());',
        '    expect(find.text(' + JSON.stringify(projectName) + '), findsOneWidget);',
        '  });',
        '}'
      )
    },
    {
      path: 'README.md',
      content: text(
        `# ${projectName}`,
        '',
        'A Flutter application scaffolded by SXCLAW.',
        '',
        '## Requirements',
        '',
        '- Flutter SDK (Dart 3.4 or newer)',
        '- For Android: JDK, Android SDK and an emulator or physical device',
        '',
        '## Run',
        '',
        '`flutter pub get` once, then `flutter run` with the device selected in the IDE.',
        'SXCLAW never downloads the Flutter SDK or accepts licences for you.'
      )
    },
    {
      path: '.gitignore',
      content: text(
        '.dart_tool/',
        'build/',
        '.flutter-plugins',
        '.flutter-plugins-dependencies',
        '.packages',
        'pubspec.lock',
        '.idea/',
        '*.iml'
      )
    }
  ]
}

/**
 * Non-secret provider HINTS written to `.sxclaw/project.json`. They preselect an adapter;
 * they never assert that the adapter is installed (probes decide that).
 */
const PROVIDER_HINTS: Readonly<Record<CodeProjectTemplate, { build: string | null; run: string | null; debug: string | null }>> = {
  'node-ts': { build: 'typescript', run: 'node', debug: 'node' },
  python: { build: 'pip', run: 'python', debug: 'debugpy' },
  'csharp-console': { build: 'dotnet', run: 'dotnet', debug: null },
  'csharp-framework': { build: 'csc', run: 'csc', debug: null },
  'cpp-cmake': { build: 'cmake', run: 'cmake', debug: null },
  'java-maven': { build: 'maven', run: 'java', debug: null },
  'android-kotlin': { build: 'gradle', run: 'adb', debug: null },
  'flutter-app': { build: 'flutter', run: 'flutter', debug: 'flutter' },
  'go-mod': { build: 'go', run: 'go', debug: null },
  'rust-cargo': { build: 'cargo', run: 'cargo', debug: null },
  'php-composer': { build: 'composer', run: 'php', debug: null },
  'ruby-bundler': { build: 'bundler', run: 'ruby', debug: null },
  'web-static': { build: null, run: null, debug: null },
  'web-records': { build: 'node', run: 'node', debug: 'node' },
  'web-fair': { build: 'node', run: 'node', debug: 'node' },
  'web-fullstack': { build: 'node', run: 'node', debug: 'node' },
  empty: { build: null, run: null, debug: null }
}

/** Editor conventions per template family (Master PRD §9.1 requires `.editorconfig`). */
const editorConfigFor = (template: CodeProjectTemplate): string => {
  const overrides: Partial<Record<CodeProjectTemplate, string[]>> = {
    python: ['[*.py]', 'indent_size = 4'],
    'java-maven': ['[*.java]', 'indent_size = 4'],
    'csharp-console': ['[*.cs]', 'indent_size = 4'],
    'csharp-framework': ['[*.cs]', 'indent_size = 4'],
    'cpp-cmake': ['[*.{c,cc,cpp,h,hpp}]', 'indent_size = 4'],
    'android-kotlin': ['[*.{kt,kts}]', 'indent_size = 4', '', '[*.xml]', 'indent_size = 4'],
    'flutter-app': ['[*.dart]', 'indent_size = 2'],
    'go-mod': ['[*.go]', 'indent_style = tab', 'tab_width = 4']
  }
  const lines = [
    'root = true',
    '',
    '[*]',
    'charset = utf-8',
    'end_of_line = lf',
    'insert_final_newline = true',
    'indent_style = space',
    'indent_size = 2',
    'trim_trailing_whitespace = true',
    '',
    '[*.md]',
    'trim_trailing_whitespace = false'
  ]
  const override = overrides[template]
  if (override !== undefined) lines.push('', ...override)
  return text(...lines)
}

/**
 * Portable project metadata: schema revision, template identity, name and provider hints.
 * Nonsecret and machine-independent by construction, so it can be committed.
 */
const projectMetadataFile = (template: CodeProjectTemplate, projectName: string): TemplateFile => ({
  path: '.sxclaw/project.json',
  content: JSON.stringify({
    schemaVersion: 1,
    template: { id: template, version: 1 },
    project: { name: projectName },
    providers: PROVIDER_HINTS[template]
  }, null, 2) + '\n'
})

/**
 * The fixed file set a template lays down, in write order.
 *
 * `csharp-console` has no EMBEDDED SOURCE on purpose: that scaffold is generated by the
 * user's real .NET SDK (`dotnet new console`) in CodeWorkspaceService, so the project
 * matches the installed platform and a missing SDK fails loudly instead of writing a
 * project that cannot build. It still carries the README, .gitignore, .editorconfig and
 * portable metadata that PRD §9.1 requires of every project.
 */
/** Runtime guard for journal values read back from the database. */
const TEMPLATE_IDS: ReadonlySet<string> = new Set([
  'node-ts', 'python', 'csharp-console', 'csharp-framework', 'cpp-cmake', 'java-maven',
  'android-kotlin', 'flutter-app', 'go-mod', 'rust-cargo', 'php-composer', 'ruby-bundler', 'web-static', 'web-fullstack', 'web-fair', 'web-records', 'empty'
])
export const isProjectTemplate = (value: string): value is CodeProjectTemplate => TEMPLATE_IDS.has(value)

export const projectTemplateFiles = (template: CodeProjectTemplate, projectName: string, recordBrief?: string): readonly TemplateFile[] => {
  const files = ((): readonly TemplateFile[] => {
    switch (template) {
      case 'node-ts':
        return nodeTsFiles(projectName)
      case 'python':
        return pythonFiles(projectName)
      case 'csharp-console':
        return csharpConsoleStandards(projectName)
      case 'csharp-framework':
        return csharpFrameworkFiles(projectName)
      case 'cpp-cmake':
        return cppCmakeFiles(projectName)
      case 'java-maven':
        return javaMavenFiles(projectName)
      case 'android-kotlin':
        return androidKotlinFiles(projectName)
      case 'flutter-app':
        return flutterAppFiles(projectName)
      case 'go-mod':
        return goModFiles(projectName)
      case 'rust-cargo':
        return rustCargoFiles(projectName)
      case 'php-composer':
        return phpComposerFiles(projectName)
      case 'ruby-bundler':
        return rubyBundlerFiles(projectName)
      case 'web-static':
        return webStaticFiles(projectName)
      case 'web-records':
        return recordAppFiles(toPackageName(projectName),projectName,recordBrief)
      case 'web-fair':
        return fairFiles(toPackageName(projectName))
      case 'web-fullstack':
        return fullStackFiles(toPackageName(projectName))
      case 'empty':
        return emptyFiles(projectName)
    }
  })()
  return [
    ...files,
    { path: '.editorconfig', content: editorConfigFor(template) },
    projectMetadataFile(template, projectName)
  ]
}
