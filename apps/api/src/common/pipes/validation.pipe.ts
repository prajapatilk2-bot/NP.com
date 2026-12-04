import { BadRequestException, ValidationError, ValidationPipe } from "@nestjs/common";

function flatten(errors: ValidationError[], parent = ""): string[] {
  return errors.flatMap((e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints ? Object.values(e.constraints).map((m) => m) : [];
    return [...own, ...flatten(e.children ?? [], path)];
  });
}

export const createValidationPipe = () =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors) => new BadRequestException({ message: flatten(errors), error: "Bad Request" }),
  });
