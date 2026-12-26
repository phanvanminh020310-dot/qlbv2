import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { monthOf, today } from '@qlbs/rules';
import { Failed, Loading, PageHeader, cx } from '../../components/ui.tsx';
import { monthTitle, myMonthQuery } from '../../lib/time.ts';
import { MonthTag } from './actions.tsx';
import { MonthStep } from './index.tsx';
import { PersonMonth } from './phone.tsx';

/** Ai cũng xem được công của chính mình; muốn sửa thì báo người chấm công của khoa. */
export function MyTimePage() {
  const [month, setMonth] = useState(monthOf(today())), { data: x, error, refetch, isPlaceholderData } = useQuery(myMonthQuery(month));
  return <><PageHeader title={`Công của tôi, ${monthTitle(month).toLowerCase()}`}><MonthStep month={month} onMonth={setMonth} /></PageHeader>
    {error && !x ? <Failed error={error} retry={() => void refetch()} /> : !x ? <Loading label="Đang tải công của bạn" /> : <div className={cx('flex max-w-3xl flex-col gap-6', isPlaceholderData && 'opacity-60')}>{x.parts.map((p) => <section key={p.unit} className="flex flex-col gap-3"><h2 className="flex items-center gap-2 font-semibold">{p.unit}<MonthTag state={p.state} /></h2><PersonMonth days={x.days} row={p.row} codes={x.codes} columns={x.columns} today={today()} /></section>)}{!x.parts.length ? <p className="khoi p-8 text-center text-mo">Tháng này bạn chưa có tên trong bảng công nào.</p> : <p className="text-mo">Thấy chưa đúng thì báo người chấm công của khoa trước khi bảng bị khoá.</p>}</div>}</>;
}
