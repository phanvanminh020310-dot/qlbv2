/**
 * Hao mòn tài sản cố định theo năm, dựa trên quy định có hiệu lực từng thời kỳ.
 * Mỗi năm lấy quy định có năm hiệu lực gần nhất; quy định riêng của sổ được ưu tiên hơn quy định chung.
 * Mức năm = nguyên giá × tỉ lệ, năm cuối lấy hết phần còn lại, làm tròn đến đồng.
 * Quy định mới đổi số năm sử dụng của tài sản đang dùng: phần còn lại chia đều cho số năm còn lại (TT 141/2025, Điều 18).
 */
export interface WearRule { id: number; name: string; years: number; rate: number; keywords: string[]; groupIds: number[]; noThreshold: boolean; useAssetLife: boolean; isDefault: boolean }
export interface WearPolicy { id: number; name: string; fromYear: number; bookIds: number[]; threshold: number; firstYear: 'FULL' | 'MONTHLY'; useAssetRate: boolean; spread: boolean; active: boolean; rules: WearRule[] }
export interface WearGroup { id: number; name: string; parentId: number | null }
export interface WearAsset { cost: number; bookId: number | null; groupId: number | null; intangible: boolean; lifeMonths: number; rate: number; from: string; accumulated: number; /** Năm cuối đã nằm trong luỹ kế, 0 là chưa tính năm nào. */ doneYear: number }
export type WearSource = 'ASSET' | 'GROUP' | 'KEYWORD' | 'DEFAULT';
export interface WearTerms { policy: WearPolicy | null; ruleName: string; years: number; rate: number; source: WearSource; noThreshold: boolean }
export interface WearYear { year: number; amount: number; accumulated: number; left: number; terms: WearTerms }

const words = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

export function wearBook(policies: WearPolicy[], groups: WearGroup[]) {
  const byId = new Map(groups.map((g) => [g.id, g])), memo = new Map<string, { rule: WearRule | null; source: WearSource }>(), keys = new Map<WearRule, string[]>(), list = [...policies].sort((a, b) => a.fromYear - b.fromYear || a.id - b.id);
  const policyFor = (year: number, bookId: number | null) => {
    let best: WearPolicy | null = null;
    for (const p of list) {
      if (!p.active || p.fromYear > year) continue;
      const own = p.bookIds.length > 0, bestOwn = !!best && best.bookIds.length > 0; if (own && (bookId === null || !p.bookIds.includes(bookId))) continue;
      if (!best || (own && !bestOwn) || (own === bestOwn && p.fromYear >= best.fromYear)) best = p;
    }
    return best;
  };
  /** Nhóm tài sản khớp quy định nào: đã gán tay (kể cả ở nhóm cha), rồi từ khoá dài nhất trong tên nhóm, rồi mục mặc định. */
  const ruleFor = (policy: WearPolicy, groupId: number | null) => {
    const key = `${policy.id}:${groupId ?? 0}`, hit = memo.get(key); if (hit) return hit;
    const chain: WearGroup[] = []; for (let g = groupId ? byId.get(groupId) : undefined; g && chain.length < 20; g = g.parentId ? byId.get(g.parentId) : undefined) chain.push(g);
    let found: { rule: WearRule | null; source: WearSource } | null = null;
    for (const g of chain) { const rule = policy.rules.find((r) => r.groupIds.includes(g.id)); if (rule) { found = { rule, source: 'GROUP' }; break; } }
    for (const g of found ? [] : chain) {
      const name = words(g.name); let len = 0;
      for (const rule of policy.rules) { let ks = keys.get(rule); if (!ks) keys.set(rule, ks = rule.keywords.map(words).filter((k) => k.trim())); for (const k of ks) if (k.length > len && name.includes(k)) { len = k.length; found = { rule, source: 'KEYWORD' }; } }
      if (found) break;
    }
    const out = found ?? { rule: policy.rules.find((r) => r.isDefault) ?? null, source: 'DEFAULT' as const }; memo.set(key, out); return out;
  };
  const terms = (a: Pick<WearAsset, 'bookId' | 'groupId' | 'intangible' | 'lifeMonths' | 'rate'>, year: number): WearTerms => {
    const own = { years: Math.max(1, (a.lifeMonths || 12) / 12), rate: a.rate > 0 ? a.rate : 1200 / Math.max(12, a.lifeMonths || 12) }, policy = policyFor(year, a.bookId), byAsset = 'Theo hồ sơ tài sản';
    if (!policy || policy.useAssetRate) return { policy, ruleName: byAsset, ...own, source: 'ASSET', noThreshold: false };
    const { rule, source } = ruleFor(policy, a.groupId);
    // Tài sản vô hình không có trong phụ lục chung nên theo thời gian ghi ở hồ sơ, trừ khi đã gán nhóm.
    if (!rule || rule.useAssetLife || (a.intangible && source === 'DEFAULT')) return { policy, ruleName: rule?.useAssetLife ? rule.name : byAsset, ...own, source: rule?.useAssetLife ? source : 'ASSET', noThreshold: rule?.noThreshold ?? false };
    const years = rule.years > 0 ? rule.years : 100 / Math.max(0.01, rule.rate); return { policy, ruleName: rule.name, years, rate: rule.rate > 0 ? rule.rate : 100 / years, source, noThreshold: rule.noThreshold };
  };
  const below = (a: WearAsset, t: WearTerms) => !t.noThreshold && a.cost < (t.policy?.threshold ?? 0);
  /** Hao mòn từng năm, từ sau năm đã tính đến hết `toYear`. */
  const wear = (a: WearAsset, toYear: number): WearYear[] => {
    const out: WearYear[] = [], start = Number(a.from.slice(0, 4)), month = Number(a.from.slice(5, 7)); let accumulated = a.accumulated;
    for (let year = a.doneYear ? Math.max(start, a.doneYear + 1) : start; year <= toYear; year++) {
      const rest = a.cost - accumulated; if (rest <= 0) break;
      const t = terms(a, year); if (below(a, t)) continue;
      const partial = t.policy?.firstYear === 'MONTHLY' && month > 1, yearsLeft = t.years + (partial ? 1 : 0) - (year - start), since = t.policy?.fromYear ?? 0, changed = !!t.policy?.spread && start < since && Math.abs(terms(a, since - 1).years - t.years) > 0.01;
      const raw = yearsLeft <= 1 ? rest : changed ? rest / yearsLeft : (a.cost * t.rate) / 100 * (partial && year === start ? (13 - month) / 12 : 1), amount = Math.min(rest, Math.round(raw)); if (amount <= 0) continue;
      accumulated += amount; out.push({ year, amount, accumulated, left: a.cost - accumulated, terms: t });
    }
    return out;
  };
  return { policyFor, ruleFor, terms, wear, belowThreshold: (a: WearAsset, year: number) => below(a, terms(a, year)) };
}
