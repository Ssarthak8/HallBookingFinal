import { prisma } from '../config/db.js';

export class AuditService {
  /**
   * Helper to map Prisma AuditLog fields to format expected by frontend.
   */
  private static mapAuditLog(log: any): any {
    if (!log) return log;

    let parsedDetails = {};
    if (typeof log.details === 'string') {
      try {
        parsedDetails = JSON.parse(log.details);
      } catch {
        parsedDetails = {};
      }
    } else if (log.details) {
      parsedDetails = log.details;
    }

    return {
      ...log,
      _id: log.id,
      details: parsedDetails,
      performedBy: log.user ? { ...log.user, _id: log.user.id } : log.performedBy,
      scheduleId: log.schedule ? { ...log.schedule, _id: log.schedule.id } : log.scheduleId,
    };
  }

  /**
   * Create an audit log entry with denormalized user information.
   */
  static async log(
    action: string,
    performedBy: string,
    resourceType: 'schedule' | 'room' | 'user' | 'display-content' | 'display-media' | 'analytics',
    resourceId: string | null,
    details?: Record<string, unknown>
  ) {
    // Lookup user for denormalization
    let performedByName = '';
    let performedByEmail = '';
    let performedByRole = '';
    try {
      const user = await prisma.user.findUnique({
        where: { id: performedBy },
        select: { name: true, email: true, role: true }
      });
      if (user) {
        performedByName = user.name;
        performedByEmail = user.email;
        performedByRole = user.role;
      }
    } catch {
      // Proceed even if user lookup fails
    }

    const logEntry = await prisma.auditLog.create({
      data: {
        action,
        performedBy,
        performedByName,
        performedByEmail,
        performedByRole,
        resourceType,
        resourceId,
        // Also store in legacy scheduleId field for backward compat
        scheduleId: resourceType === 'schedule' ? resourceId : null,
        details: details ? JSON.stringify(details) : '{}',
        timestamp: new Date(),
      }
    });

    return logEntry;
  }

  /**
   * Get paginated audit logs with filtering.
   */
  static async getLogs(
    page: number = 1,
    limit: number = 20,
    filters?: { action?: string; startDate?: string; endDate?: string; resourceType?: string }
  ) {
    const where: any = {};

    if (filters?.action) {
      where.action = filters.action;
    } else {
      where.action = { notIn: ['ANALYTICS_VIEW', 'ANALYTICS_EXPORT'] };
    }

    if (filters?.resourceType) {
      where.resourceType = filters.resourceType;
    }

    if (filters?.startDate || filters?.endDate) {
      where.timestamp = {};
      if (filters.startDate) {
        where.timestamp.gte = new Date(filters.startDate);
      }
      if (filters.endDate) {
        where.timestamp.lte = new Date(`${filters.endDate}T23:59:59.999Z`);
      }
    }

    const total = await prisma.auditLog.count({ where });
    const logs = await prisma.auditLog.findMany({
      where,
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true }
        },
        schedule: {
          select: { id: true, title: true }
        }
      },
      orderBy: { timestamp: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data: logs.map(l => this.mapAuditLog(l)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
