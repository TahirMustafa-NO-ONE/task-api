import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Injectable()
export class TaskQueryGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    response.setHeader('Accept-Query', 'application/json');
    response.setHeader('Cache-Control', 'no-store');

    if (!request.get('Content-Type')) {
      throw new BadRequestException(
        'QUERY requires Content-Type: application/json',
      );
    }
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException(
        'QUERY /tasks supports application/json',
      );
    }
    if (
      !request.body ||
      typeof request.body !== 'object' ||
      Array.isArray(request.body)
    ) {
      throw new BadRequestException('QUERY requires a JSON object body');
    }
    return true;
  }
}
