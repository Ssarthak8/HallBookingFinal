import { prisma } from '../config/db.js';
import { AuditService } from './audit.service.js';
import { AppError } from './auth.service.js';
import fs from 'fs';
import path from 'path';

export class DisplayContentService {
  /**
   * Helper to map Prisma DisplayContent fields to format expected by frontend.
   */
  private static mapDisplayContent(c: any): any {
    if (!c) return c;
    return {
      ...c,
      _id: c.id,
      createdBy: c.creator ? { ...c.creator, _id: c.creator.id } : c.createdBy,
    };
  }

  /**
   * Get all display content items ordered by displayOrder.
   */
  static async getAll() {
    const items = await prisma.displayContent.findMany({
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: [
        { displayOrder: 'asc' },
        { createdAt: 'desc' }
      ]
    });
    return items.map(c => this.mapDisplayContent(c));
  }

  /**
   * Get only active display content (for TV display).
   */
  static async getActive() {
    const items = await prisma.displayContent.findMany({
      where: { isActive: true },
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: { displayOrder: 'asc' }
    });
    return items.map(c => this.mapDisplayContent(c));
  }

  /**
   * Create a display content item (called after file upload).
   */
  static async create(
    data: { title: string; imageUrl: string; displayDuration?: number; contentType?: string },
    userId: string
  ) {
    // Auto-assign display order
    const maxOrder = await prisma.displayContent.findFirst({
      orderBy: { displayOrder: 'desc' }
    });
    const displayOrder = maxOrder ? maxOrder.displayOrder + 1 : 0;

    const content = await prisma.displayContent.create({
      data: {
        title: data.title,
        imageUrl: data.imageUrl,
        displayDuration: data.displayDuration !== undefined ? data.displayDuration : 10,
        contentType: data.contentType !== undefined ? data.contentType : 'image',
        displayOrder,
        createdBy: userId,
      },
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    await AuditService.log('DISPLAY_CONTENT_CREATED', userId, 'display-content', content.id, {
      title: data.title,
      imageUrl: data.imageUrl,
    });

    return this.mapDisplayContent(content);
  }

  /**
   * Update a display content item.
   */
  static async update(
    id: string,
    data: Partial<{ title: string; isActive: boolean; displayOrder: number; displayDuration: number }>,
    userId: string
  ) {
    const content = await prisma.displayContent.findUnique({
      where: { id }
    });
    if (!content) throw new AppError('Display content not found', 404);

    const updated = await prisma.displayContent.update({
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

    return this.mapDisplayContent(updated);
  }

  /**
   * Delete a display content item and its file.
   */
  static async delete(id: string, userId: string) {
    const content = await prisma.displayContent.findUnique({
      where: { id }
    });
    if (!content) throw new AppError('Display content not found', 404);

    // Try to delete the file
    try {
      const filePath = path.resolve(content.imageUrl.replace(/^\//, ''));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // File cleanup failure is non-critical
    }

    await prisma.displayContent.delete({
      where: { id }
    });

    await AuditService.log('DISPLAY_CONTENT_DELETED', userId, 'display-content', id, {
      title: content.title,
    });

    return { id };
  }

  /**
   * Reorder display content items.
   */
  static async reorder(orderedIds: string[], userId: string) {
    const updates = orderedIds.map((id, index) =>
      prisma.displayContent.update({
        where: { id },
        data: { displayOrder: index }
      })
    );
    await Promise.all(updates);

    await AuditService.log('DISPLAY_CONTENT_UPDATED', userId, 'display-content', null, {
      action: 'reorder',
      newOrder: orderedIds,
    });

    return { success: true };
  }
}
