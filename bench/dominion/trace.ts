import type { Step } from '../steps.ts'

export interface Trace { name: string; [key: string]: unknown }

/**
 * Reads Dominion's lines, `trace <name>:<window>[:<count>] <ms since process start>`. A frame counts only if the tree
 * changed since the last one: `ops` first, then the frame that shows it. For clicks this needs `click:1` when the click
 * is delivered and `frame:1` after each presented frame.
 */
export function dominionTrace(steps: Step[]) {
  let ops = 0, opened = false, at = 0, click = 0
  return (line: string): Trace[] => {
    const [event, ms] = line.split(' ')
    const [name, win, count] = event.split(':')
    if (win !== '1') return []
    if (name === 'ops') ops += Number(count)
    if (name === 'click') { click = Number(ms); ops = 0 }
    if ((name !== 'frame' && name !== 'first-frame') || !ops) return []
    const changed = ops
    ops = 0
    if (!opened) { opened = true; return [{ name: 'first-frame', sinceStart: Number(ms), ops: changed }] }
    if (!click) return []
    const step = steps[at++]
    const out: Trace[] = [{ name: 'step', step: step.name ?? null, click: step.click, ms: Number(ms) - click, ops: changed }]
    click = 0
    if (at === steps.length) out.push({ name: 'steps-done' })
    return out
  }
}
