import dns from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env';

/**
 * mongodb+srv:// URIs need a DNS SRV lookup. Some Windows/ISP resolvers refuse those queries from
 * Node.js (querySrv ECONNREFUSED), so for SRV URIs only we point Node's resolver at public DNS.
 * Set DNS_SERVERS= (empty) in server/.env to keep the operating system resolver instead.
 */
function configureDnsForSrv(uri: string): void {
  if (!uri.startsWith('mongodb+srv://')) return;
  dns.setDefaultResultOrder('ipv4first');
  if (env.mongo.dnsServers.length === 0) {
    console.log('[db] DNS_SERVERS is empty: using the operating system DNS for SRV lookups.');
    return;
  }
  try {
    dns.setServers([...env.mongo.dnsServers]);
    // The promise API keeps its own resolver once node:dns/promises has been loaded,
    // and the MongoDB driver resolves SRV records through it, so set both.
    dns.promises.setServers([...env.mongo.dnsServers]);
    console.log(`[db] SRV lookups use DNS servers: ${env.mongo.dnsServers.join(', ')}`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[db] Invalid DNS_SERVERS value (${reason}); keeping the operating system DNS.`);
  }
}

/** Separates DNS, authentication and network/IP-allowlist problems so the fix is obvious. */
function describeConnectionError(err: unknown): string {
  const reason = err instanceof Error ? err.message : String(err);
  const code = typeof err === 'object' && err !== null ? String((err as { code?: unknown }).code ?? '') : '';
  const text = `${code} ${reason}`;

  if (/querySrv|ENOTFOUND|ESERVFAIL|ETIMEOUT|EAI_AGAIN|_mongodb\._tcp/i.test(text)) {
    return (
      `DNS lookup failed (a name-resolution problem, not your password): ${reason}\n` +
      'Fix: check the cluster host in MONGODB_URI; try other resolvers with DNS_SERVERS=8.8.4.4,1.0.0.1; ' +
      'or set DNS_SERVERS= (empty) to use the Windows DNS; or use the non-SRV mongodb:// string from Atlas.'
    );
  }
  if (/bad auth|authentication failed|AuthenticationFailed/i.test(text)) {
    return (
      `Authentication failed: ${reason}\n` +
      'Fix: check the username/password in MONGODB_URI (URL-encode special characters, e.g. @ -> %40) ' +
      'and that the user exists under Atlas > Database Access.'
    );
  }
  if (/ServerSelection|timed out|ReplicaSetNoPrimary|ETIMEDOUT|whitelist|not allowed/i.test(text)) {
    return (
      `Could not reach the Atlas cluster: ${reason}\n` +
      'Fix: add your current IP under Atlas > Network Access and check that the cluster is not paused.'
    );
  }
  return `Could not connect to MongoDB: ${reason}`;
}

export async function connectDatabase(uri: string = env.mongo.uri, dbName: string = env.mongo.dbName): Promise<void> {
  configureDnsForSrv(uri);
  mongoose.set('strictQuery', true);
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 20_000 });
      break;
    } catch (err) {
      // DNS refusals are often momentary (VPNs, local DNS proxies); try again before giving up.
      const text = `${(err as { code?: unknown })?.code ?? ''} ${err instanceof Error ? err.message : String(err)}`;
      if (attempt < 3 && /querySrv|ECONNREFUSED|ETIMEOUT|EAI_AGAIN|ESERVFAIL/i.test(text)) {
        console.warn(`[db] DNS lookup failed (attempt ${attempt} of 3), retrying...`);
        await new Promise((resolve) => setTimeout(resolve, 1_500 * attempt));
        continue;
      }
      throw new Error(describeConnectionError(err));
    }
  }
  // Log host and database only, never credentials.
  const { host, name } = mongoose.connection;
  console.log(`[db] MongoDB connected: host ${host}, database "${name}"`);
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
