// The runner opens a new copy and an empty profile for every measured pipeline.
const { tasks } = require('vscode')
const { performance } = require('node:perf_hooks')

module.exports = async function measureTasks() {
  const start = performance.now()
  const scripts = await tasks.fetchTasks({ type: 'npm' })
  const timings = { discover: Math.round(performance.now() - start) }
  const steps = process.env.ASTRA_REPAIR === '1' ? ['broken', 'repair', 'build'] : ['test', 'build', 'audit']
  for (const name of steps) {
    const task = scripts.find(t => t.definition.script === name)
    if (!task) throw Error('Missing npm task ' + name)
    const started = performance.now()
    let listener
    let timeout
    const finished = new Promise((resolve, reject) => {
      listener = tasks.onDidEndTaskProcess(event => {
        if (event.execution.task.definition.script === name) resolve(event.exitCode)
      })
      timeout = setTimeout(() => reject(Error('Timeout in ' + name)), 45000)
    })
    try {
      await tasks.executeTask(task)
      const exit = await finished
      if (exit !== (name === 'broken' ? 1 : 0)) throw Error(name + ' exited with ' + exit)
      timings[name] = Math.round(performance.now() - started)
    } finally {
      clearTimeout(timeout)
      listener.dispose()
    }
  }
  return timings
}
