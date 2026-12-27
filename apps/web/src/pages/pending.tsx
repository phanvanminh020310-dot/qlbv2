import { useSuspenseQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { PageHeader, buttonClass } from '../components/ui.tsx';
import { meQuery } from '../lib/api.ts';
import { canSee, locate } from '../lib/nav.ts';

/** Dùng cho mục không có quyền và địa chỉ không tồn tại. */
export function PendingPage() {
  const me = useSuspenseQuery(meQuery).data!;
  const here = locate(useRouterState({ select: (s) => s.location.pathname }));
  const [title, text] = !here || canSee(me, here.item) ? ['Không tìm thấy trang', 'Địa chỉ này không có trong phần mềm. Hãy chọn lại trên menu.']
    : ['Chưa được cấp quyền', `Tài khoản của bạn chưa dùng được mục ${here.item.label}. Hãy liên hệ quản trị phần mềm.`];
  return <><PageHeader title={title!} /><div className="khoi p-5"><p className="mb-4 max-w-prose">{text}</p><Link to="/" className={buttonClass()}>Về trang Hôm nay</Link></div></>;
}
