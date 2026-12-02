import { spawnSync } from "node:child_process";

// Empty values also take precedence over a developer's .env.local during next build.
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
};

for (const script of ["lint", "typecheck", "test", "build", "test:e2e", "test:e2e:assistant"]) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, "run", script], {
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
