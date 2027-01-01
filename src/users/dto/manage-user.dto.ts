import { IsBoolean, ValidateIf } from 'class-validator';
import { UpdateUserDto } from './update-user.dto';

export class ManageUserDto extends UpdateUserDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;
}
