import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsDate, IsEnum, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from "class-validator";
import { WorkflowEnrollmentStatus, WorkflowStepType, WorkflowTriggerType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class StepDto {
  @IsEnum(WorkflowStepType) stepType!: WorkflowStepType;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}
export class CreateWorkflowDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsEnum(WorkflowTriggerType) triggerType!: WorkflowTriggerType;
  @IsOptional() @IsObject() triggerConfig?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(40) goalEventType?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => StepDto) steps?: StepDto[];
}
export class UpdateWorkflowDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsEnum(WorkflowTriggerType) triggerType?: WorkflowTriggerType;
  @IsOptional() @IsObject() triggerConfig?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(40) goalEventType?: string;
  /** When present, REPLACES all steps. */
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => StepDto) steps?: StepDto[];
}
export class WorkflowStatusDto { @IsIn(["active", "paused", "archived"]) status!: "active" | "paused" | "archived" }
export class TriggerWorkflowDto {
  @IsOptional() @IsString() @MaxLength(40) segmentId?: string;
  /** Test runs: enroll these specific customers. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) customerIds?: string[];
  @IsOptional() @IsString() @MaxLength(60) couponCode?: string;
}
export class EnrollmentsQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) workflowId?: string;
  @ApiPropertyOptional({ enum: WorkflowEnrollmentStatus }) @IsOptional() @IsEnum(WorkflowEnrollmentStatus) status?: WorkflowEnrollmentStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}
export class IdParamDto { @IsString() @MaxLength(40) id!: string }
