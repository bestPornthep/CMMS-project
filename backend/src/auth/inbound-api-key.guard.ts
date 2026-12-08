import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Lets the Inventory system call read-only lookup endpoints server-to-server.
 * The key comes from INVENTORY_INBOUND_API_KEY; when it is missing or empty every call is refused.
 */
@Injectable()
export class InboundApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = (process.env.INVENTORY_INBOUND_API_KEY ?? '').trim();
    const given = context.switchToHttp().getRequest().headers['x-api-key'];
    // Hashing first makes both sides the same length so timingSafeEqual never throws or leaks the length.
    if (!expected || typeof given !== 'string' || !timingSafeEqual(digest(given), digest(expected))) {
      throw new UnauthorizedException('Invalid API key');
    }
    return true;
  }
}
