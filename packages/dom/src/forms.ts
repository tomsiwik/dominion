/** Form controls, forms and FormData. */
import { HTMLElement, listOf, markLower, markStyle, reflect, type Document, type Element } from './dom.ts'
import { add } from './elements.ts'
import { Event, InputEvent, MouseEvent, PointerEvent, SubmitEvent, dispatch } from './events.ts'

const TYPES = /^(hidden|text|search|tel|url|email|password|date|month|week|time|datetime-local|number|range|color|checkbox|radio|file|submit|image|reset|button)$/i

/** What input, textarea, select and button share. */
export class Control extends HTMLElement {
  _custom = ''
  get form(): any { const id = this.getAttribute('form'); return id ? this.ownerDocument.getElementById(id) : this.closest('form') }
  get labels() { const id = this.id; return listOf(this.ownerDocument.querySelectorAll('label').filter((l: any) => l.htmlFor ? l.htmlFor === id : l.contains(this))) }
  get willValidate() { return !(this as any).disabled && !/^(hidden|button|reset)$/.test((this as any).type) }
  get validity() {
    const el = this as any, v: string = el.value ?? '', type = el.type, attr = (k: string) => this.getAttribute(k)
    const n = type === 'number' || type === 'range' ? Number(v) : NaN, len = v !== '' && el._committed != null ? v.length : NaN
    const pattern = attr('pattern')
    const bad = {
      valueMissing: !!el.required && (type === 'checkbox' ? !el.checked : type === 'radio' ? !(this.form ?? this.ownerDocument).querySelectorAll('input[type=radio]').some((r: any) => r.name === el.name && r.checked) : v === ''),
      typeMismatch: v !== '' && (type === 'email' ? !/^[^\s@]+@[^\s@]+$/.test(v) : type === 'url' ? !/^[a-z][a-z\d+.-]*:/i.test(v) : false),
      patternMismatch: v !== '' && !!pattern && !new RegExp(`^(?:${pattern})$`, 'v').test(v),
      tooLong: len > Number(attr('maxlength') ?? Infinity), tooShort: len < Number(attr('minlength') ?? 0),
      rangeUnderflow: v !== '' && attr('min') !== null && n < Number(attr('min')), rangeOverflow: v !== '' && attr('max') !== null && n > Number(attr('max')),
      stepMismatch: false, badInput: false, customError: this._custom !== '',
    }
    return { ...bad, valid: !Object.values(bad).includes(true) }
  }
  get validationMessage() {
    const v = this.willValidate ? this.validity : null
    return !v || v.valid ? '' : v.customError ? this._custom : v.valueMissing ? 'Please fill out this field.' : v.typeMismatch ? `Please enter ${(this as any).type === 'url' ? 'a URL' : 'an email address'}.` : 'Please match the requested format.'
  }
  setCustomValidity(text: string) { this._custom = String(text); markStyle(this) }
  checkValidity() { return !this.willValidate || this.validity.valid || (dispatch(this, new Event('invalid', { cancelable: true })), false) }
  reportValidity() { return this.checkValidity() || (this.focus(), false) }
}
reflect(Control.prototype, 'name', 'disabled')

/** input and textarea. The value lives apart from the attribute once it is set, as in a browser. */
export class HTMLInputElement extends Control {
  _value: string | null = null
  _checked: boolean | null = null
  _committed: string | null = null
  indeterminate = false
  selectionStart: number | null = 0; selectionEnd: number | null = 0
  get type() { return this.localName === 'textarea' ? 'textarea' : TYPES.test(this.getAttribute('type') ?? '') ? this.getAttribute('type')!.toLowerCase() : 'text' }
  set type(v: string) { this.setAttribute('type', v) }
  get value(): string {
    if (this._value === null && this.getAttribute('type') === 'range') { const lo = Number(this.min || 0), hi = Number(this.max || 100), v = this.getAttribute('value'); return String(v === null ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, Number(v)))) }
    return this._value ?? this.defaultValue ?? (this._checkable ? 'on' : '')
  }
  set value(v: any) {
    v = v == null ? '' : String(v)
    const type = this.getAttribute('type')
    if (type === 'number' && v !== '' && !/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v)) v = ''
    else if (type === 'range') { const lo = Number(this.min || 0), hi = Number(this.max || 100); v = String(Math.min(hi, Math.max(lo, v === '' || isNaN(v) ? (lo + hi) / 2 : Number(v)))) }
    else if (type === 'file') { if (v === '') this._files = null; return }
    if (this._value === v) return
    this._value = v
    this.selectionStart = this.selectionEnd = v.length
    markLower(this)
  }
  get defaultValue(): string { return this.localName === 'textarea' ? this.textContent ?? '' : this.getAttribute('value') ?? (this._checkable ? 'on' : '') }
  set defaultValue(v: string) { if (this.localName === 'textarea') this.textContent = v; else this.setAttribute('value', v) }
  /** Where a range's value lies between min and max, 0 to 1 */
  get _fraction() { const lo = Number(this.min || 0), hi = Number(this.max || 100); return hi > lo ? (Number(this.value) - lo) / (hi - lo) : 0 }
  /** The user moves a range to a fraction, or by a number of steps. */
  _slide(at: number, steps = 0) {
    const lo = Number(this.min || 0), hi = Number(this.max || 100), step = this.step === 'any' ? 0 : Number(this.step) || 1
    let v = steps ? Number(this.value) + steps * (step || (hi - lo) / 100) : lo + Math.min(1, Math.max(0, at)) * (hi - lo)
    if (step) v = lo + Math.min(Math.round((v - lo) / step), Math.floor((hi - lo) / step + 1e-9)) * step
    const text = String(Number(Math.min(hi, Math.max(lo, v)).toFixed(10)))
    if (text !== this.value) userInput(this, text, () => markLower(this))
  }
  get _checkable() { const t = this.getAttribute('type'); return t === 'checkbox' || t === 'radio' }
  get checked(): boolean { return this._checked ?? this.hasAttribute('checked') }
  set checked(v: boolean) {
    if (this._checked === !!v) return
    this._checked = !!v
    if (v && this.type === 'radio' && this.name) for (const el of (this.form ?? this.getRootNode() as any).querySelectorAll('input[type=radio]') as HTMLInputElement[])
      if (el !== this && el.name === this.name && el.checked && el.form === this.form) { el._checked = false; markStyle(el); markLower(el) }
    markStyle(this); markLower(this)
  }
  get defaultChecked() { return this.hasAttribute('checked') }
  set defaultChecked(v: boolean) { this.toggleAttribute('checked', !!v) }
  get valueAsNumber() { return this.value === '' ? NaN : Number(this.value) }
  set valueAsNumber(v: number) { this.value = Number.isNaN(v) ? '' : String(v) }
  get valueAsDate() { const t = Date.parse(this.value); return Number.isNaN(t) ? null : new Date(t) }
  _files: any = null
  get files() { return this._files ?? (this.getAttribute('type') === 'file' ? [] : null) }
  set files(v: any) { this._files = v }
  get list() { const id = this.getAttribute('list'); return id ? this.ownerDocument.getElementById(id) : null }
  stepUp(n = 1) { this.value = String((Number(this.value) || 0) + n * (Number(this.step) || 1)) }
  stepDown(n = 1) { this.stepUp(-n) }
  select() { this.setSelectionRange(0, this.value.length); dispatch(this, new Event('select', { bubbles: true })) }
  setSelectionRange(a: number | null, b: number | null, direction = 'none') {
    const n = this.value.length
    this.selectionEnd = Math.min(b ?? 0, n); this.selectionStart = Math.min(a ?? 0, this.selectionEnd); this.selectionDirection = direction
    this.ownerDocument._selected?.(this)
  }
  selectionDirection = 'none'
  setRangeText(text: string, a = this.selectionStart ?? 0, b = this.selectionEnd ?? 0) { this.value = this.value.slice(0, a) + text + this.value.slice(b); this.setSelectionRange(a, a + text.length) }
  showPicker() {}
  /** Applies a click to a checkbox or radio before its handlers run. Returns how to take it back. */
  _toggle(): (() => void) | null {
    if (!this._checkable) return null
    const was = this.checked
    if (this.type === 'radio') {
      const other = was ? null : ((this.form ?? this.getRootNode()) as any).querySelectorAll('input[type=radio]').find((el: HTMLInputElement) => el.name === this.name && el.checked)
      setChecked(this, true)
      return () => { setChecked(this, was); if (other) setChecked(other, true) }
    }
    setChecked(this, !was)
    return () => setChecked(this, was)
  }
  _activate(ev: any, toggled: boolean) {
    if (toggled) {
      dispatch(this, new InputEvent('input', { bubbles: true, composed: true, isTrusted: true }))
      dispatch(this, new Event('change', { bubbles: true, isTrusted: true }))
    } else press(this, this.type)
  }
  /** Fires the native change event if the user edited the text since the last one. */
  _commitChange() {
    if (this._committed === null || this._committed === this.value) return
    this._committed = null
    dispatch(this, new Event('change', { bubbles: true, isTrusted: true }))
  }
}
/** The accessors on the prototype, which React's value tracking on the instance does not see. */
export const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call.bind(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!) as (el: Element, v: string) => void
const setChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')!.set!.call.bind(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')!.set!) as (el: Element, v: boolean) => void
export class HTMLTextAreaElement extends HTMLInputElement {}

export class HTMLOptionElement extends HTMLElement {
  get index() { return this.closest('select')?.options.indexOf(this) ?? 0 }
  get form() { return this.closest('form') }
  _selected: boolean | null = null
  get value() { return this.getAttribute('value') ?? (this.textContent ?? '').trim() }
  set value(v: string) { this.setAttribute('value', v) }
  get text() { return (this.textContent ?? '').trim() }
  get selected(): boolean { return this._selected ?? this.hasAttribute('selected') }
  set selected(v: boolean) { this._selected = !!v; markLower(this) }
  get defaultSelected() { return this.hasAttribute('selected') }
  set defaultSelected(v: boolean) { this.toggleAttribute('selected', !!v) }
}
export class HTMLSelectElement extends Control {
  get options() { return this.querySelectorAll('option') as any as HTMLOptionElement[] }
  get selectedOptions() { const o = this.options.filter(o => o.selected); return this.multiple || o.length ? (this.multiple ? o : o.slice(-1)) : this.options.slice(0, 1) }
  get selectedIndex() { return this.options.indexOf(this.selectedOptions[0]) }
  set selectedIndex(i: number) { this.options.forEach((o, n) => { o.selected = n === i }) }
  showPicker() { this._pick() }
  _activate(ev: any) { if (ev.isTrusted && !this.multiple) this._pick() }
  /** Opens the system's menu over the control. */
  _pick() {
    const list = this.options, view = this.ownerDocument.defaultView, rt = view?.__dominion?.rt, r = this.getBoundingClientRect()
    if (!rt) return
    const now = this.selectedIndex
    rt.call('menu.popup', { id: rt.ctx, x: r.x, y: r.y, items: list.map((o, i) => ({ label: o.text, checked: i === now, disabled: o.disabled })) }).then((i: number | null) => {
      if (i === null || i === now) return
      this.selectedIndex = i
      dispatch(this, new InputEvent('input', { bubbles: true, composed: true, isTrusted: true }))
      dispatch(this, new Event('change', { bubbles: true, isTrusted: true }))
    }, () => {})
  }
  get value() { return this.selectedOptions[0]?.value ?? '' }
  set value(v: string) { this.options.forEach(o => { o.selected = o.value === String(v) }) }
  get length() { return this.options.length }
  add(o: Element, before: any = null) { this.insertBefore(o, typeof before === 'number' ? this.options[before] ?? null : before) }
  item(i: number) { return this.options[i] ?? null }
  get type() { return this.multiple ? 'select-multiple' : 'select-one' }
}

export class HTMLFormElement extends HTMLElement {
  get elements(): any { const list: any = this.querySelectorAll('input,select,textarea,button,fieldset,output'); for (const el of list) { const k = el.name || el.id; if (k && !(k in list)) list[k] = el } return list }
  get length() { return this.elements.length }
  submit() {}
  requestSubmit(submitter?: Element) {
    if (!this.noValidate && !submitter?.hasAttribute('formnovalidate') && !this.reportValidity()) return
    const ok = this.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: submitter ?? null }))
    const method = submitter?.getAttribute('formmethod') ?? this.getAttribute('method')
    if (ok && method === 'dialog') this.closest('dialog')?.close(submitter?.getAttribute('value') ?? undefined)
  }
  reset() {
    if (!this.dispatchEvent(new Event('reset', { bubbles: true, cancelable: true }))) return
    for (const el of this.elements) {
      if (el instanceof HTMLInputElement) { el._value = el._checked = null; markStyle(el); markLower(el) }
      else if (el instanceof HTMLSelectElement) for (const o of el.options) { o._selected = null; markLower(o) }
    }
  }
  checkValidity() { return this.elements.filter((e: any) => e.checkValidity && !e.checkValidity()).length === 0 }
  reportValidity() { const bad = this.elements.filter((e: any) => e.checkValidity && !e.checkValidity()); bad[0]?.focus(); return !bad.length }
}

export class FormData {
  _list: [string, any][] = []
  constructor(form?: Element, submitter?: Element | null) {
    if (form) for (const el of form.querySelectorAll('input,select,textarea,button') as any[]) {
      const name = el.getAttribute('name')
      if (!name || el.disabled) continue
      if (el.localName === 'button' || /^(submit|button|reset|image)$/.test(el.getAttribute('type') ?? '')) { if (el === submitter) this.append(name, el.getAttribute('value') ?? '') }
      else if (el instanceof HTMLSelectElement) for (const o of el.selectedOptions) this.append(name, o.value)
      else if (!el._checkable || el.checked) this.append(name, el.value)
    }
  }
  append(k: string, v: any) { this._list.push([k, typeof v === 'object' ? v : String(v)]) }
  set(k: string, v: any) { this.delete(k); this.append(k, v) }
  get(k: string) { return this._list.find(e => e[0] === k)?.[1] ?? null }
  getAll(k: string) { return this._list.filter(e => e[0] === k).map(e => e[1]) }
  has(k: string) { return this._list.some(e => e[0] === k) }
  delete(k: string) { this._list = this._list.filter(e => e[0] !== k) }
  forEach(fn: (v: any, k: string) => void) { for (const [k, v] of this._list) fn(v, k) }
  entries() { return this._list[Symbol.iterator]() }
  keys() { return this._list.map(e => e[0])[Symbol.iterator]() }
  values() { return this._list.map(e => e[1])[Symbol.iterator]() }
  [Symbol.iterator]() { return this.entries() }
}


export class HTMLButtonElement extends Control {
  get type() { const t = this.getAttribute('type')?.toLowerCase(); return t === 'button' || t === 'reset' ? t : 'submit' }
  set type(v: string) { this.setAttribute('type', v) }
  _activate() { press(this, this.type) }
}
reflect(HTMLButtonElement.prototype, 'value formAction formMethod formEnctype formTarget', 'formNoValidate autofocus')
function press(el: Control, type: string) {
  if (type === 'submit' || type === 'image') el.form?.requestSubmit(el)
  else if (type === 'reset') el.form?.reset()
}
export class HTMLLabelElement extends HTMLElement {
  declare htmlFor: string
  get control(): any { return this.htmlFor ? this.ownerDocument.getElementById(this.htmlFor) : this.querySelector('input,select,textarea,button') }
  /** A click that came from the labeled control itself must not go around in a circle. */
  _activate(ev: any) { const c = this.control; if (c && !c.contains(ev.target)) { c.focus(); c.click() } }
}
reflect(HTMLLabelElement.prototype, 'htmlFor')
export class HTMLFieldSetElement extends HTMLElement { get type() { return 'fieldset' } get elements() { return this.querySelectorAll('input,select,textarea,button') } }
reflect(HTMLFieldSetElement.prototype, 'name', 'disabled')
class Output extends HTMLElement { get value() { return this.textContent ?? '' } set value(v: string) { this.textContent = v } }
class Meter extends HTMLElement {
  get value() { return Number(this.getAttribute('value')) || 0 } set value(v: number) { this.setAttribute('value', String(v)) }
  get max() { return Number(this.getAttribute('max') ?? 1) || 1 } set max(v: number) { this.setAttribute('max', String(v)) }
  get min() { return Number(this.getAttribute('min')) || 0 } set min(v: number) { this.setAttribute('min', String(v)) }
  get position() { return this.hasAttribute('value') ? this.value / this.max : -1 }
}

export interface HTMLInputElement { min: string; max: string; step: string; required: boolean; disabled: boolean; readOnly: boolean; name: string; multiple: boolean }
export interface HTMLSelectElement { multiple: boolean; name: string; required: boolean }
export interface HTMLOptionElement { disabled: boolean; label: string }
export interface HTMLFormElement { noValidate: boolean; name: string }
reflect(HTMLInputElement.prototype, 'placeholder autocomplete dirName', 'required readOnly')
class InputElement extends HTMLInputElement { constructor(doc: Document, name: string, ns: string) { super(doc, name, ns) } }
reflect(InputElement.prototype, 'min max step pattern accept alt src formAction formMethod', 'multiple formNoValidate')
reflect(HTMLTextAreaElement.prototype, 'wrap')
for (const [k, or] of [['rows', 2], ['cols', 20]] as const) Object.defineProperty(HTMLTextAreaElement.prototype, k, { configurable: true, get(this: any) { const n = parseInt(this.getAttribute(k)); return n > 0 ? n : or }, set(this: any, v) { this.setAttribute(k, v) } })
for (const [k, or] of [['maxLength', -1], ['minLength', -1], ['size', 20]] as const) Object.defineProperty(HTMLInputElement.prototype, k, { configurable: true, get(this: any) { const n = parseInt(this.getAttribute(k)); return n > 0 || n === 0 && k !== 'size' ? n : or }, set(this: any, v) { this.setAttribute(k, v) } })
reflect(HTMLSelectElement.prototype, 'autocomplete', 'multiple required', 'size')
reflect(HTMLOptionElement.prototype, '', 'disabled')
Object.defineProperty(HTMLOptionElement.prototype, 'label', { configurable: true, get(this: any) { return this.getAttribute('label') ?? this.text }, set(this: any, v) { this.setAttribute('label', v) } })
reflect(HTMLFormElement.prototype, 'name method enctype target acceptCharset autocomplete', 'noValidate')
Object.defineProperty(HTMLFormElement.prototype, 'action', { configurable: true, get(this: any) { const a = this.getAttribute('action'); try { return new URL(a ?? '', this.baseURI).href } catch { return a } }, set(this: any, v) { this.setAttribute('action', v) } })
class OptGroup extends HTMLElement {}
reflect(OptGroup.prototype, 'label', 'disabled')

add('HTMLInputElement', 'input', InputElement); add('HTMLTextAreaElement', 'textarea', HTMLTextAreaElement); add('HTMLButtonElement', 'button', HTMLButtonElement)
add('HTMLSelectElement', 'select', HTMLSelectElement); add('HTMLOptionElement', 'option', HTMLOptionElement); add('HTMLOptGroupElement', 'optgroup', OptGroup)
add('HTMLFormElement', 'form', HTMLFormElement); add('HTMLLabelElement', 'label', HTMLLabelElement); add('HTMLFieldSetElement', 'fieldset', HTMLFieldSetElement)
add('HTMLLegendElement', 'legend', class extends HTMLElement {}); add('HTMLOutputElement', 'output', Output); add('HTMLProgressElement', 'progress', Meter); add('HTMLMeterElement', 'meter', class extends Meter {}); add('HTMLDataListElement', 'datalist', class extends HTMLElement { get options() { return this.querySelectorAll('option') } })

/** `shown` runs before the handlers: the core already displays this text. */
export function userInput(el: HTMLInputElement, text: string, shown: () => void, inputType = 'insertText', data: string | null = null) {
  el._committed ??= el.value
  el._value = text
  el.selectionStart = el.selectionEnd = text.length
  shown()
  dispatch(el, new InputEvent('input', { bubbles: true, isTrusted: true, inputType, data }))
}
