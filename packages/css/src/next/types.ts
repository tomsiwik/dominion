import type { Style } from '@dominion/protocol'

/**
 * One value token. Numbers are unitless. Strings are names, keywords and delimiters; a quoted string starts with `"`.
 * [unit, n] is a dimension, {c} a finished color, {f, a} a function and its arguments, {v, d} a var() and its fallback.
 */
export type Tok = number | string | [string, number] | { c: number } | { f: string; a: Tok[] } | { v: string; d?: Tok[] }
/** A third item means it holds var() and is still as written. Otherwise it is a longhand. `>` marks a name that depends on text direction. */
export type Decl = [string, Tok[]] | [string, Tok[], 1]

/** Compounds from the subject to the left. comb[i] joins compound i with compound i + 1. `/` leads from an element to its slot. */
export interface Selector { parts: Simple[][]; comb: string[] }
export type Simple =
  | ['tag' | 'id' | 'class' | 'lang' | 'dir', string]
  | ['attr', string, string, string, boolean]            // name, operator, value, ignore case
  | ['nth', number, number, boolean, boolean, Selector[]?] // a, b, from the end, of type, of these
  | ['is' | 'where' | 'not' | 'has', Selector[]]
  | ['state', number]
  | ['host', Selector[]?]
  | ['root' | 'empty' | 'never' | 'scope' | 'any' | 'slotted']

/** Media and container conditions. A feature compares, or without an operator asks whether it is there. */
export type Cond = boolean | ['and' | 'or', ...Cond[]] | ['not', Cond] | ['if', string, string, Tok[]]

/** pe: pseudo-element. c: container query. start: @starting-style */
export interface RuleExtra { pe?: string; c?: number; start?: 1 }
export interface CompiledSheet {
  /** Dotted names in order of appearance */
  layers: string[]
  media: Cond[]
  containers: { name: string; if: Cond }[]
  /** Declaration blocks, normal and important */
  blocks: { n: Decl[]; i: Decl[] }[]
  /** selector, specificity, layer or -1, media or -1, block */
  rules: [Selector, number, number, number, number, RuleExtra?][]
  /** @property: does it inherit, its initial value, its syntax */
  props: Record<string, [boolean, Tok[] | null, string]>
  /** @keyframes: offset 0 to 1 and declarations */
  frames: Record<string, [number, Decl[]][]>
  /** @font-face descriptors as text */
  fonts: Record<string, string>[]
  imports: string[]
}

/** Bits of StyleElement._state */
export const HOVER = 1, ACTIVE = 2, FOCUS = 4, FOCUS_VISIBLE = 8, FOCUS_WITHIN = 16, CHECKED = 32, INDETERMINATE = 64,
  PLACEHOLDER_SHOWN = 128, INVALID = 256, OPEN = 512, TARGET = 1024

export interface StyleElement {
  localName: string; id: string; className: string
  classList: { contains(name: string): boolean }
  getAttribute(name: string): string | null
  parentElement: StyleElement | null
  previousElementSibling: StyleElement | null
  nextElementSibling: StyleElement | null
  children: ArrayLike<StyleElement>
  /** Shadow trees, where the DOM has them. _shadow also gives closed ones. */
  shadowRoot?: object | null; _shadow?: object | null
  assignedSlot?: StyleElement | null
  getRootNode?(): object
  /** React's style object, or a CSSStyleDeclaration from cssom.ts */
  style?: Record<string, string | number> | InlineStyle
  _state?: number
}
/** `_key` changes whenever the declarations do. */
export interface InlineStyle { _key: string; _normal: Decl[]; _important: Decl[] }

export interface Env { width: number; height: number; dark: boolean; hover: boolean; reducedMotion?: boolean; scale?: number }
export type Display = NonNullable<Style['disp']>
export interface Rect { width: number; height: number; top?: number; right?: number; bottom?: number; left?: number }
