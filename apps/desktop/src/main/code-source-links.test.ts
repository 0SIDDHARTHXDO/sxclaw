import { it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, unlink } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { ProjectLens } from './code-project-lens'
import { sourceImports } from './code-source-links'

it('follows concrete cross-project imports, keeps build hints separate and invalidates warm indexes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sx-deps-'))
  const cache = join(root, '.index.json')
  const signal = new AbortController().signal
  const put = async (name: string, body: string) => {
    await mkdir(dirname(join(root,name)), {recursive:true})
    await writeFile(join(root,name), body)
  }
  try {
    const pairs = [
      ['core/price.hxx','native/tests/t.cpp','# include"../../core/price.hxx" // local'],
      ['core/price.rb','api/price_spec.rb',"require_relative('../core/price')"],
      ['core/price.php','api/t.php',"<?php require_once __DIR__ . '/../core/price.php';"],
      ['core/price.dart','ui/price_test.dart',"import '../core/price.dart' as c;"],
      ['core/price.py','api/test_price.py','from core import price as cost'],
      ['rust/src/shop/price.rs','rust/src/shop.rs','pub(crate) mod price;']
    ] as const
    for (const [dep, user, body] of pairs) { await put(dep, ''); await put(user, body) }
    await put('core/Cost.java','package dev.shop;\npublic class Cost {}')
    await put('mobile/View.kt','import dev.shop.Cost as Price')
    await put('go.mod','module example.org/mono')
    await put('billing/cost.go', 'package billing')
    await put('cli/main.go','package main\nimport (\n b "example.org/mono/billing"\n)')
    const lens = new ProjectLens(root,cache)
    await lens.refresh(signal)
    for (const [dep,user] of pairs) {
      expect(lens.query('',dep).matches[0]!.impact).toContainEqual({path:user,via:'import'})
    }
    const folders = ['core','native','api','ui','mobile','billing','cli']
    expect(lens.impact({paths:['core/price.hxx'], folders}).projects).toEqual(['core','native'])
    expect(lens.query('','core/price.hxx').matches[0]!.tests[0]?.path).toBe('native/tests/t.cpp')
    expect(lens.impact({paths:['core/Cost.java'],folders}).projects).toEqual(['core'])
    expect(lens.query('','mobile/View.kt').matches[0]!.related[0]?.path).toBe('core/Cost.java')
    expect(lens.query('','cli/main.go').matches[0]!.related[0]?.path).toBe('billing/cost.go')
    const warm = new ProjectLens(root,cache)
    expect((await warm.refresh(signal)).parsed).toBe(0)
    await put('go.mod','module example.org/renamed')
    await put('rust/src/shop/price/mod.rs','')
    await unlink(join(root,'native/tests/t.cpp'))
    expect((await warm.refresh(signal)).parsed).toBe(1)
    expect(warm.query('','rust/src/shop.rs').matches[0]!.related).toEqual([])
    expect(warm.query('','cli/main.go').matches[0]!.related).toEqual([])
    expect(warm.impact({paths:['core/price.hxx'],folders}).projects).toEqual(['core'])
  } finally { await rm(root,{recursive:true,force:true}) }
})
it('does not treat comments, multiline strings, computed paths or system headers as local imports', () => {
  expect(sourceImports('test.py','"""\nfrom core import price\n"""\n# import lib')).toEqual([])
  expect(sourceImports('test.cpp','/*\n#include "bad.hpp"\n*/\n#include <bad.hpp>')).toEqual([])
  expect(sourceImports('main.php',"require __DIR__ . '/folder/' . $file;")).toEqual([])
  expect(sourceImports('lib.rs','mod inline {}\n// mod other;')).toEqual([])
})
