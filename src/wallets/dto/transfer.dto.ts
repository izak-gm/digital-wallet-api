import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  IsPositive,
} from "class-validator";

export class TransferDto {
  @ApiProperty({ example: "bob@example.com" })
  @IsEmail()
  recipientEmail!: string;

  @ApiProperty({ example: 250, minimum: 0.01 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: "Lunch money" })
  @IsOptional()
  @IsString()
  description?: string;
}
