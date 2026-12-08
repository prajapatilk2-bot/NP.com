import { IsInt, IsOptional, IsString, Min } from "class-validator";
import { Type } from "class-transformer";

export class GenerateBatchDto {
  @IsString() name!: string;
  @IsOptional() @IsString() skuId?: string;
  @IsString() productionDate!: string;
  @IsInt() @Min(1) @Type(() => Number) codeCount!: number;
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) shelfLifeDays?: number;
  @IsOptional() @IsInt() @Min(0) @Type(() => Number) bufferDays?: number;
}

export class VerifyCodeDto {
  @IsString() code!: string;
}
