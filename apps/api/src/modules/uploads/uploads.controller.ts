import { BadRequestException, Controller, HttpCode, Param, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { CloudinaryService, UPLOAD_FOLDERS, type UploadFolder } from "./cloudinary.service";
import { sniff } from "./file-sniff";

const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_VIDEO = 50 * 1024 * 1024;

@ApiTags("Admin / Uploads")
@ApiBearerAuth()
@Roles(...ADMIN_WRITE)
@Controller("admin/uploads")
export class UploadsController {
  constructor(private readonly cloud: CloudinaryService) {}

  // memoryStorage (the multer default when no `storage` is given): the file never touches local disk.
  @Post(":folder") @HttpCode(201)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_VIDEO, files: 1 } }))
  @ApiDoc("Upload an image (or, for folder 'testimonials', a video) to Cloudinary; returns the HTTPS URL to store. Multipart field 'file'. Folders: products | testimonials | blog | avatars | branding", { errors: [400, 401, 403, 413, 503] })
  async upload(@Param("folder") folder: string, @UploadedFile() file: { buffer: Buffer; size: number } | undefined) {
    if (!(UPLOAD_FOLDERS as readonly string[]).includes(folder)) throw new BadRequestException(`folder must be one of: ${UPLOAD_FOLDERS.join(", ")}`);
    if (!file?.buffer?.length) throw new BadRequestException("Send a file in multipart field 'file'");
    const detected = sniff(file.buffer);
    if (!detected) throw new BadRequestException("Unsupported file type (allowed: jpeg, png, webp, gif, ico; mp4/webm for testimonials)");
    const VIDEO_FOLDERS: readonly string[] = ["testimonials", "blocks"];
    if (detected.kind === "video" && !VIDEO_FOLDERS.includes(folder)) throw new BadRequestException(`Videos are only allowed in: ${VIDEO_FOLDERS.join(", ")}`);
    if (detected.kind === "image" && file.size > MAX_IMAGE) throw new BadRequestException("Images must be 10 MB or smaller");
    return this.cloud.upload(file.buffer, folder as UploadFolder, detected.kind);
  }
}
