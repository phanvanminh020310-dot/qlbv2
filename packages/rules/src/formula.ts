/** Công thức cột: chỉ gồm số, [MÃ], + - * / %, so sánh, && || và ngoặc. Không bao giờ chạy mã tuỳ ý. */
export class FormulaError extends Error {}
export type Vars = Record<string, string | number | undefined>;
const KEY = /^[A-Z][A-Z0-9_]{0,31}$/, TOKEN = /\s*(?:\[([^\]]*)\]|(\d+(?:[.,]\d+)?)|(==|!=|<=|>=|&&|\|\||[-+*/%<>()]))/y;
export function refs(expr: string): string[] {
  const l = [...expr.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!.trim().toUpperCase());
  for (const r of l) if (!KEY.test(r)) throw new FormulaError(`Mã [${r}] không hợp lệ`);
  return [...new Set(l)];
}
export const toNumber = (v: string | number | undefined) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : 0; };
export function evaluate(expr: string, vars: Vars): number | boolean {
  const t: ({ n: number } | { op: string })[] = []; TOKEN.lastIndex = 0; const src = expr.trimEnd();
  if (!src.trim()) throw new FormulaError('Nhập công thức');
  while (TOKEN.lastIndex < src.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(src); if (!m) throw new FormulaError(`Không hiểu phần "${src.slice(at).trim().slice(0, 12)}"`);
    if (m[1] !== undefined) { const k = m[1].trim().toUpperCase(); if (!KEY.test(k)) throw new FormulaError(`Mã [${k}] không hợp lệ`); t.push({ n: toNumber(vars[k]) }); } else if (m[2] !== undefined) t.push({ n: toNumber(m[2]) }); else t.push({ op: m[3]! });
  }
  let i = 0; type V = number | boolean; const N = Number, B = Boolean;
  const op = (...l: string[]) => { const x = t[i]; if (x && 'op' in x && l.includes(x.op)) { i++; return x.op; } return null; };
  const atom = (): V => { const x = t[i]; if (x && 'n' in x) { i++; return x.n; } if (op('(')) { const v = or(); if (!op(')')) throw new FormulaError('Thiếu dấu đóng ngoặc'); return v; } throw new FormulaError('Công thức viết chưa hết'); };
  const unary = (): V => op('-') ? -N(unary()) : op('+') ? N(unary()) : atom();
  const times = (): V => { let v = unary(), o; while ((o = op('*', '/', '%'))) { const r = N(unary()); if (o !== '*' && r === 0) throw new FormulaError('Không chia được cho 0'); v = o === '*' ? N(v) * r : o === '/' ? N(v) / r : N(v) % r; } return v; };
  const plus = (): V => { let v = times(), o; while ((o = op('+', '-'))) { const r = N(times()); v = o === '+' ? N(v) + r : N(v) - r; } return v; };
  const compare = (): V => { const v = plus(), o = op('==', '!=', '<=', '>=', '<', '>'); if (!o) return v; const a = N(v), b = N(plus()), eq = Math.abs(a - b) < 1e-6; return o === '==' ? eq : o === '!=' ? !eq : o === '<=' ? a <= b : o === '>=' ? a >= b : o === '<' ? a < b : a > b; };
  const and = (): V => { let v = compare(); while (op('&&')) { const r = compare(); v = B(v) && B(r); } return v; };
  const or = (): V => { let v = and(); while (op('||')) { const r = and(); v = B(v) || B(r); } return v; };
  const out = or(); if (i < t.length) throw new FormulaError('Công thức thừa ký tự ở cuối');
  if (typeof out === 'number' && !Number.isFinite(out)) throw new FormulaError('Kết quả quá lớn');
  return out;
}
export function numberOf(expr: string, vars: Vars): number { const v = evaluate(expr, vars); if (typeof v === 'boolean') throw new FormulaError('Công thức của cột phải ra một số'); return Math.round(v * 1e6) / 1e6; }
/** Tính mọi cột công thức, cột này dùng được kết quả cột kia. Cột hỏng báo lỗi riêng, không làm hỏng cả bảng. */
export function computeColumns(columns: { key: string; formula: string }[], vars: Vars): { values: Record<string, number>; errors: Record<string, string> } {
  const by = new Map(columns.map((c) => [c.key, c.formula])), values: Record<string, number> = {}, errors: Record<string, string> = {}, busy = new Set<string>();
  const get = (k: string): number => {
    if (k in values) return values[k]!; if (busy.has(k)) throw new FormulaError(`Công thức của ${k} quay vòng về chính nó`); busy.add(k);
    try { const f = by.get(k)!, local = { ...vars }; for (const r of refs(f)) if (by.has(r)) local[r] = get(r); return (values[k] = numberOf(f, local)); } finally { busy.delete(k); }
  };
  for (const c of columns) try { get(c.key); } catch (e) { if (!(e instanceof FormulaError)) throw e; errors[c.key] = e.message; }
  return { values, errors };
}
