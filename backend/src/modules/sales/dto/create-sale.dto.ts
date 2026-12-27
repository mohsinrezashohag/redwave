import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
  IsEmail,
  ValidateIf,
} from 'class-validator';
import { SALE_TYPES, type SaleTypeKey } from '../sale-type.logic';

import { REGION_CODES } from '../../../common/geo/regions';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `mb ` → `MB`, so a lower-case code from a caller still validates. */
export const upperTrim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export const REGION_MESSAGE = 'province_state must be a Canadian province/territory or US state code (e.g. MB)';

export class SaleItemInput {
  @ApiProperty({ description: 'A product belonging to the sale’s client (active).' })
  @IsUUID()
  product_id!: string;
}

export class CreateSaleDto {
  @ApiProperty({ description: 'The client (must be an existing active client).' })
  @IsUUID()
  client_id!: string;

  @ApiPropertyOptional({
    description: 'Rep the sale belongs to. Defaults to the caller’s own rep; scope-authorized.',
  })
  @IsOptional()
  @IsUUID()
  rep_id?: string;

  @ApiPropertyOptional({
    example: '2026-01-10',
    description: 'YYYY-MM-DD. Defaults to today. GOVERNS the pay period.',
  })
  @IsOptional()
  @Matches(DATE, { message: 'sale_date must be a YYYY-MM-DD date' })
  sale_date?: string;

  @ApiPropertyOptional({
    example: '2026-01-15',
    description: 'YYYY-MM-DD. Reference only — drives no logic.',
  })
  @IsOptional()
  @Matches(DATE, { message: 'activation_date must be a YYYY-MM-DD date' })
  activation_date?: string;

  @ApiProperty({
    description:
      'The customer/household name. DERIVED from customer_first_name + customer_last_name when those are ' +
      'supplied, so the two can never disagree.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  customer_name!: string;

  @ApiPropertyOptional({
    example: 'Liam',
    description: 'Given name. The client bill prints first and last name as separate columns.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_first_name?: string;

  @ApiPropertyOptional({ example: 'Tremblay', description: 'Family name.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_last_name?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  street!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  city!: string;

  @ApiProperty({
    example: 'MB',
    description:
      'Province/territory or US state CODE (common/geo/regions). Required on every new write; legacy free text ' +
      'already stored is still returned as-is. — client meeting 2026-11-16',
  })
  @Transform(upperTrim)
  @IsIn(REGION_CODES, { message: REGION_MESSAGE })
  province_state!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  postal_code!: string;

  @ApiPropertyOptional({
    example: '(780) 581-7603',
    description: 'Customer phone. REQUIRED when a sale is entered by hand (422 without it); kept as written (max 30).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  customer_phone?: string;

  @ApiPropertyOptional({
    example: 'jane.doe@example.com',
    description: 'Customer email. REQUIRED when a sale is entered by hand (422 without it); max 200.',
  })
  @IsOptional()
  @ValidateIf((o: { customer_email?: string }) => !!o.customer_email?.trim())
  @IsEmail({}, { message: 'Enter a valid customer email address.' })
  @MaxLength(200)
  customer_email?: string;

  @ApiPropertyOptional({
    example: '49.895136, -97.138374',
    description: "Customer's GPS location, optional. Typed as given (coordinates or a map link), max 200.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  gps_location?: string;

  @ApiPropertyOptional({
    example: 'ORD-55821',
    description: 'PC ID / order number. REQUIRED when a sale is entered by hand (422 without it); max 60.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  pc_id?: string;

  @ApiPropertyOptional({
    description: 'Client house ID, where supplied (some clients do not provide one).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mpu_id?: string;

  @ApiPropertyOptional({
    description: 'Rep’s greenfield REQUEST at entry; an admin confirms/clears at validation.',
  })
  @IsOptional()
  @IsBoolean()
  is_greenfield?: boolean;

  @ApiPropertyOptional({
    enum: SALE_TYPES,
    description: 'Regular (default) / Greenfield / MDU / FTTN / Walleye / Drop permit. Only greenfield changes the pay (#9). Wins over is_greenfield.',
  })
  @IsOptional()
  @IsIn(SALE_TYPES)
  sale_type?: SaleTypeKey;

  @ApiProperty({ type: [SaleItemInput], description: 'One or more products on this sale.' })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SaleItemInput)
  items!: SaleItemInput[];
}
