import { Repository } from 'typeorm';
import { isEmail } from 'class-validator';
import * as bcrypt from 'bcrypt';

import { User } from '../../users/entities/user.entity';
import { Role } from '../../common/enums/role.enum';

interface SeedUserData {
  name: string;
  email: string;
  password: string;
  role: Role;
}

export async function seedUser(
  usersRepository: Repository<User>,
  data: SeedUserData,
): Promise<void> {
  const name = data.name.trim();
  const email = data.email.trim().toLowerCase();

  if (name.length < 2 || name.length > 100) {
    throw new Error('Invalid seed user name');
  }

  if (!isEmail(email) || email.length > 255) {
    throw new Error('Invalid seed user email');
  }

  if (
    data.password.length < 4 ||
    Buffer.byteLength(data.password, 'utf8') > 72
  ) {
    throw new Error('Invalid seed user password length');
  }

  const existingUser =
    await usersRepository.findOneBy({ email });

  if (existingUser) {
    if (existingUser.role !== data.role) {
      throw new Error(
        `Existing account has a different role: ${email}`,
      );
    }

    console.log(`User already exists: ${email}`);
    return;
  }

  const hashedPassword = await bcrypt.hash(
    data.password,
    12,
  );

  await usersRepository.insert({
    name,
    email,
    password: hashedPassword,
    role: data.role,
    isActive: true,
  });

  console.log(`Created ${data.role}: ${email}`);
}