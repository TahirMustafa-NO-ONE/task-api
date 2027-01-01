import { ConfigService } from '@nestjs/config';

export const JWT_ISSUER = 'task-api';

export const JWT_AUDIENCE = 'task-api-client';

export function getJwtSecret(
  configService: ConfigService,
): string {
  const secret =
    configService.getOrThrow<string>('JWT_SECRET');

  if (!/^[a-f0-9]{64}$/i.test(secret)) {
    throw new Error(
      'JWT_SECRET must be a 64-character hexadecimal string',
    );
  }

  return secret;
}

export function getJwtExpiry(
  configService: ConfigService,
): number {
  const expiry = Number(
    configService.getOrThrow<string>(
      'JWT_EXPIRES_IN_SECONDS',
    ),
  );

  if (
    !Number.isSafeInteger(expiry) ||
    expiry <= 0
  ) {
    throw new Error(
      'JWT_EXPIRES_IN_SECONDS must be a positive integer',
    );
  }

  return expiry;
}