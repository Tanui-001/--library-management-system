import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SpacesController } from './spaces.controller.js';
import { SpacesService } from './spaces.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [SpacesController],
  providers: [SpacesService],
})
export class SpacesModule {}
