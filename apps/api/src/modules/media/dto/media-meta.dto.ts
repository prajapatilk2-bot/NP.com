import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsNumber, IsObject, IsOptional, IsString, IsUrl, Max, MaxLength, Min, ValidateIf, ValidateNested } from "class-validator";

export class PlaybackDto {
  @IsBoolean() autoplay!: boolean;
  @IsBoolean() loop!: boolean;
  @IsBoolean() muted!: boolean;
}

/** The only fields editable on an existing Media record. Anything else in the body is rejected by the global whitelist pipe. */
export class UpdateMediaMetaDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) alt?: string;
  @ApiPropertyOptional({ minimum: 0, maximum: 1 }) @IsOptional() @IsNumber() @Min(0) @Max(1) focalX?: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 1 }) @IsOptional() @IsNumber() @Min(0) @Max(1) focalY?: number;
  /** Poster frame for video. Empty string clears it. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2048) @ValidateIf((o: UpdateMediaMetaDto) => !!o.posterUrl) @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) posterUrl?: string;
  /** Video playback defaults; null clears them. */
  @ApiPropertyOptional({ type: PlaybackDto, nullable: true }) @IsOptional() @IsObject() @ValidateNested() @Type(() => PlaybackDto) playback?: PlaybackDto | null;
}
