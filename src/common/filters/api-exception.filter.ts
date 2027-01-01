import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    let status = 500;
    let message: string | string[] = 'Internal server error';
    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      message =
        typeof body === 'string'
          ? body
          : ((body as { message?: string | string[] }).message ??
            error.message);
    } else {
      const code =
        (error as { code?: string; driverError?: { code?: string } })?.code ??
        (error as { driverError?: { code?: string } })?.driverError?.code;
      if (
        code &&
        [
          'ECONNREFUSED',
          'ECONNRESET',
          'ETIMEDOUT',
          'ENOTFOUND',
          'EPIPE',
          '57P01',
          '57P02',
          '57P03',
          '08006',
          '08003',
          '53300',
        ].includes(code)
      ) {
        status = 503;
        message = 'Database is unavailable';
      } else if (code === '23503') {
        status = 409;
        message =
          'The related account changed or is unavailable; reload and try again';
      }
      // Never log request bodies, credentials, tokens, or database query parameters.
      if (status === 500)
        this.logger.error(
          'Unexpected request failure',
          error instanceof Error ? error.name : 'Unknown error',
        );
    }
    response
      .status(status)
      .json({
        statusCode: status,
        message,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
  }
}
