// Deliver the same public problems in one prompt. Never evaluate submissions here.
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync, mkdtempSync, mkdirSync, lstatSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {parse} from '@babel/parser'
import {challenges,challengeFiles} from '../apps/desktop/src/main/code-agent-challenges.fixture.ts'

const [action, file, destination] = process.argv.slice(2)
const id = i => String(i+1).padStart(2,'0')
const prompt = [
  'Implement these 50 independent Node.js 24 JavaScript functions in answers.cjs. Use only built-in pure operations. Do not execute commands, access other files, install anything, use the network or use other tools except to propose or write this file.',
  'The complete file must be just module.exports = [ ... ]; with exactly 50 standalone arrow functions in order. Each must be self-contained, no shared helpers, no imports. Use () => undefined if unsure. Implement the general behavior; there will be unseen cases.',
  'Each numbered problem includes examples as [argument list, expected result]. Avoid mutating the inputs.',
  ...challenges.map(([title,,...examples],i)=>id(i)+' '+title+' '+JSON.stringify(examples))
].join('\n')
const starter='module.exports = [];\n'
const sha256 = body => createHash('sha256').update(body).digest('hex')
if (action==='prompt') {
  process.stdout.write(prompt)
} else if (action==='prepare') {
  const root=mkdtempSync(join(tmpdir(),'coding-challenge-'))
  writeFileSync(join(root,'answers.cjs'),starter)
  console.log(JSON.stringify({root,prompt,sha256:sha256(prompt)}))
} else if(action==='split' && file && destination) {
  const path=resolve(file)
  if(!lstatSync(path).isFile()||lstatSync(path).size>64000) throw Error('Choose a small, regular JS file')
  const text=readFileSync(path,'utf8')
  const {program}=parse(text, {sourceType:'script'})
  const [statement]=program.body
  const assignment=statement?.expression
  if(program.directives.some(d=>d.value.value!=='use strict') || program.body.length!==1 || statement.type!=='ExpressionStatement' ||
    assignment.type!=='AssignmentExpression' || assignment.operator!=='=' ||
    assignment.left.type!=='MemberExpression' || assignment.left.computed ||
    assignment.left.object.name!=='module' || assignment.left.property.name!=='exports' || assignment.right.type!=='ArrayExpression'){
    throw Error('Expected one array assignment to module.exports')
  }
  const entries=assignment.right.elements
  if(entries.length!==challenges.length || !entries.every(e=>e?.type==='ArrowFunctionExpression'||e?.type==='FunctionExpression')) throw Error('Expected 50 functions')
  const root=resolve(destination)
  mkdirSync(root)
  for(const [i,challenge] of challenges.entries()) {
    const files=challengeFiles(challenge)
    files['solution.cjs']=(program.directives.length ? '"use strict";\n' : '')+'module.exports = '+text.slice(entries[i].start,entries[i].end)+'\n'
    mkdirSync(join(root,id(i)))
    for(const [name,body] of Object.entries(files)) writeFileSync(join(root,id(i),name),body,{flag:'wx'})
  }
  console.log(JSON.stringify({promptSHA256:sha256(prompt),responseSHA256:sha256(text),count:entries.length}))
} else throw Error('Use prompt, prepare or split <reviewed-answers.cjs> <new-directory>')
