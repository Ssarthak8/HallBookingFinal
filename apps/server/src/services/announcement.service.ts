import { prisma } from '../config/db.js';
import { AuditService } from './audit.service.js';
import { AppError } from './auth.service.js';

export class AnnouncementService {
  /**
   * Helper to map Prisma Announcement fields to format expected by frontend.
   */
  private static mapAnnouncement(a: any): any {
    if (!a) return a;
    return {
      ...a,
      _id: a.id,
      createdBy: a.creator ? { ...a.creator, _id: a.creator.id } : a.createdBy,
    };
  }

  /**
   * Get all announcements ordered by creation date descending.
   */
  static async getAll() {
    const announcements = await prisma.announcement.findMany({
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    return announcements.map(a => this.mapAnnouncement(a));
  }

  /**
   * Get active announcements sorted with Important ones first, then Normal ones, sorted by date.
   */
  static async getActive() {
    const announcements = await prisma.announcement.findMany({
      where: { isActive: true },
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const mapped = announcements.map(a => this.mapAnnouncement(a));

    return mapped.sort((a, b) => {
      if (a.priority === 'Important' && b.priority !== 'Important') return -1;
      if (a.priority !== 'Important' && b.priority === 'Important') return 1;
      return 0; // maintain createdAt descending from query
    });
  }

  /**
   * Create an announcement.
   */
  static async create(content: string, priority: 'Normal' | 'Important', userId: string) {
    const announcement = await prisma.announcement.create({
      data: {
        content,
        priority,
        createdBy: userId,
      },
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    await AuditService.log('DISPLAY_CONTENT_CREATED', userId, 'display-content', announcement.id, {
      content,
      priority,
    });

    return this.mapAnnouncement(announcement);
  }

  /**
   * Update an announcement.
   */
  static async update(
    id: string,
    data: Partial<{ content: string; priority: 'Normal' | 'Important'; isActive: boolean }>,
    userId: string
  ) {
    const announcement = await prisma.announcement.findUnique({
      where: { id }
    });
    if (!announcement) throw new AppError('Announcement not found', 404);

    const updated = await prisma.announcement.update({
      where: { id },
      data,
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    await AuditService.log('DISPLAY_CONTENT_UPDATED', userId, 'display-content', id, {
      changes: data,
    });

    return this.mapAnnouncement(updated);
  }

  /**
   * Delete an announcement.
   */
  static async delete(id: string, userId: string) {
    const announcement = await prisma.announcement.findUnique({
      where: { id }
    });
    if (!announcement) throw new AppError('Announcement not found', 404);

    await prisma.announcement.delete({
      where: { id }
    });

    await AuditService.log('DISPLAY_CONTENT_DELETED', userId, 'display-content', id, {
      content: announcement.content,
    });

    return { id };
  }
}
