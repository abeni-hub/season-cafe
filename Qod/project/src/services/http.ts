export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
  unread_count?: number;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | null | undefined>;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  skipAuthRefresh?: boolean;
  signal?: AbortSignal;
}

const TOKEN_STORAGE_KEY = 'season-cake-jwt-tokens';

function resolveDefaultBaseUrl(): string {
  const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  const nodeEnv = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const raw = viteEnv?.VITE_API_BASE_URL || nodeEnv?.VITE_API_BASE_URL || '/api/v1';
  return raw.replace(/\/+$/, '');
}

let configuredBaseUrl = resolveDefaultBaseUrl();
let customFetchImpl: typeof fetch | null = null;
let customPrimaryStorage: StorageLike | null = null;
let inFlightRefresh: Promise<AuthTokens | null> | null = null;
const unauthorizedListeners = new Set<() => void>();
let legacyTokenStorageMigrated = false;

function getPrimaryStorage(): StorageLike | null {
  if (customPrimaryStorage) return customPrimaryStorage;
  if (typeof window === 'undefined') return null;
  return window.sessionStorage;
}

function getFetchImpl(): typeof fetch {
  if (customFetchImpl) return customFetchImpl;
  return globalThis.fetch.bind(globalThis);
}

export function configureHttpClient(options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch | null;
  primaryStorage?: StorageLike | null;
}): void {
  if (options.baseUrl !== undefined) {
    configuredBaseUrl = options.baseUrl.replace(/\/+$/, '');
  }
  if (options.fetchImpl !== undefined) {
    customFetchImpl = options.fetchImpl;
  }
  if (options.primaryStorage !== undefined) {
    customPrimaryStorage = options.primaryStorage;
  }
}

export function resetHttpClientDefaults(): void {
  configuredBaseUrl = resolveDefaultBaseUrl();
  customFetchImpl = null;
  customPrimaryStorage = null;
  inFlightRefresh = null;
}

export function getApiBaseUrl(): string {
  return configuredBaseUrl;
}

function migrateLegacyTokenStorage(): void {
  if (typeof window === 'undefined' || legacyTokenStorageMigrated) return;
  legacyTokenStorageMigrated = true;
  try {
    const legacyTokens = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (legacyTokens) {
      const sessionStorage = getPrimaryStorage();
      if (sessionStorage && !sessionStorage.getItem(TOKEN_STORAGE_KEY)) {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, legacyTokens);
      }
    }
  } catch {
    // A blocked storage API should not prevent sign-in or sign-out.
  }
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore blocked storage APIs.
  }
}

export function readStoredTokens(): AuthTokens | null {
  migrateLegacyTokenStorage();
  const storage = getPrimaryStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthTokens>;
    if (typeof parsed.access === 'string' && typeof parsed.refresh === 'string' && parsed.access && parsed.refresh) {
      return { access: parsed.access, refresh: parsed.refresh };
    }
  } catch {
    // ignore corrupted token storage
  }
  return null;
}

export function writeStoredTokens(tokens: AuthTokens): void {
  migrateLegacyTokenStorage();
  const serialized = JSON.stringify({ access: tokens.access, refresh: tokens.refresh });
  const storage = getPrimaryStorage();
  if (!storage) return;
  try {
    storage.setItem(TOKEN_STORAGE_KEY, serialized);
  } catch {
    // ignore quota/private mode errors
  }
}

export function clearStoredTokens(): void {
  migrateLegacyTokenStorage();
  try {
    getPrimaryStorage()?.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function onAuthUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  unauthorizedListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // isolate listener errors
    }
  });
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const cleanPath = path.startsWith('http://') || path.startsWith('https://')
    ? path
    : `${configuredBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  if (!query) return cleanPath;
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val === undefined || val === null || val === '') continue;
    params.set(key, String(val));
  }
  const qs = params.toString();
  if (!qs) return cleanPath;
  return `${cleanPath}${cleanPath.includes('?') ? '&' : '?'}${qs}`;
}

function flattenDetails(details: unknown): string {
  if (!details || typeof details !== 'object') return '';
  if (Array.isArray(details)) {
    return details.map((item) => String(item)).filter(Boolean).join('; ');
  }
  const parts: string[] = [];
  for (const [field, value] of Object.entries(details as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      parts.push(`${field}: ${value.map(String).join(', ')}`);
    } else if (value && typeof value === 'object') {
      const nested = flattenDetails(value);
      if (nested) parts.push(`${field}: ${nested}`);
    } else if (value !== undefined && value !== null) {
      parts.push(`${field}: ${String(value)}`);
    }
  }
  return parts.join(' · ');
}

export async function parseApiError(response: Response): Promise<ApiError> {
  let payload: unknown = null;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object') {
      const errObj = obj.error as Record<string, unknown>;
      const code = typeof errObj.code === 'string' ? errObj.code : `http_${response.status}`;
      const baseMsg =
        typeof errObj.message === 'string' && errObj.message
          ? errObj.message
          : `Request failed (${response.status})`;
      const detailMsg = flattenDetails(errObj.details);
      const fullMsg =
        detailMsg && code === 'validation_error' ? `${baseMsg} (${detailMsg})` : baseMsg;
      return new ApiError(response.status, code, fullMsg, errObj.details);
    }
    if (typeof obj.detail === 'string') {
      return new ApiError(response.status, `http_${response.status}`, obj.detail, obj);
    }
  }

  return new ApiError(
    response.status,
    `http_${response.status}`,
    response.statusText || `HTTP error ${response.status}`,
    payload
  );
}

export async function refreshAccessTokenSingleFlight(): Promise<AuthTokens | null> {
  if (inFlightRefresh) return inFlightRefresh;

  const existing = readStoredTokens();
  if (!existing?.refresh) {
    clearStoredTokens();
    return null;
  }

  inFlightRefresh = (async () => {
    try {
      const fetcher = getFetchImpl();
      const response = await fetcher(buildUrl('/auth/refresh/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: existing.refresh }),
      });

      if (!response.ok) {
        clearStoredTokens();
        notifyUnauthorized();
        return null;
      }

      const data = (await response.json()) as { access?: string; refresh?: string };
      if (!data.access) {
        clearStoredTokens();
        notifyUnauthorized();
        return null;
      }

      const nextTokens: AuthTokens = {
        access: data.access,
        refresh: data.refresh ?? existing.refresh,
      };
      writeStoredTokens(nextTokens);
      return nextTokens;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

async function performRequest(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {}
): Promise<Response> {
  const fetcher = getFetchImpl();
  const buildHeaders = (access?: string): Record<string, string> => {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (body !== undefined && !(body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (!options.skipAuth && access) {
      headers['Authorization'] = `Bearer ${access}`;
    }
    return headers;
  };

  const tokens = readStoredTokens();
  const url = buildUrl(path, options.query);
  const requestBody =
    body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);

  let response: Response;
  try {
    response = await fetcher(url, {
      method,
      headers: buildHeaders(tokens?.access),
      body: requestBody,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Request cancelled.'
        : 'Unable to reach server. Please check your connection.';
    throw new ApiError(0, 'network_error', message, err);
  }

  if (response.status === 401 && !options.skipAuth && !options.skipAuthRefresh) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed) {
      response = await fetcher(url, {
        method,
        headers: buildHeaders(refreshed.access),
        body: requestBody,
        signal: options.signal,
      });
    } else {
      clearStoredTokens();
      notifyUnauthorized();
    }
  }

  if (!response.ok) {
    throw await parseApiError(response);
  }
  return response;
}

async function requestJson<T>(
  method: string,
  path: string,
  body?: unknown,
  options?: RequestOptions
): Promise<T> {
  const response = await performRequest(method, path, body, options);
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function extractErrorMessage(err: unknown, fallback = 'Request failed.'): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function createIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = cryptoObj.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const ts = Date.now().toString(16).padStart(12, '0');
  const rand = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${ts.slice(0, 8)}-${ts.slice(8, 12)}-4${rand().slice(1)}-a${rand().slice(1)}-${rand()}${rand()}${rand()}`;
}

export function unwrapResults<T>(payload: PaginatedResponse<T> | T[]): T[] {
  return Array.isArray(payload) ? payload : payload.results;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    requestJson<T>('GET', path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestJson<T>('POST', path, body, options),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestJson<T>('PATCH', path, body, options),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestJson<T>('PUT', path, body, options),
  delete: <T = void>(path: string, options?: RequestOptions) =>
    requestJson<T>('DELETE', path, undefined, options),

  async getFile(path: string, options?: RequestOptions): Promise<{ blob: Blob; filename?: string }> {
    const response = await performRequest('GET', path, undefined, options);
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const filename = disposition.match(/filename\*?=(?:UTF-8''|")?([^;"]+)/i)?.[1]?.trim();
    return { blob: await response.blob(), filename: filename ? decodeURIComponent(filename) : undefined };
  },

  async getAllPages<T>(path: string, options?: RequestOptions): Promise<T[]> {
    const items: T[] = [];
    const baseQuery = { page_size: 100, ...(options?.query ?? {}) };
    let nextTarget: string | null = path;
    let first = true;

    while (nextTarget) {
      const page: PaginatedResponse<T> | T[] = await requestJson<PaginatedResponse<T> | T[]>(
        'GET',
        nextTarget,
        undefined,
        first ? { ...options, query: baseQuery } : { ...options, query: undefined }
      );
      first = false;
      if (Array.isArray(page)) {
        items.push(...page);
        break;
      }
      items.push(...page.results);
      nextTarget = page.next;
    }

    return items;
  },

  async download(
    path: string,
    options?: RequestOptions
  ): Promise<{ blob: Blob; filename: string | null; contentType: string }> {
    const response = await performRequest('GET', path, undefined, options);
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const blob = await response.blob();
    return {
      blob,
      filename: match ? match[1] : null,
      contentType: response.headers.get('Content-Type') || blob.type,
    };
  },
};
