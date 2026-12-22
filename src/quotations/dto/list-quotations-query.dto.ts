import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ListQuotationsQueryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  leadId!: string;
}
