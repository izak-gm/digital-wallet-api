/*
  Warnings:

  - Added the required column `updatedAt` to the `transactions` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "TransactionChannel" AS ENUM ('INTERNAL', 'MPESA_STK', 'MPESA_B2C');

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "channel" "TransactionChannel" NOT NULL DEFAULT 'INTERNAL',
ADD COLUMN     "externalRef" TEXT,
ADD COLUMN     "merchantRequestId" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "phoneNumber" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- CreateIndex
CREATE INDEX "transactions_externalRef_idx" ON "transactions"("externalRef");
