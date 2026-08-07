import { ApiProperty } from "@nestjs/swagger";
import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
} from "class-validator";

export class MpesaWithdrawDto {
  @ApiProperty({
    example: "254712345678",
    description: "M-Pesa registered phone number in 2547XXXXXXXX format",
  })
  @IsString()
  @Matches(/^254[17]\d{8}$/, {
    message: "Phone number must be in the format 2547XXXXXXXX or 2541XXXXXXXX",
  })
  phoneNumber!: string;

  @ApiProperty({ example: 500, minimum: 1 })
  @IsNumber({ maxDecimalPlaces: 0 })
  @IsPositive()
  amount!: number;

  @IsOptional()
  @IsString()
  description?: string;
}
