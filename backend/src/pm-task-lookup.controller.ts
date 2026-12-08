import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { InboundApiKeyGuard } from './auth/inbound-api-key.guard';
import { PrismaService } from './prisma.service';

const MAX_TASK_ID_LENGTH = 100;
const MIN_SEARCH_LENGTH = 2;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;
// Tasks in these statuses can no longer take new parts.
const CLOSED_STATUSES = ['Done', 'Cancelled'];

// Read-only endpoints used by Inventory to check or pick a PM task id before it is saved as a reference number.
@UseGuards(InboundApiKeyGuard)
@Controller('api/v1/pm-tasks')
export class PmTaskLookupController {
  constructor(private prisma: PrismaService) {}

  @Get('search')
  async search(@Query('q') q?: string, @Query('limit') limit?: string) {
    const text = typeof q === 'string' ? q.trim() : '';
    if (text.length < MIN_SEARCH_LENGTH || text.length > MAX_TASK_ID_LENGTH) return { tasks: [] };

    const parsed = Number.parseInt(String(limit ?? ''), 10);
    const take = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, MAX_SEARCH_LIMIT) : DEFAULT_SEARCH_LIMIT;

    const tasks = await this.prisma.pmTask.findMany({
      where: {
        status: { notIn: CLOSED_STATUSES },
        OR: [{ id: { contains: text } }, { title: { contains: text } }],
      },
      select: { id: true, title: true, status: true, assetId: true, nextDueDate: true },
      orderBy: [{ nextDueDate: 'asc' }, { id: 'asc' }],
      take,
    });

    const assetIds = [...new Set(tasks.map((t) => t.assetId))];
    const assets = assetIds.length
      ? await this.prisma.asset.findMany({ where: { id: { in: assetIds } }, select: { id: true, name: true } })
      : [];
    const assetNames = new Map(assets.map((a) => [a.id, a.name]));

    return {
      tasks: tasks.map((t) => ({
        taskId: t.id,
        title: t.title,
        status: t.status,
        machine: assetNames.get(t.assetId) ?? t.assetId,
        dueDate: t.nextDueDate.toISOString().slice(0, 10),
      })),
    };
  }

  @Get('lookup/:id')
  async lookup(@Param('id') id: string) {
    const taskId = id.trim();
    if (!taskId || taskId.length > MAX_TASK_ID_LENGTH) return { exists: false };
    const task = await this.prisma.pmTask.findUnique({
      where: { id: taskId },
      select: { id: true, title: true, status: true },
    });
    return task ? { exists: true, taskId: task.id, title: task.title, status: task.status } : { exists: false };
  }
}
