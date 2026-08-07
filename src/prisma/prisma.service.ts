import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Runs a callback inside a Prisma interactive transaction.
   * Use for any operation that touches more than one table/row atomically
   * (e.g. deposit, withdraw, transfer).
   */
  async runInTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    return this.$transaction(fn);
  }
}
