/** Gọi dịch vụ nhận diện khuôn mặt chạy cạnh phần mềm. Dịch vụ chỉ tính toán, không lưu gì. */
export const VECTOR = 512;
/** Ảnh hỏng, không thấy mặt: thử lại được. Giả mạo: tính là một lần sai. */
export type FaceCheck = { ok: true; vector: number[] } | { ok: false; why: 'NO_FACE' | 'FAKE'; detail: string };
export class EngineDown extends Error {}

export class FaceEngine {
  private readonly url: string; private readonly key: string; private seen = { at: 0, ok: false };
  constructor(url: string, key: string) { this.url = url; this.key = key; }
  private async post(path: string, image: string): Promise<{ status: number; data: Record<string, unknown> }> {
    if (!this.url) throw new EngineDown('Chưa khai địa chỉ dịch vụ nhận diện (NHAN_DIEN_URL)');
    let r: Response;
    try { r = await fetch(`${this.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ai-service-key': this.key }, body: JSON.stringify({ image_base64: image }), signal: AbortSignal.timeout(20_000) }); }
    catch (e) { throw new EngineDown(`Không gọi được dịch vụ nhận diện: ${(e as Error).message}`); }
    if (r.status === 401 || r.status >= 500) throw new EngineDown(`Dịch vụ nhận diện trả lời ${r.status}`);
    return { status: r.status, data: await r.json().catch(() => ({})) as Record<string, unknown> };
  }
  private vector(d: Record<string, unknown>): number[] | null {
    const v = d['embedding']; return d['success'] === true && Array.isArray(v) && v.length === VECTOR && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? v as number[] : null;
  }
  /** Có đúng người thật đứng trước camera không, và đặc trưng khuôn mặt của người đó. */
  async check(image: string): Promise<FaceCheck> {
    const { data } = await this.post('/api/ai/verify-and-extract', image), v = this.vector(data);
    if (data['is_live'] === true && v) return { ok: true, vector: v };
    const kind = String(data['spoof_type'] ?? ''), detail = String(data['reason'] ?? '').slice(0, 200);
    return { ok: false, why: kind === 'PRINT_ATTACK' || kind === 'SCREEN_REPLAY' ? 'FAKE' : 'NO_FACE', detail };
  }
  async extract(image: string): Promise<number[] | null> { return this.vector((await this.post('/api/ai/extract-embedding', image)).data); }
  /** Hỏi lại nhiều nhất 15 giây một lần để trang theo dõi mở nhanh. */
  async ready(): Promise<boolean> {
    if (Date.now() - this.seen.at > 15_000) this.seen = { at: Date.now(), ok: !!this.url && await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false) };
    return this.seen.ok;
  }
}
