/**
 * Bản in lịch bác sĩ ngồi khám: giữ mẫu của bản cũ theo yêu cầu, kể cả độ rộng cột và khoảng cách.
 * Bảng lịch khám đổi theo yêu cầu ngày 27/12/2026: thêm cột Buổi sau cột Phòng, mỗi buổi một dòng, ô chưa có bác sĩ ghi "x".
 * Bản Word dịch thẳng từ định nghĩa này nên luôn giống bản PDF. Không đổi bố cục ở đây khi chưa có yêu cầu.
 */
import { WEEKDAYS, daysBetween, dm, dmyy, sessionRows, weekday, type SessionShift } from '@qlbs/rules';

export interface SchedulePrintSlot {
  roomId: number;
  dutyDate: string;
  shiftId: number;
  shiftCode: string;
  start: number;
  assignments: Array<{ userId: number; fullName: string }>;
}

export interface SchedulePrintInput {
  period: { startDate: string; endDate: string };
  rooms: Array<{ id: number; code: string; name: string }>;
  days: Array<{ date: string; closed?: boolean; closedName?: string }>;
  /** Các ca khám, để chia dòng theo buổi. */
  shifts: SessionShift[];
  slots: SchedulePrintSlot[];
  /** null = tài khoản không được xem lịch học → bỏ hẳn phần 2 */
  learning: null | {
    departments: Array<{ id: number; code: string; name: string; shortName: string }>;
    entries: Record<string, Array<{ userId: number; fullName: string; note: string }>>;
  };
  header: {
    parentName: string; hospitalName: string; docNo: string; place: string; title: string;
    /** Chức danh người ký (vd "GIÁM ĐỐC") — cấu hình được, mặc định GIÁM ĐỐC */
    signerTitle?: string;
    /** Họ tên người ký — cấu hình được, để trống thì chỉ in chức danh và chừa chỗ ký tay */
    signerName?: string;
  };
}

/** Ô chưa có bác sĩ ghi dấu này để người đọc biết là không khám, không phải in thiếu. */
export const NO_DOCTOR = 'x';
/** Các dòng của một phòng: mỗi buổi một dòng, mỗi ngày một ô. Ca cả ngày ghi tên ở mọi buổi. Bản PDF, Word và Excel dùng chung. */
export function scheduleRows(input: Pick<SchedulePrintInput, 'shifts' | 'slots'>, dates: string[]): (roomId: number) => { session: string; cells: string[] }[] {
  const rowsOf = sessionRows(input.shifts, input.slots), whole = new Set(input.shifts.filter((s) => s.span === 'WHOLE').map((s) => s.id));
  return (roomId) => rowsOf(roomId).map((row) => ({
    session: row.shift.code,
    cells: dates.map((date) => {
      const mine = input.slots.filter((s) => s.roomId === roomId && s.dutyDate === date && (s.shiftId === row.shift.id || (row.whole && whole.has(s.shiftId)))).sort((a, b) => a.start - b.start || a.shiftId - b.shiftId);
      return [...new Set(mine.flatMap((s) => s.assignments.map((p) => p.fullName)))].join(', ') || NO_DOCTOR;
    }),
  }));
}

/** Chia các ngày của kỳ thành từng tuần (Thứ Hai → Chủ nhật) — kỳ 1 tuần là một bảng như mẫu giấy. */
export function weekChunks<T extends { date: string }>(days: T[]): T[][] {
  const chunks: T[][] = [];
  for (const day of days) {
    const last = chunks[chunks.length - 1];
    if (!last || weekday(day.date) === 1 || last.length >= 7) chunks.push([day]);
    else last.push(day);
  }
  return chunks;
}

/** Một người trong ô lịch học: ghi chú khi nhập lịch học (nếu có) đặt trong ngoặc — “Nguyễn Văn A (Học buổi sáng)”. */
export function learnerText(person: { fullName: string; note?: string | null }): string {
  const note = (person.note ?? '').trim().replace(/\s+/g, ' ');
  return note ? `${person.fullName} (${note})` : person.fullName;
}

const cell = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra });

/** Định nghĩa tài liệu pdfmake (tách riêng để kiểm thử không cần dựng PDF). `newPage`: những phòng phải sang trang mới, xem `schedulePdf`. */
export function buildSchedulePrintDoc(input: SchedulePrintInput, newPage: ReadonlySet<string> = new Set()) {
  const { period, header } = input;
  const days: SchedulePrintInput['days'] = input.days.length ? input.days : daysBetween(period.startDate, period.endDate).map((date) => ({ date }));
  const chunks = weekChunks(days);
  const multiWeek = chunks.length > 1;
  const dates = new Set(days.map((day) => day.date)), open = new Set(input.slots.filter((slot) => dates.has(slot.dutyDate)).map((slot) => slot.roomId));
  const rooms = input.rooms.filter((room) => open.has(room.id));
  const [y, m] = [period.startDate.slice(0, 4), period.startDate.slice(5, 7)];
  const tableLayout = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 3, paddingRight: () => 3, paddingTop: () => 3, paddingBottom: () => 3 };
  const headCell = (text: string, extra: Record<string, unknown> = {}) => cell(text, { bold: true, alignment: 'center', ...extra });

  const content: unknown[] = [
    {
      columns: [
        { width: '42%', stack: [
          ...(header.parentName ? [{ text: header.parentName.toUpperCase(), alignment: 'center' }] : []),
          { text: header.hospitalName.toUpperCase(), bold: true, alignment: 'center', decoration: 'underline' },
        ] },
        { width: '58%', stack: [
          { text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', bold: true, alignment: 'center' },
          { text: 'Độc lập - Tự do - Hạnh phúc', bold: true, alignment: 'center', decoration: 'underline' },
        ] },
      ],
    },
    {
      columns: [
        { width: '42%', text: `Số:          ${header.docNo}`, alignment: 'center' },
        { width: '58%', text: `${header.place}, ngày        tháng ${m} năm ${y}`, italics: true, alignment: 'center' },
      ],
      margin: [0, 8, 0, 0],
    },
    { text: 'DANH SÁCH', bold: true, alignment: 'center', fontSize: 13, margin: [0, 10, 0, 0] },
    { text: header.title, bold: true, alignment: 'center' },
    { text: `(Từ ngày ${dmyy(period.startDate)} đến ngày ${dmyy(period.endDate)})`, bold: true, italics: true, alignment: 'center' },
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 150, y2: 0, lineWidth: 0.6 }], alignment: 'center', margin: [0, 2, 0, 6] },
    { text: '1. Lịch Bác sĩ ngồi khám bệnh:', bold: true, margin: [20, 0, 0, 4] },
  ];

  chunks.forEach((week, index) => {
    if (multiWeek) content.push({ text: `Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, italics: true, bold: true, margin: [20, index ? 8 : 0, 0, 3] });
    const headRow = [headCell('Phòng'), headCell('Buổi'), ...week.map((day) => headCell(`${WEEKDAYS[weekday(day.date)]}\n${dm(day.date)}${day.closed ? `\n(${day.closedName || 'nghỉ'})` : ''}`))];
    const rowsOf = scheduleRows(input, week.map((day) => day.date));
    // Các buổi của một phòng luôn cùng trang: Word hiểu keepWithNext, bản PDF thì tách bảng ở những phòng trong newPage.
    const parts: Array<{ fresh: boolean; body: unknown[][] }> = [{ fresh: false, body: [] }];
    for (const room of rooms) {
      const id = `${index}|${room.id}`, rows = rowsOf(room.id);
      if (newPage.has(id)) parts.push({ fresh: true, body: [] });
      rows.forEach((row, at) => {
        const same = { alignment: 'center', keepWithNext: at < rows.length - 1 };
        parts.at(-1)!.body.push([at ? {} : cell(room.code || room.name, { ...same, rowSpan: rows.length, margin: [0, (rows.length - 1) * 9, 0, 0] }), cell(row.session, { ...same, id: `${id}|${at}` }), ...row.cells.map((text) => cell(text, same))]);
      });
    }
    if (!rooms.length) parts[0]!.body.push([cell('Chưa có ca khám trong kỳ', { colSpan: week.length + 2, alignment: 'center', italics: true }), {}, ...week.map(() => ({}))]);
    // Mỗi phần cần dòng tiêu đề riêng vì pdfmake ghi thêm kích thước thẳng vào từng ô.
    for (const part of parts) if (part.body.length) content.push({ table: { headerRows: 1, dontBreakRows: true, widths: [40, 32, ...week.map(() => '*')], body: [headRow.map((c) => ({ ...c })), ...part.body] }, layout: tableLayout, ...(part.fresh ? { pageBreak: 'before' } : {}) });
  });

  if (input.learning) {
    const learning = input.learning;
    content.push({ text: '2. Lịch học cán bộ nhân viên:', bold: true, margin: [20, 12, 0, 4] });
    chunks.forEach((week, index) => {
      const hasEntries = (date: string) => learning.departments.some((department) => learning.entries[`${department.id}:${date}`]?.length);
      const cols = week.filter((day) => weekday(day.date) <= 5 || hasEntries(day.date));
      const departments = learning.departments.filter((department) => week.some((day) => learning.entries[`${department.id}:${day.date}`]?.length));
      if (multiWeek) content.push({ text: `Tuần ${index + 1}: ${dm(week[0]!.date)} – ${dm(week[week.length - 1]!.date)}`, italics: true, bold: true, margin: [20, index ? 8 : 0, 0, 3] });
      if (!cols.length) return;
      const head1 = [headCell('STT', { rowSpan: 2, margin: [0, 9, 0, 0] }), headCell('Đơn vị', { rowSpan: 2, margin: [0, 9, 0, 0] }), headCell('Lịch học của Bác sĩ, Điều dưỡng, Kỹ thuật y.....', { colSpan: cols.length }), ...cols.slice(1).map(() => ({})), headCell('Ghi chú', { rowSpan: 2, margin: [0, 9, 0, 0] })];
      const head2 = [{}, {}, ...cols.map((day) => headCell(`${WEEKDAYS[weekday(day.date)]}\n${dm(day.date)}`)), {}];
      const body = departments.length
        ? departments.map((department, row) => {
          return [
            cell(String(row + 1), { alignment: 'center' }),
            cell(department.shortName || department.name, { alignment: 'center' }),
            ...cols.map((day) => cell((learning.entries[`${department.id}:${day.date}`] ?? []).map(learnerText).join('\n'), { alignment: 'center' })),
            cell(''),
          ];
        })
        : [[cell('Không có cán bộ đăng ký lịch học trong tuần', { colSpan: cols.length + 3, alignment: 'center', italics: true }), ...Array.from({ length: cols.length + 2 }, () => ({}))]];
      content.push({ table: { headerRows: 2, dontBreakRows: true, widths: [30, 60, ...cols.map(() => '*'), 60], body: [head1, head2, ...body] }, layout: tableLayout });
    });
  }

  /* ---------------------------------------------------------------- phần cuối trang
   * Văn bản hành chính theo Nghị định 30/2020/NĐ-CP phải có: nơi nhận (bên trái) và
   * chữ ký người có thẩm quyền (bên phải). Bản in trước đây dừng ở bảng lịch nên thiếu cả hai —
   * khi trình ký phải viết tay bổ sung, sai quy cách.
   *
   * Dùng `stack` + `unbreakable` để khối này KHÔNG bị cắt hoặc tách sang trang khác khi bảng
   * dài nhiều trang — đây chính là lỗi "thiếu phần cuối trang" cần sửa.
   */
  content.push({
    unbreakable: true,
    margin: [20, 18, 0, 0],
    columns: [
      {
        width: '50%',
        stack: [
          { text: 'Nơi nhận:', bold: true, italics: true, fontSize: 10 },
          { text: '- Ban Giám đốc;', fontSize: 10, margin: [8, 1, 0, 0] },
          { text: '- Các khoa, phòng;', fontSize: 10, margin: [8, 0, 0, 0] },
          { text: '- Lưu: VT.', fontSize: 10, margin: [8, 0, 0, 0] },
        ],
      },
      {
        width: '50%',
        stack: [
          { text: (header.signerTitle || 'GIÁM ĐỐC').toUpperCase(), bold: true, alignment: 'center', fontSize: 12 },
          // Khoảng trống để ký và đóng dấu — chiều cao cố định để giữ chỗ như văn bản giấy.
          { text: '', margin: [0, 42, 0, 0] },
          ...(header.signerName ? [{ text: header.signerName, bold: true, alignment: 'center', fontSize: 12 }] : []),
        ],
      },
    ],
  });

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [36, 28, 36, 30],
    defaultStyle: { font: 'TimesNewRoman', fontSize: 11, lineHeight: 1.05 },
    info: { title: `Danh sách bác sĩ khám bệnh ${dmyy(period.startDate)} - ${dmyy(period.endDate)}` },
    content,
  };
}
