/**
 * Org-level sales settings (2026-12-25): whether a sale entered by hand waits for its manager's validation.
 */
import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateSalesSettingsDto {
  @ApiProperty({
    description:
      'true: a sale entered by hand waits as entered until the rep’s manager (or an Admin) validates it. false: a clean sale is validated on entry. Imports are not affected.',
  })
  @IsBoolean()
  require_manager_validation!: boolean;
}

export class SalesSettingsResponse {
  @ApiProperty()
  require_manager_validation!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  updated_at!: Date | null;
}
