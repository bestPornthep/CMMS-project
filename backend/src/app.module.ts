import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersController } from './users.controller';
import { ProductsController } from './products.controller';
import { AssetsController } from './assets.controller';
import { PmTasksController } from './pm-tasks.controller';
import { TemplatesController } from './templates.controller';
import { DelegationsController } from './delegations.controller';
import { AuditLogsController } from './audit-logs.controller';
import { CmmsService } from './cmms.service';
import { SchedulerService } from './scheduler.service';
import { CycleCountersController } from './cycle-counters.controller';
import { CycleCountersService } from './cycle-counters.service';
import { NotificationsController } from './notifications.controller';
import { MailService } from './mail.service';
import { PmMasterplanController } from './pm-masterplan.controller';
import { DraftPmTypesController } from './draft-pm-types.controller';
import { MasterplanService } from './masterplan.service';
import { PartsController } from './parts.controller';
import { InventoryService } from './inventory.service';
import { PmTaskLookupController } from './pm-task-lookup.controller';

@Module({
  imports: [PrismaModule, AuthModule, ScheduleModule.forRoot()],
  controllers: [
    AppController,
    UsersController,
    ProductsController,
    CycleCountersController,
    NotificationsController,
    AssetsController,
    // Must come before PmTasksController: its GET ':id' would otherwise catch /pm-tasks/search.
    PmTaskLookupController,
    PmTasksController,
    TemplatesController,
    DelegationsController,
    AuditLogsController,
    PmMasterplanController,
    DraftPmTypesController,
    PartsController,
  ],
  providers: [AppService, CmmsService, SchedulerService, MasterplanService, InventoryService, CycleCountersService, MailService],
})
export class AppModule {}
