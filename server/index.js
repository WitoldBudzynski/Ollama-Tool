const express = require('express');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const app = express();
const PORT = Number(process.env.PORT || 3002);
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const STATIC_DIR = path.join(__dirname, '..', 'dist', 'ollama-web', 'browser');
const commandLog = [];

function log(scope, message, details) {
  const timestamp = new Date().toISOString();
  const suffix = details === undefined ? '' : ` ${typeof details === 'string' ? details : JSON.stringify(details)}`;
  console.log(`[${timestamp}] [${scope}] ${message}${suffix}`);
}

app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  const startedAt = Date.now();
  log('HTTP', `${req.method} ${req.originalUrl}`);

  res.on('finish', () => {
    log('HTTP', `${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt}ms)`);
  });

  next();
});

function pushLog(command, ok, payload) {
  commandLog.unshift({
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    at: new Date().toISOString(),
    command,
    ok,
    preview: String(payload || '').slice(0, 2400)
  });

  if (commandLog.length > 20) {
    commandLog.length = 20;
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function execOllama(args) {
  return new Promise((resolve, reject) => {
    log('OLLAMA', `exec: ollama ${args.join(' ')}`);
    execFile('ollama', args, { timeout: 1000 * 60 * 10, maxBuffer: 1024 * 1024 * 8 }, (error, stdout, stderr) => {
      const preview = stdout || stderr;
      pushLog(`ollama ${args.join(' ')}`, !error, preview);

      if (error) {
        log('OLLAMA', `exec failed: ollama ${args.join(' ')}`, stderr || stdout || error.message);
        reject(new Error(stderr || stdout || error.message));
        return;
      }

      log('OLLAMA', `exec ok: ollama ${args.join(' ')}`);
      resolve(stdout.trim());
    });
  });
}

async function ollamaRequest(endpoint, init = {}) {
  log('OLLAMA', `${init.method || 'GET'} ${OLLAMA_HOST}${endpoint}`);
  const response = await fetch(`${OLLAMA_HOST}${endpoint}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {})
    }
  });

  const text = await response.text();
  const payload = text ? safeJson(text) : {};
  pushLog(`${init.method || 'GET'} ${endpoint}`, response.ok, text);

  if (!response.ok) {
    log('OLLAMA', `request failed ${endpoint}`, payload.error || text || `HTTP ${response.status}`);
    throw new Error(payload.error || text || `HTTP ${response.status}`);
  }

  log('OLLAMA', `request ok ${endpoint}`, `status=${response.status}`);
  return payload;
}

async function fetchHealth() {
  try {
    await ollamaRequest('/api/version');
    return { ok: true, host: OLLAMA_HOST };
  } catch (error) {
    return { ok: false, host: OLLAMA_HOST, error: error.message };
  }
}

app.get('/api/overview', async (_req, res) => {
  try {
    const [health, version, tags, running] = await Promise.all([
      fetchHealth(),
      ollamaRequest('/api/version').catch(() => ({})),
      ollamaRequest('/api/tags').catch(() => ({ models: [] })),
      ollamaRequest('/api/ps').catch(() => ({ models: [] }))
    ]);

    res.json({
      health,
      version,
      models: tags.models || [],
      running: running.models || [],
      log: commandLog
    });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/server/start', async (_req, res) => {
  try {
    log('SERVER', 'starting detached `ollama serve` process');
    const child = spawn('ollama', ['serve'], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    pushLog('ollama serve', true, 'Started in detached mode');
    res.json({ ok: true, log: commandLog });
  } catch (error) {
    pushLog('ollama serve', false, error.message);
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/show', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name) {
      res.status(400).json({ error: 'Pole `name` jest wymagane.' });
      return;
    }

    const details = await ollamaRequest('/api/show', {
      method: 'POST',
      body: JSON.stringify({ model: name })
    });

    res.json(details);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/models/generate', async (req, res) => {
  try {
    const { model, prompt, system, format, keep_alive } = req.body;
    if (!model || !prompt) {
      res.status(400).json({ error: 'Pola `model` i `prompt` są wymagane.' });
      return;
    }

    const result = await ollamaRequest('/api/generate', {
      method: 'POST',
      body: JSON.stringify({
        model,
        prompt,
        system,
        format,
        keep_alive,
        stream: false
      })
    });

    res.json({ ...result, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/pull', async (req, res) => {
  try {
    const { name } = req.body;
    const result = await ollamaRequest('/api/pull', {
      method: 'POST',
      body: JSON.stringify({ model: name, stream: false })
    });
    res.json({ ...result, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/push', async (req, res) => {
  try {
    const { name } = req.body;
    const result = await ollamaRequest('/api/push', {
      method: 'POST',
      body: JSON.stringify({ model: name, stream: false })
    });
    res.json({ ...result, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/copy', async (req, res) => {
  try {
    const { source, destination } = req.body;
    const result = await ollamaRequest('/api/copy', {
      method: 'POST',
      body: JSON.stringify({ source, destination })
    });
    res.json({ ...result, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/create', async (req, res) => {
  try {
    const { name, modelfile, quantize } = req.body;
    const result = await ollamaRequest('/api/create', {
      method: 'POST',
      body: JSON.stringify({
        name,
        modelfile,
        quantize,
        stream: false
      })
    });
    res.json({ ...result, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.post('/api/models/stop', async (req, res) => {
  try {
    const { name } = req.body;
    const output = await execOllama(['stop', name]);
    res.json({ ok: true, output, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.delete('/api/models/:name', async (req, res) => {
  try {
    await ollamaRequest('/api/delete', {
      method: 'DELETE',
      body: JSON.stringify({ model: req.params.name })
    });
    res.json({ ok: true, log: commandLog });
  } catch (error) {
    res.status(500).json({ error: error.message, log: commandLog });
  }
});

app.get('/api/log', (_req, res) => {
  res.json({ log: commandLog });
});

if (fs.existsSync(STATIC_DIR)) {
  log('SERVER', 'static frontend detected', STATIC_DIR);
  app.use(express.static(STATIC_DIR));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'index.html'));
  });
} else {
  log('SERVER', 'static frontend not found, running in API-only mode', STATIC_DIR);
}

const server = app.listen(PORT, () => {
  log('SERVER', `listening on http://localhost:${PORT}`);
  log('SERVER', `configured Ollama host ${OLLAMA_HOST}`);
});

server.on('error', (error) => {
  log('SERVER', 'listen error', error.message);
  process.exitCode = 1;
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  log('PROCESS', 'uncaughtException', error.stack || error.message);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  log('PROCESS', 'unhandledRejection', typeof reason === 'string' ? reason : JSON.stringify(reason));
  process.exit(1);
});

process.on('SIGINT', () => {
  log('PROCESS', 'received SIGINT, shutting down');
  process.exit(0);
});

process.on('SIGTERM', () => {
  log('PROCESS', 'received SIGTERM, shutting down');
  process.exit(0);
});

process.on('exit', (code) => {
  log('PROCESS', `exit ${code}`);
});
