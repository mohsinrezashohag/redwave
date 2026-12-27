import { FIELD_GROUPS, FieldGroup } from '../../../common/export/export-fields.registry';
import { ApiProperty } from '@nestjs/swagger';

export class ExportLayoutColumnResponse {
  @ApiProperty({ example: 'internet_rate' })
  field!: string;

  @ApiProperty({ type: String, required: false, example: 'Internet Rate' })
  header?: string;
}

export class ExportLayoutResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: 'payroll' })
  report_type!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null = the report-wide layout.' })
  client_id!: string | null;

  @ApiProperty({ type: [ExportLayoutColumnResponse] })
  columns!: ExportLayoutColumnResponse[];

  @ApiProperty()
  is_active!: boolean;

  @ApiProperty()
  created_by!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: Date;
}

export class ExportFieldResponse {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty({ description: 'Summed by the workbook’s SUBTOTAL strip where one exists.' })
  money!: boolean;

  @ApiProperty({ description: 'Cannot be removed — the formulas or the row’s identity depend on it.' })
  required!: boolean;

  @ApiProperty({ enum: FIELD_GROUPS, description: 'How the admin screen groups the field (display only).' })
  group!: FieldGroup;
}

export class ExportRegistryEntryResponse {
  @ApiProperty({ example: 'payroll' })
  report_type!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty({
    description:
      'True when a live SUBTOTAL strip constrains the layout — money columns must then stay contiguous.',
  })
  has_formula_strip!: boolean;

  @ApiProperty({ type: [ExportFieldResponse] })
  fields!: ExportFieldResponse[];

  @ApiProperty({ type: [ExportLayoutColumnResponse] })
  default_columns!: ExportLayoutColumnResponse[];

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'A sample row — the export analogue of an import template.',
  })
  sample_row!: Record<string, string>;

  @ApiProperty({ description: 'True when an export of this report actually uses a saved layout today.' })
  applied!: boolean;
}

export class DeletedExportLayoutResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'True when the deleted layout was in use; the report is back on the built-in default.' })
  was_in_use!: boolean;
}
