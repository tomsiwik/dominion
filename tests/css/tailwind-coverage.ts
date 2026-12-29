/** node tailwind-coverage.ts: compiles every utility and variant that Tailwind lists, and prints what our parser drops. Needs no browser, so it says nothing about results. */
import { __unstable__loadDesignSystem as load } from '@tailwindcss/node'
import { compileDecl, isDecl, parseRules, parseSelectors, type RawDecl, type RawRule } from '../../packages/css/src/next/parse.ts'

const css = '@import "tailwindcss"; @plugin "@tailwindcss/typography"; @plugin "@tailwindcss/forms"; @import "tw-animate-css";'
const system = await load(css, { base: import.meta.dirname })
const names = system.getClassList().map(([n]: [string, unknown]) => n), variants = system.getVariants()
const variantClasses = variants.flatMap((v: any) => (v.values?.length ? v.values.map((x: string) => x === 'DEFAULT' ? v.name : `${v.name}-${x}`) : v.isArbitrary ? [] : [v.name]).map((n: string) => `${n}:flex`))
const dropped = new Map<string, string[]>(), selectors = new Map<string, string[]>()
let decls = 0, rules = 0, empty: string[] = []
const visit = (list: (RawRule | RawDecl)[], name: string, inside: string) => {
  for (const x of list) {
    if (isDecl(x)) {
      if (inside === 'property' || inside === 'font-face') continue
      decls++
      if (!compileDecl(x, [])) { const k = `${x[0]}: ${x[1]}`; dropped.set(k, [...dropped.get(k) ?? [], name]) }
    } else {
      rules++
      if (!x.at && inside !== 'keyframes' && !parseSelectors(x.prelude, [{ parts: [[['any']]], comb: [] }])) selectors.set(x.prelude, [...selectors.get(x.prelude) ?? [], name])
      visit(x.body ?? [], name, x.at || inside)
    }
  }
}
const all = [...names, ...variantClasses, 'prose', 'prose-lg', 'prose-invert', 'form-input', 'form-checkbox', 'form-select', 'form-multiselect', 'form-radio', 'form-textarea'], out = system.candidatesToCss(all)
out.forEach((text: string | null, i: number) => { if (text === null) empty.push(all[i]); else visit(parseRules(text), all[i], '') })
console.log(`${names.length} utilities, ${variantClasses.length} variants: ${decls} declarations and ${rules} rules read, ${empty.length} classes without CSS${empty.length ? ': ' + empty.slice(0, 20).join(' ') : ''}`)
const byProp = Map.groupBy([...dropped], ([k]) => k.split(':')[0])
console.log(`${[...dropped.values()].flat().length} declarations dropped, ${byProp.size} properties`)
for (const [p, l] of byProp) console.log(`  ${p.padEnd(28)} ${String(l.length).padStart(4)}  ${l.slice(0, 3).map(([k, n]) => `${k.slice(p.length + 2, p.length + 70)} (${n[0]})`).join('  ')}`)
console.log(`${selectors.size} selectors dropped`)
for (const [k, n] of selectors) console.log(`  ${k}  (${n.slice(0, 3).join(' ')})`)
