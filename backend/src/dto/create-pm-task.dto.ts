import {
  IsString, IsNotEmpty, IsNumber, IsPositive, IsDateString,
  IsArray, IsOptional, IsIn, ValidateNested, IsBoolean, IsInt, ValidateBy,
} from 'class-validator';
import { Type } from 'class-transformer';
import { isPartsRequired, PartsRequiredItem } from '../parts.util';

class ChecklistItemDto {
  @IsString()
  @IsNotEmpty()
  text: string;

  @IsOptional()
  @IsBoolean()
  requiresPhoto?: boolean;

  @IsOptional()
  @IsBoolean()
  requiresValue?: boolean;

  // Inventory part ids (from partsRequired) this step uses; such a step always needs a photo.
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  partIds?: number[];
}

export class CreatePmTaskDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @IsNotEmpty()
  frequency: string;

  @IsString()
  @IsNotEmpty()
  assetId: string;

  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  department: string;

  @IsDateString()
  nextDueDate: string;

  @IsNumber()
  @IsPositive()
  estimatedHours: number;

  @IsOptional()
  @IsIn(['Pending', 'In Progress', 'Pending Approval', 'Done', 'Overdue'])
  status?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[];

  @IsOptional()
  @ValidateBy({
    name: 'isPartsRequired',
    validator: {
      validate: isPartsRequired,
      defaultMessage: () => 'partsRequired must be a list of text or linked parts { partId, partNumber, description, quantity > 0 }',
    },
  })
  partsRequired?: PartsRequiredItem[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  partsUsed?: string[];

  @IsOptional()
  @IsString()
  recordNotes?: string;

  @IsOptional()
  @IsString()
  assignedTo?: string;

  @IsOptional()
  @IsString()
  scheduleId?: string;
}
