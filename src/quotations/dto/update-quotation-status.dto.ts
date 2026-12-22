import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

// DRAFT is set only on create; "SENT" here is for quotations shared outside
// LeadFlow (e.g. on WhatsApp). Sending through LeadFlow sets it automatically.
export const SETTABLE_QUOTATION_STATUSES = ['SENT', 'ACCEPTED', 'REJECTED'] as const;

export class UpdateQuotationStatusDto {
  @ApiProperty({ enum: SETTABLE_QUOTATION_STATUSES })
  @IsIn(SETTABLE_QUOTATION_STATUSES)
  status!: (typeof SETTABLE_QUOTATION_STATUSES)[number];
}
