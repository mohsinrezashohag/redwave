/**
 * EquipmentController — /v1/equipment/{id}. Edit an asset (state assigned → returned / withheld, details,
 * the attached photo / PDF), open its file, delete it to Recently deleted and restore it. — arch §6.2
 */
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponses } from '../../common/errors/api-error-responses.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RepEquipmentService } from './rep-equipment.service';
import { UpdateRepEquipmentDto } from './dto/rep-equipment.dto';
import { AuthUser } from '../../common/rbac/auth-user.type';
import { FileUrlResponse } from '../documents/dto/document.response';
import { RemovedRepDocumentResponse, RepEquipmentResponse } from './dto/hrm.response';

@ApiTags('HRM / Reps')
@ApiBearerAuth()
@ApiErrorResponses()
@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipment: RepEquipmentService) {}

  @Patch(':id')
  @RequirePermission('hrm', 'edit')
  @ApiOperation({
    summary: 'Update an asset',
    description:
      'Requires hrm:edit. Transition to returned (sets returned_date) or withheld, correct the details, or ' +
      'attach / replace the photo or PDF (a path from POST /v1/files, purpose asset). Audited.',
  })
  @ApiOkResponse({ type: RepEquipmentResponse })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRepEquipmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.equipment.update(id, dto, user);
  }

  @Get(':id/file-url')
  @RequirePermission('hrm', 'view')
  @ApiOperation({
    summary: "Open an asset's photo or PDF",
    description: 'Requires hrm:view. A short-TTL signed URL; 404 when no file is attached.',
  })
  @ApiOkResponse({ type: FileUrlResponse })
  fileUrl(@Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.fileUrl(id);
  }

  @Delete(':id')
  @RequirePermission('hrm', 'delete')
  @ApiOperation({
    summary: 'Move an asset to Recently deleted',
    description: 'Requires hrm:delete. Restorable for 30 days; after that the daily purge removes it for good. Audited.',
  })
  @ApiOkResponse({ type: RemovedRepDocumentResponse })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('id') actorId: string) {
    return this.equipment.remove(id, actorId);
  }

  @Post(':id/restore')
  @RequirePermission('hrm', 'delete')
  @ApiOperation({
    summary: 'Restore a recently deleted asset',
    description: 'Requires hrm:delete. 409 once the 30 days have passed. Audited.',
  })
  @ApiCreatedResponse({ type: RepEquipmentResponse })
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('id') actorId: string) {
    return this.equipment.restore(id, actorId);
  }
}
