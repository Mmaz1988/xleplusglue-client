let context: CanvasRenderingContext2D | null | undefined;

/** The width of a text on screen, in pixels; an estimate where there is no canvas. */
export function textWidth(text: string, font: string): number {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return text.length * 8;
  context.font = font;
  return context.measureText(text).width;
}
