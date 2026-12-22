/** Reads one cookie from a request's Cookie header. */
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie');
  if(!header) {
    return undefined;
  }
  for(const part of header.split(';')) {
    const index = part.indexOf('=');
    if(index !== -1 && part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return undefined;
}

export interface CookieOptions {
  maxAgeSeconds?: number;
  /** Secure cookies need HTTPS. Off only for local development over http. */
  secure: boolean;
}

/**
 * Collects Set-Cookie headers during a request; the HTTP handler adds them to
 * the response. Cookies are always HttpOnly, SameSite=Strict and Path=/.
 */
export class ResponseCookies {
  private readonly headers: string[] = [];

  set(name: string, value: string, {maxAgeSeconds, secure}: CookieOptions): void {
    const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
    if(maxAgeSeconds !== undefined) {
      parts.push(`Max-Age=${maxAgeSeconds}`);
    }
    if(secure) {
      parts.push('Secure');
    }
    this.headers.push(parts.join('; '));
  }

  clear(name: string, {secure}: {secure: boolean}): void {
    this.set(name, '', {maxAgeSeconds: 0, secure});
  }

  applyTo(headers: Headers): void {
    for(const header of this.headers) {
      headers.append('set-cookie', header);
    }
  }
}
