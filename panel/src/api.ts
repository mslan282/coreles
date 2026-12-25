// Thin REST client. The panel talks ONLY to the Coreles API (/api/v1),
// never to the store or simulator directly.

const BASE = '/api/v1';

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export const get = <T,>(path: string) => api<T>(path);
export const post = <T,>(path: string, body: unknown = {}) => api<T>(path, 'POST', body);
export const patch = <T,>(path: string, body: unknown) => api<T>(path, 'PATCH', body);
export const put = <T,>(path: string, body: unknown) => api<T>(path, 'PUT', body);
export const del = <T,>(path: string) => api<T>(path, 'DELETE');

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
