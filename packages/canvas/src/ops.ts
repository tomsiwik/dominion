/** Opcodes of the 2D stream. crates/dominion-gfx/canvas2d.m has the same list, in the same order. */
export const Op = {
  Select: 0, Save: 1, Restore: 2, Transform: 3, Begin: 4, Close: 5, Move: 6, Line: 7, Quad: 8, Cubic: 9, Arc: 10, ArcTo: 11, Ellipse: 12,
  Rect: 13, RoundRect: 14, Fill: 15, Stroke: 16, Clip: 17, FillRect: 18, StrokeRect: 19, ClearRect: 20, FillColor: 21, StrokeColor: 22,
  FillPaint: 23, StrokePaint: 24, Alpha: 25, Composite: 26, LineWidth: 27, Cap: 28, Join: 29, Miter: 30, Dash: 31, DashOffset: 32,
  Shadow: 33, Smoothing: 34, Filter: 35, Font: 36, TextStyle: 37, FillText: 38, StrokeText: 39, Image: 40, Gradient: 41, Pattern: 42,
  FreePaint: 43, Reset: 44, PushPath: 45, PopPath: 46, PathMatrix: 47,
} as const
export const composites = ['source-over', 'source-in', 'source-out', 'source-atop', 'destination-over', 'destination-in', 'destination-out',
  'destination-atop', 'lighter', 'copy', 'xor', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light',
  'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']
export const caps = ['butt', 'round', 'square'], joins = ['miter', 'round', 'bevel']
export const aligns = ['start', 'left', 'center', 'right', 'end'], baselines = ['alphabetic', 'top', 'hanging', 'middle', 'ideographic', 'bottom']
