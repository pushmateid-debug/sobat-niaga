// Production-only preview. Fall back to a free port when 4173 is occupied.
const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
const root = path.resolve(__dirname, '../build');
if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error('Production build missing. Run npm run build first.');
  process.exit(1);
}
app.use(express.static(root));
app.get('*', (_req, res) => res.sendFile(path.join(root, 'index.html')));
const server = app.listen(Number(process.env.PORT || 4173), '127.0.0.1');
server.on('listening', () => {
  console.log('HOME_PREVIEW_URL=http://127.0.0.1:' + server.address().port + '/');
});
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && !process.env.PORT) {
    console.warn('Port 4173 is busy. Using an available port.');
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error(error.message);
  process.exitCode = 1;
});
