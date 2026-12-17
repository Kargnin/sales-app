import type { UserRole } from './enums';

export interface AuthPayload {
  sub: string;
  sid: string;
  tenantId: string;
  role: UserRole;
  tokenVersion: number;
}
