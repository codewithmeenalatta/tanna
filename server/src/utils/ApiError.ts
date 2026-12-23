/** An error with an HTTP status that the central error handler turns into a JSON response. */
export class ApiError extends Error {
  readonly status: number;
  readonly errors?: Record<string, string>;
  /** A fixed name for the problem, for code that has to tell failures apart (the message is for people). */
  readonly code?: string;

  constructor(status: number, message: string, errors?: Record<string, string>, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.code = code;
  }

  static badRequest(message: string, errors?: Record<string, string>): ApiError {
    return new ApiError(400, message, errors);
  }
  static unauthorized(message = 'Sign in to continue.'): ApiError {
    return new ApiError(401, message);
  }
  static forbidden(message = 'You do not have access to this.'): ApiError {
    return new ApiError(403, message);
  }
  static notFound(message = 'Not found.'): ApiError {
    return new ApiError(404, message);
  }
  static conflict(message: string): ApiError {
    return new ApiError(409, message);
  }
}
