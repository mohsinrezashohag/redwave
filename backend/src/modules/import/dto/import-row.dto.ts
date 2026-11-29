/**
 * Fix and import ONE skipped row of a committed batch (2026-11-30). The operator corrects the cells (or fixes the
 * setup, e.g. adds a rep's partner code) and imports just that row from the review page, instead of rebuilding
 * a file by hand.
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional } from 'class-validator';
import { ImportRowResponse } from './import.response';

export class ImportSingleRowDto {
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Corrected values, by system field (e.g. { "rep_code": "Redwave63" }). Omitted = re-check as is.',
  })
  @IsOptional()
  @IsObject()
  mapped_data?: Record<string, unknown>;
}

export class ImportSingleRowResponse {
  @ApiProperty({ description: 'True when the row was imported; false when it still misses something (see row.issue).' })
  imported!: boolean;

  @ApiProperty({ type: () => ImportRowResponse })
  row!: ImportRowResponse;
}
