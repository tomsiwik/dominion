/** React props to DOM attributes and properties, with react-dom's rules. */
import { CLICK, INPUT, KEY, FOCUS, BLUR, HTMLInputElement, EventTarget, HTMLSelectElement, hyphen, markLower, setValue, type Element } from '@dominion/dom'
import type { Event } from '@dominion/dom'

type Props = Record<string, any>

const words = (s: string) => s.split(' ')
const BOOLEAN = new Set(words('allowFullScreen async autoPlay controls default defer disabled disablePictureInPicture disableRemotePlayback formNoValidate hidden inert loop noModule noValidate open playsInline readOnly required reversed scoped seamless itemScope multiple selected'))
const ENUMERATED = new Set(words('contentEditable spellCheck draggable value autoReverse externalResourcesRequired focusable preserveAlpha'))
const NOTHING = new Set(words('children dangerouslySetInnerHTML key ref autoFocus suppressContentEditableWarning suppressHydrationWarning innerHTML innerText textContent'))
const HYPHENATED = new Set(words('accentHeight alignmentBaseline arabicForm baselineShift capHeight clipPath clipRule colorInterpolation colorInterpolationFilters colorProfile colorRendering dominantBaseline enableBackground fillOpacity fillRule floodColor floodOpacity fontFamily fontSize fontSizeAdjust fontStretch fontStyle fontVariant fontWeight glyphName glyphOrientationHorizontal glyphOrientationVertical horizAdvX horizOriginX imageRendering letterSpacing lightingColor markerEnd markerMid markerStart overlinePosition overlineThickness paintOrder panose1 pointerEvents renderingIntent shapeRendering stopColor stopOpacity strikethroughPosition strikethroughThickness strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin strokeMiterlimit strokeOpacity strokeWidth textAnchor textDecoration textRendering transformOrigin underlinePosition underlineThickness unicodeBidi unicodeRange unitsPerEm vAlphabetic vHanging vIdeographic vMathematical vectorEffect vertAdvY vertOriginX vertOriginY wordSpacing writingMode xHeight'))
const RENAMED: Record<string, string> = { className: 'class', htmlFor: 'for', httpEquiv: 'http-equiv', acceptCharset: 'accept-charset', crossOrigin: 'crossorigin', xlinkHref: 'xlink:href', xmlLang: 'xml:lang', xmlSpace: 'xml:space', xmlnsXlink: 'xmlns:xlink' }
const UNITLESS = new Set(words('animationIterationCount aspectRatio borderImageOutset borderImageSlice borderImageWidth boxFlex boxFlexGroup boxOrdinalGroup columnCount columns flex flexGrow flexPositive flexShrink flexNegative flexOrder gridArea gridRow gridRowEnd gridRowSpan gridRowStart gridColumn gridColumnEnd gridColumnSpan gridColumnStart fontWeight lineClamp lineHeight opacity order orphans scale tabSize widows zIndex zoom fillOpacity floodOpacity stopOpacity strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity strokeWidth'))

/** Which protocol events an on* prop needs from the core. */
const EVENT_BITS: Record<string, number> = {}
for (const [bit, names] of [
  [CLICK, 'Click MouseDown MouseUp PointerDown PointerUp DoubleClick TouchStart TouchEnd'], [KEY, 'KeyDown KeyUp KeyPress'],
  [INPUT, 'Change Input BeforeInput'], [FOCUS, 'Focus'], [BLUR, 'Blur'],
] as [number, string][]) for (const n of words(names)) EVENT_BITS['on' + n] = EVENT_BITS['on' + n + 'Capture'] = bit

/** Events that do not bubble to the root container. React calls the handler of the target only. */
const DIRECT: Record<string, string> = {}
for (const n of words('Scroll ScrollEnd Load Error Toggle BeforeToggle Close Cancel Abort CanPlay CanPlayThrough DurationChange Emptied Encrypted Ended LoadedData LoadedMetadata LoadStart Pause Play Playing Progress RateChange Resize Seeked Seeking Stalled Suspend TimeUpdate VolumeChange Waiting Invalid')) DIRECT['on' + n] = n.toLowerCase()
export const directEvents = new Set(Object.values(DIRECT))
let callDirect: (el: Element, ev: Event, capture: boolean) => void
export function setDirect(fn: typeof callDirect) { callDirect = fn }

/** What react-dom writes in place of a javascript: URL and of a form's action function. */
const JS_URL = /^[\u0000-\u001F ]*j[\r\n\t]*a[\r\n\t]*v[\r\n\t]*a[\r\n\t]*s[\r\n\t]*c[\r\n\t]*r[\r\n\t]*i[\r\n\t]*p[\r\n\t]*t[\r\n\t]*:/i
const BLOCKED = "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')"
const ACTION = "javascript:throw new Error('A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().')"
const URLS = new Set(words('href src action formAction xlinkHref'))

function attribute(el: Element, key: string, v: any) {
  if (URLS.has(key)) {
    if (typeof v === 'function' && (key === 'action' || key === 'formAction')) v = ACTION
    else if (typeof v === 'string' && JS_URL.test(v)) v = BLOCKED
  }
  const type = typeof v
  const aria = key.startsWith('data-') || key.startsWith('aria-')
  if (v == null || type === 'function' || type === 'symbol') v = null
  else if (BOOLEAN.has(key)) v = v ? '' : null
  else if (key === 'download' || key === 'capture') v = v === true ? '' : v === false ? null : v
  else if (type === 'boolean' && !aria && !ENUMERATED.has(key)) v = null
  else if ((key === 'cols' || key === 'rows' || key === 'size' || key === 'span') && !(Number(v) >= 1)) v = null
  else if ((key === 'src' || key === 'href') && v === '' && !(key === 'href' && el.localName === 'a')) v = null
  const name = RENAMED[key] ?? (HYPHENATED.has(key) ? hyphen(key) : key)
  if (v === null) el.removeAttribute(name)
  else el.setAttribute(name, v)
}

function styleValue(key: string, v: any) {
  if (v == null || typeof v === 'boolean' || v === '') return ''
  return typeof v === 'number' && v !== 0 && !key.startsWith('--') && !UNITLESS.has(key.replace(/^(Webkit|Moz|ms|O)([A-Z])/, (_, p, c) => c.toLowerCase())) ? v + 'px' : String(v).trim()
}
function setStyles(el: Element, prev: Props | null, next: Props | null) {
  if (prev) for (const k in prev) if (next?.[k] == null) el._setStyle(k, '')
  if (next) for (const k in next) if (prev?.[k] !== next[k]) el._setStyle(k, styleValue(k, next[k]))
}

/** value and checked of form controls need more than an attribute. */
const special = (el: Element, key: string) =>
  key === 'value' || key === 'defaultValue' ? /^(input|textarea|select)$/.test(el.localName)
    : (key === 'checked' || key === 'defaultChecked') && el.localName === 'input'

/** Which elements react-dom listens on for an event that does not bubble. */
const DIRECT_TAGS: Record<string, RegExp> = {
  onLoad: /^(img|iframe|object|embed|link|source|image|script)$/, onError: /^(img|iframe|object|embed|link|source|image|script|video|audio)$/,
  onToggle: /^details$/, onBeforeToggle: /./, onScroll: /./, onScrollEnd: /./, onCancel: /^dialog$/, onClose: /^dialog$/, onInvalid: /^(input|select|textarea)$/,
}
/** The prop that handles this event on the element itself, if there is one. */
export const isDirect = (el: Element, key: string) => key in DIRECT && (DIRECT_TAGS[key] ?? /^(video|audio)$/).test(el.localName)
/** Custom elements get unknown props as properties when they have them, and any on* prop as a listener. */
function setCustom(el: any, key: string, v: any, old: any) {
  if (key.startsWith('on') && (typeof v === 'function' || typeof old === 'function')) {
    const capture = key.endsWith('Capture'), type = key.slice(2, capture ? -7 : undefined)
    if (typeof old === 'function') el.removeEventListener(type, old, capture)
    if (typeof v === 'function') el.addEventListener(type, v, capture)
  } else if (key in el) el[key] = v
  else if (v == null || v === false || typeof v === 'function' || typeof v === 'symbol') el.removeAttribute(key)
  else el.setAttribute(key, v === true ? '' : v)
}

function setProp(el: Element, key: string, v: any, old: any) {
  if (key !== 'className' && key !== 'style' && !NOTHING.has(key) && !EVENT_BITS[key] && el.localName.includes('-') && !(el as any)._props.is) setCustom(el, key, v, old)
  else if (key === 'className') { if (v == null) el.removeAttribute('class'); else el.className = v }
  else if (key === 'style') setStyles(el, old, v)
  else if (key.charCodeAt(0) === 111 && key.charCodeAt(1) === 110) { // on
    if (isDirect(el, key)) (el as any)._react = callDirect.bind(null, el)
  } else if (!NOTHING.has(key) && !special(el, key)) attribute(el, key, v)
}

const VOID = /^(area|base|br|col|embed|hr|img|input|keygen|link|meta|param|source|track|wbr|menuitem)$/
function check(el: Element, props: Props) {
  const html = props.dangerouslySetInnerHTML
  if (VOID.test(el.localName) && (props.children != null || html != null)) throw new Error(`${el.localName} is a void element tag and must neither have \`children\` nor use \`dangerouslySetInnerHTML\`.`)
  if (html == null) return
  if (props.children != null) throw new Error('Can only set one of `children` or `props.dangerouslySetInnerHTML`.')
  if (typeof html !== 'object' || !('__html' in html)) throw new Error('`props.dangerouslySetInnerHTML` must be in the form `{__html: ...}`. Please visit https://react.dev/link/dangerously-set-inner-html for more information.')
}

const content = (props: Props) => {
  const c = props.children
  return typeof c === 'string' ? c : typeof c === 'number' || typeof c === 'bigint' ? String(c) : null
}
function eventBits(props: Props) {
  let bits = 0
  for (const k in props) { const b = EVENT_BITS[k]; if (b !== undefined && typeof props[k] === 'function') bits |= b; else if (k === 'onWheel' || k === 'onWheelCapture') EventTarget._useWheel() }
  return bits
}

/** html, head and body outlive the component that rendered them. */
export function clearProps(el: Element, props: Props) {
  for (const k in props) if (props[k] != null) setProp(el, k, null, props[k])
  if (props.dangerouslySetInnerHTML != null) el.textContent = ''
  el._ev = 0
}
export function initProps(el: Element, props: Props) {
  el._props = props
  check(el, props)
  for (const k in props) { const v = props[k]; if (v != null) setProp(el, k, v, null) }
  el._ev = eventBits(props)
  const html = props.dangerouslySetInnerHTML?.__html
  if (html != null) el.innerHTML = html
  else { const text = content(props); if (text) el.textContent = text }
  if (el instanceof HTMLInputElement) {
    const v = props.value ?? props.defaultValue
    if (v != null) { el.defaultValue = String(v); el.value = String(v) }
    const on = props.checked ?? props.defaultChecked
    if (el.localName === 'input' && on != null) { el.defaultChecked = !!on; el.checked = !!on }
    track(el)
  }
}
/** Runs once the children exist. */
export function initSelect(el: Element, props: Props) {
  const v = props.value ?? props.defaultValue
  if (!(el instanceof HTMLSelectElement) || v == null) return
  choose(el, v)
  if (props.value == null) for (const o of el.options) if (o.selected) o.defaultSelected = true
}

export function updateProps(el: Element, prev: Props, next: Props) {
  el._props = next
  check(el, next)
  for (const k in prev) if (prev[k] != null && next[k] == null) setProp(el, k, null, prev[k])
  for (const k in next) if (next[k] !== prev[k] && next[k] != null) setProp(el, k, next[k], prev[k])
  const bits = eventBits(next)
  if (bits !== el._ev) { el._ev = bits; markLower(el) }
  const html = next.dangerouslySetInnerHTML?.__html
  if (html != null) { if (html !== prev.dangerouslySetInnerHTML?.__html) el.innerHTML = html }
  else {
    // When text gives way to elements, React has already called resetTextContent and inserted them.
    const text = content(next)
    if (text !== null && text !== content(prev)) el.textContent = text
  }
  control(el, next, prev)
}
/** Puts a controlled value back. Runs on every update and after a change event. */
export function control(el: Element, props: Props, prev?: Props) {
  if (el instanceof HTMLInputElement) {
    const v = props.value
    if (v != null) {
      if (el.getAttribute('type') === 'number' ? (v === 0 && el.value === '') || el.value != v : el.value !== String(v)) el.value = String(v)
      if (el.localName === 'input' ? el._checkable || el.ownerDocument._active !== el || el.type !== 'number' : props.defaultValue == null) el.defaultValue = String(v)
    } else if (props.defaultValue != null && props.defaultValue !== prev?.defaultValue && prev) el.defaultValue = String(props.defaultValue)
    if (el.localName === 'input') {
      if (props.checked != null) el.checked = !!props.checked
      else if (props.defaultChecked != null) el.defaultChecked = !!props.defaultChecked
    }
  } else if (el instanceof HTMLSelectElement) {
    if (props.value != null) choose(el, props.value)
    else if (prev && !!prev.multiple !== !!props.multiple) choose(el, props.defaultValue ?? (props.multiple ? [] : ''))
  }
}
function choose(el: HTMLSelectElement, v: any) {
  if (el.multiple) { const set = new Set((v as any[]).map(String)); for (const o of el.options) if (o.selected !== set.has(o.value)) o.selected = set.has(o.value) }
  else { const o = el.options, hit = o.find(o => o.value === String(v)) ?? o.find(o => !o.disabled); for (const x of o) if (x.selected !== (x === hit)) x.selected = x === hit }
}

/** react-dom's value tracking: a write by app code through the property is not a change, so it fires no onChange. */
function track(el: HTMLInputElement) {
  const key = el._checkable ? 'checked' : 'value'
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, key)!
  let seen = String((el as any)[key])
  Object.defineProperty(el, key, {
    configurable: true, enumerable: true,
    get() { return proto.get!.call(el) },
    set(v) { seen = String(v ?? ''); proto.set!.call(el, v) },
  })
  ;(el as any)._changedSince = () => { const now = String((el as any)[key]); if (now === seen) return false; seen = now; return true }
}
export const changed = (el: any): boolean => el._changedSince ? el._changedSince() : true
export { setValue }
