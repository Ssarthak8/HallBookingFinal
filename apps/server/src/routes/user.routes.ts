import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { CreateUserSchema, UpdateUserSchema } from '@room-scheduler/shared-types';
import { AppError } from '../services/auth.service.js';
import { AuditService } from '../services/audit.service.js';
import { prisma } from '../config/db.js';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';

const router = Router();

// GET /api/users — Super Admin only (supports pagination & search)
router.get('/', authenticate, authorize('superadmin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const search = req.query.search as string;
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 20;

    const where: any = {};
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { email: { contains: search } },
        { department: { contains: search } },
      ];
    }

    const total = await prisma.user.count({ where });
    const users = await prisma.user.findMany({
      where,
      orderBy: { name: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    // Map `id` to `_id` and exclude passwordHash
    const mappedUsers = users.map(({ passwordHash, ...u }) => ({
      ...u,
      _id: u.id,
    }));

    res.json({
      success: true,
      data: mappedUsers,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/users — Super Admin only
router.post('/', authenticate, authorize('superadmin'), validate(CreateUserSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { password, ...userData } = req.body;
    
    // Check if email already exists
    const existing = await prisma.user.findUnique({
      where: { email: userData.email.toLowerCase() }
    });
    if (existing) {
      throw new AppError('Email already registered', 400);
    }

    // Explicitly hash password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    const user = await prisma.user.create({
      data: {
        ...userData,
        email: userData.email.toLowerCase(),
        passwordHash,
        mustChangePassword: true, // Default forced update on first login
      }
    });

    // Audit log
    await AuditService.log('USER_CREATED', req.user!.userId, 'user', user.id, {
      name: userData.name,
      email: userData.email,
      role: userData.role,
    });

    const { passwordHash: _, ...userWithoutPassword } = user;
    res.status(201).json({
      success: true,
      data: {
        ...userWithoutPassword,
        _id: user.id
      }
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/users/:id — Super Admin only
router.put('/:id', authenticate, authorize('superadmin'), validate(UpdateUserSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { password, ...userData } = req.body;
    const user = await prisma.user.findUnique({
      where: { id: req.params.id as string }
    });
    if (!user) {
      throw new AppError('User not found', 404);
    }

    // Check if email is being changed and is already taken
    if (userData.email && userData.email.toLowerCase() !== user.email.toLowerCase()) {
      const existing = await prisma.user.findUnique({
        where: { email: userData.email.toLowerCase() }
      });
      if (existing) {
        throw new AppError('Email already registered by another user', 400);
      }
    }

    // Track if user is being disabled
    const wasActive = user.isActive;
    const isBeingDisabled = userData.isActive === false && wasActive;

    const data: any = { ...userData };
    if (userData.email) data.email = userData.email.toLowerCase();
    
    if (password) {
      const salt = await bcrypt.genSalt(12);
      data.passwordHash = await bcrypt.hash(password, salt);
      data.mustChangePassword = true; // force reset if superadmin manually updates password
    }

    const updatedUser = await prisma.user.update({
      where: { id: req.params.id as string },
      data,
    });

    // Audit log
    if (isBeingDisabled) {
      await AuditService.log('USER_DISABLED', req.user!.userId, 'user', req.params.id as string, {
        name: updatedUser.name,
        email: updatedUser.email,
      });
    } else {
      await AuditService.log('USER_UPDATED', req.user!.userId, 'user', req.params.id as string, {
        changes: Object.keys(userData),
      });
    }

    const { passwordHash: _, ...userWithoutPassword } = updatedUser;
    res.json({
      success: true,
      data: {
        ...userWithoutPassword,
        _id: updatedUser.id
      }
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/users/:id/reset-password — Super Admin only
router.post('/:id/reset-password', authenticate, authorize('superadmin'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id as string }
    });
    if (!user) {
      throw new AppError('User not found', 404);
    }

    // Generate random 8-character temporary password
    const tempPassword = 'Temp@' + Math.random().toString(36).slice(-5).toUpperCase();
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(tempPassword, salt);

    await prisma.user.update({
      where: { id: req.params.id as string },
      data: {
        passwordHash,
        mustChangePassword: true,
      }
    });

    // Audit log
    await AuditService.log('PASSWORD_RESET', req.user!.userId, 'user', req.params.id as string, {
      name: user.name,
      email: user.email,
    });

    res.json({
      success: true,
      message: 'Password reset successfully',
      temporaryPassword: tempPassword,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
