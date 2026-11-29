import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Complete what an import left on a stand-in (2026-11-30). Every field is optional, and each is accepted only
 * when the sale is missing that detail (`missing_details` on the sale): the rep only from the Unassigned rep,
 * the client (with its products) only from the Unassigned client, products only when the import left one off,
 * the sale date only when the import could not read it, the customer only when it was missing.
 * — sales/sale-missing.logic
 */
export class CompleteSaleDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only when the sale is on the Unassigned rep.' })
  @IsOptional()
  @IsUUID()
  rep_id?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only when the sale is on the Unassigned client; send product_ids with it.' })
  @IsOptional()
  @IsUUID()
  client_id?: string;

  @ApiPropertyOptional({ type: [String], description: 'The products of the sale (replaces its items). With a new client, or when the import left a product off.' })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  product_ids?: string[];

  @ApiPropertyOptional({ example: '2026-11-24', description: 'Only when the import could not read the sale date.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'sale_date must be YYYY-MM-DD' })
  sale_date?: string;

  @ApiPropertyOptional({ example: 'Liam' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  customer_first_name?: string;

  @ApiPropertyOptional({ example: 'Tremblay' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_last_name?: string;
}
