export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch("/api/v1/" + path, {
    method, body: JSON.stringify(body),
    headers: body ? { "Content-Type": "application/json" } : {},
  });
  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: { message: string } } | null;
    throw Error(data?.error?.message ?? "Request failed. Check your connection and try again.");
  }
  return response.json() as Promise<T>;
}
