// Purpose: Describe the shared success envelope and error envelope in OpenAPI.
// Boundary: Documents the wire shape. It does not build responses.
import { applyDecorators, Type } from "@nestjs/common";
import { ApiExtraModels, ApiProperty, ApiPropertyOptional, ApiResponse, getSchemaPath } from "@nestjs/swagger";
import { Messages } from "./messages";

export class FieldErrorResponse {
  @ApiProperty({ example: "email" })
  field!: string;

  @ApiProperty({ example: "email must be an email" })
  message!: string;
}

export class ErrorDetailResponse {
  @ApiProperty({ example: "VALIDATION_ERROR" })
  code!: string;

  @ApiProperty({ example: Messages.errors.validationFailed })
  message!: string;

  @ApiPropertyOptional({ type: [FieldErrorResponse] })
  details?: FieldErrorResponse[];

  @ApiPropertyOptional({ example: 900 })
  retryAfterSeconds?: number;
}

export class ErrorResponse {
  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ example: "3f1c0b4e-6a2d-4f7a-9c1e-8b0d2a6e5f41" })
  requestId!: string;

  @ApiProperty({ type: ErrorDetailResponse })
  error!: ErrorDetailResponse;
}

export class SuccessResponse {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: "3f1c0b4e-6a2d-4f7a-9c1e-8b0d2a6e5f41" })
  requestId!: string;

  @ApiProperty({ example: Messages.auth.sessionCreated })
  message!: string;
}

export class EmptyDataResponse {}

type ErrorNote = { status: number; description: string };

export function ApiDataResponse(status: number, model: Type<unknown>, description: string): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(SuccessResponse, model),
    ApiResponse({
      status,
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(SuccessResponse) },
          { properties: { data: { $ref: getSchemaPath(model) } }, required: ["data", "message"] },
        ],
      },
    }),
  );
}

export function ApiDataListResponse(status: number, model: Type<unknown>, description: string): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(SuccessResponse, model),
    ApiResponse({
      status,
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(SuccessResponse) },
          {
            properties: { data: { type: "array", items: { $ref: getSchemaPath(model) } } },
            required: ["data", "message"],
          },
        ],
      },
    }),
  );
}

export function ApiEmptyDataResponse(status: number, description: string, messageExample: string = Messages.common.completed): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(SuccessResponse, EmptyDataResponse),
    ApiResponse({
      status,
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(SuccessResponse) },
          {
            properties: {
              message: { type: "string", example: messageExample },
              data: { type: "object", additionalProperties: false, example: {} },
            },
            required: ["data", "message"],
          },
        ],
      },
    }),
  );
}

export function ApiErrorResponses(notes: ErrorNote[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(ErrorResponse),
    ...notes.map((note) => ApiResponse({ status: note.status, description: note.description, type: ErrorResponse })),
  );
}
