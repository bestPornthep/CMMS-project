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
  const build = (found: { id: string; title: string; status: string } | null) => {
    const prisma: any = { pmTask: { findUnique: jest.fn().mockResolvedValue(found), findMany: jest.fn() }, asset: { findMany: jest.fn() } };
    return { controller: new PmTaskLookupController(prisma), prisma };
  };

  it('returns the task id, title and status when it exists, and asks for nothing else', async () => {
    const { controller, prisma } = build({ id: 'PM-THC-P1-01-1m-01', title: 'Monthly check', status: 'Done' });
    await expect(controller.lookup(' PM-THC-P1-01-1m-01 ')).resolves.toEqual({
      exists: true, taskId: 'PM-THC-P1-01-1m-01', title: 'Monthly check', status: 'Done',
    });
    expect(prisma.pmTask.findUnique).toHaveBeenCalledWith({
      where: { id: 'PM-THC-P1-01-1m-01' }, select: { id: true, title: true, status: true },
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

  describe('search', () => {
    const row = { id: 'PM-THC-P1-01-1m-01', title: 'Thermal Chamber TC-1', status: 'Pending', assetId: 'A1', nextDueDate: new Date('2026-12-10T00:00:00Z') };

    it('returns open tasks with the machine name and due date, nearest due first', async () => {
      const { controller, prisma } = build(null);
      prisma.pmTask.findMany.mockResolvedValue([row]);
      prisma.asset.findMany.mockResolvedValue([{ id: 'A1', name: 'TC-1' }]);
      await expect(controller.search(' thermal ', undefined)).resolves.toEqual({
        tasks: [{ taskId: 'PM-THC-P1-01-1m-01', title: 'Thermal Chamber TC-1', status: 'Pending', machine: 'TC-1', dueDate: '2026-12-10' }],
      });
      expect(prisma.pmTask.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { status: { notIn: ['Done', 'Cancelled'] }, OR: [{ id: { contains: 'thermal' } }, { title: { contains: 'thermal' } }] },
        orderBy: [{ nextDueDate: 'asc' }, { id: 'asc' }],
        take: 20,
      }));
    });

    it('falls back to the asset id when the asset is unknown', async () => {
      const { controller, prisma } = build(null);
      prisma.pmTask.findMany.mockResolvedValue([row]);
      prisma.asset.findMany.mockResolvedValue([]);
      const res = await controller.search('PM', undefined);
      expect(res.tasks[0].machine).toBe('A1');
    });

    it.each([[undefined], [''], [' a '], ['x'.repeat(101)]])('does not query for the search text %p', async (q) => {
      const { controller, prisma } = build(null);
      await expect(controller.search(q as any, undefined)).resolves.toEqual({ tasks: [] });
      expect(prisma.pmTask.findMany).not.toHaveBeenCalled();
    });

    it.each([['5', 5], ['500', 50], ['0', 20], ['abc', 20], [undefined, 20]])('limit %p becomes %p', async (limit, expected) => {
      const { controller, prisma } = build(null);
      prisma.pmTask.findMany.mockResolvedValue([]);
      await controller.search('PM', limit as any);
      expect(prisma.pmTask.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: expected }));
      expect(prisma.asset.findMany).not.toHaveBeenCalled();
    });
  });
});
