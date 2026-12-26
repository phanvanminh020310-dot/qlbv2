/**
 * Mẫu văn bản bệnh viện tự sửa được. Mỗi dòng là một đoạn, dấu ở đầu dòng quyết định kiểu:
 * `# ` tên văn bản · `= ` giữa dòng · `> ` bên phải · `- ` gạch đầu dòng · `| a | b |` hàng của bảng · `---` khoảng trống
 * `@dau` cơ quan và quốc hiệu · `@ky` các ô ký · `@trang` sang trang · `@khoi ten` bảng có sẵn của loại văn bản
 * `**đậm**`, `__nghiêng__`, `{ten}` là ô dữ liệu; dòng bắt đầu bằng `?` bị bỏ khi mọi ô dữ liệu trong dòng đều trống.
 */
export type DocSpan = { text: string; bold?: boolean; italics?: boolean };
export type DocLine = { kind: 'title' | 'center' | 'right' | 'bullet' | 'text'; spans: DocSpan[] } | { kind: 'row'; cells: DocSpan[][] } | { kind: 'gap' } | { kind: 'head' } | { kind: 'sign' } | { kind: 'page' } | { kind: 'block'; name: string };
export function docSpans(s: string, bold = false): DocSpan[] {
  return s.split(/(\*\*.+?\*\*|__.+?__)/).filter(Boolean).map((x) => (x.startsWith('**') && x.endsWith('**') && x.length > 4 ? { text: x.slice(2, -2), bold: true } : x.startsWith('__') && x.endsWith('__') && x.length > 4 ? { text: x.slice(2, -2), italics: true, ...(bold ? { bold } : {}) } : { text: x, ...(bold ? { bold } : {}) }));
}
const FIELD = /\{([a-zA-Z0-9_.]+)\}/g;
export const fieldsIn = (body: string) => [...new Set([...body.matchAll(FIELD)].map((m) => m[1]!))];
export function parseDoc(body: string, data: Record<string, string>): DocLine[] {
  // Dấu định dạng nằm trong dữ liệu thì để nguyên chữ, không cho đổi kiểu của văn bản.
  const out: DocLine[] = [], keep: string[] = [], back = (l: DocSpan[]) => l.map((x) => ({ ...x, text: x.text.replace(/\u0001(\d+)\u0002/g, (_, i: string) => keep[Number(i)]!) }));
  for (const raw of body.replace(/\r/g, '').split('\n')) {
    const opt = raw.startsWith('?'), src = opt ? raw.slice(1).trimStart() : raw, names = [...src.matchAll(FIELD)].map((m) => m[1]!);
    if (opt && names.length && names.every((n) => !data[n]?.trim())) continue;
    const s = src.replace(FIELD, (_, n: string) => { keep.push(data[n] ?? ''); return `\u0001${keep.length - 1}\u0002`; }), t = s.trim(), put = (kind: 'title' | 'center' | 'right' | 'bullet' | 'text', x: string) => out.push({ kind, spans: back(docSpans(x, kind === 'title')) });
    if (t === '---') out.push({ kind: 'gap' }); else if (t === '@dau') out.push({ kind: 'head' }); else if (t === '@ky') out.push({ kind: 'sign' }); else if (t === '@trang') out.push({ kind: 'page' });
    else if (/^@khoi\s+\S+$/.test(t)) out.push({ kind: 'block', name: t.split(/\s+/)[1]! }); else if (/^\|.*\|$/.test(t)) out.push({ kind: 'row', cells: t.slice(1, -1).split('|').map((c) => back(docSpans(c.trim()))) });
    else if (s.startsWith('# ')) put('title', s.slice(2)); else if (s.startsWith('= ')) put('center', s.slice(2)); else if (s.startsWith('> ')) put('right', s.slice(2)); else if (s.startsWith('- ')) put('bullet', s.slice(2)); else put('text', s);
  }
  return out;
}
export type DocKind = 'record' | 'task';
/** Ô dữ liệu và khối dùng được trong từng loại văn bản, kèm mẫu có sẵn. */
export const DOC_KINDS: Record<DocKind, { label: string; fields: Record<string, string>; blocks: Record<string, string>; body: string }> = {
  record: { label: 'Giấy đề nghị sửa hồ sơ bệnh án', blocks: { ky_so: 'Bảng những người đã ký trên phần mềm' },
    fields: { soPhieu: 'Số phiếu', nguoiDeNghi: 'Người đề nghị', chucDanh: 'Chức danh', khoa: 'Khoa, phòng', nguoiBenh: 'Tên người bệnh', namSinh: 'Năm sinh', gioiTinh: 'Giới tính', maKcb: 'Mã KCB', theBhyt: 'Số thẻ BHYT', ngayVao: 'Ngày vào viện', ngayRa: 'Ngày ra viện', doiTuong: 'Đối tượng', lyDo: 'Lý do sai', noiDung: 'Nội dung đề nghị sửa', soTien: 'Số tiền huỷ thanh toán', ngayLap: 'Ngày lập', trangThai: 'Trạng thái' },
    body: `@dau
---
# GIẤY ĐỀ NGHỊ SỬA HỒ SƠ BỆNH ÁN ĐIỆN TỬ
= Số: {soPhieu}
---
= Kính gửi: Phòng Kế hoạch tổng hợp
---
Họ tên người đề nghị: **{nguoiDeNghi}**
?Chức danh: {chucDanh}
Khoa, phòng: {khoa}
Đề nghị sửa hồ sơ bệnh án điện tử của người bệnh:
- Họ tên: **{nguoiBenh}**
?- Năm sinh: {namSinh}
?- Giới tính: {gioiTinh}
?- Mã KCB: **{maKcb}**
?- Số thẻ BHYT: {theBhyt}
?- Đối tượng: {doiTuong}
?- Vào viện: {ngayVao}
?- Ra viện: {ngayRa}
**Lý do sai:** {lyDo}
**Nội dung đề nghị sửa:** {noiDung}
?**Số tiền đề nghị huỷ thanh toán:** {soTien} đồng
---
@ky` },
  task: { label: 'Phiếu giao việc', blocks: { cac_buoc: 'Bảng các bước cần làm' },
    fields: { soPhieu: 'Mã việc', tenViec: 'Tên việc', noiDung: 'Nội dung', nguoiGiao: 'Người giao', nguoiLam: 'Người làm', khoa: 'Khoa, phòng', phoiHop: 'Người phối hợp', nguoiDuyet: 'Người duyệt', mucDo: 'Mức độ', ngayGiao: 'Ngày giao', batDau: 'Ngày bắt đầu', han: 'Hạn xong', trangThai: 'Trạng thái', ketQua: 'Kết quả', ngayXong: 'Ngày xong' },
    body: `@dau
---
# PHIẾU GIAO VIỆC
= Số: {soPhieu}
---
Tên việc: **{tenViec}**
Người giao: **{nguoiGiao}**
Người thực hiện: **{nguoiLam}**
?Khoa, phòng: {khoa}
?Người phối hợp: {phoiHop}
?Mức độ: {mucDo}
Ngày giao: {ngayGiao}
?Hạn hoàn thành: **{han}**
?**Nội dung:** {noiDung}
@khoi cac_buoc
?**Kết quả:** {ketQua}
?Ngày xong: {ngayXong}
---
@ky` },
};
