import { prisma } from '../config/db.js';
import { checkConflict } from '../utils/conflict.js';
import { getScheduleStatus, getTodayDate } from '../utils/status.js';
import { AuditService } from './audit.service.js';
import { AppError } from './auth.service.js';
import type { ScheduleFilters } from '@room-scheduler/shared-types';

export class ScheduleService {
  /**
   * Helper to map Prisma Schedule fields to the format expected by frontend.
   */
  private static mapSchedule(s: any): any {
    if (!s) return s;

    let assignedGroupsArray = [];
    if (typeof s.assignedGroups === 'string') {
      try {
        assignedGroupsArray = JSON.parse(s.assignedGroups);
      } catch {
        assignedGroupsArray = [];
      }
    } else if (Array.isArray(s.assignedGroups)) {
      assignedGroupsArray = s.assignedGroups;
    }

    return {
      ...s,
      _id: s.id,
      roomId: s.room ? { ...s.room, _id: s.room.id } : s.roomId,
      createdBy: s.creator ? { ...s.creator, _id: s.creator.id } : s.createdBy,
      updatedBy: s.updater ? { ...s.updater, _id: s.updater.id } : s.updatedBy,
      assignedUsers: Array.isArray(s.assignedUsers)
        ? s.assignedUsers.map((u: any) => ({ ...u, _id: u.id }))
        : [],
      assignedGroups: assignedGroupsArray,
    };
  }

  /**
   * Helper to strip privacy-sensitive fields for viewers and public requests.
   */
  private static stripPrivacy(schedule: any): any {
    if (!schedule) return schedule;
    
    const cleaned = { ...schedule };
    delete cleaned.createdBy;
    delete cleaned.updatedBy;
    delete cleaned.description;
    delete cleaned.assignedUsers;
    delete cleaned.assignedDepartment;
    delete cleaned.assignedGroups;
    delete cleaned.roomCoordinator;
    delete cleaned.coordinatorMobileNumber;
    return cleaned;
  }

  /**
   * Helper to build viewer visibility filter in Prisma.
   */
  private static async getVisibilityFilter(userContext?: { userId: string; role: string }): Promise<any> {
    if (!userContext || userContext.role !== 'viewer') {
      return {};
    }

    const user = await prisma.user.findUnique({
      where: { id: userContext.userId }
    });
    if (!user) {
      return {};
    }

    return {
      OR: [
        { assignedUsers: { some: { id: user.id } } },
        { assignedDepartment: user.department },
        { assignedDepartment: null },
        { assignedDepartment: '' },
      ],
    };
  }

  /**
   * Create a new schedule with conflict checking.
   */
  static async create(
    data: {
      title: string;
      type: string;
      faculty: string;
      roomId: string;
      date: string;
      startTime: string;
      endTime: string;
      roomCoordinator: string;
      coordinatorMobileNumber: string;
      description?: string;
      assignedUsers?: string[];
      assignedDepartment?: string | null;
      assignedGroups?: string[];
    },
    userId: string
  ): Promise<any> {
    // Check for conflicts
    const conflict = await checkConflict(data.roomId, data.date, data.startTime, data.endTime);
    if (conflict) {
      const error: any = new AppError('Room booking conflict detected', 409);
      error.conflict = conflict;
      throw error;
    }

    const { assignedUsers, assignedGroups, ...rest } = data;

    const schedule = await prisma.schedule.create({
      data: {
        ...rest,
        createdBy: userId,
        assignedGroups: assignedGroups ? JSON.stringify(assignedGroups) : '[]',
        assignedUsers: {
          connect: (assignedUsers || []).map((id) => ({ id })),
        },
      },
    });

    // Log audit
    await AuditService.log('SCHEDULE_CREATED', userId, 'schedule', schedule.id, {
      title: data.title,
      room: data.roomId,
      date: data.date,
      time: `${data.startTime}-${data.endTime}`,
    });

    // Return populated schedule
    return this.getById(schedule.id);
  }

  /**
   * Update an existing schedule with conflict checking.
   */
  static async update(
    id: string,
    data: Partial<{
      title: string;
      type: string;
      faculty: string;
      roomId: string;
      date: string;
      startTime: string;
      endTime: string;
      roomCoordinator: string;
      coordinatorMobileNumber: string;
      description: string;
      assignedUsers: string[];
      assignedDepartment: string | null;
      assignedGroups: string[];
    }>,
    userId: string
  ): Promise<any> {
    const existing = await prisma.schedule.findUnique({
      where: { id }
    });
    if (!existing) throw new AppError('Schedule not found', 404);

    // If time/room/date changed, check for conflicts
    const checkRoom = data.roomId || existing.roomId;
    const checkDate = data.date || existing.date;
    const checkStart = data.startTime || existing.startTime;
    const checkEnd = data.endTime || existing.endTime;

    const conflict = await checkConflict(checkRoom, checkDate, checkStart, checkEnd, id);
    if (conflict) {
      const error: any = new AppError('Room booking conflict detected', 409);
      error.conflict = conflict;
      throw error;
    }

    const { assignedUsers, assignedGroups, ...rest } = data;
    const updateData: any = {
      ...rest,
      updatedBy: userId,
    };

    if (assignedGroups !== undefined) {
      updateData.assignedGroups = JSON.stringify(assignedGroups);
    }

    if (assignedUsers !== undefined) {
      updateData.assignedUsers = {
        set: assignedUsers.map((uid) => ({ id: uid })),
      };
    }

    await prisma.schedule.update({
      where: { id },
      data: updateData,
    });

    // Log audit
    await AuditService.log('SCHEDULE_UPDATED', userId, 'schedule', id, {
      changes: data,
    });

    return this.getById(id);
  }

  /**
   * Delete a schedule.
   */
  static async delete(id: string, userId: string) {
    const schedule = await prisma.schedule.findUnique({
      where: { id }
    });
    if (!schedule) throw new AppError('Schedule not found', 404);

    await prisma.schedule.delete({
      where: { id }
    });

    // Log audit
    await AuditService.log('SCHEDULE_DELETED', userId, 'schedule', id, {
      title: schedule.title,
      date: schedule.date,
    });

    return { id };
  }

  /**
   * Get a single schedule by ID, fully populated.
   */
  static async getById(id: string, userContext?: { userId: string; role: string }, timezone?: string): Promise<any> {
    const schedule = await prisma.schedule.findUnique({
      where: { id },
      include: {
        room: true,
        creator: {
          select: { id: true, name: true, email: true, phone: true, department: true }
        },
        updater: {
          select: { id: true, name: true, email: true }
        },
        assignedUsers: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    if (!schedule) throw new AppError('Schedule not found', 404);

    const mapped = this.mapSchedule(schedule);
    const enriched = {
      ...mapped,
      status: getScheduleStatus(mapped.date, mapped.startTime, mapped.endTime, timezone),
    };

    // Apply Privacy Strip for viewers and unauthenticated
    if (!userContext || userContext.role === 'viewer') {
      return this.stripPrivacy(enriched);
    }

    return enriched;
  }

  /**
   * Get paginated and filtered schedules.
   */
  static async getAll(filters: ScheduleFilters = {}, userContext?: { userId: string; role: string }, timezone?: string): Promise<any> {
    const { search, roomId, type, status, date, startDate, endDate, page = 1, limit = 20 } = filters;
    const where: any = {};

    // Search by title or faculty
    if (search) {
      where.OR = [
        { title: { contains: search } },
        { faculty: { contains: search } },
      ];
    }

    if (roomId) where.roomId = roomId;
    if (type) where.type = type;
    if (date) where.date = date;

    // Date range filter
    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = startDate;
      if (endDate) where.date.lte = endDate;
    }

    // Apply Viewer Visibility Filter
    const visibilityFilter = await this.getVisibilityFilter(userContext);
    const finalWhere = { ...where, ...visibilityFilter };

    const total = await prisma.schedule.count({ where: finalWhere });
    const schedules = await prisma.schedule.findMany({
      where: finalWhere,
      include: {
        room: true,
        creator: {
          select: { id: true, name: true, email: true, phone: true, department: true }
        },
        updater: {
          select: { id: true, name: true, email: true }
        },
        assignedUsers: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: [
        { date: 'asc' },
        { startTime: 'asc' }
      ],
      skip: (page - 1) * limit,
      take: limit,
    });

    // Map and compute status for each schedule
    let enriched = schedules.map((s) => {
      const mapped = this.mapSchedule(s);
      return {
        ...mapped,
        status: getScheduleStatus(mapped.date, mapped.startTime, mapped.endTime, timezone),
      };
    });

    // Filter by status in-memory (since it's computed)
    if (status) {
      enriched = enriched.filter((s) => s.status === status);
    }

    // Apply Privacy Strip for viewers and unauthenticated
    if (!userContext || userContext.role === 'viewer') {
      enriched = enriched.map((s) => this.stripPrivacy(s));
    }

    return {
      data: enriched,
      total: status ? enriched.length : total,
      page,
      limit,
      totalPages: Math.ceil((status ? enriched.length : total) / limit),
    };
  }

  /**
   * Get today's schedules.
   */
  static async getToday(userContext?: { userId: string; role: string }, timezone?: string): Promise<any> {
    const today = getTodayDate(timezone);
    const where: any = { date: today };

    // Apply Viewer Visibility Filter
    const visibilityFilter = await this.getVisibilityFilter(userContext);
    const finalWhere = { ...where, ...visibilityFilter };

    const schedules = await prisma.schedule.findMany({
      where: finalWhere,
      include: {
        room: true,
        creator: {
          select: { id: true, name: true, email: true, phone: true, department: true }
        },
        assignedUsers: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: { startTime: 'asc' }
    });

    let enriched = schedules.map((s) => {
      const mapped = this.mapSchedule(s);
      return {
        ...mapped,
        status: getScheduleStatus(mapped.date, mapped.startTime, mapped.endTime, timezone),
      };
    });

    // Apply Privacy Strip for viewers and unauthenticated
    if (!userContext || userContext.role === 'viewer') {
      enriched = enriched.map((s) => this.stripPrivacy(s));
    }

    return enriched;
  }

  /**
   * Get today's or the nearest upcoming day's schedules for TV display.
   */
  static async getTodayOrUpcomingSchedules(userContext?: { userId: string; role: string }, timezone?: string): Promise<any> {
    const today = getTodayDate(timezone);
    const todaySchedules = await this.getToday(userContext, timezone);

    if (todaySchedules && todaySchedules.length > 0) {
      return {
        displayedDate: today,
        isUpcoming: false,
        schedules: todaySchedules,
      };
    }

    // Today is empty, search future dates in chronological order
    const visibilityFilter = await this.getVisibilityFilter(userContext);
    const earliestFutureSchedule = await prisma.schedule.findFirst({
      where: {
        date: { gt: today },
        ...visibilityFilter,
      },
      orderBy: { date: 'asc' }
    });

    if (earliestFutureSchedule) {
      const futureDate = earliestFutureSchedule.date;
      const schedules = await prisma.schedule.findMany({
        where: {
          date: futureDate,
          ...visibilityFilter,
        },
        include: {
          room: true,
          creator: {
            select: { id: true, name: true, email: true, phone: true, department: true }
          },
          assignedUsers: {
            select: { id: true, name: true, email: true }
          }
        },
        orderBy: { startTime: 'asc' }
      });

      let enriched = schedules.map((s) => {
        const mapped = this.mapSchedule(s);
        return {
          ...mapped,
          status: getScheduleStatus(mapped.date, mapped.startTime, mapped.endTime, timezone),
        };
      });

      if (!userContext || userContext.role === 'viewer') {
        enriched = enriched.map((s) => this.stripPrivacy(s));
      }

      return {
        displayedDate: futureDate,
        isUpcoming: true,
        schedules: enriched,
      };
    }

    // No future schedules exist
    return {
      displayedDate: today,
      isUpcoming: false,
      schedules: [],
    };
  }

  /**
   * Get room availability for a specific date.
   */
  static async getRoomSchedules(roomId: string, date?: string, userContext?: { userId: string; role: string }, timezone?: string): Promise<any> {
    const where: any = { roomId };
    if (date) where.date = date;

    // Apply Viewer Visibility Filter
    const visibilityFilter = await this.getVisibilityFilter(userContext);
    const finalWhere = { ...where, ...visibilityFilter };

    const schedules = await prisma.schedule.findMany({
      where: finalWhere,
      include: {
        room: true
      },
      orderBy: [
        { date: 'asc' },
        { startTime: 'asc' }
      ]
    });

    let enriched = schedules.map((s) => {
      const mapped = this.mapSchedule(s);
      return {
        ...mapped,
        status: getScheduleStatus(mapped.date, mapped.startTime, mapped.endTime, timezone),
      };
    });

    // Apply Privacy Strip for viewers and unauthenticated
    if (!userContext || userContext.role === 'viewer') {
      enriched = enriched.map((s) => this.stripPrivacy(s));
    }

    return enriched;
  }

  /**
   * Get dashboard stats.
   */
  static async getStats(timezone?: string) {
    const today = getTodayDate(timezone);

    const [totalRooms, todaySchedules] = await Promise.all([
      prisma.room.count(),
      prisma.schedule.findMany({
        where: { date: today }
      }),
    ]);

    let ongoingEvents = 0;
    let upcomingEvents = 0;

    for (const s of todaySchedules) {
      const status = getScheduleStatus(s.date, s.startTime, s.endTime, timezone);
      if (status === 'ongoing') ongoingEvents++;
      if (status === 'upcoming') upcomingEvents++;
    }

    return {
      totalRooms,
      totalSchedulesToday: todaySchedules.length,
      todayTotal: todaySchedules.length,
      ongoingEvents,
      ongoing: ongoingEvents,
      upcomingEvents,
      upcoming: upcomingEvents,
    };
  }
}
