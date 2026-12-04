/** Standard envelope used for error responses (and available for any wrapped payload). */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    statusCode: number;
    message: string | string[];
    code?: string;
    details?: unknown;
  };
  path?: string;
  timestamp?: string;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
