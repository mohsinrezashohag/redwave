/**
 * The billing data export (App Review Feedback 2026-11-13, High): "billing is done offline; the app only
 * needs to export the billing data, client-wise", over a custom start and end date. Priced by the same path
 * as a statement (StatementService.priceClientWindow), from client_billing_rates ONLY (#3). Nothing is
 * numbered, frozen or stored; the browser builds the CSV/Excel/PDF from the rows. Audited.
 */
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponses } from '../../common/errors/api-error-responses.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { StatementService } from './statement.service';
import { BillingRangeExportDto, BillingRangeExportResponse } from './dto/billing-range-export.dto';

@ApiTags('Billing & Statements')
@ApiBearerAuth()
@ApiErrorResponses()
@Controller('billing-exports')
export class BillingRangeExportController {
  constructor(private readonly statements: StatementService) {}

  @Post()
  @HttpCode(200)
  @RequirePermission('billing', 'export')
  @ApiOperation({
    summary: 'Billing data for any date range, client-wise (2026-11-30)',
    description:
      'Requires billing:export. One row per billable sale whose sale_date is in [date_from, date_to], priced from client billing rates exactly like a statement, for one client or every active client with sales. Nothing is numbered or stored. A product with no rate is listed (missing_rates / unpriced), never silently dropped. Audited.',
  })
  @ApiOkResponse({ type: BillingRangeExportResponse })
  export(@Body() dto: BillingRangeExportDto, @CurrentUser() user: AuthUser) {
    return this.statements.exportRange(dto, user.id);
  }
}
