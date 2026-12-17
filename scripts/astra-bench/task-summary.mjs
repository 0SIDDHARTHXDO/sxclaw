// Run with a Node version supporting type stripping, from the checkout root.
// This isolates task graph projection. It excludes Electron startup and DOM work.
import { strict as assert } from 'node:assert'
import { taskSummaryIndex } from '../../apps/renderer/src/code/task-graph.ts'

const tasks = Array.from({ length: 512 }, (_, i) => ({
  id: 'job' + i,
  label: 'Task ' + i,
  source: 'vscode',
  dependsOn: i % 4 ? ['job' + (i - 1)] : [],
  ...(i % 4 === 0 ? { shell: true, shellCommand: 'echo job' + i } : {})
}))

function measure() {
  const index = taskSummaryIndex(tasks)
  return tasks.map(({ id }) => {
    const { ordered, commands } = index.get(id)
    return [ordered.length - 1, commands.map((command) => command.taskId)]
  })
}
assert.deepEqual(
  measure(),
  tasks.map((_, i) => [i % 4, ['job' + (i - (i % 4))]])
)
const ms = []
for (let i = 0; i < 14; i++) {
  const start = performance.now()
  const result = measure()
  const elapsed = performance.now() - start
  assert.equal(result.length, tasks.length)
  if (i >= 3) ms.push(elapsed)
}
console.log(JSON.stringify({ tasks: tasks.length, medianMs: ms.toSorted((a, b) => a - b)[5], ms }))
