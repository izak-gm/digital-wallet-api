import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { MpesaService } from "../mpesa/mpesa.service";
import { DepositDto } from "./dto/deposit.dto";
import { WithdrawDto } from "./dto/withdraw.dto";
import { TransferDto } from "./dto/transfer.dto";

@Injectable()
export class WalletsService {
  constructor(
    private prisma: PrismaService,
    private mpesaService: MpesaService,
  ) {}

  async getWalletByUserId(userId: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException("Wallet not found");
    return wallet;
  }

  async deposit(userId: string, dto: DepositDto) {
    return this.prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new NotFoundException("Wallet not found");

      const newBalance = new Prisma.Decimal(wallet.balance).plus(dto.amount);

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: newBalance },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: "DEPOSIT",
          status: "SUCCESS",
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description ?? "Wallet deposit",
          destinationWalletId: wallet.id,
        },
      });

      return { wallet: updatedWallet, transaction };
    });
  }

  async withdraw(userId: string, dto: WithdrawDto) {
    return this.prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new NotFoundException("Wallet not found");

      const currentBalance = new Prisma.Decimal(wallet.balance);
      if (currentBalance.lessThan(dto.amount)) {
        throw new BadRequestException("Insufficient funds");
      }

      const newBalance = currentBalance.minus(dto.amount);

      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: { balance: newBalance },
      });

      const transaction = await tx.transaction.create({
        data: {
          type: "WITHDRAWAL",
          status: "SUCCESS",
          amount: dto.amount,
          balanceAfter: newBalance,
          description: dto.description ?? "Wallet withdrawal",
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
      if (!senderWallet) throw new NotFoundException("Sender wallet not found");

      if (senderWallet.user.email === dto.recipientEmail) {
        throw new BadRequestException("Cannot transfer to your own wallet");
      }

      const recipientUser = await tx.user.findUnique({
        where: { email: dto.recipientEmail },
      });
      if (!recipientUser) {
        throw new NotFoundException("Recipient not found");
      }

      const recipientWallet = await tx.wallet.findUnique({
        where: { userId: recipientUser.id },
      });
      if (!recipientWallet)
        throw new NotFoundException("Recipient wallet not found");

      const senderBalance = new Prisma.Decimal(senderWallet.balance);
      if (senderBalance.lessThan(dto.amount)) {
        throw new BadRequestException("Insufficient funds");
      }

      const newSenderBalance = senderBalance.minus(dto.amount);
      const newRecipientBalance = new Prisma.Decimal(
        recipientWallet.balance,
      ).plus(dto.amount);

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
          type: "TRANSFER_OUT",
          status: "SUCCESS",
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
          type: "TRANSFER_IN",
          status: "SUCCESS",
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

  /* ──────────────────────────────────────────────────────────
     M-PESA — DEPOSIT (STK Push)
     Balance is NOT touched here. We only record a PENDING
     transaction and prompt the customer's phone. The wallet is
     credited later, in confirmMpesaDeposit(), once Safaricom's
     callback confirms the payment actually succeeded.
     ────────────────────────────────────────────────────────── */

  async initiateMpesaDeposit(
    userId: string,
    phoneNumber: string,
    amount: number,
    description?: string,
  ) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException("Wallet not found");

    const stkResponse = await this.mpesaService.initiateStkPush(
      phoneNumber,
      amount,
      wallet.id,
      description,
    );

    if (stkResponse.ResponseCode !== "0") {
      throw new BadRequestException(
        stkResponse.ResponseDescription ?? "M-Pesa rejected the request",
      );
    }

    const transaction = await this.prisma.transaction.create({
      data: {
        type: "DEPOSIT",
        status: "PENDING",
        channel: "MPESA_STK",
        amount,
        balanceAfter: wallet.balance, // unchanged until callback confirms
        description: description ?? "M-Pesa deposit",
        destinationWalletId: wallet.id,
        phoneNumber,
        externalRef: stkResponse.CheckoutRequestID,
        merchantRequestId: stkResponse.MerchantRequestID,
      },
    });

    return {
      transactionId: transaction.id,
      checkoutRequestId: stkResponse.CheckoutRequestID,
      message:
        stkResponse.CustomerMessage ??
        "Enter your M-Pesa PIN on your phone to complete the deposit",
    };
  }

  /**
   * Called from the STK callback controller. Idempotent: a transaction
   * already resolved to SUCCESS/FAILED (e.g. Safaricom retried the
   * callback) is left untouched.
   */
  async confirmMpesaDeposit(
    checkoutRequestId: string,
    resultCode: number,
    rawCallback: unknown,
  ) {
    const transaction = await this.prisma.transaction.findFirst({
      where: {
        externalRef: checkoutRequestId,
        status: "PENDING",
        channel: "MPESA_STK",
      },
    });
    if (!transaction) return; // already resolved, or not ours — ack and move on

    if (resultCode === 0) {
      await this.prisma.$transaction(async (tx) => {
        const wallet = await tx.wallet.update({
          where: { id: transaction.destinationWalletId! },
          data: { balance: { increment: transaction.amount } },
        });
        await tx.transaction.update({
          where: { id: transaction.id },
          data: {
            status: "SUCCESS",
            balanceAfter: wallet.balance,
            metadata: rawCallback as Prisma.InputJsonValue,
          },
        });
      });
    } else {
      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: {
          status: "FAILED",
          metadata: rawCallback as Prisma.InputJsonValue,
        },
      });
    }
  }

  /* ──────────────────────────────────────────────────────────
     M-PESA — WITHDRAWAL (B2C)
     Unlike deposits, we reserve the funds immediately (debit now)
     so the same money can't be withdrawn twice while B2C is
     in flight. If B2C ultimately fails, confirmMpesaWithdrawal()
     refunds the reserved amount back to the wallet.
     ────────────────────────────────────────────────────────── */

  async initiateMpesaWithdrawal(
    userId: string,
    phoneNumber: string,
    amount: number,
    description?: string,
  ) {
    const { transaction, wallet } = await this.prisma.$transaction(
      async (tx) => {
        const wallet = await tx.wallet.findUnique({ where: { userId } });
        if (!wallet) throw new NotFoundException("Wallet not found");

        const currentBalance = new Prisma.Decimal(wallet.balance);
        if (currentBalance.lessThan(amount)) {
          throw new BadRequestException("Insufficient funds");
        }

        const newBalance = currentBalance.minus(amount);
        const updatedWallet = await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: newBalance },
        });

        const transaction = await tx.transaction.create({
          data: {
            type: "WITHDRAWAL",
            status: "PENDING",
            channel: "MPESA_B2C",
            amount,
            balanceAfter: newBalance, // funds already reserved/debited
            description: description ?? "M-Pesa withdrawal",
            sourceWalletId: wallet.id,
            phoneNumber,
          },
        });

        return { transaction, wallet: updatedWallet };
      },
    );

    try {
      const b2cResponse = await this.mpesaService.initiateB2C(
        phoneNumber,
        amount,
        description,
      );

      if (b2cResponse.ResponseCode !== "0") {
        await this.refundFailedWithdrawal(transaction.id, {
          reason: b2cResponse.ResponseDescription,
        });
        throw new BadRequestException(
          b2cResponse.ResponseDescription ?? "M-Pesa rejected the payout",
        );
      }

      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: { externalRef: b2cResponse.ConversationID },
      });

      return {
        transactionId: transaction.id,
        conversationId: b2cResponse.ConversationID,
        message: "Withdrawal is being processed by M-Pesa",
      };
    } catch (err) {
      // B2C call itself blew up (network/auth error) — refund the reservation
      // rather than leaving the customer debited with no payout in flight.
      await this.refundFailedWithdrawal(transaction.id, {
        reason: "B2C initiation failed",
      });
      throw err;
    }
  }

  private async refundFailedWithdrawal(
    transactionId: string,
    meta: Record<string, unknown>,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.findUnique({
        where: { id: transactionId },
      });
      if (!transaction || transaction.status !== "PENDING") return; // already resolved

      const wallet = await tx.wallet.update({
        where: { id: transaction.sourceWalletId! },
        data: { balance: { increment: transaction.amount } },
      });

      await tx.transaction.update({
        where: { id: transactionId },
        data: {
          status: "FAILED",
          balanceAfter: wallet.balance,
          metadata: meta as Prisma.InputJsonValue,
        },
      });
    });
  }

  /**
   * Called from the B2C result callback controller. Idempotent, same as
   * confirmMpesaDeposit — a transaction already resolved is left alone.
   */
  async confirmMpesaWithdrawal(
    conversationId: string,
    resultCode: number,
    rawCallback: unknown,
  ) {
    const transaction = await this.prisma.transaction.findFirst({
      where: {
        externalRef: conversationId,
        status: "PENDING",
        channel: "MPESA_B2C",
      },
    });
    if (!transaction) return;

    if (resultCode === 0) {
      await this.prisma.transaction.update({
        where: { id: transaction.id },
        data: {
          status: "SUCCESS",
          metadata: rawCallback as Prisma.InputJsonValue,
        },
      });
    } else {
      await this.refundFailedWithdrawal(transaction.id, {
        callback: rawCallback as any,
      });
    }
  }
}
