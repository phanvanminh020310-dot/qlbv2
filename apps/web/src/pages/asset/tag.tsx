import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from '@tanstack/react-router';
import { Failed, Loading } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';

/** Địa chỉ ghi trong tem QR: quét bằng máy ảnh điện thoại là mở đúng hồ sơ. */
export function TagPage() {
  const code = useParams({ from: '/khung/ts/$code' }).code, { data, error, refetch } = useQuery({ queryKey: ['asset', 'tag', code], queryFn: () => api(null, `/assets/find?code=${encodeURIComponent(code)}`) as Promise<{ id: number }> });
  return error ? <Failed error={error} retry={() => void refetch()} /> : data ? <Navigate to="/tai-san" search={{ mo: data.id } as never} replace /> : <Loading label="Đang mở hồ sơ tài sản" />;
}
