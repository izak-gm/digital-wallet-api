import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DepositDto } from './dto/deposit.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { TransferDto } from './dto/transfer.dto';

@Injectable()
export class WalletsService {
  constructor(private prisma: PrismaService) {}

  async getWalletByUserId(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException('Wallet not found');
    return wallet;
  }

  async deposit(userId: string, dto: DepositDto) {
    return this.prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new NotFoundException('Wallet not found');

      const newBalance = new Prisma.Decimal(wallet.balance).plus(dto.amount);

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: newBalance },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: 'DEPOSIT',
          status: 'SUCCESS',
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description ?? 'Wallet deposit',
          destinationWalletId: wallet.id,
        },
      });

      return { wallet: updatedWallet, transaction };
    });
  }

  async withdraw(userId: string, dto: WithdrawDto) {
    return this.prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new NotFoundException('Wallet not found');

      const currentBalance = new Prisma.Decimal(wallet.balance);
      if (currentBalance.lessThan(dto.amount)) {
        throw new BadRequestException('Insufficient funds');
      }

      const newBalance = currentBalance.minus(dto.amount);

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: newBalance },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: 'WITHDRAWAL',
          status: 'SUCCESS',
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description ?? 'Wallet withdrawal',
          sourceWalletId: wallet.id,
        },
      });

      return { wallet: updatedWallet, transaction };
    });
  }

  async transfer(userId: string, dto: TransferDto) {
    return this.prisma.$transaction(async (tx) => {
      const senderWallet = await tx.wallet.findUnique({
        where: { userId },
        include: { user: true },
      });
      if (!senderWallet) throw new NotFoundException('Sender wallet not found');

      if (senderWallet.user.email === dto.recipientEmail) {
        throw new BadRequestException('Cannot transfer to your own wallet');
      }

      const recipientUser = await tx.user.findUnique({
        where: { email: dto.recipientEmail },
      });
      if (!recipientUser) {
        throw new NotFoundException('Recipient not found');
      }

      const recipientWallet = await tx.wallet.findUnique({
        where: { userId: recipientUser.id },
      });
      if (!recipientWallet) throw new NotFoundException('Recipient wallet not found');

      const senderBalance = new Prisma.Decimal(senderWallet.balance);
      if (senderBalance.lessThan(dto.amount)) {
        throw new BadRequestException('Insufficient funds');
      }

      const newSenderBalance = senderBalance.minus(dto.amount);
      const newRecipientBalance = new Prisma.Decimal(recipientWallet.balance).plus(dto.amount);

      const updatedSenderWallet = await tx.wallet.update({
        where: { id: senderWallet.id },
        data: { balance: newSenderBalance },
      });

      await tx.wallet.update({
        where: { id: recipientWallet.id },
        data: { balance: newRecipientBalance },
      });

      // One logical transfer -> two ledger rows (out + in), linked by same reference
      const reference = randomUUID();

      const outTransaction = await tx.transaction.create({
        data: {
          type: 'TRANSFER_OUT',
          status: 'SUCCESS',
          amount: dto.amount,
          balanceAfter: newSenderBalance,
          description: dto.description ?? `Transfer to ${dto.recipientEmail}`,
          reference,
          sourceWalletId: senderWallet.id,
          destinationWalletId: recipientWallet.id,
        },
      });

      await tx.transaction.create({
        data: {
          type: 'TRANSFER_IN',
          status: 'SUCCESS',
          amount: dto.amount,
          balanceAfter: newRecipientBalance,
          description: dto.description ?? `Transfer from sender`,
          reference: randomUUID(),
          sourceWalletId: senderWallet.id,
          destinationWalletId: recipientWallet.id,
        },
      });

      return { wallet: updatedSenderWallet, transaction: outTransaction };
    });
  }
}
