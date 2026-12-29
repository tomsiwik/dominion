/** Differences we accept, each with its reason. `print` pins the exact difference: anything new in the same case still fails. */
export const expected: Record<string, { print: string; reason: string }> = {
  'dom: preload and preconnect': { print: '9d8395c179', reason: 'Resource hints do nothing: a page is one script and there is no network loader to warm up.' },
  'dom: style updates': { print: '6eca0b704b', reason: 'happy-dom drops -webkit-line-clamp. Dominion has the declaration that Chromium has.' },
  'dom: svg': { print: 'b9a69b8416', reason: 'The content of a foreignObject is drawn above all shapes of its svg, so it comes after a <text> that follows it.' },
  'hooks: flushSync': { print: 'ddc7345a1e', reason: 'The DOM is updated synchronously, as in react-dom. The ops leave in the next microtask, before the core can draw.' },
}
