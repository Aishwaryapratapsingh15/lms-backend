import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { QuotationItemDto } from './quotation-item.dto';
import { GST_STATE_CODES } from '../gst-states';

// Fields shared by create and update; leadId is only needed on create.
export class QuotationFieldsDto {
  @ApiProperty()
  @IsDateString()
  quotationDate!: string;

  @ApiProperty()
  @IsDateString()
  validUntil!: string;

  @ApiProperty({ example: 'Ashoka University' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  clientName!: string;

  @ApiPropertyOptional({ example: 'Sonipat, Haryana, India' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  clientAddress?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  clientGstin?: string;

  @ApiPropertyOptional({ default: 'India' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  countryOfSupply?: string;

  @ApiProperty({ example: 'Delhi' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  placeOfSupply!: string;

  @ApiPropertyOptional({ example: '07' })
  @IsOptional()
  @IsIn(GST_STATE_CODES)
  placeOfSupplyCode?: string;

  @ApiProperty({ type: [QuotationItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuotationItemDto)
  items!: QuotationItemDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  terms?: string;
}

export class CreateQuotationDto extends QuotationFieldsDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  leadId!: string;
}
