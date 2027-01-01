import { Controller, Get } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';
import { apiDocument } from './api-document';

@Public()
@Controller('docs')
export class ApiDocsController {
  @Get()
  getDocument() {
    return apiDocument;
  }
}
