import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

export enum VolumePeriod {
  DAILY = 'daily',
  WEEKLY = 'weekly',
}

export class VolumeQueryDto {
  @ApiPropertyOptional({ enum: VolumePeriod, default: VolumePeriod.DAILY })
  @IsOptional()
  @IsEnum(VolumePeriod)
  period?: VolumePeriod = VolumePeriod.DAILY;
}
