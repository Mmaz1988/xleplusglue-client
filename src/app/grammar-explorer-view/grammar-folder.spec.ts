import { bytesOf, folderFiles, folderOfGrammar, zipOf } from './grammar-folder';

describe('A folder of a grammar store', () => {
  it('has its live files only, and not those of a folder whose name starts alike', () => {
    const files = { 'g/a': { sha256: '1' }, 'g/b/c': { sha256: '2' }, 'g/old': { deleted: true }, 'g2/a': { sha256: '3' } };
    expect(folderFiles({ store: 's', revision: 1, files } as any, 'g')).toEqual({ 'g/a': '1', 'g/b/c': '2' });
  });

  it('is the one around a liger/ folder for a rule set', () => {
    expect(folderOfGrammar('ud/en/liger/x.liger.yaml')).toBe('ud/en');
    expect(folderOfGrammar('dev/g/main.lfg')).toBe('dev/g');
    expect(folderOfGrammar('liger/x.liger.yaml')).toBe('liger');
    expect(folderOfGrammar('top.lfg')).toBe('');
  });

  it('becomes a zip file with names, checksums, sizes and bytes in place', async () => {
    const bytes = bytesOf({ text: '123456789' });
    const zip = new DataView(await zipOf([{ name: 'g/é.txt', bytes }, { name: 'g/b', bytes: bytesOf({ base64: 'AP8=' }) }]).arrayBuffer());
    expect(zip.getUint32(0, true)).toBe(0x04034b50);
    expect(zip.getUint32(14, true)).toBe(0xcbf43926);  // the checksum every CRC-32 gives for 123456789
    expect(zip.getUint32(22, true)).toBe(9);
    expect(zip.getUint16(26, true)).toBe(8);  // é is two bytes
    const end = zip.byteLength - 22;
    expect(zip.getUint32(end, true)).toBe(0x06054b50);
    expect(zip.getUint16(end + 10, true)).toBe(2);
    expect(zip.getUint32(zip.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });
});
