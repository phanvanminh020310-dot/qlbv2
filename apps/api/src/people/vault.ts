/** Két khuôn mặt: mã hoá AES-256-GCM bằng khoá riêng của máy chủ (KHOA_KHUON_MAT), không lưu trong cơ sở dữ liệu. */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

export class FaceVault {
  private readonly key: Buffer;
  constructor(secret: string) {
    if (secret.length < 32) throw new Error('KHOA_KHUON_MAT cần ít nhất 32 ký tự');
    this.key = scryptSync(secret, 'qlbs-khuon-mat-v1', 32);
  }
  /** Gắn dữ liệu với đúng người: chép khuôn mặt của người này sang dòng của người khác thì không mở được. */
  seal(data: Buffer, personId: number, kind: 'photo' | 'vector'): Buffer {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key, iv).setAAD(Buffer.from(`${kind}:${personId}`));
    const body = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), body]);
  }
  open(data: Buffer, personId: number, kind: 'photo' | 'vector'): Buffer {
    if (data[0] !== 1 || data.length < 30) throw new Error('Dữ liệu khuôn mặt không đúng định dạng');
    const d = createDecipheriv('aes-256-gcm', this.key, data.subarray(1, 13)).setAAD(Buffer.from(`${kind}:${personId}`)).setAuthTag(data.subarray(13, 29));
    return Buffer.concat([d.update(data.subarray(29)), d.final()]);
  }
}
/** Đặc trưng lưu dạng số thực 32 bit: nhỏ hơn dạng chữ gần 5 lần, đủ độ chính xác vì mô hình cũng tính bằng 32 bit. */
export const packVector = (v: number[]) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };
export const unpackVector = (b: Buffer) => Array.from({ length: b.length / 4 }, (_, i) => b.readFloatLE(i * 4));
export function similarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; x += a[i]! ** 2; y += b[i]! ** 2; }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}
