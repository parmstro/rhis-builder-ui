import app from './app.js';
import logger from './logger.js';

const PORT = Number(process.env.PORT ?? 3001);

app.listen(PORT, () => {
  logger.info({ port: PORT }, 'rhis-builder-ui backend started');
});
