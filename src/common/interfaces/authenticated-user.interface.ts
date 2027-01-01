import { Role } from '../enums/role.enum';

export interface AuthenticatedUser {
  id: number;

  name: string;

  email: string;

  role: Role;

  isActive: boolean;

  createdAt: Date;

  updatedAt: Date;
}