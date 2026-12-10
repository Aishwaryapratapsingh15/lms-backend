import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { PublicFormsService } from './public-forms.service';

const parseReview = (value?: string) => {
  if (value === undefined || value === '') return undefined;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new BadRequestException({ message: ['needsReview must be true or false'] });
};

@ApiTags('Form Submissions')
@ApiBearerAuth()
@Controller('form-submissions')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FormSubmissionsController {
  constructor(private readonly publicFormsService: PublicFormsService) {}

  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'List general website enquiries for the admin UI' })
  findAll() {
    return this.publicFormsService.listGeneralEnquiries();
  }

  @Get('website-enquiries')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiQuery({ name: 'needsReview', required: false, type: Boolean })
  @ApiOperation({
    summary:
      'Website enquiries; ?needsReview=true lists the ones held back by spam screening',
  })
  websiteEnquiries(@Query('needsReview') needsReview?: string) {
    return this.publicFormsService.listWebsiteEnquiries(
      parseReview(needsReview),
    );
  }

  @Post('website-enquiries/:id/release')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({
    summary:
      'Release an enquiry held by spam screening: creates/attaches the lead and sends the normal sales email',
  })
  releaseEnquiry(@Param('id', ParseUUIDPipe) id: string) {
    return this.publicFormsService.releaseEnquiry(id);
  }

  @Get('job-applications')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiQuery({ name: 'needsReview', required: false, type: Boolean })
  @ApiOperation({
    summary:
      'Job applications; ?needsReview=true lists the ones held back by spam screening',
  })
  jobApplications(@Query('needsReview') needsReview?: string) {
    return this.publicFormsService.listJobApplications(parseReview(needsReview));
  }
}
