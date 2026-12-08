import { BadRequestException, Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CurrentUser } from './auth/current-user.decorator';
import { InventoryService } from './inventory.service';

const MAX_STOCK_IDS = 100;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;
const MAX_TASK_ID_LENGTH = 100;

@UseGuards(JwtAuthGuard)
@Controller('api/v1/parts')
export class PartsController {
  constructor(private inventory: InventoryService) {}

  // Searching the whole Inventory catalog is limited to the roles that build PM plans.
  @Get('search')
  async search(@Query('q') q: string, @Query('limit') limit: string, @CurrentUser() user: any) {
    if (!['admin', 'manager', 'engineer'].includes(user.baseRole)) {
      throw new ForbiddenException('Only admin, manager or engineer can search spare parts');
    }
    const term = (q ?? '').trim();
    if (!term) return { available: true, parts: [] };
    const parsed = Number.parseInt(limit, 10);
    const size = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), MAX_SEARCH_LIMIT) : DEFAULT_SEARCH_LIMIT;
    return this.inventory.searchParts(term, size);
  }

  @Get('stock')
  async stock(@Query('ids') ids: string) {
    return this.inventory.getStock(this.parseIds(ids));
  }

  // Read-only: CMMS never deducts stock. Inventory reduces it once when the part is issued.
  @Get('usage')
  async usage(@Query('taskId') taskId: string) {
    const id = (taskId ?? '').trim();
    if (!id || id.length > MAX_TASK_ID_LENGTH) throw new BadRequestException('taskId is required');
    return this.inventory.getPartUsage(id);
  }

  private parseIds(raw: string | undefined): number[] {
    const tokens = (raw ?? '').split(',').map((t) => t.trim()).filter(Boolean);
    if (tokens.length === 0) throw new BadRequestException('ids is required');
    if (tokens.length > MAX_STOCK_IDS) throw new BadRequestException(`At most ${MAX_STOCK_IDS} ids are allowed`);
    const ids = tokens.map((t) => (/^\d+$/.test(t) ? Number(t) : NaN));
    if (ids.some((id) => !Number.isInteger(id) || id > 2147483647)) {
      throw new BadRequestException('ids must be comma-separated integers');
    }
    return [...new Set(ids)];
  }
}
