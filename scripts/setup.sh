#!/usr/bin/env bash
# Optional one-time setup for macOS / Linux: checks Node, installs packages, checks the Claude CLI.
# Usage:  bash scripts/setup.sh
set -e
cd "$(dirname "$0")/.."

if ! command -v node >/dev/null 2>&1; then
  echo "❌ Node.js is not installed. Install the LTS version (20 or newer) from https://nodejs.org and run this again."
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 20 ]; then
  echo "❌ Node.js $(node -v) is too old. Install version 20 or newer from https://nodejs.org."
  exit 1
fi
echo "✅ Node.js $(node -v)"

echo "📦 Installing packages (npm install)…"
npm install

[ -f .env ] || { cp .env.example .env; echo "✅ Created .env from .env.example (all defaults)."; }

if command -v claude >/dev/null 2>&1; then
  echo "✅ Claude CLI: $(claude --version)"
  if claude auth status 2>/dev/null | grep -q '"loggedIn": *true'; then
    echo "✅ Claude CLI is logged in."
  else
    echo "⚠  Claude CLI may not be logged in: run \`claude\` once and log in (optional; without it the app runs in detector-only mode)."
  fi
else
  echo "⚠  Claude CLI not found (optional). Install it from https://claude.com/claude-code, run \`claude\` and log in."
  echo "   Without it the app still works in detector-only mode."
fi

echo
echo "Done. Start with:  npm start"
