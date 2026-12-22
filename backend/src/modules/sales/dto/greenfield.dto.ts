import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { SALE_TYPES, type SaleTypeKey } from '../sale-type.logic';

/**
 * Set a sale's type before it enters a pay run (any age). `sale_type` is the dropdown (2026-12-23);
 * the older `is_greenfield` boolean still works (true → greenfield, false → back to regular). One of
 * the two is required. Recomputes counts_toward_tally on the internet items.
 */
export class SetGreenfieldDto {
  @ApiPropertyOptional({ enum: SALE_TYPES, description: 'The sale type. Wins over is_greenfield.' })
  @IsOptional()
  @IsIn(SALE_TYPES)
  sale_type?: SaleTypeKey;

  @ApiPropertyOptional({
    description: 'Legacy: true = greenfield, false = clear greenfield (back to regular).',
  })
  @IsOptional()
  @IsBoolean()
  is_greenfield?: boolean;
}
