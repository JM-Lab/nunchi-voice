import { fileURLToPath } from 'node:url';
import { LOCAL_HOST, createStaticServer } from '../bin/static-server.js';

const PORT = 4173;

export const SUB_PATH = '/tools/nunchi-voice';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createStaticServer({ subPath: SUB_PATH }).listen(PORT, LOCAL_HOST, () => console.log(`http://localhost:${PORT}${SUB_PATH}/`));
}
