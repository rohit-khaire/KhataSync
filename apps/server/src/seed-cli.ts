import { Db } from './db/client';
import { env } from './env';
import { seed } from './seed';
import { makeDeps } from './deps';
import { closeDuePools } from './services/pools';

const db = new Db(env.databasePath);
const out = seed(db, new Date());
closeDuePools(makeDeps(db)); // the seeded oil pool is past its deadline → supplier sees it waiting
console.log(`Seeded ${out.merchants} merchants, ${out.suppliers} suppliers into ${env.databasePath}`);
