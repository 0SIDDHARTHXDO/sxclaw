import { SecretRedactor } from '@openassist/sentinel'
import type { CodeTask } from '@openassist/shared-contracts'
import type { OperatorProject } from '@openassist/computer-use'
import type { CodeTaskService } from './code-task-service'

type Confirm = (description: string) => Promise<boolean>

function eligible(task: CodeTask): boolean {
  return !task.shell && !task.network && !task.isBackground && !task.dependsOn?.length &&
    /(?:^|[^a-z])(build|compile|test|check|typecheck|assemble\w*)(?:$|[^a-z])/i.test(task.label + ' ' + task.id)
}

/** Bind the desktop session to the IDE window, project, trust decision and managed runner. */
export function computerProjectTasks(root: string, service: Pick<CodeTaskService, 'detect' | 'runToCompletion'>, isCurrent: () => boolean): OperatorProject {
  const check = () => {
    if (!isCurrent()) throw new Error('Reopen and trust the original project in its IDE window, then start a new task.')
  }
  const detect = async () => {
    check()
    const tasks = (await service.detect()).tasks.filter(eligible)
    check()
    return tasks
  }
  return {
    root, check,
    list: async () => (await detect()).map(task => ({id:task.id, label:task.label, directory:task.cwd || '.', command:task.commandPreview})),
    run: async (id: string, confirm: Confirm, signal: AbortSignal, reproduce=false) => {
      const task = (await detect()).find(candidate => candidate.id === id)
      if (!task) throw new Error('Choose a detected build or test from project_tasks.')
      const description = ['Run this project task?', task.label, 'Folder: ' + root, 'Working directory: ' + (task.cwd || '.'), task.commandPreview, 'Project build and test scripts can execute project code.'].join('\n')
      if (!await confirm(description)) throw new Error('Project task declined.')
      signal.throwIfAborted()
      const current = (await detect()).find(candidate => candidate.id === id)
      if (JSON.stringify(current) !== JSON.stringify(task)) throw new Error('The detected task changed. Review the updated command.')
      check()
      const once = async () => {
        signal.throwIfAborted()
        check()
        const {run, output} = await service.runToCompletion(id, signal)
        check()
        const passed = run.state === 'passed' && run.exitCode === 0
        const result = new SecretRedactor().redactText([task.label + ' · ' + run.state,
          'Exit code: ' + (run.exitCode ?? 'unavailable'), run.reason,
          run.missingTool ? 'Missing tool: ' + run.missingTool : '', output.slice(-5000)].filter(Boolean).join('\n'))
        return {passed, result, retryable:run.state === 'failed' && typeof run.exitCode === 'number' &&
          run.exitCode !== 0 && !run.missingTool}
      }
      const first = await once()
      if (!reproduce || !first.retryable || signal.aborted) return first
      if (!await confirm('Test failed. Repeat once to check reproducibility?\n'+description))
        return {passed:false,result:first.result+'\nSecond run declined.'}
      signal.throwIfAborted()
      if (JSON.stringify((await detect()).find(t=>t.id===id)) !== JSON.stringify(task))
        throw Error('Task changed before reproduction. Review the updated command.')
      const second = await once()
      const verdict = second.passed ? 'Inconsistent results. The repeat passed.'
        : !second.retryable ? 'Could not reproduce. Check the runner.'
        : first.result === second.result ? 'Failure repeated with matching reported output.'
        : 'Both runs failed with different reported output.'
      return {passed:false,result:[verdict,'First run',first.result,'Second run',second.result].join('\n')}
    }
  }
}
