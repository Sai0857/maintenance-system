param(
    [Parameter(Mandatory)] [ValidatePattern('^[a-zA-Z0-9-]+$')] [string] $ServiceName,
    [Parameter(Mandatory)] [ValidatePattern('^([0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]{1,5}$')] [string] $Device,
    [string] $Adb = (Join-Path $PSScriptRoot 'build/sdk/platform-tools/adb.exe')
)

$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $Adb)) {
    $Adb = (Get-Command adb.exe -ErrorAction Stop).Source
}

$lock = [System.Threading.Mutex]::new($false, "ECMMS-Wireless-$ServiceName")
try {
    try { $ownsLock = $lock.WaitOne(0) }
    catch [System.Threading.AbandonedMutexException] { $ownsLock = $true }
    if (!$ownsLock) { throw 'A watcher is already running for this phone.' }

    $servicePattern = '^' + [regex]::Escape($ServiceName) + '\s+_adb-tls-connect\._tcp\.?\s+((?:[0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]+)\s*$'
    $deviceAlias = "$ServiceName._adb-tls-connect._tcp"
    $lastForwarded = $null
    $waiting = $false

    while ($true) {
        $connected = @(& $Adb devices 2>$null | ForEach-Object {
            if ($_ -match '^(\S+)\s+device\s*$') { $Matches[1] }
        })

        $target = $Device
        if ($target -notin $connected) {
            $newAddress = & $Adb mdns services 2>$null | ForEach-Object {
                if ($_ -match $servicePattern) { $Matches[1] }
            } | Select-Object -First 1
            if ($newAddress) { $Device = $newAddress }
            $target = $Device
            if ($target -notin $connected) {
                if ($deviceAlias -in $connected) {
                    $target = $deviceAlias
                } else {
                    & $Adb connect $target 2>$null | Out-Null
                }
            }
        }

        $mapping = & $Adb -s $target reverse --list 2>$null
        if (!($mapping -match '^\S+\s+tcp:5173\s+tcp:5173\s*$')) {
            & $Adb -s $target reverse tcp:5173 tcp:5173 2>$null | Out-Null
            if ($LASTEXITCODE -ne 0) {
                if (!$waiting) { Write-Output "$(Get-Date -Format s) Waiting for the paired Android phone." }
                $waiting = $true
                $lastForwarded = $null
                Start-Sleep -Seconds 5
                continue
            }
            $lastForwarded = $null
        }

        if ($target -ne $lastForwarded) {
            Write-Output "$(Get-Date -Format s) Port 5173 is forwarded to $target."
            $lastForwarded = $target
        }
        $waiting = $false
        Start-Sleep -Seconds 4
    }
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
