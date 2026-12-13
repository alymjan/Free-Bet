const fs = require('fs');
const path = require('path');

// Writes one JSON line per request to ACCESS_LOG_PATH. In Kubernetes this file
// sits on an emptyDir volume shared with the "access-logger" sidecar, which
// streams it to its own stdout (kubectl logs <pod> -c access-logger).
// If ACCESS_LOG_PATH is unset (e.g. docker compose), lines go to stdout instead.

const LOG_PATH = process.env.ACCESS_LOG_PATH || '';
const MAX_BYTES = Number(process.env.ACCESS_LOG_MAX_BYTES || 10 * 1024 * 1024);

let stream = null;
let bytesWritten = 0;

function openStream(flags) {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  stream = fs.createWriteStream(LOG_PATH, { flags });
  stream.on('error', (err) => {
    console.error('access log write failed:', err.message);
    stream = null;
  });
  bytesWritten = flags === 'a' && fs.existsSync(LOG_PATH) ? fs.statSync(LOG_PATH).size : 0;
}

function writeLine(line) {
  if (!LOG_PATH) {
    process.stdout.write(line);
    return;
  }
  if (!stream) openStream('a');
  // Keep the shared volume small: truncate once the file passes MAX_BYTES.
  // The sidecar uses `tail -F`, which notices the truncation and keeps going.
  if (bytesWritten + line.length > MAX_BYTES) {
    stream.end();
    openStream('w');
  }
  stream.write(line);
  bytesWritten += Buffer.byteLength(line);
}

function accessLog(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    // Health checks every few seconds would drown out real traffic
    if (req.path === '/api/health' || req.path === '/api/ready') return;
    const entry = {
      time: new Date().toISOString(),
      pod: process.env.HOSTNAME || 'local',
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - start) / 1000000n),
      user: req.user ? String(req.user._id) : null,
      ip: req.headers['x-real-ip'] || req.socket.remoteAddress
    };
    writeLine(`${JSON.stringify(entry)}\n`);
  });
  next();
}

module.exports = accessLog;
