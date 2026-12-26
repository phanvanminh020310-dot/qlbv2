import { Link } from '@tanstack/react-router';
import { ChevronDown, FileText, Printer, Settings2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { buttonClass, menuBox, menuRow } from './ui.tsx';

/** Nút In tại chỗ: bấm là in ngay, mũi tên để lấy bản Word, chọn mẫu khác hoặc sửa mẫu. `path` là địa chỉ in, chưa kèm tuỳ chọn. */
export function PrintButton({ path, templates = [], edit }: { path: string; templates?: { id: number; name: string }[]; /** Loại văn bản nếu người này được sửa mẫu. */ edit?: string }) {
  const at = (as: string, template?: number) => `/api${path}${path.includes('?') ? '&' : '?'}as=${as}${template === undefined ? '' : `&template=${template}`}`;
  return <div className="flex"><a href={at('pdf')} target="_blank" rel="noreferrer" className={buttonClass('plain', 'rounded-r-none')}><Printer size={17} aria-hidden />In</a><DropdownMenu.Root><DropdownMenu.Trigger aria-label="Tuỳ chọn in" className={buttonClass('plain', 'rounded-l-none border-l-0 px-2')}><ChevronDown size={17} aria-hidden /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className={menuBox}>
    <DropdownMenu.Item asChild className={menuRow}><a href={at('docx')}><FileText size={17} aria-hidden />Tải bản Word</a></DropdownMenu.Item>
    {templates.length > 0 && <><DropdownMenu.Separator className="my-1 h-px bg-vien" /><DropdownMenu.Label className="px-2.5 py-1 text-sm text-mo">In theo mẫu</DropdownMenu.Label>{[...templates, { id: 0, name: 'Mẫu có sẵn' }].map((t) => <DropdownMenu.Item key={t.id} asChild className={menuRow}><a href={at('pdf', t.id)} target="_blank" rel="noreferrer"><Printer size={17} aria-hidden />{t.name}</a></DropdownMenu.Item>)}</>}
    {edit && <><DropdownMenu.Separator className="my-1 h-px bg-vien" /><DropdownMenu.Item asChild className={menuRow}><Link to={'/quan-tri/mau-in' as never} search={{ loai: edit } as never}><Settings2 size={17} aria-hidden />Sửa mẫu in</Link></DropdownMenu.Item></>}
  </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>;
}
