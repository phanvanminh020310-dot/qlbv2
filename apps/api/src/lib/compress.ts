import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { FastifyInstance } from 'fastify';

const br = promisify(brotliCompress), gz = promisify(gzip), SMALL = 1_400;
/** Nén dữ liệu JSON gửi về trình duyệt; tệp in, ảnh, Excel vốn đã nén nên để nguyên. */
export function registerCompress(app: FastifyInstance) {
  app.addHook('onSend', async (req, reply, body) => {
    if (typeof body !== 'string' || body.length < SMALL || reply.getHeader('content-encoding') || !String(reply.getHeader('content-type')).startsWith('application/json')) return body;
    reply.header('vary', 'Accept-Encoding'); const ok = String(req.headers['accept-encoding'] ?? ''), raw = Buffer.from(body);
    const out = /\bbr\b/.test(ok) ? await br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : /\bgzip\b/.test(ok) ? await gz(raw, { level: 5 }) : null;
    if (!out) return body; reply.header('content-encoding', /\bbr\b/.test(ok) ? 'br' : 'gzip'); reply.removeHeader('content-length'); return out;
  });
}
