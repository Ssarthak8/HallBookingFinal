import { prisma } from '../config/db.js';
import { AuditService } from './audit.service.js';
import { AppError } from './auth.service.js';
import fs from 'fs';
import path from 'path';

export class DisplayMediaService {
  /**
   * Helper to map Prisma DisplayMedia fields to format expected by frontend.
   */
  private static mapDisplayMedia(m: any): any {
    if (!m) return m;
    return {
      ...m,
      _id: m.id,
      uploadedBy: m.uploader ? { ...m.uploader, _id: m.uploader.id } : m.uploadedBy,
    };
  }

  /**
   * Get all display media items ordered by displayOrder.
   */
  static async getAll() {
    const items = await prisma.displayMedia.findMany({
      include: {
        uploader: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: [
        { displayOrder: 'asc' },
        { createdAt: 'desc' }
      ]
    });
    return items.map(m => this.mapDisplayMedia(m));
  }

  /**
   * Get only active display media items (for TV slideshow).
   */
  static async getActive() {
    const items = await prisma.displayMedia.findMany({
      where: { isActive: true },
      include: {
        uploader: {
          select: { id: true, name: true, email: true }
        }
      },
      orderBy: { displayOrder: 'asc' }
    });
    return items.map(m => this.mapDisplayMedia(m));
  }

  /**
   * Create a display media item.
   */
  static async create(
    data: { title: string; imageUrl: string },
    userId: string
  ) {
    // Auto-assign display order
    const maxOrder = await prisma.displayMedia.findFirst({
      orderBy: { displayOrder: 'desc' }
    });
    const displayOrder = maxOrder ? maxOrder.displayOrder + 1 : 0;

    const media = await prisma.displayMedia.create({
      data: {
        title: data.title,
        imageUrl: data.imageUrl,
        displayOrder,
        uploadedBy: userId,
      },
      include: {
        uploader: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    await AuditService.log('DISPLAY_MEDIA_CREATED', userId, 'display-media', media.id, {
      title: data.title,
      imageUrl: data.imageUrl,
    });

    return this.mapDisplayMedia(media);
  }

  /**
   * Update a display media item.
   */
  static async update(
    id: string,
    data: Partial<{ title: string; isActive: boolean; displayOrder: number }>,
    userId: string
  ) {
    const media = await prisma.displayMedia.findUnique({
      where: { id }
    });
    if (!media) throw new AppError('Display media not found', 404);

    const updated = await prisma.displayMedia.update({
      where: { id },
      data,
      include: {
        uploader: {
          select: { id: true, name: true, email: true }
        }
      }
    });

    await AuditService.log('DISPLAY_MEDIA_UPDATED', userId, 'display-media', id, {
      changes: data,
    });

    return this.mapDisplayMedia(updated);
  }

  /**
   * Delete a display media item and its file from disk.
   */
  static async delete(id: string, userId: string) {
    const media = await prisma.displayMedia.findUnique({
      where: { id }
    });
    if (!media) throw new AppError('Display media not found', 404);

    // Try to delete the file
    try {
      const filePath = path.resolve(media.imageUrl.replace(/^\//, ''));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // File cleanup failure is non-critical
    }

    await prisma.displayMedia.delete({
      where: { id }
    });

    await AuditService.log('DISPLAY_MEDIA_DELETED', userId, 'display-media', id, {
      title: media.title,
    });

    return { id };
  }

  /**
   * Reorder display media items.
   */
  static async reorder(orderedIds: string[], userId: string) {
    const updates = orderedIds.map((id, index) =>
      prisma.displayMedia.update({
        where: { id },
        data: { displayOrder: index }
      })
    );
    await Promise.all(updates);

    await AuditService.log('DISPLAY_MEDIA_UPDATED', userId, 'display-media', null, {
      action: 'reorder',
      newOrder: orderedIds,
    });

    return { success: true };
  }
}
