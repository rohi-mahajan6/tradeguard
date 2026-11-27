function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env var ${name} (copy .env.example to .env)`);
  return value;
}

export const env = {
  appUrl: process.env.APP_URL ?? 'http://localhost:3000',
  wsUrl: (process.env.APP_URL ?? 'http://localhost:3000').replace(/^http/, 'ws') + '/ws',
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  seedPassword: required('SEED_PASSWORD'),
};
