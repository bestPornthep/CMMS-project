import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, ConflictException, ForbiddenException, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CurrentUser } from './auth/current-user.decorator';
import { CmmsService } from './cmms.service';

@UseGuards(JwtAuthGuard)
@Controller('api/v1/products')
export class ProductsController {
  constructor(private prisma: PrismaService, private cmms: CmmsService) {}

  private audit(user: any, action: string, product: { id: string; name: string }, changes: string[] = []) {
    return this.cmms.logAction(
      action,
      { id: user.employeeId, name: user.name },
      { id: product.id, name: product.name, isUser: false },
      product.id,
      'data',
      'All',
      changes,
    );
  }

  @Get()
  async getAll() {
    return this.prisma.product.findMany({
      orderBy: { id: 'asc' },
    });
  }

  @Post()
  async create(@Body() body: any, @CurrentUser() user: any) {
    if (!['admin', 'manager', 'engineer'].includes(user.baseRole)) {
      throw new ForbiddenException('Only admin, manager or engineer can create products');
    }

    const existing = await this.prisma.product.findUnique({
      where: { id: body.id },
    });
    if (existing) {
      throw new ConflictException(`Product with ID ${body.id} already exists`);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          id: body.id,
          name: body.name,
        },
      });

      await tx.userOwnedProduct.create({
        data: {
          employeeId: user.employeeId,
          productId: product.id,
        },
      });

      return product;
    });
    await this.audit(user, `Created customer ${created.id}`, created);
    return created;
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    this.assertAdmin(user);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new BadRequestException('Customer name is required');
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Customer ${id} not found`);
    const updated = await this.prisma.product.update({ where: { id }, data: { name } });
    if (existing.name !== name) {
      await this.audit(user, `Renamed customer ${id}`, updated, [`Name: "${existing.name}" → "${name}"`]);
    }
    return updated;
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: any) {
    this.assertAdmin(user);
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Customer ${id} not found`);

    const [assets, tasks, schedules, delegations] = await Promise.all([
      this.prisma.asset.count({ where: { location: id } }),
      this.prisma.pmTask.count({ where: { productId: id } }),
      this.prisma.pmSchedule.count({ where: { productId: id } }),
      this.prisma.delegation.count({ where: { productId: id } }),
    ]);
    if (assets + tasks + schedules + delegations > 0) {
      throw new ConflictException(`Customer ${id} is in use by machines, PM plans or delegations and cannot be deleted`);
    }

    await this.prisma.$transaction([
      this.prisma.userOwnedProduct.deleteMany({ where: { productId: id } }),
      this.prisma.product.delete({ where: { id } }),
    ]);
    await this.audit(user, `Deleted customer ${id}`, existing);
    return { success: true };
  }

  private assertAdmin(user: any) {
    if (user.baseRole !== 'admin') {
      throw new ForbiddenException('Only admin can manage customers');
    }
  }
}
