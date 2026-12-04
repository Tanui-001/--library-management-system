import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BorrowStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBorrowRequestDto } from './dto/create-borrow-request.dto.js';
import { QueryBorrowRequestsDto } from './dto/query-borrow-requests.dto.js';
import { UpdateBorrowRequestDto } from './dto/update-borrow-request.dto.js';
import { calculateFine } from './fine-calculator.js';

const DEFAULT_LOAN_DAYS = 14;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
} satisfies Prisma.UserSelect;

const BORROW_REQUEST_INCLUDE = {
  book: { include: { genre: true } },
  user: { select: SAFE_USER_SELECT },
} satisfies Prisma.BorrowRequestInclude;

@Injectable()
export class BorrowRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: number, dto: CreateBorrowRequestDto) {
    const book = await this.prisma.book.findUnique({
      where: { id: dto.bookId },
    });
    if (!book) {
      throw new NotFoundException(`Book ${dto.bookId} not found`);
    }

    const existingActive = await this.prisma.borrowRequest.findFirst({
      where: {
        userId,
        bookId: dto.bookId,
        status: { in: [BorrowStatus.PENDING, BorrowStatus.APPROVED] },
      },
    });
    if (existingActive) {
      throw new ConflictException(
        'You already have an active borrow request for this book',
      );
    }

    const activeApprovedCount = await this.prisma.borrowRequest.count({
      where: {
        bookId: dto.bookId,
        status: BorrowStatus.APPROVED,
      },
    });
    if (activeApprovedCount >= book.totalCopies) {
      throw new ConflictException(
        'No copies of this book are currently available',
      );
    }

    return this.prisma.borrowRequest.create({
      data: {
        userId,
        bookId: dto.bookId,
        status: BorrowStatus.PENDING,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        notes: dto.notes?.trim() || undefined,
      },
      include: BORROW_REQUEST_INCLUDE,
    });
  }

  findAll(query: QueryBorrowRequestsDto = {}) {
    const where: Prisma.BorrowRequestWhereInput = {};
    if (query.status !== undefined) {
      where.status = query.status;
    }
    if (query.userId !== undefined) {
      where.userId = query.userId;
    }
    if (query.bookId !== undefined) {
      where.bookId = query.bookId;
    }

    return this.prisma.borrowRequest.findMany({
      where,
      include: BORROW_REQUEST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  findByUser(userId: number) {
    return this.prisma.borrowRequest.findMany({
      where: { userId },
      include: { book: { include: { genre: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: number, requester: { id: number; role: string }) {
    const request = await this.prisma.borrowRequest.findUnique({
      where: { id },
      include: BORROW_REQUEST_INCLUDE,
    });
    if (!request) {
      throw new NotFoundException(`Borrow request ${id} not found`);
    }
    if (requester.role !== UserRole.LIBRARIAN && request.userId !== requester.id) {
      throw new ForbiddenException(
        'You do not have permission to view this borrow request',
      );
    }
    return request;
  }

  async updateStatus(id: number, dto: UpdateBorrowRequestDto) {
    const existing = await this.prisma.borrowRequest.findUnique({
      where: { id },
      include: { book: true },
    });
    if (!existing) {
      throw new NotFoundException(`Borrow request ${id} not found`);
    }

    if (
      existing.status === BorrowStatus.RETURNED ||
      existing.status === BorrowStatus.REJECTED
    ) {
      throw new BadRequestException(
        `Cannot update a borrow request that is already ${existing.status}`,
      );
    }

    if (dto.status === BorrowStatus.PENDING) {
      throw new BadRequestException(
        'Cannot transition a borrow request back to PENDING',
      );
    }

    if (dto.status === BorrowStatus.APPROVED) {
      if (existing.status !== BorrowStatus.PENDING) {
        throw new BadRequestException(
          'Only pending borrow requests can be approved',
        );
      }
      const activeApprovedCount = await this.prisma.borrowRequest.count({
        where: {
          bookId: existing.bookId,
          status: BorrowStatus.APPROVED,
        },
      });
      if (activeApprovedCount >= existing.book.totalCopies) {
        throw new ConflictException(
          'No copies of this book are currently available',
        );
      }

      const dueDate = dto.dueDate
        ? new Date(dto.dueDate)
        : (existing.dueDate ??
          new Date(Date.now() + DEFAULT_LOAN_DAYS * MS_PER_DAY));

      return this.prisma.borrowRequest.update({
        where: { id },
        data: {
          status: BorrowStatus.APPROVED,
          dueDate,
        },
        include: BORROW_REQUEST_INCLUDE,
      });
    }

    if (dto.status === BorrowStatus.REJECTED) {
      if (existing.status !== BorrowStatus.PENDING) {
        throw new BadRequestException(
          'Only pending borrow requests can be rejected',
        );
      }
      return this.prisma.borrowRequest.update({
        where: { id },
        data: { status: BorrowStatus.REJECTED },
        include: BORROW_REQUEST_INCLUDE,
      });
    }

    // BorrowStatus.RETURNED
    const returnDate = dto.returnDate ? new Date(dto.returnDate) : new Date();
    const effectiveDueDate = dto.dueDate
      ? new Date(dto.dueDate)
      : (existing.dueDate ?? returnDate);
    const fineAmount = calculateFine(
      effectiveDueDate,
      returnDate,
      dto.ratePerDay,
    );

    return this.prisma.borrowRequest.update({
      where: { id },
      data: {
        status: BorrowStatus.RETURNED,
        dueDate: effectiveDueDate,
        returnedAt: returnDate,
        fineAmount,
      },
      include: BORROW_REQUEST_INCLUDE,
    });
  }
}
