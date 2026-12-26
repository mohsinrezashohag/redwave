import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EquipmentStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const MONEY = /^\d+(\.\d{1,2})?$/; // exact decimal STRING (≤2 dp) — never a float (#1)
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateRepEquipmentDto {
  @ApiProperty({ example: 'iPad' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  equipment_type!: string;

  @ApiProperty({ example: 'SN-12345', description: 'Serial / asset tag.' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  identifier!: string;

  @ApiProperty({
    example: '250.00',
    description: 'Deposit held — exact decimal STRING, never a float.',
  })
  @IsString()
  @Matches(MONEY, {
    message: 'deposit_amount must be a decimal string with up to 2 decimal places',
  })
  deposit_amount!: string;

  @ApiProperty({ example: '2026-01-15', description: 'YYYY-MM-DD.' })
  @Matches(DATE, { message: 'assigned_date must be a YYYY-MM-DD date' })
  assigned_date!: string;

  @ApiPropertyOptional({
    example: 'assets/2026/12/uuid.jpg',
    description: 'Optional photo or PDF of the asset: a path returned by POST /v1/files (purpose asset), claimed here.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  file_path?: string;
}

export class UpdateRepEquipmentDto {
  @ApiPropertyOptional({ enum: EquipmentStatus, description: 'assigned → returned / withheld.' })
  @IsOptional()
  @IsEnum(EquipmentStatus)
  status?: EquipmentStatus;

  @ApiPropertyOptional({
    example: '2026-06-30',
    description: 'Defaults to today when status=returned.',
  })
  @IsOptional()
  @Matches(DATE, { message: 'returned_date must be a YYYY-MM-DD date' })
  returned_date?: string;

  // Asset details (2026-12-27): HR may correct them; omitted fields are unchanged.
  @ApiPropertyOptional({ example: 'iPad' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  equipment_type?: string;

  @ApiPropertyOptional({ example: 'SN-12345' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  identifier?: string;

  @ApiPropertyOptional({ example: '250.00', description: 'Exact decimal STRING, never a float.' })
  @IsOptional()
  @IsString()
  @Matches(MONEY, { message: 'deposit_amount must be a decimal string with up to 2 decimal places' })
  deposit_amount?: string;

  @ApiPropertyOptional({ example: '2026-01-15' })
  @IsOptional()
  @Matches(DATE, { message: 'assigned_date must be a YYYY-MM-DD date' })
  assigned_date?: string;

  @ApiPropertyOptional({
    example: 'assets/2026/12/uuid.jpg',
    description: 'Attach or replace the photo / PDF: a path returned by POST /v1/files (purpose asset).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  file_path?: string;
}
