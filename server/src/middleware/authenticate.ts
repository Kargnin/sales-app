import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthPayload } from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { checkActor } from '../db/schema.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res
      .status(401)
      .json({ error: 'Unauthorized: Missing or invalid token format' });
    return;
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as AuthPayload;

    if (!decoded.sub || !decoded.tenantId || !decoded.role) {
      res.status(401).json({ error: 'Invalid access token' });
      return;
    }
    await db.runTransaction((tx) => checkActor(tx, decoded), {
      readOnly: true,
    });

    req.user = decoded;
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
      return;
    }
    next(error);
  }
};
