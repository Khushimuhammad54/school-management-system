import { getDb } from '../src/lib/db';

// Re-run the seed (no-op when data already exists). The database is also
// seeded automatically on first start via src/lib/db.ts.
getDb();
console.log('Seed check complete. Database ready at data/school.db');
