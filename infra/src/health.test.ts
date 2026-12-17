import { describe, expect, it } from 'vitest';
import { handler } from './health';

describe('GET /health', () => {
  it('answers 200 with a JSON body', async () => {
    const res = await handler();
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(JSON.parse(res.body)).toEqual({ ok: true });
  });
});
