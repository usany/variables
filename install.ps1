# envman installer for Windows PowerShell 5.1+ / PowerShell 7+: downloads a
# standalone binary (Node.js is NOT required).
#   irm https://raw.githubusercontent.com/usany/variables/main/install.ps1 | iex
# Options (env vars):
#   $env:ENVMAN_VERSION = 'v1.2.3'         install a specific release (default: latest)
#                                          bravo-latest = newest build of the bravo branch
#   $env:ENVMAN_INSTALL_DIR = 'C:\some\dir'  where to put the binary (default: ~\.local\bin)
#   $env:ENVMAN_DOWNLOAD_BASE = '<url>'    download from a mirror instead of GitHub Releases

# Runs in a child scope so `irm | iex` leaves the caller's session settings alone.
# Errors use `throw`, not `exit`, which would close the user's window under iex.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar makes 5.1 downloads very slow

  $repo = 'usany/variables'
  $version = if ($env:ENVMAN_VERSION) { $env:ENVMAN_VERSION } else { 'latest' }
  $installDir = if ($env:ENVMAN_INSTALL_DIR) { $env:ENVMAN_INSTALL_DIR } else { Join-Path $HOME '.local\bin' }
  $installDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($installDir)

  function Write-Step($message) { Write-Host "envman: $message" }

  # Detect platform.
  if ($env:OS -ne 'Windows_NT') { throw 'envman: this installer is for Windows; use install.sh on macOS and Linux' }
  # PROCESSOR_ARCHITEW6432 holds the real architecture in a 32-bit shell.
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  if ($arch -ne 'AMD64') { throw "envman: only x64 Windows is supported (found $arch)" }

  # Windows PowerShell 5.1 may not offer TLS 1.2 by default.
  if ($PSVersionTable.PSVersion.Major -lt 6) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  }

  $asset = 'envman-windows-x64.exe'
  $base = if ($env:ENVMAN_DOWNLOAD_BASE) { $env:ENVMAN_DOWNLOAD_BASE.TrimEnd('/') }
    elseif ($version -eq 'latest') { "https://github.com/$repo/releases/latest/download" }
    else { "https://github.com/$repo/releases/download/$version" }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) "envman-$([Guid]::NewGuid())"
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $binary = Join-Path $tmp $asset
    $sums = Join-Path $tmp 'SHA256SUMS'

    Write-Step "downloading $asset ($version) ..."
    try { Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $binary }
    catch { throw "envman: download failed: $base/$asset ($($_.Exception.Message))" }

    # Verify the checksum.
    $haveSums = $true
    try { Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sums }
    catch { $haveSums = $false }
    if ($haveSums) {
      $line = Get-Content -LiteralPath $sums | Where-Object { $_ -match "[ *]$([regex]::Escape($asset))$" } | Select-Object -First 1
      if (-not $line) { throw "envman: no checksum listed for $asset" }
      $expected = ($line -split ' ')[0]
      # .NET rather than Get-FileHash, which 5.1 cannot load when started from PowerShell 7.
      $sha = [Security.Cryptography.SHA256]::Create()
      try { $actual = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($binary))) -replace '-' }
      finally { $sha.Dispose() }
      if ($actual -ne $expected) { throw "envman: checksum mismatch for $asset" }
      Write-Step 'checksum verified'
    } else {
      Write-Step 'warning: SHA256SUMS not found in the release, skipping checksum verification'
    }

    $target = Join-Path $installDir 'envman.exe'
    try {
      New-Item -ItemType Directory -Force -Path $installDir | Out-Null
      Move-Item -LiteralPath $binary -Destination $target -Force
    } catch {
      throw "envman: cannot write $target; close envman if it is running, or set ENVMAN_INSTALL_DIR ($($_.Exception.Message))"
    }
    Write-Step "installed $target"
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }

  $onPath = $env:Path -split ';' | Where-Object { $_.TrimEnd('\') -eq $installDir.TrimEnd('\') }
  if ($onPath) {
    Write-Step "run 'envman --help' to get started"
  } else {
    $quoted = $installDir -replace "'", "''"
    Write-Step "$installDir is not on your PATH. To add it, run this and open a new terminal:"
    Write-Host "`n    [Environment]::SetEnvironmentVariable('Path', '$quoted;' + [Environment]::GetEnvironmentVariable('Path', 'User'), 'User')`n"
  }
}
