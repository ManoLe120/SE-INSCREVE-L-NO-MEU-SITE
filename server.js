const express = require('express');
const app = express();
const port = 3000;

// Rota para a página principal (GET /)
app.get('/', (req, res) => {
  res.send('Servidor Minecraft está rodando!');
});

// Rota para enviar comandos (POST /api/command)
app.post('/api/command', (req, res) => {
  const command = req.body.command;
  console.log(`Comando enviado: ${command}`);
  res.send('Comando recebido!');
});

app.listen(port, '127.0.0.1', () => {
  console.log(`Backend rodando em http://127.0.0.1:${port}`);
});
