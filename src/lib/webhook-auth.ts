import { createHash, timingSafeEqual } from 'node:crypto';

export function isWebhookRequestAuthorized(
  request: Request,
  secret = process.env.WEBHOOK_SECRET
): boolean {
  const providedSecret = request.headers.get('x-webhook-secret');
  if (!secret || !providedSecret) return false;

  const expectedHash = createHash('sha256').update(secret).digest();
  const providedHash = createHash('sha256').update(providedSecret).digest();
  return timingSafeEqual(expectedHash, providedHash);
}
