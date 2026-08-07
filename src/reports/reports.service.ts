import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as PDFDocument from "pdfkit";
import { PrismaService } from "../prisma/prisma.service";
import { VolumePeriod } from "./dto/volume-query.dto";

interface DateRange {
  from: Date;
  to: Date;
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  private resolveRange(from?: string, to?: string): DateRange {
    const toDate = to ? new Date(to) : new Date();
    const fromDate = from
      ? new Date(from)
      : new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);
    return { from: fromDate, to: toDate };
  }

  /* ──────────────────────────────────────────────────────────
     USER REPORTS
     ────────────────────────────────────────────────────────── */

  async getUserStatement(userId: string, from?: string, to?: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new NotFoundException("Wallet not found");

    const { from: fromDate, to: toDate } = this.resolveRange(from, to);

    const txsInRange = await this.prisma.transaction.findMany({
      where: {
        OR: [{ sourceWalletId: wallet.id }, { destinationWalletId: wallet.id }],
        createdAt: { gte: fromDate, lte: toDate },
      },
      orderBy: { createdAt: "asc" },
    });

    // Opening balance = current balance minus every SUCCESS movement that happened within the range
    let openingBalance = new Prisma.Decimal(wallet.balance);
    for (const tx of txsInRange) {
      if (tx.status !== "SUCCESS") continue;
      const isInflow = tx.destinationWalletId === wallet.id;
      openingBalance = isInflow
        ? openingBalance.minus(tx.amount)
        : openingBalance.plus(tx.amount);
    }

    const successful = txsInRange.filter((t) => t.status === "SUCCESS");
    const totalIn = successful
      .filter((t) => t.destinationWalletId === wallet.id)
      .reduce((sum, t) => sum.plus(t.amount), new Prisma.Decimal(0));
    const totalOut = successful
      .filter((t) => t.sourceWalletId === wallet.id)
      .reduce((sum, t) => sum.plus(t.amount), new Prisma.Decimal(0));

    return {
      period: { from: fromDate.toISOString(), to: toDate.toISOString() },
      currency: wallet.currency,
      openingBalance: openingBalance.toFixed(2),
      closingBalance: new Prisma.Decimal(wallet.balance).toFixed(2),
      totalIn: totalIn.toFixed(2),
      totalOut: totalOut.toFixed(2),
      netChange: totalIn.minus(totalOut).toFixed(2),
      transactionCount: txsInRange.length,
      transactions: txsInRange,
    };
  }

  async getUserStatementCsv(
    userId: string,
    from?: string,
    to?: string,
  ): Promise<string> {
    const statement = await this.getUserStatement(userId, from, to);
    const header =
      "Date,Type,Status,Channel,Amount,Balance After,Description,Reference";
    const rows = statement.transactions.map((t) =>
      [
        t.createdAt.toISOString(),
        t.type,
        t.status,
        t.channel,
        t.amount.toString(),
        t.balanceAfter.toString(),
        `"${(t.description ?? "").replace(/"/g, '""')}"`,
        t.reference,
      ].join(","),
    );
    return [header, ...rows].join("\n");
  }

  async getUserStatementPdf(
    userId: string,
    from?: string,
    to?: string,
  ): Promise<Buffer> {
    const statement = await this.getUserStatement(userId, from, to);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: "A4" });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      doc.fontSize(18).text("Wallet Statement", { align: "left" });
      doc.moveDown(0.3);
      doc
        .fontSize(10)
        .fillColor("#555")
        .text(`${user?.firstName} ${user?.lastName} · ${user?.email}`)
        .text(
          `Period: ${statement.period.from.slice(0, 10)} to ${statement.period.to.slice(0, 10)}`,
        );
      doc.moveDown(1);

      doc.fillColor("#000").fontSize(11);
      doc.text(
        `Opening balance: ${statement.currency} ${statement.openingBalance}`,
      );
      doc.text(
        `Closing balance: ${statement.currency} ${statement.closingBalance}`,
      );
      doc.text(`Total in: ${statement.currency} ${statement.totalIn}`);
      doc.text(`Total out: ${statement.currency} ${statement.totalOut}`);
      doc.text(`Net change: ${statement.currency} ${statement.netChange}`);
      doc.moveDown(1);

      doc.fontSize(12).text("Transactions", { underline: true });
      doc.moveDown(0.5);

      const tableTop = doc.y;
      const colX = {
        date: 40,
        type: 140,
        status: 220,
        amount: 300,
        balance: 400,
      };
      doc.fontSize(9).fillColor("#555");
      doc.text("Date", colX.date, tableTop);
      doc.text("Type", colX.type, tableTop);
      doc.text("Status", colX.status, tableTop);
      doc.text("Amount", colX.amount, tableTop);
      doc.text("Balance", colX.balance, tableTop);
      doc.moveDown(0.5);
      doc.fillColor("#000");

      statement.transactions.forEach((tx) => {
        const y = doc.y;
        if (y > 760) doc.addPage();
        doc.fontSize(8.5);
        doc.text(
          tx.createdAt.toISOString().slice(0, 16).replace("T", " "),
          colX.date,
          doc.y,
          { width: 95 },
        );
        doc.text(tx.type, colX.type, doc.y - doc.currentLineHeight(), {
          width: 75,
        });
        doc.text(tx.status, colX.status, doc.y - doc.currentLineHeight(), {
          width: 75,
        });
        doc.text(
          tx.amount.toString(),
          colX.amount,
          doc.y - doc.currentLineHeight(),
          { width: 90 },
        );
        doc.text(
          tx.balanceAfter.toString(),
          colX.balance,
          doc.y - doc.currentLineHeight(),
          { width: 90 },
        );
        doc.moveDown(0.3);
      });

      doc.end();
    });
  }

  /* ──────────────────────────────────────────────────────────
     ADMIN REPORTS
     ────────────────────────────────────────────────────────── */

  async getPlatformOverview() {
    const [
      userCount,
      activeUserCount,
      walletAgg,
      txCountsByStatus,
      txCountsByType,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.wallet.aggregate({ _sum: { balance: true }, _count: true }),
      this.prisma.transaction.groupBy({ by: ["status"], _count: true }),
      this.prisma.transaction.groupBy({
        by: ["type"],
        _count: true,
        _sum: { amount: true },
      }),
    ]);

    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [txToday, txThisMonth] = await Promise.all([
      this.prisma.transaction.count({
        where: { createdAt: { gte: startOfToday }, status: "SUCCESS" },
      }),
      this.prisma.transaction.count({
        where: { createdAt: { gte: startOfMonth }, status: "SUCCESS" },
      }),
    ]);

    return {
      users: {
        total: userCount,
        active: activeUserCount,
        deactivated: userCount - activeUserCount,
      },
      wallets: {
        total: walletAgg._count,
        totalBalanceHeld: (
          walletAgg._sum.balance ?? new Prisma.Decimal(0)
        ).toFixed(2),
      },
      transactions: {
        today: txToday,
        thisMonth: txThisMonth,
        byStatus: txCountsByStatus.map((t) => ({
          status: t.status,
          count: t._count,
        })),
        byType: txCountsByType.map((t) => ({
          type: t.type,
          count: t._count,
          totalAmount: (t._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
        })),
      },
    };
  }

  async getMpesaReconciliation() {
    const rows = await this.prisma.transaction.groupBy({
      by: ["channel", "status"],
      where: { channel: { in: ["MPESA_STK", "MPESA_B2C"] } },
      _count: true,
      _sum: { amount: true },
    });

    const stuckPending = await this.prisma.transaction.findMany({
      where: {
        channel: { in: ["MPESA_STK", "MPESA_B2C"] },
        status: "PENDING",
        createdAt: { lt: new Date(Date.now() - 15 * 60 * 1000) }, // older than 15 min = likely stuck
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });

    return {
      summary: rows.map((r) => ({
        channel: r.channel,
        status: r.status,
        count: r._count,
        totalAmount: (r._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
      })),
      stuckPending, // PENDING for >15 min — likely a lost/missed Safaricom callback, needs manual reconciliation
    };
  }

  async getVolumeReport(period: VolumePeriod = VolumePeriod.DAILY) {
    const days = period === VolumePeriod.WEEKLY ? 12 * 7 : 14; // 12 weeks or 14 days of buckets
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const txs = await this.prisma.transaction.findMany({
      where: { createdAt: { gte: since }, status: "SUCCESS" },
      select: { createdAt: true, type: true, amount: true },
    });

    const bucketKey = (d: Date) => {
      if (period === VolumePeriod.WEEKLY) {
        const weekStart = new Date(d);
        weekStart.setDate(d.getDate() - d.getDay());
        return weekStart.toISOString().slice(0, 10);
      }
      return d.toISOString().slice(0, 10);
    };

    const buckets = new Map<
      string,
      { deposits: number; withdrawals: number; transfers: number }
    >();
    for (const tx of txs) {
      const key = bucketKey(tx.createdAt);
      if (!buckets.has(key))
        buckets.set(key, { deposits: 0, withdrawals: 0, transfers: 0 });
      const bucket = buckets.get(key)!;
      const amount = Number(tx.amount);
      if (tx.type === "DEPOSIT") bucket.deposits += amount;
      else if (tx.type === "WITHDRAWAL") bucket.withdrawals += amount;
      else bucket.transfers += amount;
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, values]) => ({ date, ...values }));
  }

  async getUserGrowth() {
    const users = await this.prisma.user.findMany({
      select: { createdAt: true, isActive: true },
      orderBy: { createdAt: "asc" },
    });

    const buckets = new Map<string, { registrations: number }>();
    for (const u of users) {
      const key = u.createdAt.toISOString().slice(0, 10);
      if (!buckets.has(key)) buckets.set(key, { registrations: 0 });
      buckets.get(key)!.registrations += 1;
    }

    return {
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.isActive).length,
      dailyRegistrations: Array.from(buckets.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, v]) => ({ date, ...v })),
    };
  }

  async getPlatformOverviewCsv() {
    const overview = await this.getPlatformOverview();
    const lines = [
      "Metric,Value",
      `Total users,${overview.users.total}`,
      `Active users,${overview.users.active}`,
      `Deactivated users,${overview.users.deactivated}`,
      `Total wallets,${overview.wallets.total}`,
      `Total balance held,${overview.wallets.totalBalanceHeld}`,
      `Transactions today,${overview.transactions.today}`,
      `Transactions this month,${overview.transactions.thisMonth}`,
      "",
      "By status,Count",
      ...overview.transactions.byStatus.map((s) => `${s.status},${s.count}`),
      "",
      "By type,Count,Total amount",
      ...overview.transactions.byType.map(
        (t) => `${t.type},${t.count},${t.totalAmount}`,
      ),
    ];
    return lines.join("\n");
  }
}
