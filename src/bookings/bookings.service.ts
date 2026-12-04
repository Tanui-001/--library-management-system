import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';
import { QueryBookingsDto } from './dto/query-bookings.dto.js';

const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
} satisfies Prisma.UserSelect;

const BOOKING_INCLUDE = {
  space: true,
  user: { select: SAFE_USER_SELECT },
} satisfies Prisma.BookingInclude;

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: number, dto: CreateBookingDto) {
    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);

    if (endTime <= startTime) {
      throw new BadRequestException('endTime must be after startTime');
    }

    const space = await this.prisma.space.findUnique({
      where: { id: dto.spaceId },
    });
    if (!space) {
      throw new NotFoundException(`Space ${dto.spaceId} not found`);
    }

    const conflictingBooking = await this.prisma.booking.findFirst({
      where: {
        spaceId: dto.spaceId,
        status: { not: BookingStatus.CANCELLED },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
    });

    if (conflictingBooking) {
      throw new ConflictException(
        'This space is already booked during the requested time slot',
      );
    }

    return this.prisma.booking.create({
      data: {
        userId,
        spaceId: dto.spaceId,
        startTime,
        endTime,
        status: BookingStatus.CONFIRMED,
        purpose: dto.purpose?.trim() || undefined,
      },
      include: BOOKING_INCLUDE,
    });
  }

  findAll(query: QueryBookingsDto = {}) {
    const where: Prisma.BookingWhereInput = {};
    if (query.spaceId !== undefined) {
      where.spaceId = query.spaceId;
    }
    if (query.status !== undefined) {
      where.status = query.status;
    }

    return this.prisma.booking.findMany({
      where,
      include: BOOKING_INCLUDE,
      orderBy: { startTime: 'asc' },
    });
  }

  findByUser(userId: number) {
    return this.prisma.booking.findMany({
      where: { userId },
      include: { space: true },
      orderBy: { startTime: 'asc' },
    });
  }

  async cancel(id: number, requester: { id: number; role: string }) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
    });
    if (!booking) {
      throw new NotFoundException(`Booking ${id} not found`);
    }
    if (
      requester.role !== UserRole.LIBRARIAN &&
      booking.userId !== requester.id
    ) {
      throw new ForbiddenException(
        'You do not have permission to cancel this booking',
      );
    }
    if (booking.status === BookingStatus.CANCELLED) {
      throw new BadRequestException('Booking is already cancelled');
    }

    return this.prisma.booking.update({
      where: { id },
      data: { status: BookingStatus.CANCELLED },
      include: BOOKING_INCLUDE,
    });
  }
}
