import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const RUN_ONE = path.join(import.meta.dir, 'run-one.mjs');

const PTY_DRIVER = String.raw`
import errno, fcntl, json, os, pty, re, select, signal, struct, subprocess, sys, termios, time

cfg = json.loads(sys.stdin.read())
cmd = cfg["cmd"]
steps = cfg["steps"]
env = os.environ.copy()
env.update(cfg.get("env", {}))
env["NO_COLOR"] = "1"
env["TERM"] = "xterm"

ANSI_RE = re.compile(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-Z\\-_]")

def strip_ansi(text):
    return ANSI_RE.sub("", text)

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
fcntl.fcntl(master, fcntl.F_SETFL, fcntl.fcntl(master, fcntl.F_GETFL) | os.O_NONBLOCK)

proc = subprocess.Popen(
    cmd,
    stdin=slave,
    stdout=slave,
    stderr=slave,
    env=env,
    close_fds=True,
    start_new_session=True,
)
os.close(slave)

raw = bytearray()
step_idx = 0
cursor = 0
step_start = time.monotonic()
timeout_sec = cfg.get("timeoutSec", 10.0)
stop_on = cfg.get("stopOn")
timed_out_info = None
stopped_on_match = False

def read_available(wait_sec):
    r, _, _ = select.select([master], [], [], wait_sec)
    if not r:
        return False
    try:
        chunk = os.read(master, 65536)
    except OSError as e:
        if e.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
            return False
        if e.errno in (errno.EIO, errno.EBADF):
            return None
        raise
    if not chunk:
        return None
    raw.extend(chunk)
    return True

def write_all(data):
    b = data.encode("utf-8")
    view = memoryview(b)
    while view:
        n = os.write(master, view)
        view = view[n:]

try:
    while True:
        got = read_available(0.02)
        clean = strip_ansi(raw.decode("utf-8", errors="replace"))
        if stop_on and stop_on in clean:
            stopped_on_match = True
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            break
        if step_idx < len(steps):
            wait_str = steps[step_idx]["wait"]
            pos = clean.find(wait_str, cursor)
            if pos != -1:
                cursor = pos + len(wait_str)
                # Brief pause so Enquirer finishes binding its keypress listener / rendering
                time.sleep(0.05)
                send_val = steps[step_idx]["send"]
                if send_val:
                    write_all(send_val)
                step_idx += 1
                step_start = time.monotonic()
                continue
            if time.monotonic() - step_start > timeout_sec:
                timed_out_info = {"stepIndex": step_idx, "waitingFor": wait_str}
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                break
        elif time.monotonic() - step_start > timeout_sec:
            timed_out_info = {"stepIndex": step_idx, "waitingFor": "<process exit>"}
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            break
        if got is None:
            # Drain remaining process status
            break
        if proc.poll() is not None and got is False:
            # One extra drain
            if read_available(0.05) in (False, None):
                break
finally:
    try:
        os.close(master)
    except OSError:
        pass
    try:
        rc = proc.wait(timeout=3)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        rc = proc.wait(timeout=3)

clean_full = strip_ansi(raw.decode("utf-8", errors="replace"))
out = {
    "status": rc,
    "rawClean": clean_full,
    "stepsCompleted": step_idx,
    "stepsTotal": len(steps),
    "timedOut": timed_out_info,
    "stoppedOnMatch": stopped_on_match,
}
sys.stdout.write(json.dumps(out))
`;

export function normalizeTranscript(cleanText) {
  // Remove result marker block
  const withoutResult = cleanText.replace(/\r?\n?__OFS_RESULT__[\s\S]*?__OFS_END__\r?\n?/, '');
  // Split on LF, resolve CR overwrites per line (keep last non-empty frame on each line), trim trailing spaces
  const lines = withoutResult.split('\n').map((line) => {
    const parts = line.split('\r');
    for (let i = parts.length - 1; i >= 0; i--) {
      if (parts[i].trim() !== '') return parts[i].replace(/\s+$/, '');
    }
    return '';
  });
  // Collapse consecutive blank lines and trim outer blanks
  const out = [];
  for (const line of lines) {
    if (line === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

export function runScriptedCase({ schema, ref, format = 'json', steps, modulePath, timeoutSec = 10, allowError = false, stopOn = null }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-pty-'));
  const payloadPath = path.join(tmpDir, 'payload.json');
  fs.writeFileSync(payloadPath, JSON.stringify({ schema, ref, format }), 'utf8');

  try {
    const env = {};
    if (modulePath) env.OFS_MODULE = modulePath;
    const cfg = {
      cmd: [process.execPath, RUN_ONE, payloadPath],
      steps,
      env,
      timeoutSec,
      stopOn,
    };
    const r = spawnSync('python3', ['-c', PTY_DRIVER], {
      input: JSON.stringify(cfg),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: (timeoutSec + 10) * 1000,
    });
    if (r.status !== 0) {
      throw new Error(`PTY driver exited ${r.status}: ${r.stderr}`);
    }
    const parsed = JSON.parse(r.stdout);
    const transcript = normalizeTranscript(parsed.rawClean);

    if (parsed.timedOut) {
      throw new Error(
        `Timed out at step ${parsed.timedOut.stepIndex}/${parsed.stepsTotal} waiting for ${JSON.stringify(parsed.timedOut.waitingFor)}.\nTranscript:\n${transcript.join('\n')}`
      );
    }

    const m = parsed.rawClean.match(/__OFS_RESULT__([\s\S]*?)__OFS_END__/);
    if (!m) {
      if (allowError && (parsed.status !== 0 || parsed.stoppedOnMatch)) {
        return {
          status: parsed.status || 1,
          result: null,
          transcript,
        };
      }
      throw new Error(
        `Missing result marker (exit ${parsed.status}).\nTranscript:\n${transcript.join('\n')}`
      );
    }

    return {
      status: parsed.status,
      result: JSON.parse(m[1]),
      transcript,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
