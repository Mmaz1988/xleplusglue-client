import { DEFAULT_ADDRESSES, loadServiceConfig, serviceConfig } from './service-addresses';

describe('service addresses', () => {
  const answer = (body: string, status = 200) =>
    loadServiceConfig((async () => new Response(body, { status })) as typeof fetch);
  const defaults = { addresses: DEFAULT_ADDRESSES, problems: [] };

  it('ships a config.json with the defaults', async () => {
    const shipped = await (await fetch('/config.json')).json();
    expect(shipped).toEqual({ services: DEFAULT_ADDRESSES });
  });

  it('takes the addresses given, and the default for one left out', async () => {
    const config = await answer('{"services": {"liger": "https://x.org/liger/", "gswb": "/gswb"}}');
    expect(config).toEqual({
      addresses: { ...DEFAULT_ADDRESSES, liger: 'https://x.org/liger', gswb: '/gswb' }, problems: [] });
  });

  it('uses the defaults without a file, also when the server answers with index.html', async () => {
    expect(await answer('', 404)).toEqual(defaults);
    expect(await answer('<!doctype html><html></html>')).toEqual(defaults);
  });

  it('takes the token of an installation\'s launcher', () => {
    expect(serviceConfig({ services: {}, launcher: { token: 'abc' } }).launcherToken).toBe('abc');
    expect(serviceConfig({ services: {} }).launcherToken).toBeUndefined();
  });

  it('says what it could not use', async () => {
    for (const body of ['{"services": {', '{}', 'null', '{"services": []}']) {
      const config = await answer(body);
      expect(config.addresses).withContext(body).toEqual(DEFAULT_ADDRESSES);
      expect(config.problems.length).withContext(body).toBe(1);
    }
    expect((await answer('', 500)).problems[0]).toContain('HTTP 500');

    const config = serviceConfig({ services: { liger: 'localhost:9000', gswb: 5, toString: '/x', lm: 'http://h:1' } });
    expect(config.problems.length).toBe(3);
    expect(config.addresses).toEqual({ ...DEFAULT_ADDRESSES, lm: 'http://h:1' });
  });
});
