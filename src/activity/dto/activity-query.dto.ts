import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, Matches } from "class-validator";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = "must be a date in YYYY-MM-DD format";

export class ActivityOverviewQueryDto {
  @ApiPropertyOptional({
    description:
      "Day to report on (YYYY-MM-DD, company time zone). Defaults to today.",
    example: "2026-12-15",
  })
  @IsOptional()
  @Matches(DAY, { message: `date ${DAY_MESSAGE}` })
  date?: string;
}

export class UserActivityQueryDto {
  @ApiPropertyOptional({
    description:
      "First day of the range (YYYY-MM-DD). Defaults to 6 days before `to`.",
    example: "2026-12-09",
  })
  @IsOptional()
  @Matches(DAY, { message: `from ${DAY_MESSAGE}` })
  from?: string;

  @ApiPropertyOptional({
    description:
      "Last day of the range (YYYY-MM-DD), inclusive. Defaults to today. At most 92 days in all.",
    example: "2026-12-15",
  })
  @IsOptional()
  @Matches(DAY, { message: `to ${DAY_MESSAGE}` })
  to?: string;
}
