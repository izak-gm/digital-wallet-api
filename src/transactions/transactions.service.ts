import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { QueryTransactionsDto } from './dto/query-transactions.dto';

@Injectable()
export class TransactionsService {
  constructor(private prisma: PrismaService) {}

  async getHistory(userId: string, query: QueryTransactionsDto) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: any = {
      OR: [{ sourceWalletId: wallet.id }, { destinationWalletId: wallet.id }],
    };
    if (query.type) {
      where.type = query.type;
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getById(userId: string, transactionId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');

    const transaction = await this.prisma.transaction.findFirst({
      where: {
        id: transactionId,
        OR: [{ sourceWalletId: wallet.id }, { destinationWalletId: wallet.id }],
      },
    });
    if (!transaction) throw new NotFoundException('Transaction not found');
    return transaction;
  }
}
