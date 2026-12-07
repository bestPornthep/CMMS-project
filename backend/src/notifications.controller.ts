import { Controller, Get, Post, Param, UseGuards, ParseIntPipe } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CurrentUser } from './auth/current-user.decorator';

@UseGuards(JwtAuthGuard)
@Controller('api/v1/notifications')
export class NotificationsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  mine(@CurrentUser() user: any) {
    return this.prisma.notification.findMany({
      where: { userId: user.employeeId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  @Post('read-all')
  async readAll(@CurrentUser() user: any) {
    await this.prisma.notification.updateMany({
      where: { userId: user.employeeId, isRead: false },
      data: { isRead: true },
    });
    return { ok: true };
  }

  @Post(':id/read')
  async read(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: any) {
    await this.prisma.notification.updateMany({
      where: { id, userId: user.employeeId },
      data: { isRead: true },
    });
    return { ok: true };
  }
}
