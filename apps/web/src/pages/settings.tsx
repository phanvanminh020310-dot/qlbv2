import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { SettingItem } from '@qlbs/contracts';
import { Alert, Button, Check, Done, Failed, Field, Loading, PageHeader, Pick, buttonClass } from '../components/ui.tsx';
import { HttpError, api, brandingQuery, refresh, settingsQuery } from '../lib/api.ts';
import { groupBy } from '../lib/labels.ts';

export function SettingsPage() {
  const brand = useSuspenseQuery(brandingQuery).data, { data, error, refetch } = useQuery(settingsQuery);
  const [v, setV] = useState<Record<string, SettingItem['value']>>({}), [err, setErr] = useState<Record<string, string>>({});
  const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => data?.find((s) => s.key === k)?.value !== x)), n = Object.keys(changed).length;
  const save = useMutation({ mutationFn: () => api(null, '/settings', { values: changed }, 'PUT') as Promise<{ message: string }>, onError: (e) => { if (e instanceof HttpError) setErr(e.fields); }, onSuccess: async () => { setErr({}); await refresh('settings', 'branding'); setV({}); } });
  useEffect(() => { if (!n) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [n]);
  if (error) return <><PageHeader title="Cấu hình" /><Failed error={error} retry={() => void refetch()} /></>;
  if (!data) return <><PageHeader title="Cấu hình" /><Loading label="Đang tải cấu hình" /></>;
  const put = (k: string, x: SettingItem['value']) => { save.reset(); setV((o) => ({ ...o, [k]: x })); setErr((o) => Object.fromEntries(Object.entries(o).filter(([y]) => y !== k))); };
  const pickLogo = (f: File | undefined, k: string) => { if (!f) return; if (f.size > 512 * 1024) { setErr((o) => ({ ...o, [k]: 'Ảnh lớn hơn 512 KB. Hãy chọn ảnh nhỏ hơn.' })); return; } const r = new FileReader(); r.onload = () => put(k, String(r.result)); r.readAsDataURL(f); };
  return (
    <form noValidate className="flex flex-1 flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); if (n) save.mutate(); }}>
      <PageHeader title="Cấu hình" />
      <fieldset disabled={save.isPending} className="flex flex-col gap-4">
        {groupBy(data, (s) => s.group).map(([g, items]) => (
          <section key={g} className="khoi p-4 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-6 lg:p-5"><h2 className="mb-3 text-base font-semibold">{g}</h2>
            <div className="grid max-w-3xl items-start gap-4 sm:grid-cols-2">{items.map((s) => {
              const x = v[s.key] ?? s.value;
              if (s.type === 'boolean') return <div key={s.key} className="sm:col-span-2"><Check label={s.label} note={s.hint} checked={x === true} onChange={(e) => put(s.key, e.target.checked)} /></div>;
              if (s.type === 'image') return <div key={s.key} className="flex flex-wrap items-center gap-4 sm:col-span-2"><img src={typeof x === 'string' && x ? x : v[s.key] === '' ? '' : brand.logoUrl} alt="Logo đang dùng" className="size-20 rounded-full bg-white object-contain" /><div><label className={buttonClass('plain', 'cursor-pointer has-focus-visible:outline-2')}>Đổi logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0], s.key)} /></label><p className={`mt-1.5 text-sm ${err[s.key] ? 'text-gap' : 'text-mo'}`}>{err[s.key] ?? s.hint}</p></div></div>;
              if (s.type === 'choice') return <Pick key={s.key} label={s.label} hint={s.hint} error={err[s.key]} value={String(x)} onChange={(e) => put(s.key, e.target.value)}>{s.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Pick>;
              return <Field key={s.key} label={s.label} hint={s.hint || (s.type === 'number' ? `Từ ${s.min} đến ${s.max}` : undefined)} error={err[s.key]} type={s.type === 'number' ? 'number' : s.type === 'time' ? 'time' : 'text'} min={s.type === 'number' ? s.min : undefined} max={s.type === 'number' ? s.max : undefined} value={String(x)} onChange={(e) => put(s.key, s.type === 'number' ? Number(e.target.value) : e.target.value)} />;
            })}</div>
          </section>))}
      </fieldset>
      {save.isSuccess && !n && <Done>{save.data.message}</Done>}
      {n > 0 && <section aria-label="Thay đổi chưa lưu" className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mt-auto flex flex-wrap items-center gap-3 rounded-[0.875rem] bg-thanh px-4 py-2.5 text-white lg:bottom-3"><p role="status" className="font-semibold">{n} mục chưa lưu</p><div className="ml-auto flex gap-1.5"><Button kind="dock" onClick={() => { setV({}); setErr({}); save.reset(); }}>Bỏ thay đổi</Button><Button type="submit" kind="primary" busy={save.isPending}>Lưu cấu hình</Button></div>{save.error && <div className="w-full"><Alert>{save.error.message}</Alert></div>}</section>}
    </form>
  );
}
