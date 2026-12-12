/** How many panes each row of the grid has: at most two, from five panes on three, spread evenly
 *  with the longer rows first (2+1, 2+2, 3+2, 3+3, 3+2+2). Each row fills the width. */
export function gridRows(count: number): number[] {
  const rows = Math.ceil(count / (count > 4 ? 3 : 2));
  return Array.from({ length: rows }, (_, row) => Math.ceil((count - row) / rows));
}
