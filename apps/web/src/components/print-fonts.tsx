/** Phông chữ của mọi bản in: cho biết đang dùng tệp gốc hay phông thay thế, và chỗ tải tệp gốc lên. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { FONT_FACES, PrintFont } from '@qlbs/contracts';
import { TTF, api, refresh } from '../lib/api.ts';
import { Alert, Failed, Loading, Tag, buttonClass, cx, when } from './ui.tsx';

export function PrintFonts({ onDone }: { onDone: (text: string) => void }) {
  const { data, error, refetch } = useQuery({ queryKey: ['print-fonts'], queryFn: () => api(PrintFont.array(), '/print-fonts') });
  const send = useMutation({
    mutationFn: async (l: File[]) => { const done: string[] = []; for (const x of l) try { const r = await api(null, '/print-fonts', new Blob([x], { type: TTF }), 'PUT') as { face: PrintFont['face'] }; done.push(FONT_FACES[r.face].toLowerCase()); } catch (e) { throw new Error(`${x.name}: ${e instanceof Error ? e.message : 'không tải lên được'}`); } return done; },
    onSuccess: (l) => onDone(`Đã nhận Times New Roman, kiểu ${l.join(', ')}. Bản in tiếp theo dùng ngay.`), onSettled: () => refresh('print-fonts'),
  });
  const lack = data?.filter((x) => !x.original) ?? [];
  return <section className="khoi">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-vien px-4 py-3">
      <div><h2 className="font-semibold">Phông chữ bản in</h2><p className="text-mo">{!data ? 'Times New Roman' : !lack.length ? 'Mọi bản in dùng Times New Roman gốc.' : lack.length === data.length ? 'Đang dùng phông thay thế, nét chữ gần giống Times New Roman. Tải 4 tệp gốc lên để dùng đúng phông.' : 'Kiểu chưa có tệp gốc thì tạm dùng phông thay thế.'}</p></div>
      <label className={buttonClass('plain', cx('cursor-pointer has-focus-visible:outline-2', send.isPending && 'pointer-events-none opacity-55'))}><Upload size={16} aria-hidden />{send.isPending ? 'Đang tải lên' : 'Tải tệp phông lên'}<input type="file" accept=".ttf" multiple className="sr-only" disabled={send.isPending} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) send.mutate(l); }} /></label>
    </div>
    {send.error && <div className="px-4 pt-3"><Alert>{send.error.message}</Alert></div>}
    {error ? <Failed error={error} retry={() => void refetch()} /> : !data ? <Loading label="Đang tải phông chữ" /> : <ul className="grid divide-y divide-vien sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4">{data.map((x) => <li key={x.face} className="flex items-baseline justify-between gap-3 px-4 py-3 xl:block">
      <p className={cx('text-lg [font-family:Times_New_Roman,serif]', x.face.startsWith('bold') && 'font-bold', /italic/i.test(x.face) && 'italic')}>{FONT_FACES[x.face]}</p>
      <p className="text-right text-mo xl:mt-1 xl:text-left">{x.original ? <><Tag tone="tot">Tệp gốc</Tag><span className="mt-1 block text-sm">{[when(x.updatedAt), x.by].filter(Boolean).join(', ')}</span></> : <Tag tone="canh">Phông thay thế</Tag>}</p>
    </li>)}</ul>}
  </section>;
}
