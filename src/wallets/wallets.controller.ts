import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { WalletsService } from './wallets.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { DepositDto } from './dto/deposit.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { TransferDto } from './dto/transfer.dto';
import e from 'express';

@ApiTags('Wallets')
@ApiBearerAuth('access-token')
@Controller({ path: 'wallets', version: '1' })
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @ApiOperation({ summary: 'Get the current user\'s wallet' })
  @Get('me')
  getMyWallet(@CurrentUser('userId') userId: string) {
    return this.walletsService.getWalletByUserId(userId);
  }

  @ApiOperation({ summary: 'Deposit money into the current user\'s wallet' })
  @Post('deposit')
  deposit(@CurrentUser('userId') userId: string, @Body() dto: DepositDto) {
    return this.walletsService.deposit(userId, dto);
  }

  @ApiOperation({ summary: 'Withdraw money from the current user\'s wallet' })
  @Post('withdraw')
  withdraw(@CurrentUser('userId') userId: string, @Body() dto: WithdrawDto) {
    return this.walletsService.withdraw(userId, dto);
  }

  @ApiOperation({ summary: 'Transfer money to another user by email' })
  @Post('transfer')
  transfer(@CurrentUser('userId') userId: string, @Body() dto: TransferDto) {
    return this.walletsService.transfer(userId, dto);
  }
}
