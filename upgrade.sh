#!/usr/bin/env bash
# Run from the existing repo, with Ticketly-v3 extracted elsewhere.
set -euo pipefail
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
if [[ "$(pwd -P)" == "$source_dir" || ! -f package.json || ! -f server/index.js || ! -d src ]]; then
  echo 'Run this from your original Discord-Tickets project root. New installation? Use npm ci in Ticketly-v3.' >&2
  exit 1
fi
node -e "
  const pkg=require('./package.json')
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('Run nvm install 24 && nvm use 24 first.')
  if (!pkg.scripts?.start?.includes('server/index.js') || pkg.type !== 'module')
    throw Error('This project uses different startup scripts. See the manual upgrade instructions in README.md.')
"
files=(src/{App.jsx,main.jsx,api.js,style.css,workspace.css} src/components/{Chrome,Inbox,TicketDialog,Widgets,LinkPrompt}.jsx src/components/link.css
  src/pages/{Configuration,Resources,Servers,Workspace}.jsx server/{access,app,store,bot,panels,linking}.js
  public/night.png test/ticketly.test.js)
# Keep a compatible entry point, including any local database TLS options.
if ! grep -q 'app\.js' server/index.js || ! grep -q 'store\.js' server/index.js || ! grep -q 'bot\.js' server/index.js; then
  files+=(server/index.js)
  echo 'This version uses separate server modules. The old entry point will be backed up and replaced.'
fi
for dir in src server src/pages src/components public test; do
  if [[ -L "$dir" ]]; then echo "Please merge manually. $dir is a symlink." >&2; exit 1; fi
done
backup=$(mktemp -d "${TMPDIR:-/tmp}/ticketly-backup.XXXXXXXX")
echo "Source and package backup: $backup"
for file in "${files[@]}" package.json package-lock.json; do
  if [[ -L "$file" || -d "$file" ]]; then echo "Please merge $file manually." >&2; exit 1; fi
  if [[ -f "$file" ]]; then
    mkdir -p "$backup/$(dirname "$file")"
    cp -p "$file" "$backup/$file"
  fi
done
# Retain the user's package name, scripts, and unrelated dependencies.
node - "$source_dir" <<'NODE'
const fs = require('node:fs')
const project = require('./package.json')
const path = process.argv[2]
const release = require(path + '/package.json')
const lock = require(path + '/package-lock.json')
const required = ['express','discord.js','@dicebear/core','@dicebear/pixel-art','@fontsource-variable/inter','lucide-react']
project.dependencies ||= {}
for (const name of Object.keys(release.dependencies)) {
  if (required.includes(name) || !(name in project.dependencies))
    project.dependencies[name] = lock.packages['node_modules/' + name].version
}
project.scripts.dev ||= 'vite'
project.scripts.build ||= 'vite build'
project.scripts.test ||= 'node --test'
fs.writeFileSync('package.json', JSON.stringify(project, null, 2) + '\n')
NODE
npm install --no-audit --no-fund
for file in "${files[@]}"; do
  mkdir -p "$(dirname "$file")"
  cp "$source_dir/$file" "$file"
done
npm run build
echo 'Upgrade built. The environment, Vite proxy, Vercel rewrites and Render settings are unchanged.'
echo 'Restart npm start and npm run dev in separate terminals. Run /get-key and /link-bot in a new server to link it.'
echo "Original source files are in $backup. Save that folder elsewhere before deleting the Codespace."
