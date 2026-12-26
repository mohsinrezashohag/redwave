import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExportFormat, ExpenseReportStatus } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID, Matches } from 'class-validator';

/**
 * Request an expense export. — SRS EXP-010
 * Produces a stored {@link ExpenseExport} record with a (currently stubbed) `file_url`; the real
 * PDF/Excel generation is deferred (CLAUDE §12), like the HRM document upload.
 */
export class CreateExportDto {
  @ApiProperty({ enum: ExportFormat, example: 'excel' })
  @IsEnum(ExportFormat)
  format!: ExportFormat;

  @ApiPropertyOptional({ description: 'Restrict to one client.' })
  @IsOptional()
  @IsUUID()
  client_id?: string;

  @ApiPropertyOptional({ description: 'Restrict to one pay period.' })
  @IsOptional()
  @IsUUID()
  pay_period_id?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The expense-list filters for the server-built files (weekly workbook + receipts PDF). Same meaning as the
 * list query; the server applies the caller's scope on top (§5).
 */
export class ExpenseFileExportDto {
  @ApiPropertyOptional({ enum: ExpenseReportStatus })
  @IsOptional()
  @IsEnum(ExpenseReportStatus)
  status?: ExpenseReportStatus;

  @ApiPropertyOptional({ example: 'meals' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  rep_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  client_id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  pay_period_id?: string;

  @ApiPropertyOptional({ example: '2026-12-14' })
  @IsOptional()
  @Matches(DATE, { message: 'from must be a YYYY-MM-DD date' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-20' })
  @IsOptional()
  @Matches(DATE, { message: 'to must be a YYYY-MM-DD date' })
  to?: string;

  @ApiPropertyOptional({ description: 'Search the description.' })
  @IsOptional()
  @IsString()
  search?: string;
}

/** The expense sheet: the same filters plus the file type. */
export class ExpenseSheetExportDto extends ExpenseFileExportDto {
  @ApiPropertyOptional({ enum: ['xlsx', 'csv', 'pdf'], default: 'xlsx' })
  @IsOptional()
  @IsIn(['xlsx', 'csv', 'pdf'])
  format?: 'xlsx' | 'csv' | 'pdf';
}
