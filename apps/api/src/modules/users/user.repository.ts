import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../lib/prisma.js';

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface CreateUserInput {
  fullName: string;
  email: string;
  emailNormalized: string;
  passwordHash: string;
}

export function createUserRepository() {
  return {
    async findById(db: DbClient, userId: string) {
      return db.user.findUnique({
        where: { id: userId },
      });
    },

    async findByNormalizedEmail(db: DbClient, emailNormalized: string) {
      return db.user.findUnique({
        where: { emailNormalized },
      });
    },

    async create(db: DbClient, input: CreateUserInput) {
      return db.user.create({
        data: {
          fullName: input.fullName,
          email: input.email,
          emailNormalized: input.emailNormalized,
          passwordHash: input.passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: null,
        },
      });
    },

    async updateLastLoginAt(db: DbClient, userId: string, at: Date) {
      return db.user.update({
        where: { id: userId },
        data: { lastLoginAt: at },
      });
    },
  };
}

export type UserRepository = ReturnType<typeof createUserRepository>;
