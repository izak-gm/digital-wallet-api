import { Body, Controller, Logger, Post } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Public } from "../common/decorators/public.decorator";
import { WalletsService } from "../wallets/wallets.service";

/**
 * Endpoints Safaricom calls directly — never the browser/app client.
 * They must be @Public() because Safaricom cannot send our JWT.
 *
 * SECURITY: in production, lock these down at the network/proxy layer to
 * Safaricom's published IP ranges (see Daraja docs). @Public() only means
 * "no JWT required" — it is not a substitute for that IP allowlist.
 */
@ApiExcludeController() // internal webhook, not part of the public API surface
@Controller({ path: "mpesa", version: "1" })
export class MpesaController {
  private readonly logger = new Logger("MpesaCallback");

  constructor(private readonly walletsService: WalletsService) {}

  @Public()
  @Post("stk-callback")
  async handleStkCallback(@Body() body: any) {
    this.logger.log(`STK callback received: ${JSON.stringify(body)}`);

    const callback = body?.Body?.stkCallback;
    if (!callback) {
      // Malformed payload — ack anyway so Safaricom doesn't retry forever.
      return { ResultCode: 0, ResultDesc: "Accepted" };
    }

    const checkoutRequestId = callback.CheckoutRequestID;
    const resultCode = callback.ResultCode;

    try {
      await this.walletsService.confirmMpesaDeposit(
        checkoutRequestId,
        resultCode,
        body,
      );
    } catch (err) {
      this.logger.error("Failed to process STK callback", err as Error);
    }

    // Safaricom expects exactly this shape as acknowledgement, regardless
    // of what we did internally — returning an error here causes retries.
    return { ResultCode: 0, ResultDesc: "Accepted" };
  }

  @Public()
  @Post("b2c-result")
  async handleB2CResult(@Body() body: any) {
    this.logger.log(`B2C result received: ${JSON.stringify(body)}`);

    const result = body?.Result;
    if (!result) {
      return { ResultCode: 0, ResultDesc: "Accepted" };
    }

    const conversationId = result.ConversationID;
    const resultCode = result.ResultCode;

    try {
      await this.walletsService.confirmMpesaWithdrawal(
        conversationId,
        resultCode,
        body,
      );
    } catch (err) {
      this.logger.error("Failed to process B2C result callback", err as Error);
    }

    return { ResultCode: 0, ResultDesc: "Accepted" };
  }

  @Public()
  @Post("b2c-timeout")
  async handleB2CTimeout(@Body() body: any) {
    // Fires if Safaricom couldn't reach our ResultURL in time. Treat the
    // same as a failure so reserved funds get refunded rather than stuck.
    this.logger.warn(`B2C timeout received: ${JSON.stringify(body)}`);

    const result = body?.Result;
    if (result?.ConversationID) {
      try {
        await this.walletsService.confirmMpesaWithdrawal(
          result.ConversationID,
          1,
          body,
        );
      } catch (err) {
        this.logger.error("Failed to process B2C timeout", err as Error);
      }
    }

    return { ResultCode: 0, ResultDesc: "Accepted" };
  }
}
