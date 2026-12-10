import { toFileTree } from './liger-file-source.service';

describe('toFileTree', () => {
  it("maps LiGER's listing, which names the directory flag `directory`, to the client's FileTree", () => {
    expect(toFileTree([
      { name: 'dev', path: '/g/dev', directory: true, children: [
        { name: 'a.lfg', path: '/g/dev/a.lfg', directory: false, children: [] },
      ] },
      { name: 'b.lfg', path: '/g/b.lfg', directory: false },
    ])).toEqual([
      { name: 'dev', path: '/g/dev', isDirectory: true, children: [
        { name: 'a.lfg', path: '/g/dev/a.lfg', isDirectory: false, children: [] },
      ] },
      { name: 'b.lfg', path: '/g/b.lfg', isDirectory: false, children: [] },
    ]);
  });
});
