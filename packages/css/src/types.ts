import type { Edges, NativeStyle, Rgba, Run } from '@dominion/protocol'

/**
 * One value token. Numbers are unitless. Strings are lower-case keywords and delimiters; a quoted string starts with `"`.
 * [unit, n] is a dimension, {c} a finished color, {f, a} a function and its arguments, {v, d} a var() and its fallback.
 */
export type Tok = number | string | [string, number] | { c: Rgba } | { f: string; a: Tok[] } | { v: string; d?: Tok[] }
/** A third item means it holds var() and is still as written. Otherwise it is a longhand. */
export type Decl = [string, Tok[]] | [string, Tok[], 1]

/** Compounds from the subject to the left. comb[i] joins compound i with compound i + 1. */
export interface Selector { parts: Simple[][]; comb: string[] }
export type Simple =
  | ['tag' | 'id' | 'class', string]
  | ['attr', string, string, string, boolean] // name, operator, value, ignore case
  | ['nth', number, number, boolean, boolean] // a, b, from the end, of type
  | ['is' | 'where' | 'not', Selector[]]
  | ['hover' | 'root' | 'empty' | 'never']

export type Media = boolean | ['and' | 'or' | 'not', ...Media[]] | ['width' | 'height', '<' | '<=' | '=' | '>=' | '>', number]
  | ['dark' | 'hover' | 'portrait']

export interface CompiledSheet {
  /** Dotted names in order of appearance */
  layers: string[]
  media: Media[]
  /** Declaration blocks, normal and important */
  blocks: { n: Decl[]; i: Decl[] }[]
  /** selector, specificity, layer or -1, media or -1, block */
  rules: [Selector, number, number, number, number][]
  /** @property: does it inherit, and its initial value */
  props: Record<string, [boolean, Tok[] | null]>
}

export interface StyleElement {
  localName: string; id: string; className: string
  classList: { contains(name: string): boolean }
  getAttribute(name: string): string | null
  parentElement: StyleElement | null
  previousElementSibling: StyleElement | null
  nextElementSibling: StyleElement | null
  children: ArrayLike<StyleElement>
  style?: Record<string, string | number>
}

export interface Env { width: number; height: number; dark: boolean; hover: boolean }
export type Display = 'none' | 'contents' | 'inline' | 'inline-block' | 'inline-flex' | 'inline-grid' | 'block' | 'list-item' | 'flex' | 'grid'

export interface Box {
  parentWidth: number | null
  parentHeight: number | 'fill' | null
  parentDisplay: 'block' | 'row' | 'col' | 'grid'
  /** The parent is a flex box that stretches its children across the main axis */
  stretch?: boolean
  /** The parent is a grid: how many columns, and the space between them */
  cols?: number
  gap?: number
}

export interface Native {
  display: Display
  s: NativeStyle
  run: Omit<Run, 't'>
  box: Box
  transform?: 'uppercase' | 'lowercase' | 'capitalize'
  ws?: 'nowrap' | 'pre' | 'pre-wrap' | 'pre-line'
  list?: string
  order?: number
  z?: number
  srOnly?: true
  inert?: true
  fixed?: true
  sides?: { w: Edges; color: [Rgba, Rgba, Rgba, Rgba] }
}
