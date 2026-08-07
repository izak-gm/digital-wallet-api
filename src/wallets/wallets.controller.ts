import { Body, Controller, Get, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { WalletsService } from "./wallets.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { DepositDto } from "./dto/deposit.dto";
import { WithdrawDto } from "./dto/withdraw.dto";
import { TransferDto } from "./dto/transfer.dto";
import { MpesaDepositDto } from "../mpesa/dto/mpesa-deposit.dto";
import { MpesaWithdrawDto } from "../mpesa/dto/mpesa-withdraw.dto";

@ApiTags("Wallets")
@ApiBearerAuth("access-token")
@Controller({ path: "wallets", version: "1" })
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @ApiOperation({ summary: "Get the current user's wallet" })
  @Get("me")
  getMyWallet(@CurrentUser("userId") userId: string) {
    return this.walletsService.getWalletByUserId(userId);
  }

  @ApiOperation({
    summary:
      "Deposit money into the current user's wallet (internal, immediate)",
  })
  @Post("deposit")
  deposit(@CurrentUser("userId") userId: string, @Body() dto: DepositDto) {
    return this.walletsService.deposit(userId, dto);
  }

  @ApiOperation({
    summary:
      "Withdraw money from the current user's wallet (internal, immediate)",
  })
  @Post("withdraw")
  withdraw(@CurrentUser("userId") userId: string, @Body() dto: WithdrawDto) {
    return this.walletsService.withdraw(userId, dto);
  }

  @ApiOperation({ summary: "Transfer money to another user by email" })
  @Post("transfer")
  transfer(@CurrentUser("userId") userId: string, @Body() dto: TransferDto) {
    return this.walletsService.transfer(userId, dto);
  }

  @ApiOperation({
    summary: "Deposit via M-Pesa STK Push",
    description:
      "Sends an STK prompt to the given phone number. Returns immediately with a PENDING transaction — the wallet is credited only after M-Pesa confirms via callback. Poll GET /transactions/:id for the final status.",
  })
  @Post("deposit/mpesa")
  depositViaMpesa(
    @CurrentUser("userId") userId: string,
    @Body() dto: MpesaDepositDto,
  ) {
    return this.walletsService.initiateMpesaDeposit(
      userId,
      dto.phoneNumber,
      dto.amount,
      dto.description,
    );
  }

  @ApiOperation({
    summary: "Withdraw via M-Pesa B2C payout",
    description:
      "Reserves (debits) the amount immediately and initiates a B2C payout. Returns a PENDING transaction — funds are refunded automatically if the payout ultimately fails. Poll GET /transactions/:id for the final status.",
  })
  @Post("withdraw/mpesa")
  withdrawViaMpesa(
    @CurrentUser("userId") userId: string,
    @Body() dto: MpesaWithdrawDto,
  ) {
    return this.walletsService.initiateMpesaWithdrawal(
      userId,
      dto.phoneNumber,
      dto.amount,
      dto.description,
    );
  }
}
