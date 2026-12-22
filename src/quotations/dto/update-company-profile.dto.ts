import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { GST_STATE_CODES } from '../gst-states';

export class UpdateCompanyProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200)
  name?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  address?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20)
  gstin?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20)
  pan?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsEmail()
  email?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsIn(GST_STATE_CODES)
  stateCode?: string;

  @ApiPropertyOptional({ example: 'EICE' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9-]{1,12}$/, {
    message: 'Prefix can use letters, numbers and dashes (up to 12)',
  })
  quotationPrefix?: string;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  validityDays?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(8000)
  defaultTerms?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  bankDetails?: string;
}
