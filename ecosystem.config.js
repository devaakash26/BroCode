// PM2 config for the socket server.
// Secrets are never written here: they come from the server's environment, or
// from a .env file next to this one (git-ignored; see env.example). Variables
// that are already set in the environment win over .env.
const path = require("path");

try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

const required = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Add it to .env or the server's environment.`);
  }
  return value;
};

// Provider: "upstash" | "railway" | "aws"
// `pm2 start ecosystem.config.js --env railway` selects Railway.
const envFlag = process.argv.indexOf("--env");
const useRailway =
  process.argv.includes("--env=railway") ||
  (envFlag !== -1 && process.argv[envFlag + 1] === "railway");

const shared = {
  NODE_ENV: "production",
  PORT: 4000,
  // CORS: the Vercel frontend
  ALLOWED_ORIGINS: "https://brocode-ai.vercel.app",
  DATABASE_URL: required("DATABASE_URL"),
};

module.exports = {
  apps: [
    {
      name: "socket-server",
      script: "socket-server.js",
      instances: 1,
      exec_mode: "fork",
      watch: false,
      max_memory_restart: "400M",

      // Default: AWS EC2 with Upstash Redis
      env: {
        ...shared,
        REDIS_PROVIDER: "upstash",
        UPSTASH_REDIS_URL: useRailway
          ? process.env.UPSTASH_REDIS_URL
          : required("UPSTASH_REDIS_URL"),
      },

      env_railway: {
        ...shared,
        REDIS_PROVIDER: "railway",
        RAILWAY_REDIS_URL: useRailway
          ? required("RAILWAY_REDIS_URL")
          : process.env.RAILWAY_REDIS_URL,
      },
    },
  ],
};
