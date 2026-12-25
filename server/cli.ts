import { start } from './index.ts';
start(Number(process.env.PORT ?? 4820)).then(p => console.log(`Insta-Reach is running at http://localhost:${p}`));
