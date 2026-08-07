import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNumber, IsOptional, IsString, IsPositive } from "class-validator";

export class WithdrawDto {
  @ApiProperty({ example: 500, minimum: 0.01 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: "Cash withdrawal" })
  @IsOptional()
  @IsString()
  description?: string;
}
