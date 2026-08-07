import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNumber, IsOptional, IsString, IsPositive } from "class-validator";

export class DepositDto {
  @ApiProperty({ example: 1000, minimum: 0.01 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: "Top up via M-Pesa" })
  @IsOptional()
  @IsString()
  description?: string;
}
