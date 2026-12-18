param(
    [string] $Device,
    [string] $Adb = (Join-Path $PSScriptRoot 'build/sdk/platform-tools/adb.exe')
)

$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $Adb)) {
    $Adb = (Get-Command adb.exe -ErrorAction Stop).Source
}

$health = Invoke-RestMethod 'http://127.0.0.1:5173/api/health' -TimeoutSec 4
if ($health.status -ne 'ok') { throw 'The maintenance app is not responding on port 5173.' }

function Get-WirelessDevices {
    $result = & $Adb devices
    if ($LASTEXITCODE -ne 0) { throw 'Could not list Android devices.' }
    foreach ($line in $result) {
        if ($line -match '^(\S+(?::[0-9]+|\._adb-tls-connect\._tcp\.?))\s+device\s*$') {
            $Matches[1]
        }
    }
}

$connected = @(Get-WirelessDevices)
if (!$Device -and $connected.Count -ne 1) {
    # One phone can be listed under both its IP and its mDNS name.
    $advertised = @(& $Adb mdns services | ForEach-Object {
        if ($_ -match '^(\S+)\s+_adb-tls-connect\._tcp\.?\s+((?:[0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]+)\s*$') {
            [pscustomobject]@{ Name = $Matches[1] + '._adb-tls-connect._tcp'; Address = $Matches[2] }
        }
    })
    if ($advertised.Count -eq 1) {
        $otherDevices = @($connected | Where-Object {
            $_ -ne $advertised[0].Address -and $_.TrimEnd('.') -ne $advertised[0].Name
        })
        if (!$otherDevices) { $Device = $advertised[0].Address }
    }
}

if ($Device -and $Device -notin $connected) {
    if ($Device -notmatch '^([0-9]{1,3}\.){3}[0-9]{1,3}:[0-9]{1,5}$') {
        throw 'Supply the Wireless debugging connection IP and port or an already connected wireless device name.'
    }
    & $Adb connect $Device | Out-Host
    $connected = @(Get-WirelessDevices)
}

if (!$Device) {
    if ($connected.Count -ne 1) {
        throw 'Connect one Android phone through Wireless debugging, or pass its connection IP and port with -Device.'
    }
    $Device = $connected[0]
}
if ($Device -notin $connected) { throw 'The Android phone is not connected through Wireless debugging.' }

& $Adb -s $Device reverse tcp:5173 tcp:5173 | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'ADB could not forward the maintenance app.' }
& $Adb -s $Device shell am start --activity-single-top -n com.ecmms.maintenance/.MaintenanceActivity --ez ecmms_adb true
if ($LASTEXITCODE -ne 0) { throw 'Could not open ECMMS Maintenance on the phone. Check that the APK is installed.' }
