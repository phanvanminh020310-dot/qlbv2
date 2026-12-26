import type ExcelJS from 'exceljs';
/** Nội dung một ô Excel ở dạng chữ: công thức lấy kết quả, ngày thành yyyy-mm-dd. */
export const cellText = (v: ExcelJS.CellValue): string => { if (v == null) return ''; if (v instanceof Date) return v.toISOString().slice(0, 10); if (typeof v === 'object') return 'richText' in v ? v.richText.map((r) => r.text).join('') : 'result' in v ? cellText(v.result as ExcelJS.CellValue) : 'text' in v ? String(v.text) : ''; return String(v).trim(); };
