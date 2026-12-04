import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { BookingsService } from './bookings.service.js';

describe('BookingsService', () => {
  let service: BookingsService;
  const prisma = {
    space: { findUnique: vi.fn() },
    booking: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<BookingsService>(BookingsService);
  });

  it('creates a confirmed booking when there is no time conflict', async () => {
    prisma.space.findUnique.mockResolvedValue({ id: 1, name: 'Study Room A' });
    prisma.booking.findFirst.mockResolvedValue(null);
    prisma.booking.create.mockResolvedValue({
      id: 1,
      spaceId: 1,
      userId: 2,
      status: BookingStatus.CONFIRMED,
    });

    const result = await service.create(2, {
      spaceId: 1,
      startTime: '2026-12-10T10:00:00.000Z',
      endTime: '2026-12-10T11:00:00.000Z',
    });

    expect(result.status).toBe(BookingStatus.CONFIRMED);
    expect(prisma.booking.findFirst).toHaveBeenCalledWith({
      where: {
        spaceId: 1,
        status: { not: BookingStatus.CANCELLED },
        startTime: { lt: new Date('2026-12-10T11:00:00.000Z') },
        endTime: { gt: new Date('2026-12-10T10:00:00.000Z') },
      },
    });
    expect(prisma.booking.create).toHaveBeenCalled();
  });

  it('throws ConflictException when an overlapping booking exists', async () => {
    prisma.space.findUnique.mockResolvedValue({ id: 1, name: 'Study Room A' });
    prisma.booking.findFirst.mockResolvedValue({ id: 99 });

    await expect(
      service.create(2, {
        spaceId: 1,
        startTime: '2026-12-10T10:30:00.000Z',
        endTime: '2026-12-10T11:30:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.booking.create).not.toHaveBeenCalled();
  });

  it('throws BadRequestException when endTime is not after startTime', async () => {
    await expect(
      service.create(2, {
        spaceId: 1,
        startTime: '2026-12-10T11:00:00.000Z',
        endTime: '2026-12-10T10:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.booking.findFirst).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when the target space does not exist', async () => {
    prisma.space.findUnique.mockResolvedValue(null);

    await expect(
      service.create(2, {
        spaceId: 999,
        startTime: '2026-12-10T10:00:00.000Z',
        endTime: '2026-12-10T11:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
