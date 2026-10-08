/**
 * Every backend controller replies through `ApiResponseTrait`:
 * `{ data, success, statusCode, message }`.
 */
export interface ApiResponse<T> {
  success?: boolean;
  statusCode: number;
  data?: T;
  message?: string;
}

/** 422 body: `{ errors: Record<field, string[]>, message, statusCode }`. */
export interface ApiValidationError {
  errors: Record<string, string[]>;
  message: string;
  statusCode: 422;
}
