import { expect, test } from 'vitest';
import { HOSPITAL, PTTT_EXTRA, PTTT_SPLITS, PTTT_START, allowanceRates, calculate, configProblem, extraBase, extraItems, extraLines, fromVnMinute, groupText, hospitalPercent, isHospital, isTwin, outerShares, parseClass, parseDong, parseGroup, ptttProblem, ptttWarnings, requestMoney, ruleOn, splitTotal, vnMinute, withHospital, type PtttConfig, type PtttDraft, type PtttMethod, type PtttMode, type PtttProof, type PtttSibling } from '../src/index.ts';

const before = PTTT_START[0]!.config, rule = PTTT_START[1]!.config;

/** Công thức gốc của bản 1.9, giữ riêng ở đây để đối chiếu từng đồng. */
function calc19(mode: PtttMode, method: PtttMethod, count: number, base: number) {
  const g = mode === 'GOI', fund = mode === 'YEU_CAU' && method === 'QUY', cut = (p: number) => Math.round((base * p) / 100);
  return { people: (fund ? [] : count === 2 ? [2, 13, 3, g ? 2 : 5, 1, 1] : g ? [3, 13, 3] : [5, 15, 5]).map(cut), funds: (count === 2 ? [g ? 2 : fund ? 21 : 3, g ? 1 : fund ? 9 : 2] : [g ? 6 : fund ? 30 : 5]).map(cut) };
}
test('chia tiền khớp từng đồng với bản 1.9 ở mọi hình thức', () => {
  const bases = [0, 1, 7, 33, 50, 149, 1_000_003, 2_345_677, 19_999_999, 123_456_789, 9_876_543_210, ...Array.from({ length: 2000 }, (_, i) => ((i + 1) * 7_919_317) % 300_000_000)];
  for (const [mode, method] of [['GOI', 'CHI_TIET'], ['YEU_CAU', 'CHI_TIET'], ['YEU_CAU', 'QUY']] as const) for (const deptCount of [1, 2]) for (const base of bases) {
    const r = calculate(rule, { mode, method, deptCount, base }), want = calc19(mode, method, deptCount, base); expect({ people: r.people.map((x) => x.amount), funds: r.funds.map((x) => x.amount) }).toEqual(want); expect(r.peopleTotal).toBe(want.people.reduce((a, b) => a + b, 0));
  }
});
test('các phần cộng đủ 100%, bộ sai thì báo rõ', () => {
  expect([configProblem(rule), configProblem(before)]).toEqual([null, null]); for (const s of PTTT_SPLITS) expect(splitTotal(rule, s), s.name).toBe(100);
  for (const mode of ['GOI', 'YEU_CAU'] as const) for (const deptCount of [1, 2]) { const r = calculate(rule, { mode, method: 'CHI_TIET', deptCount, base: 1_000_000 }); expect(r.peopleTotal + r.fundTotal + outerShares(rule, mode, 1_000_000).reduce((s, x) => s + x.amount, 0)).toBe(1_000_000); }
  const bad = structuredClone(rule); bad.goi.one.people[1] = 14; expect(configProblem(bad)).toContain('101%'); bad.goi.one.people.pop(); expect(configProblem(bad)).toContain('chưa đủ');
  const more = structuredClone(rule); more.outer.yeuCau = [{ name: 'Bệnh viện, phần còn lại', percent: 60 }, { name: 'Ban KHTH', percent: 3 }, { name: 'Tài chính', percent: 2 }, { name: 'Quỹ mới', percent: 5 }]; expect(configProblem(more)).toBeNull(); more.outer.yeuCau[3]!.name = ' tài chính'; expect(configProblem(more)).toContain('trùng tên');
  const pays = structuredClone(rule); pays.allowance.main[0] = 1.5; expect(configProblem(pays)).toContain('phụ cấp'); const f = structuredClone(rule); f.allowance.procedureFactor = 30; expect(configProblem(f)).toContain('Hệ số');
});
test('mức phụ cấp theo loại, trước và từ 11/12/2026', () => {
  expect(allowanceRates(rule, 'P1', 2)).toEqual([0, 125000, 90000, 125000, 90000, 70000]); expect(allowanceRates(before, 'PDB', 2)).toEqual([0, 280000, 200000, 280000, 200000, 120000]);
  expect(allowanceRates(before, 'T3', 1)).toEqual([0, 15000, 9000]); expect(allowanceRates(before, 'T2', 1)).toEqual([0, 19500, 15000]); expect([allowanceRates(rule, '', 1), allowanceRates(rule, 'X1', 1)]).toEqual([null, null]);
  const l = [{ fromDay: '2000-01-01', n: 1 }, { fromDay: '2026-12-11', n: 2 }]; expect(PTTT_START.map((z) => z.fromDay)).toEqual(l.map((z) => z.fromDay)); expect([ruleOn(l, '2026-12-10')?.n, ruleOn(l, '2026-12-11')?.n, ruleOn(l, '1999-01-01')]).toEqual([1, 2, undefined]);
});
test('tiền theo yêu cầu chỉ tính khi đã xác nhận tự trả và biết chi phí', () => { expect(requestMoney(1.5, 1_000_001, 200_000, true)).toEqual({ price: 1_500_002, base: 1_300_002 }); expect(requestMoney(1, 100, 0, false).base).toBe(0); expect(requestMoney(1, 100, null, true).base).toBe(0); expect(requestMoney(1, 100, 500, true).base).toBe(0); });

test('tách cột Nhóm thành mục và số khoa', () => {
  const l: [string, string, number | null][] = [['Mục I', 'I', null], ['Mục 3.5', '3.5', null], ['3.1', '3.1', null], ['Mục 3.10', '3.10', null], ['DVKT 1 khoa', '', 1], ['DVKT 2 khoa TH', '', 2], ['Mục 3.5, DVKT 1 khoa', '3.5', 1], ['DVKT 2 khoa - Mục I', 'I', 2], ['Ko chia kích cầu', 'KO', null], ['Không chia', 'KO', null], ['Xe chuyển bệnh', '4.6', null], ['Gói', '', null], ['', '', null], ['Mục in ấn', '', null]];
  for (const [raw, section, depts] of l) expect(parseGroup(raw), raw).toEqual({ section, depts }); for (const [s, d] of [['I', null], ['3.5', 1], ['', 2], ['KO', null], ['', null]] as const) expect(parseGroup(groupText(s, d))).toEqual({ section: s, depts: d });
});
test('Quỹ bệnh viện: nhận tên cũ, sửa được, tính cùng phần của khoa', () => {
  expect(['Bệnh viện', 'Bệnh viện, phần còn lại', 'Quỹ bệnh viện', 'Ban KHTH'].map(isHospital)).toEqual([true, true, true, false]); expect([hospitalPercent(rule, 'goi'), hospitalPercent(rule, 'yeuCau')]).toEqual([65, 65]);
  const old = structuredClone(rule); old.outer.yeuCau[0]!.name = 'Bệnh viện'; const c = withHospital(old, 'yeuCau', 60); expect(c.outer.yeuCau.filter((x) => isHospital(x.name))).toEqual([{ name: HOSPITAL, percent: 60 }]); expect(configProblem(c)).toContain('95%');
  expect(outerShares(old, 'YEU_CAU', 1_000_000).filter((x) => x.hospital)).toEqual([{ name: HOSPITAL, percent: 65, amount: 650_000, hospital: true }]);
});
test('chia theo mục: giường, bồi dưỡng, khoản cố định', () => {
  const by = (section: string, item: string, base: number, qty = 1) => ({ r: calculate(rule, { mode: 'KHOAN', method: 'CHI_TIET', deptCount: 1, section, item, base, qty }), outer: outerShares(rule, 'KHOAN', base, { section, item, qty }) });
  expect(configProblem({ ...rule, extra: PTTT_EXTRA })).toBeNull(); expect(extraItems(rule, 'I')).toEqual(['Tiền giường khối ngoại', 'Tiền giường khối nội', 'Giường vượt định mức']); expect([extraItems(rule, ''), extraItems(rule, 'KO')]).toEqual([[], []]);
  const bed = by('I', 'Tiền giường khối ngoại', 1_000_000); expect(bed.r.funds).toEqual([{ side: 0, name: 'Khoa điều trị', percent: 12, amount: 120_000 }]); expect(bed.r.people).toEqual([]); expect(bed.outer).toMatchObject([{ name: HOSPITAL, percent: 0, amount: 0 }]);
  const drip = by('3.5', extraItems(rule, '3.5')[0]!, 200_000); expect([drip.r.fundTotal, drip.outer[0]!.amount]).toEqual([70_000, 130_000]); const ct = by('3.4', 'Chụp CT, MRI', 1_000_000); expect(ct.r.people.map((x) => [x.position, x.role, x.amount])).toEqual([[6, 'Bác sĩ chỉ định', 50_000], [7, 'Bác sĩ đọc phim', 20_000]]);
  const car = by('4.6', 'Xe chuyển bệnh', 0, 3); expect(car.r.fundTotal).toBe(60_000); const two = by('3.1', extraItems(rule, '3.1')[0]!, 100_000); expect(two.r.funds.map((x) => [x.side, x.amount])).toEqual([[0, 5_000], [1, 5_000]]);
  const lines = (s: string, i: string) => extraLines(rule, s, i); expect(extraBase(lines('I', 'Tiền giường khối nội'), 2, 300_000, 100_000)).toEqual({ price: 600_000, base: 500_000 }); expect(extraBase(lines('I', 'Tiền giường khối nội'), 2, 300_000, null).base).toBe(0); expect(extraBase(lines('3.5', extraItems(rule, '3.5')[0]!), 1, 50_000, 10_000).base).toBe(50_000); expect(extraBase(lines('I', 'Giường vượt định mức'), 1, 50_000, 0).base).toBe(0); expect(extraBase([], 1, 50_000, 0).base).toBe(0);
  const bad = (x: Partial<(typeof PTTT_EXTRA)[number]>, i = 0) => configProblem({ ...rule, extra: PTTT_EXTRA.map((y, j) => (j === i ? { ...y, ...x } : y)) }); expect(bad({ rate: 101 })).toContain('chưa đúng'); expect(bad({ to: ' ' })).toContain('nơi nhận'); expect(bad({ basis: 'GIA' })).toContain('cùng một thứ'); expect(bad({ into: 'VIEN' })).toContain('hai dòng'); expect(bad({ rate: 90 }, 5)).toContain('quá 100%');
});
test('phụ cấp tự tính theo loại, chỉ cho vị trí có người, không trừ vào tiền đem chia', () => {
  const run = (mode: PtttMode, method: PtttMethod, klass: string, has = (_: number) => true) => calculate(rule, { mode, method, deptCount: 1, base: 1_000_000, klass, day: '2026-12-31', filled: has });
  const plain = run('YEU_CAU', 'CHI_TIET', ''), a = run('YEU_CAU', 'CHI_TIET', 'P1'); expect(a.people.map((x) => x.amount)).toEqual(plain.people.map((x) => x.amount)); expect(a.people.map((x) => x.allowance)).toEqual([0, 125_000, 90_000]); expect([plain.allowanceTotal, a.allowanceTotal, a.fundTotal]).toEqual([0, 215_000, plain.fundTotal]);
  expect(run('YEU_CAU', 'CHI_TIET', 'P1', (i) => i === 1).allowanceTotal).toBe(125_000); const q = run('YEU_CAU', 'QUY', 'P1'); expect(q.people.map((x) => [x.position, x.percent, x.amount, x.allowance])).toEqual([[1, null, 0, 125_000], [2, null, 0, 90_000]]); expect([q.peopleTotal, q.fundTotal]).toEqual([0, 300_000]);
  const p = run('PHU_CAP', 'CHI_TIET', 'P1', (i) => [20, 22, 30, 41].includes(i)); expect(p.people.map((x) => [x.role, x.amount])).toEqual([['Mổ chính', 125_000], ['Châm tê chính', 125_000], ['Phụ mổ', 90_000], ['Người giúp việc', 70_000]]); expect([p.peopleTotal, p.allowanceTotal]).toEqual([410_000, 0]);
});

const person = (position: number, personId: number | null, amount = 1000) => ({ role: `Vị trí ${position}`, allowance: 0, position, personId, staffCode: `M${personId}`, name: personId ? `Người ${personId}` : '', amount });
const draft = (x: Partial<PtttDraft> = {}): PtttDraft => ({ id: 0, kcb: 'KCB1', patient: 'Người Bệnh', birth: '', gender: '', ref: '', unitId: 1, partnerUnitId: null, deptCount: 1, startAt: '2026-12-01T08:00', endAt: null, mode: 'YEU_CAU', method: 'CHI_TIET', serviceHh: '10', serviceCode: 'PT10', serviceGroup: 'DVKT 1 khoa', section: '', item: '', klass: '', lines: [], allowanceTotal: 0, catalogPrice: 1_000_000, qty: 1, price: 1_000_000, cost: 0, paid: 'TU_TRA', base: 1_000_000, note: '', people: [person(0, 1), person(1, 2), person(2, 3)], peopleTotal: 3000, ...x });
const near = (x: Partial<PtttSibling> = {}): PtttSibling => ({ id: 9, mode: 'YEU_CAU', ref: '', startAt: '2026-12-02T08:00', serviceHh: '11', patient: 'nguoi benh', birth: '', gender: '', ...x });
test('chống trùng và đối chiếu người bệnh', () => {
  const same = { startAt: '2026-12-01T08:00', serviceHh: '10' }, why = (d: PtttDraft, s: PtttSibling) => ptttProblem(d, [s], false, null)?.text;
  expect([isTwin(draft(), near()), isTwin(draft(), near(same)), isTwin(draft({ ref: 'A 1' }), near({ ref: 'a  1' })), isTwin(draft({ mode: 'GOI' }), near({ ...same, mode: 'PHU_CAP' })), isTwin(draft({ id: 9 }), near(same))]).toEqual([false, true, true, true, false]); expect([isTwin(draft({ startAt: '2026-12-01' }), near(same)), isTwin(draft({ startAt: '2026-12-02' }), near(same))]).toEqual([true, false]);
  expect(why(draft({ mode: 'GOI' }), near({ mode: 'GOI' }))).toContain('trọn gói'); expect(why(draft(), near({ patient: 'Khác' }))).toContain('khác họ tên'); expect(why(draft(), near())).toBeUndefined();
  expect(ptttProblem(draft({ serviceCode: 'THU009' }), [], false, null)?.field).toBe('serviceId'); expect(ptttProblem(draft({ endAt: '2026-12-01T07:00' }), [], false, null)?.field).toBe('endAt');
});
test('điều kiện hoàn tất', () => {
  const done = (x: Partial<PtttDraft>, proof: PtttProof | null = null) => ptttProblem(draft(x), [], true, proof)?.text ?? '';
  expect(done({})).toBe(''); expect(done({ paid: 'CHO', base: 0 })).toContain('tự trả'); expect(done({ cost: null, base: 0 })).toContain('chi phí'); expect(done({ cost: 1_000_000, base: 0 })).toContain('lớn hơn 0'); expect(done({ catalogPrice: 0 })).toContain('chưa có giá');
  expect(done({ serviceGroup: 'Ko chia kích cầu' })).toContain('không chia'); expect(done({ serviceGroup: 'DVKT 2 khoa' })).toContain('Ghi chú'); expect(done({ serviceGroup: 'DVKT 2 khoa', note: 'Căn cứ' })).toBe(''); expect(done({ deptCount: 2, partnerUnitId: 1 })).toContain('khoa phối hợp');
  expect(done({ people: [person(0, 1), person(1, 1), person(2, 3)] })).toContain('nhiều vị trí'); expect(done({ people: [person(0, 1), person(1, null), person(2, 3)] })).toContain('Chưa chọn người'); expect(done({ people: [person(0, 1), { ...person(1, 2), staffCode: '' }, person(2, 3)] })).toContain('mã nhân viên');
  const pack = { mode: 'GOI' as const, price: 0, cost: null, base: 500_000 }, proof = { amount: 500_000, kcb: 'kcb1', patient: 'Người bệnh' }; expect(done(pack)).toContain('ảnh minh chứng'); expect(done(pack, proof)).toBe(''); expect(done({ ...pack, base: 500_001 }, proof)).toContain('ảnh minh chứng'); expect(done({ ...pack, price: 900_000, cost: 1 }, proof)).toContain('không khớp');
  const pay = { mode: 'PHU_CAP' as const, klass: 'P1', price: 0, base: 0, cost: null }; expect(done({ ...pay, people: [person(0, null, 0), person(1, 2), person(2, null, 0)], peopleTotal: 1000 })).toBe(''); expect(done({ ...pay, klass: '' })).toContain('loại PT/TT'); expect(done({ ...pay, people: [], peopleTotal: 0 })).toContain('nhận phụ cấp');
  const part = (item: string, section = 'I', x: Partial<PtttDraft> = {}): Partial<PtttDraft> => ({ mode: 'KHOAN', section, item, serviceGroup: `Mục ${section}`, lines: extraLines(rule, section, item), people: [], peopleTotal: 0, ...x }); expect(done(part('Tiền giường khối nội'))).toBe(''); expect(done(part(''))).toContain('nội dung'); expect(done(part('Giường vượt định mức'))).toContain('Chưa rõ'); expect(done(part('Tiền giường khối nội', 'I', { cost: null, base: 0 }))).toContain('chi phí'); expect(done(part('Xe chuyển bệnh', '4.6', { base: 0, cost: null, catalogPrice: 0 }))).not.toContain('lớn hơn 0');
  expect(ptttWarnings(draft({ serviceGroup: 'Mục 3.5, DVKT 1 khoa' }))).toEqual([]); expect(ptttWarnings(draft({ serviceGroup: 'Mục 3.5' }))[0]).toContain('chưa ghi'); expect(ptttWarnings(draft({ method: 'QUY', klass: 'P1' }))[0]).toContain('phụ cấp');
});
test('từ 01/01/2027 mỗi phiếu chỉ hưởng một loại tiền', () => {
  const run = (mode: PtttMode, day: string, method: PtttMethod = 'CHI_TIET') => calculate(rule, { mode, method, deptCount: 1, section: 'I', item: 'Tiền giường khối nội', base: 1_000_000, klass: 'P1', day });
  for (const mode of ['GOI', 'YEU_CAU', 'KHOAN'] as const) expect(run(mode, '2027-01-01').allowanceTotal, mode).toBe(0); expect(run('YEU_CAU', '2027-01-01T00:00', 'QUY').people).toEqual([]);
  expect(run('YEU_CAU', '2027-01-01').peopleTotal).toBe(run('YEU_CAU', '2026-12-31').peopleTotal); expect([run('YEU_CAU', '2026-12-31T23:59').allowanceTotal, run('GOI', '2026-12-31').allowanceTotal]).toEqual([215_000, 0]);
  expect([run('PHU_CAP', '2027-01-01').peopleTotal, run('PHU_CAP', '2027-01-01').allowanceTotal, run('PHU_CAP', '2027-01-01').fundTotal]).toEqual([285_000, 0, 0]); const none = run('CHUA_CHON', '2027-01-01'); expect([none.people.length, none.peopleTotal, none.fundTotal, none.allowanceTotal, outerShares(rule, 'CHUA_CHON', 1_000_000).length]).toEqual([3, 0, 0, 0, 0]);
});
test('một dịch vụ không hưởng hai loại tiền; mã KCB có nhiều phiếu dịch vụ khác nhau thì được', () => {
  const asked = near({ serviceHh: '10', startAt: '2026-12-01T21:00', ref: 'PT1' }), pay = { mode: 'PHU_CAP' as const, startAt: '2026-12-01T08:00', klass: 'P1', price: 0, base: 0, cost: null }, field = (d: PtttDraft, s: PtttSibling, done = false) => ptttProblem(d, [s], done, null)?.field;
  expect(ptttProblem(draft(pay), [asked], false, null)?.text).toBe('Dịch vụ này cùng ngày đã có phiếu PT1 hưởng theo yêu cầu. Một dịch vụ chỉ hưởng một loại tiền.'); expect(field(draft(pay), { ...asked, mode: 'GOI' })).toBe('mode'); expect(field(draft({ mode: 'GOI' }), { ...asked, mode: 'PHU_CAP' })).toBe('mode');
  expect([field(draft(pay), { ...asked, serviceHh: '11' }), field(draft(pay), { ...asked, mode: 'CHUA_CHON' }), field(draft(pay), { ...asked, mode: 'PHU_CAP' })]).toEqual([undefined, undefined, undefined]);
  const later = { ...asked, startAt: '2026-12-03' }; expect([field(draft(pay), later), field(draft(pay), later, true), field(draft({ ...pay, note: 'Làm lại lần hai' }), later, true)]).toEqual([undefined, 'note', undefined]);
  expect(ptttProblem(draft({ ...pay, note: 'x', people: [person(20, 1), person(30, 1)] }), [], true, null)?.text).toContain('nhập hai lần');
});
test('đọc giá, loại và giờ', () => {
  expect(['1.234.567', '1,234,567 đ', '100000000', '', '12.5', '-5', '1234.567'].map(parseDong)).toEqual([1234567, 1234567, 100000000, 0, null, null, null]); expect(['Thủ thuật loại 2', 'pdb', '', 'loại lạ'].map(parseClass)).toEqual(['T2', 'PDB', '', null]);
  expect(vnMinute('2026-12-31T18:30:00Z')).toBe('2027-01-01T01:30'); expect(fromVnMinute('2027-01-01T01:30').toISOString()).toBe('2026-12-31T18:30:00.000Z');
});
