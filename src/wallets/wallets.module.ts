import { forwardRef, Module } from "@nestjs/common";
import { WalletsService } from "./wallets.service";
import { WalletsController } from "./wallets.controller";
import { MpesaModule } from "../mpesa/mpesa.module";

@Module({
  imports: [forwardRef(() => MpesaModule)],
  controllers: [WalletsController],
  providers: [WalletsService],
  exports: [WalletsService],
})
export class WalletsModule {}
