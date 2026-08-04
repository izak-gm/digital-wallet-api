import { forwardRef, Module } from '@nestjs/common';
import { MpesaService } from './mpesa.service';
import { MpesaController } from './mpesa.controller';
import { WalletsModule } from '../wallets/wallets.module';

@Module({
  imports: [forwardRef(() => WalletsModule)],
  controllers: [MpesaController],
  providers: [MpesaService],
  exports: [MpesaService],
})
export class MpesaModule {}
