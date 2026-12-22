import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { QuotationsService } from './quotations.service';
import { CreateQuotationDto, QuotationFieldsDto } from './dto/create-quotation.dto';
import { UpdateQuotationStatusDto } from './dto/update-quotation-status.dto';
import { SendQuotationDto } from './dto/send-quotation.dto';
import { ListQuotationsQueryDto } from './dto/list-quotations-query.dto';
import { GST_STATES } from './gst-states';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';

@ApiTags('Quotations')
@ApiBearerAuth()
@Controller('quotations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'ADMIN', 'SALES')
export class QuotationsController {
  constructor(private readonly quotations: QuotationsService) {}

  @Get('states')
  @ApiOperation({ summary: 'Indian states with GST codes (place of supply options)' })
  states() {
    return GST_STATES;
  }

  @Get()
  @ApiOperation({ summary: "List a lead's quotations" })
  list(@Query() query: ListQuotationsQueryDto, @Req() req: RequestWithUser) {
    return this.quotations.listForLead(query.leadId, req.user);
  }

  @Post()
  @ApiOperation({ summary: 'Create a draft quotation for a lead' })
  create(@Body() dto: CreateQuotationDto, @Req() req: RequestWithUser) {
    return this.quotations.create(dto, req.user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one quotation' })
  findOne(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.quotations.findOne(id, req.user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit a draft quotation' })
  update(
    @Param('id') id: string,
    @Body() dto: QuotationFieldsDto,
    @Req() req: RequestWithUser,
  ) {
    return this.quotations.update(id, dto, req.user);
  }

  @Post(':id/duplicate')
  @ApiOperation({ summary: 'Copy a quotation into a new draft (for revisions)' })
  duplicate(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.quotations.duplicate(id, req.user);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Mark a quotation as sent, accepted or rejected' })
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateQuotationStatusDto,
    @Req() req: RequestWithUser,
  ) {
    return this.quotations.updateStatus(id, dto.status, req.user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a draft quotation' })
  remove(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.quotations.remove(id, req.user);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the quotation as a PDF' })
  async pdf(
    @Param('id') id: string,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.quotations.pdf(id, req.user);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'private, no-store',
    });
    res.end(buffer);
  }

  @Post(':id/send')
  @UseGuards(RateLimitGuard)
  @RateLimit(300, 3600)
  @ApiOperation({ summary: 'Email the quotation PDF to the client from LeadFlow' })
  send(
    @Param('id') id: string,
    @Body() dto: SendQuotationDto,
    @Req() req: RequestWithUser,
  ) {
    return this.quotations.send(id, dto, req.user);
  }
}
