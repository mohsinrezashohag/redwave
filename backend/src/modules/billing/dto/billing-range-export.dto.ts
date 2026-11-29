import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { StatementPreviewLineResponse } from './billing.response';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The billing data export: any date range, one client or all. — App Review Feedback 2026-11-13 */
export class BillingRangeExportDto {
  @ApiProperty({ example: '2026-11-01', description: 'First sale_date included (#7).' })
  @Matches(DATE, { message: 'date_from must be YYYY-MM-DD' })
  date_from!: string;

  @ApiProperty({ example: '2026-11-30', description: 'Last sale_date included. At most 366 days after date_from.' })
  @Matches(DATE, { message: 'date_to must be YYYY-MM-DD' })
  date_to!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'One client; omitted = every active client with sales in the range.' })
  @IsOptional()
  @IsUUID()
  client_id?: string;
}

export class BillingRangeUnpricedResponse {
  @ApiProperty()
  product_id!: string;

  @ApiProperty()
  product_name!: string;

  @ApiProperty({ type: String, example: '2026-11-04' })
  sale_date!: string;
}

export class BillingRangeLineResponse extends StatementPreviewLineResponse {
  @ApiProperty({
    type: [String],
    description: 'Products on this sale with no billing rate in force on its sale date (priced as 0 until a rate is added).',
  })
  missing_rates!: string[];
}

export class BillingRangeClientResponse {
  @ApiProperty()
  client_id!: string;

  @ApiProperty()
  client_code!: string;

  @ApiProperty()
  client_name!: string;

  @ApiProperty({ example: 'CAD' })
  currency!: string;

  @ApiProperty({ type: Number })
  line_count!: number;

  @ApiProperty({ type: String, example: '1250.00', description: 'Decimal string, in the client currency.' })
  total_amount!: string;

  @ApiProperty({ type: () => [BillingRangeUnpricedResponse], description: 'Sold products with no billing rate in force.' })
  unpriced!: BillingRangeUnpricedResponse[];

  @ApiProperty({ type: () => [BillingRangeLineResponse], description: 'One row per sale (= household), per component. No GST.' })
  lines!: BillingRangeLineResponse[];
}

export class BillingRangeExportResponse {
  @ApiProperty({ type: String, example: '2026-11-01' })
  date_from!: string;

  @ApiProperty({ type: String, example: '2026-11-30' })
  date_to!: string;

  @ApiProperty({ type: () => [BillingRangeClientResponse], description: 'One entry per client (clients with no sales are left out when exporting all).' })
  clients!: BillingRangeClientResponse[];
}
