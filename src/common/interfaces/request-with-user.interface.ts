import { Request } from 'express';
import { Role } from '@prisma/client';

export interface RequestWithUser extends Request {
  user: {
    id: string;
    email: string;
    role: Role;
    name: string;
    exp: number;
    // Login session (UserSession.id) the access token belongs to; absent on
    // tokens issued before activity tracking existed.
    sessionId?: string;
  };
}
