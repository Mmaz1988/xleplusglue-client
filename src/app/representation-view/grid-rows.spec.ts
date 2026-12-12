import { gridRows } from './grid-rows';

describe('gridRows', () => {
  it('spreads the panes evenly', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(count => gridRows(count).join('+')))
      .toEqual(['1', '2', '2+1', '2+2', '3+2', '3+3', '3+2+2', '3+3+2', '3+3+3']);
  });
});
