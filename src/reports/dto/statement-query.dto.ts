import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsDateString, IsOptional } from "class-validator";

export class StatementQueryDto {
  @ApiPropertyOptional({
    example: "2026-07-01",
    description: 'Defaults to 30 days before "to"',
  })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({
    example: "2026-08-01",
    description: "Defaults to now",
  })
  @IsOptional()
  @IsDateString()
  to?: string;
}
