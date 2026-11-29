# Optional one-time setup for Windows (PowerShell): checks Node, installs packages, checks the Claude CLI.
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js is not installed. Install the LTS version (20 or newer) from https://nodejs.org and run this again." -ForegroundColor Red
  exit 1
}
$major = [int](node -p "process.versions.node.split('.')[0]")
if ($major -lt 20) {
  Write-Host "Node.js $(node -v) is too old. Install version 20 or newer from https://nodejs.org." -ForegroundColor Red
  exit 1
}
Write-Host "OK  Node.js $(node -v)" -ForegroundColor Green

Write-Host "Installing packages (npm install)..."
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not (Test-Path .env)) { Copy-Item .env.example .env; Write-Host "OK  Created .env from .env.example (all defaults)." -ForegroundColor Green }

if (Get-Command claude -ErrorAction SilentlyContinue) {
  Write-Host "OK  Claude CLI: $(claude --version)" -ForegroundColor Green
  $auth = (claude auth status 2>$null) -join ""
  if ($auth -match '"loggedIn":\s*true') { Write-Host "OK  Claude CLI is logged in." -ForegroundColor Green }
  else { Write-Host "Claude CLI may not be logged in: run 'claude' once and log in (optional; without it the app runs in detector-only mode)." -ForegroundColor Yellow }
} else {
  Write-Host "Claude CLI not found (optional). Install it from https://claude.com/claude-code, run 'claude' and log in." -ForegroundColor Yellow
  Write-Host "Without it the app still works in detector-only mode." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Done. Start with:  npm start"
