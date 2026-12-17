import { InjectionToken } from '@angular/core';

export type ServiceId = 'liger' | 'gswb' | 'vampire' | 'storage' | 'lm' | 'stanza';
export type ServiceAddresses = Record<ServiceId, string>;

/** What src/config.json ships with. They stand in for a missing file or entry. */
export const DEFAULT_ADDRESSES: ServiceAddresses = {
  liger: 'http://localhost:8080',
  gswb: 'http://localhost:8081',
  vampire: 'http://localhost:8082',
  storage: 'http://localhost:8083',
  lm: 'http://localhost:8084',
  stanza: 'http://localhost:8085',
};

export interface ServiceConfig {
  addresses: ServiceAddresses;
  /** What in config.json could not be used; the Services page shows it. */
  problems: string[];
  /** Given by the launcher of an installation to its own client (launcher.service.ts). */
  launcherToken?: string;
}

/** The addresses in config.json, read in main.ts before the application starts. */
export const SERVICE_CONFIG = new InjectionToken<ServiceConfig>('service addresses', {
  providedIn: 'root',
  factory: () => ({ addresses: { ...DEFAULT_ADDRESSES }, problems: [] }),
});

/** config.json lies beside index.html, so an installation or a server changes it without a build. */
export async function loadServiceConfig(read: typeof fetch = fetch): Promise<ServiceConfig> {
  let text: string;
  try {
    const response = await read('config.json', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (response.status === 404) return serviceConfig(undefined);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    text = await response.text();
  } catch (error) {
    return unusable(`config.json could not be read (${(error as Error)?.message ?? error})`);
  }
  // A server may answer a missing file with index.html (nginx's try_files, ng serve).
  if (/^\s*</.test(text)) return serviceConfig(undefined);
  try {
    return serviceConfig(JSON.parse(text));
  } catch (error) {
    return unusable(`config.json is not valid JSON (${(error as Error).message})`);
  }
}

/** `undefined`: there is no file. An address is a URL, or a path the page's own server forwards. */
export function serviceConfig(file: unknown): ServiceConfig {
  const config: ServiceConfig = { addresses: { ...DEFAULT_ADDRESSES }, problems: [] };
  if (file === undefined) return config;
  const token = (file as { launcher?: { token?: unknown } } | null)?.launcher?.token;
  if (typeof token === 'string' && token) config.launcherToken = token;
  const services = (file as { services?: unknown } | null)?.services;
  if (!services || typeof services !== 'object' || Array.isArray(services)) {
    return unusable('config.json has no "services" with addresses');
  }
  for (const [name, value] of Object.entries(services)) {
    if (!Object.hasOwn(DEFAULT_ADDRESSES, name)) {
      config.problems.push(`config.json names an unknown service "${name}".`);
    } else if (typeof value !== 'string' || !/^(https?:\/\/[^/\s]\S*|\/(?!\/)\S*)$/.test(value.trim())) {
      config.problems.push(`config.json's address for "${name}" is neither a URL nor a path starting with "/"; `
        + `using ${DEFAULT_ADDRESSES[name as ServiceId]}.`);
    } else {
      config.addresses[name as ServiceId] = value.trim().replace(/\/+$/, '');
    }
  }
  return config;
}

function unusable(problem: string): ServiceConfig {
  return { addresses: { ...DEFAULT_ADDRESSES }, problems: [`${problem}; using the default addresses.`] };
}
