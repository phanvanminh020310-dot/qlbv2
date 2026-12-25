import { useSuspenseQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { PageHeader, buttonClass } from '../components/ui.tsx';
import { meQuery } from '../lib/api.ts';
import { canSee, locate } from '../lib/nav.ts';

/** Dùng cho mục menu chưa làm xong, mục không có quyền và địa chỉ không tồn tại. */
export function PendingPage() {
  const me = useSuspenseQuery(meQuery).data!;
  const here = locate(useRouterState({ select: (s) => s.location.pathname }));
  const [title, text] = !here ? ['Không tìm thấy trang', 'Địa chỉ này không có trong phần mềm. Hãy chọn lại trên menu.']
    : !canSee(me, here.item) ? ['Chưa được cấp quyền', `Tài khoản của bạn chưa dùng được mục ${here.item.label}. Hãy liên hệ quản trị phần mềm.`]
    : [here.item.label, 'Phần này đang được làm ở bản mới. Hiện tại hãy tiếp tục làm việc trên phần mềm cũ.'];
  return <><PageHeader title={title!} /><div className="border border-vien bg-mat p-5"><p className="mb-4 max-w-prose">{text}</p><Link to="/" className={buttonClass()}>Về Tổng quan</Link></div></>;
}
