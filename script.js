document.getElementById('shutdownButton').addEventListener('click', function() {
    sendCommand('shutdown');
});

document.getElementById('restartButton').addEventListener('click', function() {
    sendCommand('restart');
});

function sendCommand(command) {
    fetch('/command', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({command: command})
    }).then(response => response.json())
      .then(data => {
          document.getElementById('output').textContent = data.output || data.message;
      });
}
