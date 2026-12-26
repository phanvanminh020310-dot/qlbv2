import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { pdfmakeToDocx } from '../src/print/docx.ts';

const xml = async (footer: unknown) => { const z = await JSZip.loadAsync(await pdfmakeToDocx({ pageMargins: [40, 40, 40, 40], content: ['Nội dung', { layout: { hLineColor: () => '#475569' }, table: { widths: ['*'], body: [['A']] } }], footer })); return { body: await z.file('word/document.xml')!.async('string'), foot: (await Promise.all(z.file(/word\/footer\d+\.xml/).map((f) => f.async('string')))).join('') }; };

it('bản Word có số trang tự tính và màu đường kẻ như bản PDF', async () => {
  const a = await xml((p: number, n: number) => ({ text: `Trang ${p}/${n}`, alignment: 'center', fontSize: 9 }));
  expect(a.foot).toContain('PAGE'); expect(a.foot).toContain('NUMPAGES'); expect(a.foot).not.toContain('98700'); expect(a.body).toContain('475569'); expect(a.body).not.toContain('titlePg');
  const b = await xml((p: number, n: number) => (n > 1 ? { text: `Trang ${p}/${n}` } : null)); expect(b.foot).toContain('PAGE'); expect(b.body).toContain('titlePg');
  expect((await xml(undefined)).foot).toBe('');
  const z = await JSZip.loadAsync(await pdfmakeToDocx({ content: [{ layout: 'noBorders', table: { widths: ['*'], body: [['Chữ ký']] } }] })); expect(await z.file('word/document.xml')!.async('string')).not.toContain('w:val="single"');
});
