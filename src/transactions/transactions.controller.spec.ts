/// <reference types="jest" />
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, NotFoundException } from '@nestjs/common';
import request = require('supertest');
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';
import { SqliteService } from '../database/sqlite.service';
import { UsersService } from '../users/users.service';
import { GamesService } from '../games/games.service';
import { GameKeyService } from '../game-key/game-key.service';

describe('TransactionsController (POST /transactions/purchase)', () => {
  let app: INestApplication;
  let sqliteServiceMock: any;
  let usersServiceMock: any;
  let gamesServiceMock: any;
  let gameKeyServiceMock: any;

  beforeEach(async () => {
    sqliteServiceMock = {
      exec: jest.fn().mockResolvedValue(undefined),
      run: jest.fn(),
      all: jest.fn(),
    };

    usersServiceMock = {
      findById: jest.fn(),
    };

    gamesServiceMock = {
      findOne: jest.fn(),
    };

    gameKeyServiceMock = {
      findAvailableKeyForGame: jest.fn(),
      markKeyAsSold: jest.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [TransactionsController],
      providers: [
        TransactionsService,
        { provide: SqliteService, useValue: sqliteServiceMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: GamesService, useValue: gamesServiceMock },
        { provide: GameKeyService, useValue: gameKeyServiceMock },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  // 1. Test Case Sukses (201)
  it('harus mengembalikan status 201, key code, dan mengubah status key menjadi SOLD', async () => {
    usersServiceMock.findById.mockResolvedValue({ id: 1, username: 'tester' });
    gamesServiceMock.findOne.mockResolvedValue({
      id: 10,
      name: 'Boonese Adventure',
      price: 150000,
    });
    gameKeyServiceMock.findAvailableKeyForGame.mockResolvedValue({
      id: 55,
      game_id: 10,
      key_code: 'BNSE-2026-ABCD',
      status: 'AVAILABLE',
    });
    sqliteServiceMock.run.mockResolvedValue({ lastID: 99 });
    gameKeyServiceMock.markKeyAsSold.mockResolvedValue(undefined);

    const response = await request(app.getHttpServer())
      .post('/transactions/purchase')
      .send({ userId: 1, gameId: 10 });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      transactionId: 99,
      game: 'Boonese Adventure',
      key: 'BNSE-2026-ABCD',
    });

    // Memastikan record transaksi dimasukkan dan key ditandai SOLD
    expect(sqliteServiceMock.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO transactions'),
      expect.arrayContaining([1, 10, 55, 150000]),
    );
    expect(gameKeyServiceMock.markKeyAsSold).toHaveBeenCalledWith(55);
    expect(sqliteServiceMock.exec).toHaveBeenCalledWith('COMMIT');
  });

  // 2. Test Case Out of Stock (400)
  it('harus mengembalikan status 400 dan tidak membuat record di tabel transactions saat key AVAILABLE habis', async () => {
    usersServiceMock.findById.mockResolvedValue({ id: 1, username: 'tester' });
    gamesServiceMock.findOne.mockResolvedValue({
      id: 10,
      name: 'Boonese Adventure',
      price: 150000,
    });
    // Simulasi stok key AVAILABLE habis
    gameKeyServiceMock.findAvailableKeyForGame.mockResolvedValue(null);

    const response = await request(app.getHttpServer())
      .post('/transactions/purchase')
      .send({ userId: 1, gameId: 10 });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('No available game keys remaining for this game');

    // Memastikan transaksi di-rollback dan TIDAK ada INSERT ke tabel transactions
    expect(sqliteServiceMock.exec).toHaveBeenCalledWith('ROLLBACK');
    expect(sqliteServiceMock.run).not.toHaveBeenCalled();
    expect(gameKeyServiceMock.markKeyAsSold).not.toHaveBeenCalled();
  });

  // 3. Test Case Not Found Game (404)
  it('harus mengembalikan status 404 saat gameId tidak ditemukan di database', async () => {
    usersServiceMock.findById.mockResolvedValue({ id: 1, username: 'tester' });
    // Simulasi GamesService melempar NotFoundException
    gamesServiceMock.findOne.mockRejectedValue(
      new NotFoundException('Game with ID 999 not found'),
    );

    const response = await request(app.getHttpServer())
      .post('/transactions/purchase')
      .send({ userId: 1, gameId: 999 });

    expect(response.status).toBe(404);
    expect(sqliteServiceMock.run).not.toHaveBeenCalled();
    expect(gameKeyServiceMock.findAvailableKeyForGame).not.toHaveBeenCalled();
  });
});