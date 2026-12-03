import { expect, test } from 'vitest'
import { ExtensionTextDocument } from './extension-text-document'
import { Position, Range } from './extension-text-types'
import { createExtensionSandbox } from './extension-sandbox'

const document = (text: string) => new ExtensionTextDocument({ fsPath: '/work/main.ts' }, { text, languageId: 'typescript', version: 7, isDirty: true })
test('document coordinates use UTF-16 and exclude CRLF from line content', () => {
  const doc = document('a😀\r\n  next\r\n')
  expect(doc.lineCount).toBe(3)
  expect(doc.offsetAt(new Position(1, 2))).toBe(7)
  expect(doc.positionAt(4)).toEqual(new Position(0, 3))
  expect(doc.positionAt(5)).toEqual(new Position(1, 0))
  expect(doc.getText(new Range(0, 1, 1, 2))).toBe('😀\r\n  ')
  expect(doc.lineAt(1)).toMatchObject({ text: '  next', firstNonWhitespaceCharacterIndex: 2, isEmptyOrWhitespace: false })
  expect(doc.lineAt(2).rangeIncludingLineBreak).toEqual(new Range(2, 0, 2, 0))
})
test('empty documents, clamping, whitespace and invalid lines', () => {
  expect(document('').lineCount).toBe(1)
  expect(document('').positionAt(100)).toEqual(new Position(0, 0))
  const doc = document('x\n   ')
  expect(doc.validatePosition(new Position(99, 99))).toEqual(new Position(1, 3))
  expect(doc.validatePosition(new Position(99, 0))).toEqual(new Position(1, 3))
  expect(doc.lineAt(1).isEmptyOrWhitespace).toBe(true)
  expect(() => doc.lineAt(-1)).toThrow()
  expect(() => doc.lineAt(2)).toThrow()
  expect(doc.isDirty).toBe(true)
  expect(doc.version).toBe(7)
})
test('snapshot save explicitly refuses instead of reporting a fake save', async () => {
  await expect(document('dirty').save()).rejects.toThrow('read-only')
})
test('sandbox opens a current document through the approved hook', async () => {
  let text = 'unsaved one'
  const sandbox = createExtensionSandbox({
    extensionId: 'fixture.documents',
    source: `const v = require('vscode'); exports.activate = () => v.commands.registerCommand('doc.read', async () => {
      const doc = await v.workspace.openTextDocument(v.Uri.file('/work/main.ts'));
      return JSON.stringify({ text: doc.getText(), dirty: doc.isDirty, version: doc.version, line: doc.lineAt(0).text });
    });`, filename: 'document.js', permissions: ['commands', 'workspace-read'],
    hooks: { notification() {}, status() {}, log() {}, readFile: async () => '',
      openTextDocument: async () => ({ text, languageId: 'typescript', version: 7, isDirty: true }) }
  })
  await sandbox.activate()
  expect(JSON.parse(await sandbox.invoke('doc.read', []) as string)).toMatchObject({ text, dirty: true, version: 7 })
  text = 'unsaved two'
  expect(JSON.parse(await sandbox.invoke('doc.read', []) as string).text).toBe(text)
  await sandbox.deactivate()
})

test('applyEdit needs separate approval and a previously read version', async () => {
  for (const approved of [false, true]) {
    const edits: unknown[] = []
    const sandbox = createExtensionSandbox({ extensionId: 'fixture.edits', filename: 'edit.js',
      permissions: approved ? ['commands', 'workspace-read', 'workspace-edit'] : ['commands', 'workspace-read'],
      source: `const v = require('vscode'); exports.activate = () => v.commands.registerCommand('doc.edit', async () => {
        const uri = v.Uri.file('/work/main.ts'); const edit = new v.WorkspaceEdit(); edit.insert(uri, new v.Position(0,0), 'prefix');
        const before = await v.workspace.applyEdit(edit); await v.workspace.openTextDocument(uri);
        return JSON.stringify({ before, applied: await v.workspace.applyEdit(edit) });
      });`,
      hooks: { notification() {}, status() {}, log() {}, readFile: async () => '',
        openTextDocument: async () => ({ text: 'old', languageId: 'typescript', version: 12, isDirty: true }),
        applyDocumentEdit: async (_uri, edit) => { edits.push(edit); return true } }
    })
    await sandbox.activate()
    if (!approved) await expect(sandbox.invoke('doc.edit', [])).rejects.toThrow('workspace-edit')
    else {
      expect(JSON.parse(await sandbox.invoke('doc.edit', []) as string)).toEqual({ before: false, applied: true })
      expect(edits).toEqual([expect.objectContaining({ expectedVersion: 12 })])
    }
    await sandbox.deactivate()
  }
})
test('document save requires a separate grant and preserves its captured text/version', async () => {
  for (const approved of [false, true]) {
    const requests: unknown[] = []
    const sandbox = createExtensionSandbox({ extensionId: 'fixture.save', filename: 'save.js',
      permissions: approved ? ['commands', 'workspace-read', 'workspace-save'] : ['commands', 'workspace-read'],
      source: `const v = require('vscode'); exports.activate = () => v.commands.registerCommand('doc.save', async () => {
        const doc = await v.workspace.openTextDocument(v.Uri.file('/work/main.ts')); return await doc.save();
      });`,
      hooks: { notification() {}, status() {}, log() {}, readFile: async () => '',
        openTextDocument: async () => ({ text: 'unsaved', languageId: 'typescript', version: 8, isDirty: true }),
        saveDocument: async (_uri, input) => { requests.push(input); return true } }
    })
    await sandbox.activate()
    if (!approved) {
      await expect(sandbox.invoke('doc.save', [])).rejects.toThrow('workspace-save')
      expect(requests).toHaveLength(0)
    } else {
      expect(await sandbox.invoke('doc.save', [])).toBe(true)
      expect(requests).toEqual([{ expectedVersion: 8, expectedText: 'unsaved' }])
    }
    await sandbox.deactivate()
  }
})
test('multi-file applyEdit sends one batch with each captured version', async () => {
  const requests: unknown[] = []
  const sandbox = createExtensionSandbox({ extensionId: 'fixture.batch', filename: 'batch.js',
    permissions: ['commands', 'workspace-read', 'workspace-edit'],
    source: `const v = require('vscode'); exports.activate = () => v.commands.registerCommand('doc.batch', async () => {
      const edit = new v.WorkspaceEdit(); for (const name of ['one.ts', 'two.ts']) {
        const uri = v.Uri.file('/work/' + name); await v.workspace.openTextDocument(uri); edit.insert(uri, new v.Position(0,0), name);
      } return await v.workspace.applyEdit(edit);
    });`,
    hooks: { notification() {}, status() {}, log() {}, readFile: async () => '',
      openTextDocument: async uri => ({ text: uri.path, languageId: 'typescript', version: uri.path.endsWith('one.ts') ? 3 : 7, isDirty: true }),
      applyDocumentBatch: async entries => { requests.push(entries); return true } }
  })
  await sandbox.activate()
  expect(await sandbox.invoke('doc.batch', [])).toBe(true)
  expect(requests).toEqual([[expect.objectContaining({ edit: expect.objectContaining({ expectedVersion: 3 }) }), expect.objectContaining({ edit: expect.objectContaining({ expectedVersion: 7 }) })]])
  await sandbox.deactivate()
})
test('observed documents retain identity, receive changes/save/close and reject older versions', async () => {
  const sandbox = createExtensionSandbox({ extensionId: 'fixture.live', filename: 'live.js', permissions: ['commands', 'workspace-read'],
    source: `const v = require('vscode'); let doc; const events = [];
      exports.activate = () => {
        v.workspace.onDidOpenTextDocument(d => events.push('open'));
        v.workspace.onDidChangeTextDocument(e => events.push('change:' + e.contentChanges[0].text));
        v.workspace.onDidSaveTextDocument(d => events.push('save'));
        v.workspace.onDidCloseTextDocument(d => events.push('close:' + d.isClosed));
        v.commands.registerCommand('live.open', async () => { doc = await v.workspace.openTextDocument(v.Uri.file('/work/main.ts')); return doc === await v.workspace.openTextDocument(v.Uri.file('/work/main.ts')); });
        v.commands.registerCommand('live.state', () => JSON.stringify({ text: doc.getText(), closed: doc.isClosed, dirty: doc.isDirty, count: v.workspace.textDocuments.length, events }));
      };`,
    hooks: { notification() {}, status() {}, log() {}, readFile: async () => '',
      openTextDocument: async () => ({ text: 'initial', version: 1, languageId: 'typescript', isDirty: false }) }
  })
  await sandbox.activate()
  expect(await sandbox.invoke('live.open', [])).toBe(true)
  sandbox.updateDocument('/work/main.ts', 'changed', { text: 'typed', version: 2, languageId: 'typescript', isDirty: true })
  sandbox.updateDocument('/work/main.ts', 'changed', { text: 'stale', version: 1, languageId: 'typescript', isDirty: false })
  expect(JSON.parse(await sandbox.invoke('live.state', []) as string)).toMatchObject({ text: 'typed', dirty: true, count: 1, events: ['open', 'change:typed'] })
  sandbox.updateDocument('/work/main.ts', 'saved', { text: 'typed', version: 2, languageId: 'typescript', isDirty: false })
  sandbox.updateDocument('/work/main.ts', 'closed', null)
  expect(JSON.parse(await sandbox.invoke('live.state', []) as string)).toMatchObject({ text: 'typed', closed: true, count: 0, events: ['open', 'change:typed', 'save', 'close:true'] })
  await sandbox.deactivate()
})
test('active editor exposes directional selections and clears on close', async () => {
  const sandbox = createExtensionSandbox({ extensionId: 'fixture.selection', filename: 'selection.js', permissions: ['commands', 'workspace-read'],
    source: `const v = require('vscode'); let active = 0, selections = 0, held;
      exports.activate = () => {
        v.window.onDidChangeActiveTextEditor(() => active++);
        v.window.onDidChangeTextEditorSelection(() => selections++);
        v.commands.registerCommand('editor.state', () => { const ed = v.window.activeTextEditor;
          return JSON.stringify({ active, selections, text: ed && ed.document.getText(ed.selection), reversed: ed && ed.selection.isReversed, count: v.workspace.textDocuments.length });
        });
        v.commands.registerCommand('editor.hold', () => { held = v.window.activeTextEditor; return true; });
        v.commands.registerCommand('editor.held', () => JSON.stringify({ same: held === v.window.activeTextEditor, text: held.document.getText(held.selection), frozen: Object.isFrozen(held), selectionsFrozen: Object.isFrozen(held.selections) }));
      };`,
    hooks: { notification() {}, status() {}, log() {}, readFile: async () => '' }
  })
  await sandbox.activate()
  sandbox.updateDocument('/work/main.ts', 'selected', { text: 'hello world', version: 1, languageId: 'typescript', isDirty: false }, [{ anchor: { line: 0, character: 5 }, active: { line: 0, character: 0 } }])
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: 1, selections: 1, text: 'hello', reversed: true, count: 1 })
  await sandbox.invoke('editor.hold', [])
  sandbox.updateDocument('/work/main.ts', 'selected', { text: 'hello world', version: 1, languageId: 'typescript', isDirty: false }, [{ anchor: { line: 0, character: 0 }, active: { line: 0, character: 2 } }])
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toMatchObject({ active: 1, selections: 2, text: 'he' })
  expect(JSON.parse(await sandbox.invoke('editor.held', []) as string)).toEqual({ same: true, text: 'he', frozen: true, selectionsFrozen: true })
  sandbox.updateDocument('/work/main.ts', 'selected', { text: 'hello world', version: 1, languageId: 'typescript', isDirty: false }, [{ anchor: { line: 0, character: 0 }, active: { line: 0, character: 2 } }])
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toMatchObject({ active: 1, selections: 2 })
  sandbox.updateDocument('/work/large.txt', 'selected', null)
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: 2, selections: 2, count: 1 })
  sandbox.updateDocument('/work/main.ts', 'closed', null)
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: 2, selections: 2, count: 0 })
  await sandbox.deactivate()
})

test('observation capacity clears active editor rather than reporting an unrelated document', async () => {
  const sandbox = createExtensionSandbox({ extensionId: 'fixture.capacity', filename: 'capacity.js', permissions: ['commands', 'workspace-read'],
    source: `const v = require('vscode'); exports.activate = () => {
      v.commands.registerCommand('editor.state', () => JSON.stringify({ active: !!v.window.activeTextEditor, count: v.workspace.textDocuments.length }));
    };`, hooks: { notification() {}, status() {}, log() {}, readFile: async () => '' }
  })
  await sandbox.activate()
  const snapshot = { text: 'sample', version: 1, languageId: 'plaintext', isDirty: false }
  for (let index = 0; index < 32; index++) sandbox.updateDocument(`/work/file${index}.txt`, 'selected', snapshot)
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: true, count: 32 })
  sandbox.updateDocument('/work/overflow.txt', 'selected', snapshot)
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: false, count: 32 })
  sandbox.updateDocument('/work/file0.txt', 'closed', null)
  sandbox.updateDocument('/work/overflow.txt', 'selected', snapshot)
  expect(JSON.parse(await sandbox.invoke('editor.state', []) as string)).toEqual({ active: true, count: 32 })
  await sandbox.deactivate()
})
