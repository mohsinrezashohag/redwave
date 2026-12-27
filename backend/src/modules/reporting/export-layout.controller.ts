/**
 * ExportLayoutController — /v1/export-layouts: admin-configurable export columns.
 *
 * Reads are `reports:view` (an admin needs to see what a report will contain); writes are `settings:edit`,
 * because a layout governs the shape of documents leaving the business. No new permission.
 *
 * The #3 boundary is not enforced here — it lives in the field registry, so a payroll layout naming a
 * client-rate field is rejected at validation rather than merely hidden from a picker. — arch §6
 */
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponses } from '../../common/errors/api-error-responses.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { ExportLayoutService } from '../../common/export/export-layout.service';
import { ReviseExportLayoutDto, SaveExportLayoutDto } from './dto/export-layout.dto';
import {
  DeletedExportLayoutResponse,
  ExportLayoutResponse,
  ExportRegistryEntryResponse,
} from './dto/export-layout.response';

@ApiTags('Reporting & Dashboards')
@ApiBearerAuth()
@ApiErrorResponses()
@Controller('export-layouts')
export class ExportLayoutController {
  constructor(private readonly layouts: ExportLayoutService) {}

  @Get('registry')
  @RequirePermission('reports', 'view')
  @ApiOperation({
    summary: 'The fields each report type may put in a column, plus its default layout and a sample row',
    description:
      'Requires reports:view. This is the #3 boundary made visible: the payroll report offers no ' +
      'client-rate field and the statement offers no rep-pay field. The sample row is the export ' +
      'analogue of an import template.',
  })
  @ApiOkResponse({ type: ExportRegistryEntryResponse, isArray: true })
  registry() {
    return this.layouts.registry();
  }

  @Get()
  @RequirePermission('reports', 'view')
  @ApiOperation({ summary: 'List saved export layouts', description: 'Requires reports:view.' })
  @ApiQuery({ name: 'report_type', required: false, description: 'Narrow to one report type.' })
  @ApiOkResponse({ type: ExportLayoutResponse, isArray: true })
  list(@Query('report_type') reportType?: string) {
    return this.layouts.list(reportType);
  }

  @Post()
  @RequirePermission('settings', 'edit')
  @ApiOperation({
    summary: 'Save an export layout',
    description:
      'Requires settings:edit. Validated against the registry BEFORE it is stored — an unrenderable ' +
      'layout never reaches the database, so a download cannot fail in front of whoever needed the file. ' +
      'A field from another report type is rejected (#3), as is a layout that would break a workbook’s ' +
      'SUBTOTAL strip.',
  })
  @ApiOkResponse({ type: ExportLayoutResponse })
  save(@Body() dto: SaveExportLayoutDto, @CurrentUser() user: AuthUser) {
    return this.layouts.save(dto, user);
  }

  @Put(':id')
  @RequirePermission('settings', 'edit')
  @ApiOperation({
    summary: 'Edit a saved export layout',
    description:
      'Requires settings:edit. Saved as a NEW version that is put in use; the old one is kept (switched off) ' +
      'so a statement issued with it still renders exactly as issued (#2). Validated like a save.',
  })
  @ApiOkResponse({ type: ExportLayoutResponse })
  revise(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviseExportLayoutDto, @CurrentUser() user: AuthUser) {
    return this.layouts.revise(id, dto, user);
  }

  @Post(':id/activate')
  @RequirePermission('settings', 'edit')
  @ApiOperation({
    summary: 'Put a saved export layout in use',
    description: 'Requires settings:edit. Switches off the layout in use for the same report (and client).',
  })
  @ApiOkResponse({ type: ExportLayoutResponse })
  activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.layouts.activate(id, user);
  }

  @Post(':id/deactivate')
  @RequirePermission('settings', 'edit')
  @ApiOperation({
    summary: 'Stop using an export layout',
    description: 'Requires settings:edit. The report then uses the built-in default until a layout is put in use.',
  })
  @ApiOkResponse({ type: ExportLayoutResponse })
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.layouts.deactivate(id, user);
  }

  @Delete(':id')
  @RequirePermission('settings', 'edit')
  @ApiOperation({
    summary: 'Delete an export layout',
    description:
      'Requires settings:edit. Removed from the list for good and never chosen again. The record is kept, ' +
      'hidden, so a statement issued with it still renders exactly as issued (#2). Deleting the layout in ' +
      'use puts the report back on the built-in default.',
  })
  @ApiOkResponse({ type: DeletedExportLayoutResponse })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.layouts.remove(id, user);
  }
}
