import { ForbiddenException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { CycleCountersService } from './cycle-counters.service';

const KEY = 'ck_secret';
const hash = createHash('sha256').update(KEY).digest('hex');

function build(counterOverrides: any = {}) {
  const counter: any = {
    id: 1, assetId: 'M1', partName: 'O-ring', unit: 'cycles', limitCycles: 100, alertPercent: 90,
    currentCount: 0, ownerId: 'E1', apiKeyHash: hash, logKeyword: null, logCyclesPerMatch: 1,
    warnedAt: null, limitReachedAt: null, isActive: true, ...counterOverrides,
  };
  const prisma: any = {
    cycleCounter: {
      findUnique: jest.fn().mockResolvedValue(counter),
      update: jest.fn().mockImplementation(({ data }) => {
        if (data.currentCount?.increment) counter.currentCount += data.currentCount.increment;
        if (data.warnedAt) counter.warnedAt = data.warnedAt;
        if (data.limitReachedAt) counter.limitReachedAt = data.limitReachedAt;
        return Promise.resolve({ ...counter });
      }),
    },
    cycleEvent: { create: jest.fn().mockResolvedValue({}), findFirst: jest.fn().mockResolvedValue(null) },
    asset: { findUnique: jest.fn().mockResolvedValue({ id: 'M1', location: 'P1' }) },
    user: {
      findUnique: jest.fn().mockResolvedValue({ employeeId: 'E1', email: 'e@x.com' }),
      findMany: jest.fn().mockResolvedValue([{ employeeId: 'M9', email: 'm@x.com' }]),
    },
    notification: { createMany: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn().mockImplementation((ops: Promise<any>[]) => Promise.all(ops)),
  };
  const mail = { send: jest.fn().mockResolvedValue(true) };
  const svc = new CycleCountersService(prisma, { logAction: jest.fn() } as any, mail as any);
  return { svc, prisma, mail, counter };
}

describe('CycleCountersService', () => {
  it('rejects a wrong API key', async () => {
    const { svc } = build();
    await expect(svc.ingest(1, 'nope', { cycles: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('warns once when crossing the alert percent, notifying owner and managers', async () => {
    const { svc, prisma, mail } = build({ currentCount: 85 });
    await svc.ingest(1, KEY, { cycles: 5 });
    expect(prisma.notification.createMany.mock.calls[0][0].data.map((n: any) => n.userId).sort()).toEqual(['E1', 'M9']);
    expect(mail.send).toHaveBeenCalledWith(['e@x.com', 'm@x.com'], expect.stringContaining('90%'), expect.any(String));
    // already warned: no second alert
    await svc.ingest(1, KEY, { cycles: 1 });
    expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);
  });

  it('fires the limit alert when the count reaches the limit', async () => {
    const { svc, mail } = build({ currentCount: 99, warnedAt: new Date() });
    await svc.ingest(1, KEY, { cycles: 1 });
    expect(mail.send).toHaveBeenCalledWith(expect.any(Array), expect.stringContaining('reached its limit'), expect.any(String));
  });

  it('ignores a repeated eventId', async () => {
    const { svc, prisma } = build();
    prisma.cycleEvent.findFirst.mockResolvedValue({ id: 5 });
    const res: any = await svc.ingest(1, KEY, { cycles: 3, eventId: 'abc' });
    expect(res.duplicate).toBe(true);
    expect(prisma.cycleEvent.create).not.toHaveBeenCalled();
  });

  it('rejects non-positive cycle counts', async () => {
    const { svc } = build();
    await expect(svc.ingest(1, KEY, { cycles: -2 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets an engineer manage only machines of owned customers; technician never', async () => {
    const { svc } = build();
    const eng = { baseRole: 'engineer', employeeId: 'E1', ownedProducts: ['P2'] };
    await expect(svc.reset(eng, 1)).rejects.toBeInstanceOf(ForbiddenException);
    const tech = { baseRole: 'technician', employeeId: 'T1', ownedProducts: [] };
    await expect(svc.reset(tech, 1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('counts log lines by keyword times cycles-per-match and blocks re-import', async () => {
    const { svc, prisma } = build({ logKeyword: 'TEST', logCyclesPerMatch: 2 });
    const mgr = { baseRole: 'manager', employeeId: 'M9', ownedProducts: [] };
    const content = 'a TEST\nb\nTEST c\n';
    expect(await svc.logPreview(mgr, 1, { content })).toMatchObject({ matches: 2, cycles: 4, alreadyImported: false });
    prisma.cycleEvent.findFirst.mockResolvedValue({ id: 1 });
    await expect(svc.logConfirm(mgr, 1, { content })).rejects.toBeInstanceOf(BadRequestException);
  });
});
