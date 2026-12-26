import { Fragment, type ReactNode } from 'react';
import type { FormBody, FormCol, FormRow } from '@qlbs/rules';
import { cx, table } from '../../components/ui.tsx';
import { groupBy } from '../../lib/labels.ts';

const spans = (cols: FormCol[]) => { const out: { key: string; label: string; n: number }[] = []; for (const c of cols) { const l = out.at(-1); if (l && c.group && l.label === c.group) l.n++; else out.push({ key: c.key, label: c.group, n: 1 }); } return out; };
/** Bảng số liệu theo mẫu: tiêu đề cột hai tầng, dòng chia theo mục. Dùng chung cho nhập, xem và xem thử mẫu. */
export function FormGrid({ body, cell, tight }: { body: FormBody; cell: (r: FormRow, c: FormCol) => ReactNode; tight?: boolean }) {
  const { rows, cols } = body, two = cols.some((c) => c.group), stick = 'sticky left-0 z-10 bg-mat';
  return <div className="overflow-x-auto"><table className={cx(table, 'w-auto! min-w-full')}>
    <thead>{two && <tr><th rowSpan={2} className={cx(stick, 'w-full min-w-32 align-bottom sm:min-w-56')}>Nội dung</th>{spans(cols).map((s) => <th key={s.key} colSpan={s.n} className="border-l border-vien text-center!">{s.label}</th>)}</tr>}
      <tr>{!two && <th className={cx(stick, 'w-full min-w-32 sm:min-w-56')}>Nội dung</th>}{cols.map((c, i) => <th key={c.key} className={cx('min-w-18 text-right! lg:min-w-28', two && (!c.group || cols[i - 1]?.group !== c.group) && 'border-l border-vien')}>{c.label}</th>)}</tr></thead>
    <tbody>{groupBy(rows, (r) => r.part).map(([part, l]) => <Fragment key={part}>{part && <tr><th scope="colgroup" colSpan={cols.length + 1} className="bg-mat2 p-0! text-left"><span className="sticky left-0 inline-block px-3 text-base font-semibold text-chu">{part}</span></th></tr>}
      {l.map((r, i) => <Fragment key={r.key}>{r.group && l[i - 1]?.group !== r.group && <tr><td colSpan={cols.length + 1} className="h-8! py-0!"><span className="sticky left-3 text-mo">{r.group}</span></td></tr>}
        <tr><th scope="row" className={cx(stick, 'text-base! font-normal! whitespace-normal! text-chu!', r.group && 'pl-6!')}>{r.label}</th>{cols.map((c) => <td key={c.key} className={cx('text-right tabular-nums', tight && 'px-1! py-0.5!', (c.formula || r.formula) && 'font-semibold')}>{cell(r, c)}</td>)}</tr></Fragment>)}</Fragment>)}</tbody>
  </table></div>;
}
