import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { InboundApiKeyGuard } from './auth/inbound-api-key.guard';
import { PmTaskLookupController } from './pm-task-lookup.controller';

describe('InboundApiKeyGuard', () => {
  const guard = new InboundApiKeyGuard();
  const ctx = (headers: Record<string, unknown>) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

  afterEach(() => {
    delete process.env.INVENTORY_INBOUND_API_KEY;
  });

  it('accepts the configured key', () => {
    process.env.INVENTORY_INBOUND_API_KEY = 'secret';
    expect(guard.canActivate(ctx({ 'x-api-key': 'secret' }))).toBe(true);
  });

  it.each([
    ['a wrong key', { 'x-api-key': 'nope' }],
    ['a key of a different length', { 'x-api-key': 'secret-and-more' }],
    ['no header', {}],
    ['a repeated header', { 'x-api-key': ['secret', 'secret'] }],
  ])('refuses %s', (_name, headers) => {
    process.env.INVENTORY_INBOUND_API_KEY = 'secret';
    expect(() => guard.canActivate(ctx(headers))).toThrow(UnauthorizedException);
  });

  it('refuses everything when no key is configured, even an empty one', () => {
    expect(() => guard.canActivate(ctx({ 'x-api-key': '' }))).toThrow(UnauthorizedException);
    process.env.INVENTORY_INBOUND_API_KEY = '   ';
    expect(() => guard.canActivate(ctx({ 'x-api-key': '' }))).toThrow(UnauthorizedException);
  });
});

describe('PmTaskLookupController', () => {
  const build = (found: { id: string; title: string } | null) => {
    const prisma: any = { pmTask: { findUnique: jest.fn().mockResolvedValue(found) } };
    return { controller: new PmTaskLookupController(prisma), prisma };
  };

  it('returns the task id and title when it exists, and asks for nothing else', async () => {
    const { controller, prisma } = build({ id: 'PM-THC-P1-01-1m-01', title: 'Monthly check' });
    await expect(controller.lookup(' PM-THC-P1-01-1m-01 ')).resolves.toEqual({
      exists: true, taskId: 'PM-THC-P1-01-1m-01', title: 'Monthly check',
    });
    expect(prisma.pmTask.findUnique).toHaveBeenCalledWith({
      where: { id: 'PM-THC-P1-01-1m-01' }, select: { id: true, title: true },
    });
  });

  it('answers exists:false for an unknown id instead of an error', async () => {
    const { controller } = build(null);
    await expect(controller.lookup('PM-TYPO')).resolves.toEqual({ exists: false });
  });

  it('does not query the database for a blank or oversized id', async () => {
    const { controller, prisma } = build(null);
    await expect(controller.lookup('   ')).resolves.toEqual({ exists: false });
    await expect(controller.lookup('x'.repeat(101))).resolves.toEqual({ exists: false });
    expect(prisma.pmTask.findUnique).not.toHaveBeenCalled();
  });
});
