import { spawn } from 'node:child_process'
import { describePlan } from 'file:///D:/home/dsh-package/core.js'

function makeHandle(argv, cwd) {
  const done = new Promise((resolve) => {
    const [command, ...args] = argv
    const p = spawn(command, args, { cwd, windowsHide: true })
    const chunks = { stdout: [], stderr: [] }
    p.stdout?.on('data', d => chunks.stdout.push(Buffer.from(d)))
    p.stderr?.on('data', d => chunks.stderr.push(Buffer.from(d)))
    p.on('close', code => resolve({ exitCode: code }))
    p.on('error', e => resolve({ exitCode: -1, error: String(e) }))
  })
  const collected = {
    stdout: { readFrom: () => ({ text: Buffer.concat([]).toString() }) },
    stderr: { readFrom: () => ({ text: '' }) },
  }
  // capture via a simpler global map instead
  return { done, collected }
}

const ctx = {
  subprocess: {
    resolveExecutable: async (name) => name,
    spawn: ({ argv, cwd }) => {
      const [command, ...args] = argv
      const p = spawn(command, args, { cwd, windowsHide: true })
      let out = '', err = ''
      p.stdout?.on('data', d => out += d.toString())
      p.stderr?.on('data', d => err += d.toString())
      const done = new Promise((resolve) => {
        p.on('close', code => resolve({ exitCode: code }))
        p.on('error', e => resolve({ exitCode: -1, error: String(e) }))
      })
      return {
        done,
        collected: {
          stdout: { readFrom: () => ({ text: out }) },
          stderr: { readFrom: () => ({ text: err }) },
        },
      }
    },
  },
}

for (const force of [false, true]) {
  const r = await describePlan(ctx, { workspace: 'D:/home/foot-server', force })
  console.log(`force=${force} changedModules=${JSON.stringify(r.changedModules)}`)
  console.log(`  projects=${JSON.stringify(r.projects?.map?.(p => p.name) ?? r.projects)}`)
}
