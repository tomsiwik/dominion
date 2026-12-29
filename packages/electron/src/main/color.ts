import { color, tokenize } from '@dominion/css/value'

const context = { fs: 16, rem: 16, vw: 0, vh: 0, pct: 0, dark: false, usedViewport: false }

/**
 * A color as Electron's options take it, as #RRGGBB for the core, which draws windows without transparency.
 * An invalid one is white, as in Electron (ParseCSSColor(…).value_or(SK_ColorWHITE)). Unlike there, the log says so.
 */
export function windowColor(text: string): string {
  // Electron writes the alpha first, CSS last.
  const css = text.replace(/^#([\da-f]{2})([\da-f]{6})$/i, '#$2$1').replace(/^#([\da-f])([\da-f]{3})$/i, '#$2$1')
  const tokens = tokenize(css), rgba = tokens.length === 1 ? color(tokens[0], NaN, context) : NaN
  if (Number.isNaN(rgba)) {
    console.error(`"${text}" is not a color, so the window's background is white`)
    return '#FFFFFF'
  }
  return '#' + (rgba >>> 8).toString(16).padStart(6, '0').toUpperCase()
}
