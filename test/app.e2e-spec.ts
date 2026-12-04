import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { BookingStatus, BorrowStatus, UserRole } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  const createdUser = {
    id: 1,
    name: 'Reader',
    email: 'reader@example.com',
    role: UserRole.MEMBER,
    createdAt: new Date(),
  };
  const prisma = {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    book: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    borrowRequest: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    space: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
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
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue(createdUser);
    prisma.book.findMany.mockResolvedValue([]);
    prisma.borrowRequest.findMany.mockResolvedValue([]);
    prisma.booking.findMany.mockResolvedValue([]);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.enableCors();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('requires authentication for book management', () => {
    return request(app.getHttpServer())
      .post('/books')
      .send({
        title: 'Dune',
        author: 'Frank Herbert',
        isbn: '9780441172719',
        totalCopies: 1,
        genreId: 1,
      })
      .expect(401);
  });

  it('accepts validated book filters and pagination from the query string', async () => {
    await request(app.getHttpServer())
      .get('/books')
      .query({ genreId: 3, search: 'Dune', page: 2, limit: 5 })
      .expect(200)
      .expect([]);

    expect(prisma.book.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          genreId: 3,
          OR: [
            { title: { contains: 'Dune', mode: 'insensitive' } },
            { author: { contains: 'Dune', mode: 'insensitive' } },
            { isbn: { contains: 'Dune', mode: 'insensitive' } },
          ],
        },
        skip: 5,
        take: 5,
      }),
    );
  });

  it('allows cross-origin requests', () => {
    return request(app.getHttpServer())
      .options('/books')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .expect(204)
      .expect('Access-Control-Allow-Origin', '*');
  });

  it('rejects members from book management routes', async () => {
    const token = await app.get(JwtService).signAsync({
      sub: 1,
      email: 'member@example.com',
      role: UserRole.MEMBER,
    });

    return request(app.getHttpServer())
      .post('/books')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Dune',
        author: 'Frank Herbert',
        isbn: '9780441172719',
        totalCopies: 1,
        genreId: 1,
      })
      .expect(403);
  });

  it('rejects invalid registration fields', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'R',
        email: 'not-an-email',
        password: 'short',
      })
      .expect(400);
  });

  it('does not allow registration to create a librarian account', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Reader',
        email: createdUser.email,
        password: 'a-secure-password',
        role: UserRole.LIBRARIAN,
      })
      .expect(201);

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: UserRole.MEMBER }),
      }),
    );
  });

  it('allows members to create borrow requests and restricts admin listing/updates to librarians', async () => {
    const memberToken = await app.get(JwtService).signAsync({
      sub: 2,
      email: 'member@example.com',
      role: UserRole.MEMBER,
    });
    const librarianToken = await app.get(JwtService).signAsync({
      sub: 1,
      email: 'librarian@library.com',
      role: UserRole.LIBRARIAN,
    });

    prisma.book.findUnique.mockResolvedValue({ id: 1, totalCopies: 2 });
    prisma.borrowRequest.findFirst.mockResolvedValue(null);
    prisma.borrowRequest.count.mockResolvedValue(0);
    prisma.borrowRequest.create.mockResolvedValue({
      id: 11,
      userId: 2,
      bookId: 1,
      status: BorrowStatus.PENDING,
      fineAmount: 0,
    });

    await request(app.getHttpServer())
      .post('/borrow-requests')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ bookId: 1 })
      .expect(201)
      .expect((res) => {
        expect(res.body.status).toBe(BorrowStatus.PENDING);
      });

    await request(app.getHttpServer())
      .get('/borrow-requests')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/borrow-requests')
      .set('Authorization', `Bearer ${librarianToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch('/borrow-requests/11')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ status: BorrowStatus.RETURNED })
      .expect(403);

    prisma.borrowRequest.findUnique.mockResolvedValue({
      id: 11,
      bookId: 1,
      status: BorrowStatus.APPROVED,
      dueDate: new Date('2026-12-01T12:00:00.000Z'),
      book: { id: 1, totalCopies: 2 },
    });
    prisma.borrowRequest.update.mockResolvedValue({
      id: 11,
      status: BorrowStatus.RETURNED,
      fineAmount: 3,
    });

    await request(app.getHttpServer())
      .patch('/borrow-requests/11')
      .set('Authorization', `Bearer ${librarianToken}`)
      .send({
        status: BorrowStatus.RETURNED,
        returnDate: '2026-12-04T12:00:00.000Z',
        ratePerDay: 1,
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.fineAmount).toBe(3);
      });
  });

  it('creates bookings when free, returns 409 on conflict, and restricts admin booking list to librarians', async () => {
    const memberToken = await app.get(JwtService).signAsync({
      sub: 2,
      email: 'member@example.com',
      role: UserRole.MEMBER,
    });
    const librarianToken = await app.get(JwtService).signAsync({
      sub: 1,
      email: 'librarian@library.com',
      role: UserRole.LIBRARIAN,
    });

    prisma.space.findUnique.mockResolvedValue({ id: 1, name: 'Study Room A' });
    prisma.booking.findFirst.mockResolvedValueOnce(null);
    prisma.booking.create.mockResolvedValue({
      id: 21,
      spaceId: 1,
      userId: 2,
      status: BookingStatus.CONFIRMED,
    });

    await request(app.getHttpServer())
      .post('/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        spaceId: 1,
        startTime: '2026-12-10T10:00:00.000Z',
        endTime: '2026-12-10T11:00:00.000Z',
      })
      .expect(201);

    prisma.booking.findFirst.mockResolvedValueOnce({ id: 21 });

    await request(app.getHttpServer())
      .post('/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        spaceId: 1,
        startTime: '2026-12-10T10:30:00.000Z',
        endTime: '2026-12-10T11:30:00.000Z',
      })
      .expect(409);

    await request(app.getHttpServer())
      .get('/bookings')
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/bookings')
      .set('Authorization', `Bearer ${librarianToken}`)
      .expect(200);
  });

  afterEach(async () => {
    await app.close();
  });
});
