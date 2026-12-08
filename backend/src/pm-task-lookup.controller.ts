import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { InboundApiKeyGuard } from './auth/inbound-api-key.guard';
import { PrismaService } from './prisma.service';

const MAX_TASK_ID_LENGTH = 100;

// Read-only check used by Inventory to catch a mistyped PM task id before it is saved as a reference number.
@UseGuards(InboundApiKeyGuard)
@Controller('api/v1/pm-tasks/lookup')
export class PmTaskLookupController {
  constructor(private prisma: PrismaService) {}

  @Get(':id')
  async lookup(@Param('id') id: string) {
    const taskId = id.trim();
    if (!taskId || taskId.length > MAX_TASK_ID_LENGTH) return { exists: false };
    const task = await this.prisma.pmTask.findUnique({ where: { id: taskId }, select: { id: true, title: true } });
    return task ? { exists: true, taskId: task.id, title: task.title } : { exists: false };
  }
}
