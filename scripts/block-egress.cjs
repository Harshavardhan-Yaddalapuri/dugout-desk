const dns = require("node:dns");
const net = require("node:net");

function isLoopback(host) {
  if (host === undefined || host === null || host === "") {
    return true;
  }
  const name = String(host).replace(/^\[|\]$/g, "").split("%")[0];
  return name === "127.0.0.1" || name === "localhost" || name === "::1" || name === "0.0.0.0";
}

function flattenConnectArgs(args) {
  if (args.length === 1 && Array.isArray(args[0])) {
    return flattenConnectArgs(args[0]);
  }
  return args;
}

function hostOf(args) {
  const flat = flattenConnectArgs(args);
  const first = flat[0];
  if (typeof first === "number") {
    return typeof flat[1] === "string" && flat[1].length > 0 ? flat[1] : "127.0.0.1";
  }
  if (typeof first === "string") {
    if (first.startsWith("/") || first.startsWith("\\\\")) {
      return "127.0.0.1";
    }
    return first;
  }
  if (Array.isArray(first)) {
    return hostOf(first);
  }
  if (first && typeof first === "object") {
    const host = first.host ?? first.hostname;
    if (typeof host === "string" && host.length > 0) {
      return host;
    }
    return "127.0.0.1";
  }
  return "127.0.0.1";
}

function deny(host) {
  const error = new Error(`network disabled: blocked connection to ${host}`);
  error.code = "ENETUNREACH";
  return error;
}

const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connectBlocked(...args) {
  const host = hostOf(args);
  if (!isLoopback(host)) {
    throw deny(host);
  }
  return origConnect.apply(this, args);
};

function wrapLookup(original) {
  return function lookupBlocked(hostname, options, callback) {
    let cb = callback;
    let opts = options;
    if (typeof options === "function") {
      cb = options;
      opts = undefined;
    }
    if (!isLoopback(hostname)) {
      const error = deny(hostname);
      if (typeof cb === "function") {
        cb(error);
        return;
      }
      throw error;
    }
    return original.call(dns, hostname, opts, cb);
  };
}

dns.lookup = wrapLookup(dns.lookup);
if (dns.promises && typeof dns.promises.lookup === "function") {
  const origPromise = dns.promises.lookup.bind(dns.promises);
  dns.promises.lookup = async (hostname, options) => {
    if (!isLoopback(hostname)) {
      throw deny(hostname);
    }
    return origPromise(hostname, options);
  };
}

const resolveNames = [
  "resolve",
  "resolve4",
  "resolve6",
  "resolveAny",
  "resolveCname",
  "resolveCaa",
  "resolveMx",
  "resolveNaptr",
  "resolveNs",
  "resolvePtr",
  "resolveSoa",
  "resolveSrv",
  "resolveTxt",
];

function blockResolve(hostname, callback) {
  const error = deny(hostname);
  if (typeof callback === "function") {
    callback(error);
    return;
  }
  throw error;
}

for (const name of resolveNames) {
  if (typeof dns[name] === "function") {
    const original = dns[name];
    dns[name] = (hostname, ...rest) => {
      const callback = typeof rest[rest.length - 1] === "function" ? rest[rest.length - 1] : undefined;
      if (!isLoopback(hostname)) {
        return blockResolve(hostname, callback);
      }
      return original(hostname, ...rest);
    };
  }
  if (dns.promises && typeof dns.promises[name] === "function") {
    const original = dns.promises[name].bind(dns.promises);
    dns.promises[name] = async (hostname, ...rest) => {
      if (!isLoopback(hostname)) {
        throw deny(hostname);
      }
      return original(hostname, ...rest);
    };
  }
}

if (dns.Resolver && dns.Resolver.prototype) {
  for (const name of resolveNames) {
    if (typeof dns.Resolver.prototype[name] !== "function") {
      continue;
    }
    const original = dns.Resolver.prototype[name];
    dns.Resolver.prototype[name] = function resolveBlocked(hostname, ...rest) {
      const callback = typeof rest[rest.length - 1] === "function" ? rest[rest.length - 1] : undefined;
      if (!isLoopback(hostname)) {
        return blockResolve(hostname, callback);
      }
      return original.call(this, hostname, ...rest);
    };
  }
}

global.fetch = () => Promise.reject(new Error("network disabled: fetch"));
