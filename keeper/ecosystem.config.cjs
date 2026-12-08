// PM2: pm2 start keeper/ecosystem.config.cjs && pm2 save
// Fill keeper/.env first (see keeper/.env.example). The file is git-ignored.
const fs = require("fs");
const path = require("path");

const envFile = path.join(__dirname, ".env");
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
}

module.exports = {
  apps: [
    {
      name: "hushdice-keeper",
      script: path.join(__dirname, "keeper.mjs"),
      cwd: path.join(__dirname, ".."),
      env,
      max_restarts: 50,
      restart_delay: 5000,
    },
  ],
};
