import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, SessionEndReason } from "@prisma/client";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";
import {
  DEFAULT_ACTIVITY_TIMEZONE,
  HEARTBEAT_INTERVAL_SECONDS,
  ONLINE_WINDOW_SECONDS,
  addDays,
  creditSeconds,
  dayKey,
  dayToDbDate,
  daysBetweenInclusive,
  dbDateToDay,
  isValidDay,
  isValidTimeZone,
  startOfDay,
} from "./activity-time.util";

type Db = PrismaService | Prisma.TransactionClient;

export interface SessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

const MAX_RANGE_DAYS = 92;
const DEFAULT_RANGE_DAYS = 7;
const MAX_SESSIONS_RETURNED = 200;
const MAX_SESSIONS_SCANNED = 2000;
const RECENT_ACTIONS_LIMIT = 50;

export function sessionMetaFromRequest(req: Request): SessionMeta {
  const userAgent = req.headers["user-agent"];
  return {
    ipAddress: req.ip?.slice(0, 100),
    userAgent:
      typeof userAgent === "string" ? userAgent.slice(0, 500) : undefined,
  };
}

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);
  readonly timeZone: string;

  constructor(
    private readonly prisma: PrismaService,
    configService: ConfigService,
  ) {
    const configured = configService.get<string>("ACTIVITY_TIMEZONE")?.trim();
    if (configured && !isValidTimeZone(configured)) {
      this.logger.warn(
        `ACTIVITY_TIMEZONE "${configured}" is not a valid time zone; using ${DEFAULT_ACTIVITY_TIMEZONE}`,
      );
    }
    this.timeZone =
      configured && isValidTimeZone(configured)
        ? configured
        : DEFAULT_ACTIVITY_TIMEZONE;
  }

  // --- Session lifecycle (called from auth and users) -----------------------

  async startSession(
    userId: string,
    meta: SessionMeta,
    db: Db = this.prisma,
  ): Promise<string> {
    const session = await db.userSession.create({
      data: {
        userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
      select: { id: true },
    });
    return session.id;
  }

  endSession(
    sessionId: string,
    reason: SessionEndReason,
    db: Db = this.prisma,
  ) {
    return db.userSession.updateMany({
      where: { id: sessionId, endedAt: null },
      data: { endedAt: new Date(), endReason: reason },
    });
  }

  /**
   * Closes every open session of a user. Returns the Prisma query unawaited so
   * it can also be passed to an array-style `$transaction([...])`.
   */
  endAllSessions(
    userId: string,
    reason: SessionEndReason,
    db: Db = this.prisma,
  ) {
    return db.userSession.updateMany({
      where: { userId, endedAt: null },
      data: { endedAt: new Date(), endReason: reason },
    });
  }

  // --- Heartbeat --------------------------------------------------------------

  async recordHeartbeat(userId: string, sessionId?: string) {
    const now = new Date();
    const day = dayToDbDate(dayKey(now, this.timeZone));

    const credited = await this.prisma.$transaction(async (tx) => {
      // Lock the user's presence row so heartbeats from two tabs or devices
      // arriving together are credited one after the other, never twice.
      await tx.$executeRaw`
        INSERT INTO "UserPresence" ("userId") VALUES (${userId})
        ON CONFLICT ("userId") DO NOTHING`;
      const rows = await tx.$queryRaw<{ lastBeatAt: Date | null }[]>`
        SELECT "lastBeatAt" FROM "UserPresence"
        WHERE "userId" = ${userId} FOR UPDATE`;
      const credit = creditSeconds(rows[0]?.lastBeatAt ?? null, now);

      await tx.userPresence.update({
        where: { userId },
        data: { lastBeatAt: now },
      });
      await tx.userDailyActivity.upsert({
        where: { userId_day: { userId, day } },
        create: {
          userId,
          day,
          activeSeconds: credit,
          firstSeenAt: now,
          lastSeenAt: now,
        },
        update: {
          activeSeconds: { increment: credit },
          lastSeenAt: now,
        },
      });
      if (sessionId) {
        await tx.userSession.updateMany({
          where: { id: sessionId, userId, endedAt: null },
          data: { activeSeconds: { increment: credit }, lastSeenAt: now },
        });
      }
      return credit;
    });

    return {
      ok: true,
      creditedSeconds: credited,
      heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
    };
  }

  // --- Reports (Super Admin) -------------------------------------------------

  today(): string {
    return dayKey(new Date(), this.timeZone);
  }

  private isOnline(lastBeatAt: Date | null | undefined, now: Date): boolean {
    return (
      !!lastBeatAt &&
      now.getTime() - lastBeatAt.getTime() <= ONLINE_WINDOW_SECONDS * 1000
    );
  }

  // A recent heartbeat alone is not enough: someone who just logged out
  // still has one, but no open session.
  private openSessionWhere(now: Date) {
    return {
      endedAt: null,
      lastSeenAt: {
        gte: new Date(now.getTime() - ONLINE_WINDOW_SECONDS * 1000),
      },
    };
  }

  private parseDay(
    value: string | undefined,
    field: string,
  ): string | undefined {
    if (value === undefined || value === "") return undefined;
    if (!isValidDay(value)) {
      throw new BadRequestException(
        `${field} must be a date in YYYY-MM-DD format`,
      );
    }
    return value;
  }

  async getOverview(dateInput?: string) {
    const day = this.parseDay(dateInput, "date") ?? this.today();
    const from = startOfDay(day, this.timeZone);
    const to = startOfDay(addDays(day, 1), this.timeZone);
    const now = new Date();

    const [users, daily, logins, logouts, actions, live] = await Promise.all([
      this.prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          presence: { select: { lastBeatAt: true } },
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.userDailyActivity.findMany({
        where: { day: dayToDbDate(day) },
      }),
      this.prisma.userSession.groupBy({
        by: ["userId"],
        where: { startedAt: { gte: from, lt: to } },
        _count: { _all: true },
        _min: { startedAt: true },
      }),
      this.prisma.userSession.groupBy({
        by: ["userId"],
        where: { endedAt: { gte: from, lt: to } },
        _max: { endedAt: true },
      }),
      this.prisma.leadActivity.groupBy({
        by: ["actorId"],
        where: { actorId: { not: null }, createdAt: { gte: from, lt: to } },
        _count: { _all: true },
      }),
      this.prisma.userSession.groupBy({
        by: ["userId"],
        where: this.openSessionWhere(now),
      }),
    ]);
    const liveUsers = new Set(live.map((row) => row.userId));

    const dailyByUser = new Map(daily.map((row) => [row.userId, row]));
    const loginsByUser = new Map(logins.map((row) => [row.userId, row]));
    const logoutsByUser = new Map(logouts.map((row) => [row.userId, row]));
    const actionsByUser = new Map(
      actions.map((row) => [row.actorId, row._count._all]),
    );

    const rows = users
      .map((user) => {
        const lastBeatAt = user.presence?.lastBeatAt ?? null;
        const dayRow = dailyByUser.get(user.id);
        const login = loginsByUser.get(user.id);
        return {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          },
          online: this.isOnline(lastBeatAt, now) && liveUsers.has(user.id),
          lastSeenAt: lastBeatAt,
          activeSeconds: dayRow?.activeSeconds ?? 0,
          firstSeenAt: dayRow?.firstSeenAt ?? null,
          lastSeenOnDay: dayRow?.lastSeenAt ?? null,
          logins: login?._count._all ?? 0,
          firstLoginAt: login?._min.startedAt ?? null,
          lastLogoutAt: logoutsByUser.get(user.id)?._max.endedAt ?? null,
          actions: actionsByUser.get(user.id) ?? 0,
        };
      })
      .sort(
        (a, b) =>
          Number(b.online) - Number(a.online) ||
          b.activeSeconds - a.activeSeconds ||
          a.user.name.localeCompare(b.user.name),
      );

    return {
      day,
      timeZone: this.timeZone,
      generatedAt: now,
      onlineWindowSeconds: ONLINE_WINDOW_SECONDS,
      summary: {
        onlineNow: rows.filter((row) => row.online).length,
        activeUsers: rows.filter((row) => row.activeSeconds > 0).length,
        totalActiveSeconds: rows.reduce(
          (sum, row) => sum + row.activeSeconds,
          0,
        ),
        logins: rows.reduce((sum, row) => sum + row.logins, 0),
        actions: rows.reduce((sum, row) => sum + row.actions, 0),
      },
      users: rows,
    };
  }

  async getUserActivity(userId: string, fromInput?: string, toInput?: string) {
    const to = this.parseDay(toInput, "to") ?? this.today();
    const from =
      this.parseDay(fromInput, "from") ??
      addDays(to, -(DEFAULT_RANGE_DAYS - 1));
    if (from > to) {
      throw new BadRequestException("from must be on or before to");
    }
    const rangeDays = daysBetweenInclusive(from, to);
    if (rangeDays > MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `The date range can be at most ${MAX_RANGE_DAYS} days`,
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        presence: { select: { lastBeatAt: true } },
      },
    });
    if (!user) throw new NotFoundException("User not found");

    const rangeStart = startOfDay(from, this.timeZone);
    const rangeEnd = startOfDay(addDays(to, 1), this.timeZone);
    const now = new Date();

    const [
      daily,
      sessions,
      actionsByType,
      actionsByDay,
      recentActions,
      liveSessions,
    ] = await Promise.all([
      this.prisma.userDailyActivity.findMany({
        where: {
          userId,
          day: { gte: dayToDbDate(from), lte: dayToDbDate(to) },
        },
      }),
      this.prisma.userSession.findMany({
        where: { userId, startedAt: { gte: rangeStart, lt: rangeEnd } },
        orderBy: { startedAt: "desc" },
        take: MAX_SESSIONS_SCANNED,
        include: {
          // Any still-usable refresh token means the user is still signed
          // in on that browser, even if it has gone quiet.
          refreshTokens: {
            where: { revoked: false, expiresAt: { gt: now } },
            select: { id: true },
            take: 1,
          },
        },
      }),
      this.prisma.leadActivity.groupBy({
        by: ["type"],
        where: {
          actorId: userId,
          createdAt: { gte: rangeStart, lt: rangeEnd },
        },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<{ day: string; count: number }[]>`
          SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${this.timeZone}, 'YYYY-MM-DD') AS "day",
                 count(*)::int AS "count"
          FROM "LeadActivity"
          WHERE "actorId" = ${userId}
            AND "createdAt" >= ${rangeStart} AND "createdAt" < ${rangeEnd}
          GROUP BY 1`,
      this.prisma.leadActivity.findMany({
        where: {
          actorId: userId,
          createdAt: { gte: rangeStart, lt: rangeEnd },
        },
        orderBy: { createdAt: "desc" },
        take: RECENT_ACTIONS_LIMIT,
        select: {
          id: true,
          type: true,
          details: true,
          createdAt: true,
          lead: { select: { id: true, fullName: true, company: true } },
        },
      }),
      this.prisma.userSession.count({
        where: { userId, ...this.openSessionWhere(now) },
      }),
    ]);

    const dailyByDay = new Map(daily.map((row) => [dbDateToDay(row.day), row]));
    const loginsByDay = new Map<string, number>();
    for (const session of sessions) {
      const key = dayKey(session.startedAt, this.timeZone);
      loginsByDay.set(key, (loginsByDay.get(key) ?? 0) + 1);
    }
    const actionsCountByDay = new Map(
      actionsByDay.map((row) => [row.day, Number(row.count)]),
    );

    const days: {
      day: string;
      activeSeconds: number;
      firstSeenAt: Date | null;
      lastSeenAt: Date | null;
      logins: number;
      actions: number;
    }[] = [];
    for (let day = to; day >= from; day = addDays(day, -1)) {
      const row = dailyByDay.get(day);
      days.push({
        day,
        activeSeconds: row?.activeSeconds ?? 0,
        firstSeenAt: row?.firstSeenAt ?? null,
        lastSeenAt: row?.lastSeenAt ?? null,
        logins: loginsByDay.get(day) ?? 0,
        actions: actionsCountByDay.get(day) ?? 0,
      });
    }

    const lastBeatAt = user.presence?.lastBeatAt ?? null;
    const sessionRows = sessions
      .slice(0, MAX_SESSIONS_RETURNED)
      .map((session) => {
        let status: "ENDED" | "ONLINE" | "IDLE" | "EXPIRED";
        if (session.endedAt) status = "ENDED";
        else if (this.isOnline(session.lastSeenAt, now)) status = "ONLINE";
        else if (session.refreshTokens.length > 0) status = "IDLE";
        else status = "EXPIRED";
        return {
          id: session.id,
          status,
          startedAt: session.startedAt,
          lastSeenAt: session.lastSeenAt,
          endedAt: session.endedAt,
          endReason: session.endReason,
          activeSeconds: session.activeSeconds,
          ipAddress: session.ipAddress,
          userAgent: session.userAgent,
        };
      });

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
      online: this.isOnline(lastBeatAt, now) && liveSessions > 0,
      lastSeenAt: lastBeatAt,
      range: { from, to, timeZone: this.timeZone },
      totals: {
        activeSeconds: days.reduce((sum, row) => sum + row.activeSeconds, 0),
        activeDays: days.filter((row) => row.activeSeconds > 0).length,
        logins: sessions.length,
        actions: actionsByType.reduce((sum, row) => sum + row._count._all, 0),
      },
      daily: days,
      sessions: sessionRows,
      actionsByType: Object.fromEntries(
        actionsByType.map((row) => [row.type, row._count._all]),
      ),
      recentActions,
    };
  }
}
