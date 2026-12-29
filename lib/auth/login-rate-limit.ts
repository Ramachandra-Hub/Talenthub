import { NextResponse } from 'next/server';
import { clientIp, rateLimitInMemory } from '@/lib/rate-limit';
import { isStrictProduction } from '@/lib/production';

/** Brute-force protection on credential sign-in routes. */
export function guardLoginAttempt(
  request: Request,
  route: 'admin' | 'student',
  identifier?: string,
): NextResponse | null {
  const ip = clientIp(request);
  const idKey = String(identifier ?? '').replace(/\s+/g, '').toLowerCase().slice(0, 64) || '';
  // Campus labs share one public IP. 5,000 students logging in together must not trip a tiny IP cap.
  const perIp = rateLimitInMemory(`login:${route}:ip:${ip}`, isStrictProduction() ? 8000 : 8000, 60_000);
  if (!perIp.ok) {
    return NextResponse.json(
      { error: 'Too many login attempts. Wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': String(perIp.retryAfterSec) } },
    );
  }
  // The pre-parse check has no identifier; bucketing it would cap every student together.
  if (!idKey) return null;
  const perId = rateLimitInMemory(`login:${route}:id:${idKey}`, isStrictProduction() ? 8 : 20, 60_000);
  if (!perId.ok) {
    return NextResponse.json(
      { error: 'Too many login attempts for this account. Wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': String(perId.retryAfterSec) } },
    );
  }
  return null;
}
