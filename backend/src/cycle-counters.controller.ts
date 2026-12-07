import { Controller, Get, Post, Patch, Delete, Param, Body, Query, Headers, UseGuards, ParseIntPipe } from '@nestjs/common';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CurrentUser } from './auth/current-user.decorator';
import { CycleCountersService } from './cycle-counters.service';

@Controller('api/v1/cycle-counters')
export class CycleCountersController {
  constructor(private svc: CycleCountersService) {}

  /** Machine-facing endpoint: authenticated by the part's X-Api-Key, not a JWT. */
  @Post(':id/events')
  ingest(@Param('id', ParseIntPipe) id: number, @Headers('x-api-key') apiKey: string, @Body() body: any) {
    return this.svc.ingest(id, apiKey, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  list(@Query('assetId') assetId?: string) {
    return this.svc.list(assetId);
  }

  @UseGuards(JwtAuthGuard)
  @Post()
  create(@Body() body: any, @CurrentUser() user: any) {
    return this.svc.create(user, body);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.update(user, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: any) {
    return this.svc.remove(user, id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/history')
  history(@Param('id', ParseIntPipe) id: number) {
    return this.svc.history(id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/reset')
  reset(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.reset(user, id, body?.note);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/regenerate-key')
  regenerateKey(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: any) {
    return this.svc.regenerateKey(user, id);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/manual')
  manual(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.manualAdd(user, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/log-preview')
  logPreview(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.logPreview(user, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/log-confirm')
  logConfirm(@Param('id', ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: any) {
    return this.svc.logConfirm(user, id, body);
  }
}
