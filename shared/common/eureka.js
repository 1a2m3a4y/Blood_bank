const os = require('os');

function registerWithEureka({ serviceName, port, logger, eurekaUrl = process.env.EUREKA_CLIENT_URL } = {}) {
  if (!eurekaUrl) return { stop: async () => {} };

  const baseUrl = eurekaUrl.replace(/\/$/, '');
  const hostname = process.env.EUREKA_INSTANCE_HOSTNAME || os.hostname();
  const publicUrl = (process.env.EUREKA_INSTANCE_PUBLIC_URL || `http://${hostname}:${port}`).replace(/\/$/, '');
  const instanceId = `${hostname}:${serviceName}:${port}:${os.hostname()}`;
  const appName = serviceName.toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
  const endpoint = `${baseUrl}/apps/${encodeURIComponent(appName)}/${encodeURIComponent(instanceId)}`;
  const instance = {
    instance: {
      instanceId,
      hostName: hostname,
      app: appName,
      ipAddr: hostname,
      status: 'UP',
      port: { $: Number(port), '@enabled': true },
      securePort: { $: 443, '@enabled': false },
      healthCheckUrl: `${publicUrl}/health`,
      statusPageUrl: `${publicUrl}/health`,
      homePageUrl: `${publicUrl}/`,
      dataCenterInfo: {
        '@class': 'com.netflix.appinfo.InstanceInfo$DefaultDataCenterInfo',
        name: 'MyOwn',
      },
      leaseInfo: { renewalIntervalInSecs: 30, durationInSecs: 90 },
    },
  };

  let stopped = false;
  let registered = false;
  let timer;

  async function heartbeat() {
    if (stopped) return;
    try {
      if (registered) {
        const response = await fetch(endpoint, {
          method: 'PUT',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3000),
        });
        if (response.status === 404) registered = false;
        else if (!response.ok) throw new Error(`Eureka heartbeat returned ${response.status}`);
        else {
          schedule(30000);
          return;
        }
      }

      const response = await fetch(`${baseUrl}/apps/${encodeURIComponent(appName)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(instance),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok && response.status !== 204) {
        throw new Error(`Eureka registration returned ${response.status}`);
      }
      registered = true;
      logger?.info({ serviceName, eurekaUrl: baseUrl }, 'Registered service with Eureka');
    } catch (err) {
      logger?.warn({ err, serviceName, eurekaUrl: baseUrl }, 'Eureka registration/heartbeat failed; will retry');
    } finally {
      if (!stopped) schedule(registered ? 30000 : 5000);
    }
  }

  function schedule(delayMs) {
    clearTimeout(timer);
    timer = setTimeout(heartbeat, delayMs);
    timer.unref();
  }

  heartbeat();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      if (!registered) return;
      try {
        await fetch(endpoint, { method: 'DELETE', signal: AbortSignal.timeout(3000) });
        registered = false;
      } catch (err) {
        logger?.warn({ err, serviceName }, 'Could not deregister service from Eureka');
      }
    },
  };
}

function createEurekaDiscovery({ logger, eurekaUrl = process.env.EUREKA_CLIENT_URL, refreshIntervalMs = 10000 } = {}) {
  if (!eurekaUrl) return { resolveService: () => null, refresh: async () => {}, stop: async () => {} };

  const baseUrl = eurekaUrl.replace(/\/$/, '');
  const services = new Map();
  let stopped = false;
  let timer;

  async function refresh() {
    try {
      const response = await fetch(`${baseUrl}/apps`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error(`Eureka registry returned ${response.status}`);

      const body = await response.json();
      const applications = body.applications?.application || [];
      const entries = Array.isArray(applications) ? applications : [applications];
      const next = new Map();
      for (const application of entries) {
        const instances = application.instance || [];
        const candidates = Array.isArray(instances) ? instances : [instances];
        const instance = candidates.find((item) => item.status === 'UP' && item.hostName && Number(item.port?.$));
        if (!instance) continue;
        const key = String(application.name || instance.app || '').toLowerCase();
        const protocol = instance.securePort?.['@enabled'] === true || instance.securePort?.['@enabled'] === 'true'
          ? 'https'
          : 'http';
        const port = protocol === 'https' ? instance.securePort.$ : instance.port.$;
        if (key && Number(port)) next.set(key, `${protocol}://${instance.hostName}:${port}`);
      }
      services.clear();
      for (const [name, target] of next) services.set(name, target);
    } catch (err) {
      logger?.warn({ err, eurekaUrl: baseUrl }, 'Could not refresh Eureka registry; using configured service URLs');
    } finally {
      if (!stopped) {
        timer = setTimeout(refresh, refreshIntervalMs);
        timer.unref();
      }
    }
  }

  refresh();
  return {
    resolveService(serviceName) {
      return services.get(String(serviceName).toLowerCase()) || null;
    },
    refresh,
    async stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

module.exports = { registerWithEureka, createEurekaDiscovery };
