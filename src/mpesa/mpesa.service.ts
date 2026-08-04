import { Injectable, Logger, BadGatewayException } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';

export interface StkPushResult {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

export interface B2CResult {
  ConversationID: string;
  OriginatorConversationID: string;
  ResponseCode: string;
  ResponseDescription: string;
}

@Injectable()
export class MpesaService {
  private readonly logger = new Logger("MpesaService");
  private readonly http: AxiosInstance;

  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor() {
    this.http = axios.create({ baseURL: this.baseUrl, timeout: 15000 });
  }

  private get baseUrl(): string {
    const env = process.env.MPESA_ENV;

    if (env === "sandbox") {
      return "https://sandbox.safaricom.co.ke";
    }

    if (env === "production") {
      return "https://api.safaricom.co.ke";
    }

    throw new Error(`Invalid MPESA_ENV: ${env}`);
  }

  /**
   * Fetches and caches an OAuth access token. Daraja tokens are valid ~1hr;
   * we refresh 60s early to avoid edge-of-expiry failures mid-request.
   */
  private async getAccessToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt) {
      return this.token;
    }

    const consumerKey = process.env.MPESA_CONSUMER_KEY;
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
    this.logger.log({
      keyLoaded: !!process.env.MPESA_CONSUMER_KEY,
      secretLoaded: !!process.env.MPESA_CONSUMER_SECRET,
    });
    const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
      "base64",
    );

    try {
      const { data } = await this.http.get("/oauth/v1/generate", {
        params: { grant_type: "client_credentials" },
        headers: { Authorization: `Basic ${auth}` },
      });
      this.logger.log(data);

      this.token = data.access_token;
      this.tokenExpiresAt = Date.now() + (Number(data.expires_in) - 60) * 1000;
      return this.token!;
    } catch (err) {
      this.logger.error("Failed to obtain M-Pesa access token", err as Error);
      throw new BadGatewayException("Could not authenticate with M-Pesa");
    }
  }

  private timestamp(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  /**
   * STK Push (Lipa Na M-Pesa Online) — prompts the customer's phone to
   * enter their PIN and pay into our shortcode. Used for deposits.
   */
  async initiateStkPush(
    phoneNumber: string,
    amount: number,
    accountReference: string,
    description = "Wallet deposit",
  ): Promise<StkPushResult> {
    const token = await this.getAccessToken();
    const shortcode = process.env.MPESA_SHORTCODE;
    const passkey = process.env.MPESA_PASSKEY;
    this.logger.log(shortcode,passkey)
    const timestamp = this.timestamp();
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString(
      "base64",
    );
    this.logger.log({
      token: token.substring(0, 20) + "...",
      shortcode,
      phoneNumber,
    });
    try {
      this.logger.warn("Entering danger zone")
      const { data } = await this.http.post(
        "/mpesa/stkpush/v1/processrequest",
        {
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: "CustomerPayBillOnline",
          Amount: Math.round(amount),
          PartyA: phoneNumber,
          PartyB: shortcode,
          PhoneNumber: phoneNumber,
          CallBackURL: `${process.env.MPESA_CALLBACK_BASE_URL}/stk-callback`,
          AccountReference: accountReference.slice(0, 12), // Daraja caps this at 12 chars
          TransactionDesc: description,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      this.logger.log(data)
      return data;
    } catch (err) {
      this.logger.error(
        "STK push request failed",
        (err as any)?.response?.data ?? err,
      );
      throw new BadGatewayException("Could not initiate M-Pesa payment prompt");
    }
  }

  /**
   * Queries the status of a previously-initiated STK push. Useful when the
   * async callback is delayed or lost — lets the client poll for a
   * definitive answer instead of waiting indefinitely.
   */
  async queryStkStatus(checkoutRequestId: string) {
    const token = await this.getAccessToken();
    const shortcode = process.env.MPESA_SHORTCODE;
    const timestamp = this.timestamp();
    const password = Buffer.from(
      `${shortcode}${process.env.MPESA_PASSKEY}${timestamp}`,
    ).toString("base64");

    try {
      const { data } = await this.http.post(
        "/mpesa/stkpushquery/v1/query",
        {
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      return data;
    } catch (err) {
      this.logger.error(
        "STK status query failed",
        (err as any)?.response?.data ?? err,
      );
      throw new BadGatewayException("Could not query M-Pesa payment status");
    }
  }

  /**
   * B2C (Business to Customer) — pays money out from our business
   * shortcode to a customer's M-Pesa number. Used for withdrawals.
   */
  async initiateB2C(
    phoneNumber: string,
    amount: number,
    remarks = "Wallet withdrawal",
  ): Promise<B2CResult> {
    const token = await this.getAccessToken();

    try {
      const { data } = await this.http.post(
        "/mpesa/b2c/v1/paymentrequest",
        {
          InitiatorName: process.env.MPESA_INITIATOR_NAME,
          SecurityCredential: process.env.MPESA_SECURITY_CREDENTIAL,
          CommandID: "BusinessPayment",
          Amount: Math.round(amount),
          PartyA: process.env.MPESA_B2C_SHORTCODE,
          PartyB: phoneNumber,
          Remarks: remarks,
          QueueTimeOutURL: `${process.env.MPESA_CALLBACK_BASE_URL}/b2c-timeout`,
          ResultURL: `${process.env.MPESA_CALLBACK_BASE_URL}/b2c-result`,
          Occasion: "WalletWithdrawal",
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      return data;
    } catch (err) {
      this.logger.error(
        "B2C payment request failed",
        (err as any)?.response?.data ?? err,
      );
      throw new BadGatewayException("Could not initiate M-Pesa payout");
    }
  }
}
