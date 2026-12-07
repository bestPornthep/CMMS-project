import { Injectable, Logger, BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from './prisma.service';
import { CmmsService } from './cmms.service';
import { MailService } from './mail.service';

const DAY_MS = 86_400_000;
const MAX_CYCLES_PER_CALL = 1_000_000;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const newKey = () => `ck_${randomBytes(24).toString('hex')}`;

@Injectable()
export class CycleCountersService {
  private readonly logger = new Logger(CycleCountersService.name);
  private readonly hits = new Map<number, number[]>();

  constructor(
    private prisma: PrismaService,
    private cmms: CmmsService,
    private mail: MailService,
  ) {}

  // ── Access ────────────────────────────────────────────────────────────────

  private async assertCanManage(user: any, assetId: string) {
    if (user.baseRole === 'admin' || user.baseRole === 'manager') return;
    if (user.baseRole !== 'engineer') {
      throw new ForbiddenException('Only engineers, managers or admins can manage cycle alerts');
    }
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException(`Machine ${assetId} not found`);
    const owned: string[] = user.ownedProducts ?? [];
    if (!owned.includes('*') && !owned.includes(asset.location)) {
      throw new ForbiddenException(`You do not own the customer of machine ${assetId}`);
    }
  }

  private async getCounter(id: number) {
    const counter = await this.prisma.cycleCounter.findUnique({ where: { id } });
    if (!counter) throw new NotFoundException(`Cycle counter ${id} not found`);
    return counter;
  }

  private async getManaged(user: any, id: number) {
    const counter = await this.getCounter(id);
    await this.assertCanManage(user, counter.assetId);
    return counter;
  }

  private present(c: any, last7: number) {
    const { apiKeyHash, ...rest } = c;
    const remaining = Math.max(0, c.limitCycles - c.currentCount);
    const perDay = last7 / 7;
    return {
      ...rest,
      percent: Math.min(100, Math.round((c.currentCount / c.limitCycles) * 1000) / 10),
      cyclesLast7Days: last7,
      estimatedDaysLeft: remaining === 0 ? 0 : perDay > 0 ? Math.ceil(remaining / perDay) : null,
    };
  }

  private validateConfig(b: any, partial = false) {
    const out: any = {};
    if (!partial || b.partName !== undefined) {
      if (!String(b.partName ?? '').trim()) throw new BadRequestException('partName is required');
      out.partName = String(b.partName).trim();
    }
    if (!partial || b.limitCycles !== undefined) {
      const n = Number(b.limitCycles);
      if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('limitCycles must be a positive integer');
      out.limitCycles = n;
    }
    if (b.alertPercent !== undefined) {
      const n = Number(b.alertPercent);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw new BadRequestException('alertPercent must be 1-100');
      out.alertPercent = n;
    }
    if (b.unit !== undefined) out.unit = String(b.unit).trim() || 'cycles';
    if (b.logKeyword !== undefined) out.logKeyword = String(b.logKeyword ?? '').trim() || null;
    if (b.logCyclesPerMatch !== undefined) {
      const n = Number(b.logCyclesPerMatch);
      if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('logCyclesPerMatch must be a positive integer');
      out.logCyclesPerMatch = n;
    }
    if (b.isActive !== undefined) out.isActive = !!b.isActive;
    return out;
  }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async list(assetId?: string) {
    const counters = await this.prisma.cycleCounter.findMany({
      where: assetId ? { assetId } : {},
      orderBy: [{ assetId: 'asc' }, { partName: 'asc' }],
    });
    const since = new Date(Date.now() - 7 * DAY_MS);
    const events = counters.length
      ? await this.prisma.cycleEvent.findMany({
          where: { counterId: { in: counters.map((c) => c.id) }, createdAt: { gte: since } },
          select: { counterId: true, delta: true },
        })
      : [];
    const sums = new Map<number, number>();
    for (const e of events) sums.set(e.counterId, (sums.get(e.counterId) ?? 0) + e.delta);
    return counters.map((c) => this.present(c, sums.get(c.id) ?? 0));
  }

  async create(user: any, body: any) {
    const assetId = String(body.assetId ?? '');
    if (!assetId) throw new BadRequestException('assetId is required');
    await this.assertCanManage(user, assetId);
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException(`Machine ${assetId} not found`);

    const cfg = this.validateConfig(body);
    let ownerId = user.employeeId;
    if (body.ownerId && body.ownerId !== user.employeeId) {
      if (!['admin', 'manager'].includes(user.baseRole)) {
        throw new ForbiddenException('Only managers or admins can assign another owner');
      }
      const owner = await this.prisma.user.findUnique({ where: { employeeId: body.ownerId } });
      if (!owner) throw new BadRequestException(`Owner ${body.ownerId} not found`);
      ownerId = body.ownerId;
    }

    const apiKey = newKey();
    const created = await this.prisma.cycleCounter.create({
      data: { ...cfg, assetId, ownerId, apiKeyHash: hashKey(apiKey) },
    });
    await this.audit(user, 'Cycle counter created', created, asset.location, [
      `${created.partName}: limit ${created.limitCycles}, alert at ${created.alertPercent}%`,
    ]);
    return { ...this.present(created, 0), apiKey };
  }

  async update(user: any, id: number, body: any) {
    const counter = await this.getManaged(user, id);
    const data = this.validateConfig(body, true);
    if (body.ownerId !== undefined && body.ownerId !== counter.ownerId) {
      if (!['admin', 'manager'].includes(user.baseRole)) {
        throw new ForbiddenException('Only managers or admins can change the owner');
      }
      const owner = await this.prisma.user.findUnique({ where: { employeeId: body.ownerId } });
      if (!owner) throw new BadRequestException(`Owner ${body.ownerId} not found`);
      data.ownerId = body.ownerId;
    }
    // A new limit or threshold may put the count back below it: re-arm the alerts.
    if (data.limitCycles !== undefined || data.alertPercent !== undefined) {
      const limit = data.limitCycles ?? counter.limitCycles;
      const pct = data.alertPercent ?? counter.alertPercent;
      if (counter.currentCount < (limit * pct) / 100) data.warnedAt = null;
      if (counter.currentCount < limit) data.limitReachedAt = null;
    }
    const updated = await this.prisma.cycleCounter.update({ where: { id }, data });
    await this.audit(user, 'Cycle counter updated', updated, null, Object.keys(data).map((k) => `${k} changed`));
    return this.present(updated, 0);
  }

  async remove(user: any, id: number) {
    const counter = await this.getManaged(user, id);
    await this.prisma.cycleCounter.delete({ where: { id } });
    await this.audit(user, 'Cycle counter deleted', counter, null, []);
    return { deleted: true };
  }

  async regenerateKey(user: any, id: number) {
    const counter = await this.getManaged(user, id);
    const apiKey = newKey();
    await this.prisma.cycleCounter.update({ where: { id }, data: { apiKeyHash: hashKey(apiKey) } });
    await this.audit(user, 'Cycle counter API key regenerated', counter, null, []);
    return { apiKey };
  }

  async reset(user: any, id: number, note?: string) {
    const counter = await this.getManaged(user, id);
    await this.prisma.$transaction([
      this.prisma.cycleReset.create({
        data: { counterId: id, countAtReset: counter.currentCount, resetBy: user.employeeId, note: note?.slice(0, 300) },
      }),
      this.prisma.cycleCounter.update({
        where: { id },
        data: { currentCount: 0, warnedAt: null, limitReachedAt: null },
      }),
    ]);
    await this.audit(user, 'Cycle counter reset', counter, null, [`Count ${counter.currentCount} → 0`]);
    return { reset: true };
  }

  async history(id: number) {
    await this.getCounter(id);
    const [events, resets] = await Promise.all([
      this.prisma.cycleEvent.findMany({ where: { counterId: id }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.cycleReset.findMany({ where: { counterId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return { events, resets };
  }

  // ── Counting ──────────────────────────────────────────────────────────────

  async manualAdd(user: any, id: number, body: any) {
    const counter = await this.getManaged(user, id);
    const cycles = Number(body.cycles);
    if (!Number.isInteger(cycles) || cycles === 0 || Math.abs(cycles) > MAX_CYCLES_PER_CALL) {
      throw new BadRequestException('cycles must be a non-zero integer');
    }
    return this.applyDelta(counter, cycles, 'manual', { note: body.note, createdBy: user.employeeId });
  }

  async ingest(id: number, apiKey: string | undefined, body: any) {
    const counter = await this.prisma.cycleCounter.findUnique({ where: { id } });
    const given = Buffer.from(hashKey(apiKey ?? ''));
    const expected = Buffer.from(counter?.apiKeyHash ?? '0'.repeat(64));
    if (!counter || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Invalid API key');
    }
    if (!counter.isActive) throw new ForbiddenException('Counter is inactive');
    this.throttle(id);

    const cycles = Number(body?.cycles ?? 1);
    if (!Number.isInteger(cycles) || cycles <= 0 || cycles > MAX_CYCLES_PER_CALL) {
      throw new BadRequestException('cycles must be a positive integer');
    }
    const eventId = body?.eventId ? String(body.eventId).slice(0, 100) : undefined;
    if (eventId) {
      const dup = await this.prisma.cycleEvent.findFirst({
        where: { counterId: id, externalId: eventId },
        select: { id: true },
      });
      if (dup) return { duplicate: true, currentCount: counter.currentCount };
    }
    return this.applyDelta(counter, cycles, 'api', { externalId: eventId });
  }

  private throttle(id: number) {
    const now = Date.now();
    const recent = (this.hits.get(id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 120) throw new BadRequestException('Rate limit exceeded (120 calls/min per part)');
    recent.push(now);
    this.hits.set(id, recent);
  }

  // ── Log files ─────────────────────────────────────────────────────────────

  private countLog(counter: any, content: string) {
    const lines = content.split(/\r?\n/).filter((l) => l.trim() !== '');
    const kw = counter.logKeyword?.toLowerCase();
    const matches = kw ? lines.filter((l) => l.toLowerCase().includes(kw)).length : lines.length;
    return { matches, cycles: matches * counter.logCyclesPerMatch };
  }

  private fileHash(content: string) {
    return `log:${createHash('sha256').update(content).digest('hex')}`;
  }

  async logPreview(user: any, id: number, body: any) {
    const counter = await this.getManaged(user, id);
    const content = String(body?.content ?? '');
    if (!content.trim()) throw new BadRequestException('Log file is empty');
    const hash = this.fileHash(content);
    const dup = await this.prisma.cycleEvent.findFirst({
      where: { counterId: id, externalId: hash },
      select: { id: true },
    });
    return { ...this.countLog(counter, content), alreadyImported: !!dup };
  }

  async logConfirm(user: any, id: number, body: any) {
    const counter = await this.getManaged(user, id);
    const content = String(body?.content ?? '');
    const hash = this.fileHash(content);
    const dup = await this.prisma.cycleEvent.findFirst({
      where: { counterId: id, externalId: hash },
      select: { id: true },
    });
    if (dup) throw new BadRequestException('This log file was already imported');
    const { cycles } = this.countLog(counter, content);
    if (cycles <= 0) throw new BadRequestException('No cycles found in this log file');
    return this.applyDelta(counter, cycles, 'log', {
      externalId: hash,
      note: String(body?.fileName ?? '').slice(0, 300) || undefined,
      createdBy: user.employeeId,
    });
  }

  // ── Core: add cycles + fire alerts ────────────────────────────────────────

  private async applyDelta(
    counter: any,
    delta: number,
    source: 'api' | 'log' | 'manual',
    meta: { externalId?: string; note?: string; createdBy?: string },
  ) {
    const [, updated] = await this.prisma.$transaction([
      this.prisma.cycleEvent.create({
        data: { counterId: counter.id, delta, source, externalId: meta.externalId, note: meta.note, createdBy: meta.createdBy },
      }),
      this.prisma.cycleCounter.update({
        where: { id: counter.id },
        data: { currentCount: { increment: delta } },
      }),
    ]);
    await this.checkThresholds(updated);
    return { currentCount: updated.currentCount, percent: Math.round((updated.currentCount / updated.limitCycles) * 1000) / 10 };
  }

  private async checkThresholds(c: any) {
    const warnAt = (c.limitCycles * c.alertPercent) / 100;
    const reached = c.currentCount >= c.limitCycles;
    const warn = c.currentCount >= warnAt;

    if (reached && !c.limitReachedAt) {
      await this.prisma.cycleCounter.update({
        where: { id: c.id },
        data: { limitReachedAt: new Date(), warnedAt: c.warnedAt ?? new Date() },
      });
      await this.notify(c, 'cycle_limit', `Replace now: ${c.partName} on ${c.assetId} reached its limit`);
    } else if (warn && !reached && !c.warnedAt) {
      await this.prisma.cycleCounter.update({ where: { id: c.id }, data: { warnedAt: new Date() } });
      await this.notify(c, 'cycle_warning', `${c.partName} on ${c.assetId} is at ${c.alertPercent}% of its cycle limit`);
    }
  }

  private async notify(c: any, type: string, title: string) {
    const managers = await this.prisma.user.findMany({
      where: { baseRole: 'manager', isActive: true },
      select: { employeeId: true, email: true },
    });
    const owner = await this.prisma.user.findUnique({
      where: { employeeId: c.ownerId },
      select: { employeeId: true, email: true },
    });
    const recipients = new Map<string, string | null>();
    if (owner) recipients.set(owner.employeeId, owner.email);
    for (const m of managers) recipients.set(m.employeeId, m.email);

    const message = `${c.currentCount.toLocaleString('en-US')} / ${c.limitCycles.toLocaleString('en-US')} ${c.unit}`;
    await this.prisma.notification.createMany({
      data: [...recipients.keys()].map((userId) => ({ userId, type, title, message, link: '/cycle-alerts' })),
    });
    const emails = [...new Set([...recipients.values()].filter((e): e is string => !!e))];
    await this.mail.send(emails, `[CMMS] ${title}`, `${title}\n\nCount: ${message}\nMachine: ${c.assetId}\nPart: ${c.partName}`);
  }

  private audit(user: any, action: string, c: any, productId: string | null, changes: string[]) {
    return this.cmms
      .logAction(action, { id: user.employeeId, name: user.name }, { id: String(c.assetId), name: c.partName, isUser: false }, productId, 'data', 'All', changes)
      .catch((e) => this.logger.warn(`Audit log failed: ${e.message}`));
  }
}
