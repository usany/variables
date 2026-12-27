# envman - Environment Variables Management CLI

A comprehensive Node.js CLI tool for managing environment variables safely. Features include:
- File-based management (development)
- **Encrypted database storage** (production)
- Secure key management with audit trails

## Features

### 📁 File-Based Management
- Set, get, delete environment variables
- Multiple output formats (JSON, table, shell)
- Load, save, copy, validate files
- Merge and diff files
- Export in shell format

### 🔐 Secure Storage (NEW!)
- **AES-256-GCM encryption** at rest
- **Access audit logging** - track who accessed what
- **Integrity verification** - detect tampering
- **Key rotation** support
- **Export/import** with encryption
- Production-ready security

## Installation

### Quick install (no Node.js needed)

Downloads a standalone binary for macOS (x64/arm64), Linux (x64/arm64, glibc) or Windows x64, verifies its checksum and puts it in `~/.local/bin`:

```bash
curl -fsSL https://raw.githubusercontent.com/usany/variables/main/install.sh | sh
```

On Windows, in PowerShell (Git Bash can use the command above):

```powershell
irm https://raw.githubusercontent.com/usany/variables/main/install.ps1 | iex
```

Options, set as environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ENVMAN_VERSION` | `latest` | Release tag to install, e.g. `v1.0.0` |
| `ENVMAN_INSTALL_DIR` | `~/.local/bin` | Where to put the binary |
| `ENVMAN_DOWNLOAD_BASE` | GitHub Releases | Mirror URL holding the binaries and `SHA256SUMS` |

```bash
curl -fsSL https://raw.githubusercontent.com/usany/variables/main/install.sh | ENVMAN_VERSION=v1.0.0 sh
```

```powershell
$env:ENVMAN_VERSION = 'v1.0.0'; irm https://raw.githubusercontent.com/usany/variables/main/install.ps1 | iex
```

Every push to the `bravo` branch publishes a `bravo-latest` prerelease. To install the newest build from that branch:

```bash
curl -fsSL https://raw.githubusercontent.com/usany/variables/bravo/install.sh | ENVMAN_VERSION=bravo-latest sh
```

```powershell
$env:ENVMAN_VERSION = 'bravo-latest'; irm https://raw.githubusercontent.com/usany/variables/bravo/install.ps1 | iex
```

### Releasing binaries

Binaries are built with Node's [single executable applications](https://nodejs.org/api/single-executable-applications.html) feature. Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds every platform and publishes a GitHub Release with a `SHA256SUMS` file:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

To build a binary for the current machine locally: `pnpm run build:sea` (output in `dist-bin/`).

### From source

```bash
npm install
npm install sqlite3  # For secure storage
npm run build        # compiles src/*.ts to dist/ (Node 22.18+ can also run src/cli.ts directly)
```

## Usage

### 📄 File-Based Management (Development)

#### Set a variable
```bash
node src/cli.ts set API_KEY "secret123"
node src/cli.ts set DB_HOST "localhost" --file .env.local
```

#### Get a variable
```bash
node src/cli.ts get API_KEY
```

#### List all variables
```bash
node src/cli.ts list
node src/cli.ts list --format json
node src/cli.ts list --format shell
node src/cli.ts list --prefix DB_  # Filter by prefix
```

#### Delete a variable
```bash
node src/cli.ts delete API_KEY
node src/cli.ts del SECRET_TOKEN
node src/cli.ts rm PASSWORD
```

### File Operations

#### Load variables from a file
```bash
node src/cli.ts load .env.example
```

#### Save variables to a file
```bash
node src/cli.ts save .env.backup
```

#### Copy a file
```bash
node src/cli.ts copy .env .env.local
```

#### Validate a file
```bash
node src/cli.ts validate .env
```

#### Merge two files
```bash
node src/cli.ts merge .env.defaults .env.local
node src/cli.ts merge file1 file2 --format json
```

#### Compare two files
```bash
node src/cli.ts diff .env .env.example
```

#### Export in shell format
```bash
node src/cli.ts export
node src/cli.ts export | bash  # Load into shell
```

## Usage

### Basic Commands

#### Set a variable
```bash
node src/cli.ts set API_KEY "secret123"
node src/cli.ts set DB_HOST "localhost" --file .env.local
```

#### Get a variable
```bash
node src/cli.ts get API_KEY
```

#### List all variables
```bash
node src/cli.ts list
node src/cli.ts list --format json
node src/cli.ts list --format shell
node src/cli.ts list --prefix DB_  # Filter by prefix
```

#### Delete a variable
```bash
node src/cli.ts delete API_KEY
node src/cli.ts del SECRET_TOKEN
node src/cli.ts rm PASSWORD
```

### File Operations

#### Load variables from a file
```bash
node src/cli.ts load .env.example
```

#### Save variables to a file
```bash
node src/cli.ts save .env.backup
```

#### Copy a file
```bash
node src/cli.ts copy .env .env.local
```

#### Validate a file
```bash
node src/cli.ts validate .env
```

#### Merge two files
```bash
node src/cli.ts merge .env.defaults .env.local
node src/cli.ts merge file1 file2 --format json
```

#### Compare two files
```bash
node src/cli.ts diff .env .env.example
```

#### Export in shell format
```bash
node src/cli.ts export
node src/cli.ts export | bash  # Load into shell
```

## Options

| Option | Short | Description |
|--------|-------|-------------|
| `--file <path>` | `-f` | Target .env file (default: .env) |
| `--format <format>` | | Output format: `json`, `table`, `shell` (default: table) |
| `--prefix <prefix>` | | Filter variables by prefix |
| `--global` | `-g` | Use environment variables instead of file |
| `--help` | `-h` | Show help message |
| `--version` | `-v` | Show version |

## Examples

```bash
# Set production API key in specific file
node src/cli.ts set API_KEY "prod-key-123" --file .env.production

# List all database variables as JSON
node src/cli.ts list --prefix DB_ --format json

# Validate configuration
node src/cli.ts validate .env

# Generate shell exports
node src/cli.ts export > env.sh
source env.sh

# Compare development and production configs
node src/cli.ts diff .env.development .env.production

# Merge multiple environment files
node src/cli.ts merge .env.defaults .env.local

# Use global environment variables
node src/cli.ts get PATH --global
node src/cli.ts list --global --format json
```

## File Format

The tool supports standard `.env` file format:

```
# Comments start with #
API_KEY=secret123
DB_HOST=localhost
DB_PORT=5432
LONG_VALUE="value with spaces"
MULTILINE="line1\nline2"
```

## Features

- ✅ Set, get, delete environment variables
- ✅ List variables in multiple formats (table, JSON, shell)
- ✅ Load and save `.env` files
- ✅ Validate `.env` files
- ✅ Merge and diff files
- ✅ Export in shell format
- ✅ Filter by prefix
- ✅ Work with global environment variables
- ✅ Support for quoted values and special characters

## 🔐 Secure Storage Features

- ✅ **AES-256-GCM encryption** for all secrets
- ✅ **Audit logging** - track every access with who/what/when
- ✅ **Integrity verification** using PBKDF2 hashes
- ✅ **Multiple database backends** - SQLite, PostgreSQL, Firebase Firestore
- ✅ **Key management** - separate from encrypted data
- ✅ **Export/import** with encryption
- ✅ **Access control** - user tracking

## 📊 Database Options

Choose based on your needs:

| Database | Use Case | Setup | Cost |
|----------|----------|-------|------|
| **SQLite** | Development, MVP | < 1 min | Free |
| **SSH File** | Remote server storage | 5 min | Server cost |
| **PostgreSQL** | Production, teams | 15 min | $20-100/mo |
| **Firebase** | Fast deployment, scaling | 10 min | $0-50/mo |
| **DynamoDB** | AWS ecosystem | 10 min | $50-200/mo |

See [DB_OPTIONS.md](./instructions/DB_OPTIONS.md) for detailed comparison.

## Documentation

| Document | Purpose |
|----------|---------|
| [QUICKSTART_SECURE.md](./instructions/QUICKSTART_SECURE.md) | Get started with secure storage in 5 minutes |
| [SAFE_STORAGE_GUIDE.md](./instructions/SAFE_STORAGE_GUIDE.md) | How secure storage works, why it matters |
| [SECURITY.md](./instructions/SECURITY.md) | Detailed security practices and best practices |
| [STORAGE_COMPARISON.md](./instructions/STORAGE_COMPARISON.md) | Compare .env files vs database vs external KMS |
| [DB_OPTIONS.md](./instructions/DB_OPTIONS.md) | Database backends: SQLite, PostgreSQL, Firebase, DynamoDB |
| [FIREBASE_SETUP.md](./instructions/FIREBASE_SETUP.md) | Firebase Firestore setup and integration guide |
| [SSH_SETUP.md](./instructions/SSH_SETUP.md) | SSH file storage on remote server (134.185.111.151) |
| [DATABASE_COMPARISON.md](./instructions/DATABASE_COMPARISON.md) | Complete database comparison matrix |

## Development

```bash
# Run file-based CLI
node src/cli.ts --help

# Type-check
npm run typecheck

# Build to dist/
npm run build
```

## Architecture

```
Development          →  Staging/Production      →  Enterprise
   .env files              Encrypted DB            Vault/KMS
  (simple)              (balanced security)    (full compliance)
```

## Example: Development vs Production

### Development (quick & easy)
```bash
# Use .env files
node src/cli.ts set API_KEY "dev-key"
node src/cli.ts list
```

## Security Summary

**Secure Storage protects against:**
- ✓ Accidental exposure (encrypted at rest)
- ✓ Unauthorized access (audit logs detect it)
- ✓ Data tampering (PBKDF2 verification)
- ✓ Key compromise (separate key management)
- ✓ Compliance violations (audit trail)

See [SAFE_STORAGE_GUIDE.md](./instructions/SAFE_STORAGE_GUIDE.md) for details.

## SSH Access

Connect to the remote storage server with the private key (keep the key file private, mode `400`):

```bash
ssh -i ~/.ssh/id_rsa ubuntu@134.185.111.151
```

See [SSH_SETUP.md](./instructions/SSH_SETUP.md) for server setup details.
