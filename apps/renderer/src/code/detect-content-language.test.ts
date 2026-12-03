import { describe, expect, it } from 'vitest'
import { detectLanguageFromContent } from './detect-content-language'

describe('detectLanguageFromContent (content-based language auto-detection)', () => {
  it('decides instantly on unambiguous markers', () => {
    expect(detectLanguageFromContent('#!/usr/bin/env python3\nprint("x")\n')).toBe('python')
    expect(detectLanguageFromContent('#!/usr/bin/env node\nconsole.log(1)\n')).toBe('javascript')
    expect(detectLanguageFromContent('#!/bin/bash\necho hi\n')).toBe('shell')
    expect(detectLanguageFromContent('<?php\necho "hi";\n')).toBe('php')
    expect(detectLanguageFromContent('<?xml version="1.0"?>\n<root/>\n')).toBe('xml')
    expect(detectLanguageFromContent('<!DOCTYPE html>\n<html><body></body></html>\n')).toBe('html')
    expect(detectLanguageFromContent('FROM node:24\nRUN npm ci\n')).toBe('dockerfile')
  })

  it('detects the compiled languages by their tell-tale syntax', () => {
    const cpp = '#include <iostream>\nint main() {\n  std::cout << "hi" << std::endl;\n}\n'
    expect(detectLanguageFromContent(cpp)).toBe('cpp')
    const c = '#include <stdio.h>\nint main() {\n  printf("hi");\n  return 0;\n}\n'
    expect(detectLanguageFromContent(c)).toBe('c')
    const csharp = 'using System;\nnamespace App {\n  class Program {\n    static void Main() {\n      Console.WriteLine("hi");\n    }\n  }\n}\n'
    expect(detectLanguageFromContent(csharp)).toBe('csharp')
    const java = 'import java.util.List;\npublic class Main {\n  public static void main(String[] args) {\n    System.out.println("hi");\n  }\n}\n'
    expect(detectLanguageFromContent(java)).toBe('java')
    const go = 'package main\n\nimport "fmt"\n\nfunc main() {\n  fmt.Println("hi")\n}\n'
    expect(detectLanguageFromContent(go)).toBe('go')
    const rust = 'fn main() {\n  let mut x = 1;\n  println!("{}", x);\n}\n'
    expect(detectLanguageFromContent(rust)).toBe('rust')
  })

  it('scores ambiguous scripts and needs a clear margin', () => {
    const python = 'import os\n\n\ndef main():\n    print("hi")\n    if __name__ == "__main__":\n        main()\n'
    expect(detectLanguageFromContent(python)).toBe('python')
    const ts = 'interface Options {\n  name: string;\n  retries: number;\n}\nexport type Key = keyof Options;\nconst done: boolean = true;\n'
    expect(detectLanguageFromContent(ts)).toBe('typescript')
    const sql = 'SELECT id, name\nFROM users\nWHERE active = 1;\n'
    expect(detectLanguageFromContent(sql)).toBe('sql')
  })

  it('refuses to guess on weak or conflicting evidence', () => {
    expect(detectLanguageFromContent('')).toBeNull()
    expect(detectLanguageFromContent('just some text\nwith no code\n')).toBeNull()
    expect(detectLanguageFromContent('{"a": 1}')).toBe('json')
    // A single weak hit is not enough.
    expect(detectLanguageFromContent('print("only one clue")\n')).toBeNull()
    expect(detectLanguageFromContent('SELECT 1;\nconst x = 1;\n')).toBeNull()
  })
})
