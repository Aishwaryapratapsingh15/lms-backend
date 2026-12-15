import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ActivityService } from "./activity.service";
import {
  ActivityOverviewQueryDto,
  UserActivityQueryDto,
} from "./dto/activity-query.dto";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/decorators/roles.decorator";
import { RequestWithUser } from "../common/interfaces/request-with-user.interface";

@ApiTags("Activity Tracker")
@ApiBearerAuth()
@Controller("activity")
@UseGuards(JwtAuthGuard, RolesGuard)
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Post("heartbeat")
  @HttpCode(200)
  @Roles("SUPER_ADMIN", "ADMIN", "SALES")
  @ApiOperation({
    summary:
      "Report that the signed-in user is actively using the LMS (sent by the frontend every 60 s while the tab is visible and in use)",
  })
  heartbeat(@Req() req: RequestWithUser) {
    return this.activityService.recordHeartbeat(
      req.user.id,
      req.user.sessionId,
    );
  }

  @Get("overview")
  @Roles("SUPER_ADMIN")
  @ApiOperation({
    summary:
      "Every active team member for one day: online now, active time, logins, logouts and lead actions",
  })
  overview(@Query() query: ActivityOverviewQueryDto) {
    return this.activityService.getOverview(query.date);
  }

  @Get("users/:id")
  @Roles("SUPER_ADMIN")
  @ApiOperation({
    summary:
      "One team member over a date range: daily active time, login sessions and lead actions",
  })
  userActivity(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: UserActivityQueryDto,
  ) {
    return this.activityService.getUserActivity(id, query.from, query.to);
  }
}
