/**
 * SalesSettingsController — /v1/sales-settings: the org-level sales policy (2026-12-25).
 *
 * READ is authenticated-only (the sale form tells the rep whether their sale will wait for validation).
 * WRITE is `settings:edit` (Super Admin): it decides whether sales reach a commission report on entry.
 */
import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponses } from '../../common/errors/api-error-responses.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { SalesSettingsService } from './sales-settings.service';
import { SalesSettingsResponse, UpdateSalesSettingsDto } from './dto/sales-settings.dto';

@ApiTags('Sales')
@ApiBearerAuth()
@ApiErrorResponses()
@Controller('sales-settings')
export class SalesSettingsController {
  constructor(private readonly settings: SalesSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Read the org sales settings (manager validation switch)' })
  @ApiOkResponse({ type: SalesSettingsResponse })
  get(): Promise<SalesSettingsResponse> {
    return this.settings.get();
  }

  @Patch()
  @RequirePermission('settings', 'edit')
  @ApiOperation({ summary: 'Turn manager validation of new sales on or off (Super Admin)' })
  @ApiOkResponse({ type: SalesSettingsResponse })
  update(@Body() dto: UpdateSalesSettingsDto, @CurrentUser() user: AuthUser): Promise<SalesSettingsResponse> {
    return this.settings.update(dto, user.id);
  }
}
