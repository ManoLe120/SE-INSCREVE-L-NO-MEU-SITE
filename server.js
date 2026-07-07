// server.js
// Backend do painel de controle do servidor de Minecraft.
// Roda no SEU PC (junto com o servidor de Minecraft) e é exposto pela internet via ngrok.

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const os = require('os');
const pidusage = require('pidusage');
const { Rcon } = require('rcon-client');

const app = express();
app.use(express.json());

// ---------- CONFIGURAÇÃO ----------
const PORT = process.env.PORT || 3000;
const RCON_HOST = process.env.RCON_HOST || '127.0.0.1';
const RCON_PORT = parseInt(process.env.RCON_PORT || '25575', 10);
const RCON_PASSWORD = process.env.RCON_PASSWORD || '';
const MC_SERVER_DIR = process.env.MC_SERVER_DIR;
const MC_JAR_NAME = process.env.MC_JAR_NAME || 'server.jar';
const MC_EXTRA_ARGS = process.env.MC_EXTRA_ARGS || 'nogui';
const PANEL_PASSWORD = process.env.PANEL_PASSWORD || '';
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || '*';

// ---------- CONFIG DE RAM (persistida em config.json) ----------
// Guardamos aqui porque a RAM do Java só pode ser definida na hora de ligar o
// servidor, então precisamos lembrar o valor escolhido entre reinícios do backend.
const CONFIG_PATH = path.join(__dirname, 'config.json');

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    // Ainda não existe -> valores padrão
    return { minRamMB: 2048, maxRamMB: 4096 };
  }
}

function saveConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

function buildStartCommand() {
  const { minRamMB, maxRamMB } = loadConfig();
  const cmd = 'java';
  const args = [
    `-Xms${minRamMB}M`,
    `-Xmx${maxRamMB}M`,
    '-jar',
    MC_JAR_NAME,
    ...MC_EXTRA_ARGS.split(' ').filter(Boolean),
  ];
  return { cmd, args };
}

// ---------- CORS ----------
// Libera só o seu site do GitHub Pages (ou tudo, se você deixar "*")
app.use(cors({
  origin: FRONTEND_ORIGIN,
}));

// ---------- SEGURANÇA SIMPLES DO PAINEL ----------
// Como o backend fica exposto na internet pelo ngrok, toda rota (exceto /api/ping)
// exige uma senha enviada no header "x-panel-password".
function checkPanelPassword(req, res, next) {
  if (!PANEL_PASSWORD) {
    // Se você não definir PANEL_PASSWORD no .env, o painel fica ABERTO. Não recomendado.
    return next();
  }
  const sent = req.headers['x-panel-password'];
  if (sent === PANEL_PASSWORD) {
    return next();
  }
  return res.status(401).json({ error: 'Senha do painel inválida.' });
}

// Rota simples de checagem rápida (igual você tinha antes) - útil pra abrir
// o link do ngrok direto no navegador e confirmar que o backend está no ar.
app.get('/', (req, res) => {
  res.send('Backend do painel Minecraft está rodando!');
});

app.get('/api/ping', (req, res) => {
  res.json({ ok: true, message: 'Backend do painel está no ar.' });
});

app.use('/api', checkPanelPassword);

// ---------- ESTADO EM MEMÓRIA ----------
let mcProcess = null; // referência ao processo do servidor, quando iniciado por este backend

// ---------- HELPER: conectar no RCON ----------
async function withRcon(fn) {
  const rcon = await Rcon.connect({
    host: RCON_HOST,
    port: RCON_PORT,
    password: RCON_PASSWORD,
    timeout: 3000,
  });
  try {
    return await fn(rcon);
  } finally {
    rcon.end();
  }
}

// ---------- STATUS ----------
app.get('/api/status', async (req, res) => {
  try {
    const listResponse = await withRcon((rcon) => rcon.send('list'));
    // Exemplo de resposta do Minecraft:
    // "There are 2 of a max of 20 players online: Steve, Alex"
    const match = listResponse.match(/There are (\d+) of a max(?: of)? (\d+) players online:?\s*(.*)/i);
    let players = [];
    let online = 0;
    let max = 0;
    if (match) {
      online = parseInt(match[1], 10);
      max = parseInt(match[2], 10);
      players = match[3] ? match[3].split(',').map((p) => p.trim()).filter(Boolean) : [];
    }
    res.json({
      online: true,
      players,
      playerCount: online,
      maxPlayers: max,
    });
  } catch (err) {
    res.json({ online: false, players: [], playerCount: 0, maxPlayers: 0 });
  }
});

// ---------- LISTA DE JOGADORES (detalhe) ----------
app.get('/api/players', async (req, res) => {
  try {
    const listResponse = await withRcon((rcon) => rcon.send('list'));
    res.json({ raw: listResponse });
  } catch (err) {
    res.status(503).json({ error: 'Servidor offline ou RCON indisponível.' });
  }
});

// ---------- ENVIAR COMANDO RCON ARBITRÁRIO ----------
app.post('/api/command', async (req, res) => {
  const { command } = req.body;
  if (!command || typeof command !== 'string') {
    return res.status(400).json({ error: 'Envie um "command" válido no corpo da requisição.' });
  }
  try {
    const response = await withRcon((rcon) => rcon.send(command));
    res.json({ response });
  } catch (err) {
    res.status(503).json({ error: 'Não foi possível enviar o comando. O servidor está online?' });
  }
});

// ---------- CONFIGURAÇÃO DE RAM ----------
app.get('/api/ram', (req, res) => {
  const config = loadConfig();
  res.json({
    ...config,
    totalSystemRamMB: Math.round(os.totalmem() / 1024 / 1024),
  });
});

app.post('/api/ram', (req, res) => {
  const { minRamMB, maxRamMB } = req.body;
  const min = parseInt(minRamMB, 10);
  const max = parseInt(maxRamMB, 10);

  if (!Number.isInteger(min) || !Number.isInteger(max) || min <= 0 || max <= 0) {
    return res.status(400).json({ error: 'Valores de RAM inválidos.' });
  }
  if (min > max) {
    return res.status(400).json({ error: 'A RAM mínima não pode ser maior que a máxima.' });
  }
  const totalSystemRamMB = Math.round(os.totalmem() / 1024 / 1024);
  if (max > totalSystemRamMB) {
    return res.status(400).json({ error: `A RAM máxima (${max}MB) excede a RAM total do PC (${totalSystemRamMB}MB).` });
  }

  saveConfig({ minRamMB: min, maxRamMB: max });
  res.json({
    message: 'RAM salva com sucesso. O novo valor será usado no próximo início/reinício do servidor.',
    minRamMB: min,
    maxRamMB: max,
  });
});

// ---------- INICIAR SERVIDOR ----------
app.post('/api/start', async (req, res) => {
  if (!MC_SERVER_DIR) {
    return res.status(500).json({ error: 'MC_SERVER_DIR não configurado no .env' });
  }

  // Verifica se já está online tentando conectar via RCON
  try {
    await withRcon((rcon) => rcon.send('list'));
    return res.status(400).json({ error: 'O servidor já está rodando.' });
  } catch (err) {
    // não conectou, ou seja, está offline -> pode iniciar
  }

  try {
    const { cmd, args } = buildStartCommand();

    mcProcess = spawn(cmd, args, {
      cwd: MC_SERVER_DIR,
      detached: true,
      stdio: 'ignore',
      shell: true,
    });
    mcProcess.unref();

    res.json({ message: 'Comando de inicialização enviado. Aguarde alguns segundos e verifique o status.' });
  } catch (err) {
    res.status(500).json({ error: 'Falha ao iniciar o servidor: ' + err.message });
  }
});

// ---------- PARAR SERVIDOR ----------
app.post('/api/stop', async (req, res) => {
  try {
    await withRcon((rcon) => rcon.send('stop'));
    mcProcess = null;
    res.json({ message: 'Comando de parada enviado ao servidor.' });
  } catch (err) {
    res.status(503).json({ error: 'Não foi possível parar. O servidor já está offline?' });
  }
});

// ---------- REINICIAR SERVIDOR ----------
app.post('/api/restart', async (req, res) => {
  try {
    await withRcon((rcon) => rcon.send('stop'));
  } catch (err) {
    // já estava offline, tudo bem, seguimos para iniciar
  }

  setTimeout(() => {
    try {
      const { cmd, args } = buildStartCommand();
      mcProcess = spawn(cmd, args, {
        cwd: MC_SERVER_DIR,
        detached: true,
        stdio: 'ignore',
        shell: true,
      });
      mcProcess.unref();
    } catch (err) {
      console.error('Erro ao reiniciar:', err.message);
    }
  }, 8000); // espera 8s para o processo antigo encerrar completamente

  res.json({ message: 'Reiniciando servidor... isso pode levar cerca de 10-30 segundos.' });
});

// ---------- CONSOLE (últimas linhas do log) ----------
app.get('/api/console', (req, res) => {
  if (!MC_SERVER_DIR) {
    return res.status(500).json({ error: 'MC_SERVER_DIR não configurado no .env' });
  }
  const logPath = path.join(MC_SERVER_DIR, 'logs', 'latest.log');
  const linesWanted = parseInt(req.query.lines || '150', 10);

  fs.readFile(logPath, 'utf8', (err, data) => {
    if (err) {
      return res.status(404).json({ error: 'Não foi possível ler o log: ' + err.message });
    }
    const allLines = data.split('\n');
    const lastLines = allLines.slice(-linesWanted).join('\n');
    res.json({ log: lastLines });
  });
});

// ---------- USO DE CPU/RAM ----------
app.get('/api/system', async (req, res) => {
  const systemInfo = {
    totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
    freeMemMB: Math.round(os.freemem() / 1024 / 1024),
    cpuCount: os.cpus().length,
    loadAverage: os.loadavg(),
  };

  if (mcProcess && mcProcess.pid) {
    try {
      const stats = await pidusage(mcProcess.pid);
      systemInfo.minecraftProcess = {
        cpuPercent: stats.cpu,
        memoryMB: Math.round(stats.memory / 1024 / 1024),
      };
    } catch (err) {
      systemInfo.minecraftProcess = null;
    }
  } else {
    systemInfo.minecraftProcess = null;
  }

  res.json(systemInfo);
});

app.listen(PORT, () => {
  console.log(`Backend do painel rodando em http://localhost:${PORT}`);
  console.log('Lembre-se de manter o ngrok apontando para essa mesma porta.');
});
