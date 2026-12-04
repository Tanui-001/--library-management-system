import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { BorrowStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { BorrowRequestsService } from './borrow-requests.service.js';

describe('BorrowRequestsService', () => {
  let service: BorrowRequestsService;
  const prisma = {
    book: { findUnique: vi.fn() },
    borrowRequest: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BorrowRequestsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<BorrowRequestsService>(BorrowRequestsService);
  });

  it('creates a pending borrow request when copies are available', async () => {
    prisma.book.findUnique.mockResolvedValue({ id: 1, totalCopies: 2 });
    prisma.borrowRequest.findFirst.mockResolvedValue(null);
    prisma.borrowRequest.count.mockResolvedValue(1);
    prisma.borrowRequest.create.mockResolvedValue({
      id: 10,
      userId: 5,
      bookId: 1,
      status: BorrowStatus.PENDING,
    });

    const result = await service.create(5, { bookId: 1 });

    expect(result.status).toBe(BorrowStatus.PENDING);
    expect(prisma.borrowRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 5,
          bookId: 1,
          status: BorrowStatus.PENDING,
        }),
      }),
    );
  });

  it('throws NotFoundException when requesting a missing book', async () => {
    prisma.book.findUnique.mockResolvedValue(null);

    await expect(service.create(5, { bookId: 999 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('throws ConflictException when all copies are checked out', async () => {
    prisma.book.findUnique.mockResolvedValue({ id: 1, totalCopies: 1 });
    prisma.borrowRequest.findFirst.mockResolvedValue(null);
    prisma.borrowRequest.count.mockResolvedValue(1);

    await expect(service.create(5, { bookId: 1 })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('computes fineAmount when a librarian marks a late return', async () => {
    const dueDate = new Date('2026-12-01T12:00:00.000Z');
    const returnDate = '2026-12-04T12:00:00.000Z';
    prisma.borrowRequest.findUnique.mockResolvedValue({
      id: 10,
      bookId: 1,
      status: BorrowStatus.APPROVED,
      dueDate,
      book: { id: 1, totalCopies: 2 },
    });
    prisma.borrowRequest.update.mockResolvedValue({
      id: 10,
      status: BorrowStatus.RETURNED,
      fineAmount: 6,
    });

    const result = await service.updateStatus(10, {
      status: BorrowStatus.RETURNED,
      returnDate,
      ratePerDay: 2,
    });

    expect(result.fineAmount).toBe(6);
    expect(prisma.borrowRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 10 },
        data: expect.objectContaining({
          status: BorrowStatus.RETURNED,
          fineAmount: 6,
        }),
      }),
    );
  });

  it('sets fineAmount to 0 for an on-time return', async () => {
    const dueDate = new Date('2026-12-10T12:00:00.000Z');
    prisma.borrowRequest.findUnique.mockResolvedValue({
      id: 10,
      bookId: 1,
      status: BorrowStatus.APPROVED,
      dueDate,
      book: { id: 1, totalCopies: 2 },
    });
    prisma.borrowRequest.update.mockResolvedValue({
      id: 10,
      status: BorrowStatus.RETURNED,
      fineAmount: 0,
    });

    const result = await service.updateStatus(10, {
      status: BorrowStatus.RETURNED,
      returnDate: '2026-12-09T12:00:00.000Z',
    });

    expect(result.fineAmount).toBe(0);
    expect(prisma.borrowRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fineAmount: 0 }),
      }),
    );
  });

  it('rejects updates to already returned requests', async () => {
    prisma.borrowRequest.findUnique.mockResolvedValue({
      id: 10,
      status: BorrowStatus.RETURNED,
      book: { id: 1, totalCopies: 2 },
    });

    await expect(
      service.updateStatus(10, { status: BorrowStatus.APPROVED }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
