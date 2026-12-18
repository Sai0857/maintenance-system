param(
    [Parameter(Mandatory)] [string] $BuildTools,
    [Parameter(Mandatory)] [string] $AndroidJar,
    [string] $JdkBin = (Split-Path (Get-Command javac.exe).Source),
    [string] $WifiHost,
    [string] $WifiCaCertificate,
    [uri] $PublicUrl,
    [string] $SigningKeystore,
    [string] $SigningAlias = 'ecmms'
)

$ErrorActionPreference = 'Stop'
$BuildTools = (Resolve-Path -LiteralPath $BuildTools).Path
$AndroidJar = (Resolve-Path -LiteralPath $AndroidJar).Path
$output = Join-Path $PSScriptRoot 'build'
if ($PublicUrl) {
    $output = Join-Path $output 'release'
}
$classes = Join-Path $output 'classes'
$generated = Join-Path $output 'generated'
New-Item -ItemType Directory -Path $output, $classes, $generated -Force | Out-Null

function Invoke-AndroidTool([string] $Tool, [string[]] $Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE." }
}

$resources = Join-Path $output 'resources.zip'
$unsigned = Join-Path $output 'unsigned.apk'
$aligned = Join-Path $output 'aligned.apk'
$apk = Join-Path $output 'ECMMS-Maintenance-local.apk'
$keystore = Join-Path $output 'local-debug.jks'
$signingAliasForBuild = 'androiddebugkey'
$signingPasswordSource = 'pass:android'
$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src') -File -Recurse -Filter '*.java' | ForEach-Object FullName)
$resourceDirectory = Join-Path $PSScriptRoot 'res'
if ($PublicUrl) {
    if ($WifiHost -or $WifiCaCertificate -or !$PublicUrl.IsAbsoluteUri -or
        $PublicUrl.Scheme -ne 'https' -or $PublicUrl.HostNameType -ne 'Dns' -or
        $PublicUrl.Host -notlike '*.*' -or !$PublicUrl.IsDefaultPort -or
        $PublicUrl.AbsolutePath -ne '/' -or $PublicUrl.Query -or $PublicUrl.Fragment -or $PublicUrl.UserInfo) {
        throw 'Supply the root HTTPS URL of the hosted app.'
    }
    if (!$SigningKeystore -or !$env:ECMMS_SIGNING_PASSWORD) {
        throw 'Set ECMMS_SIGNING_PASSWORD and supply the release signing keystore.'
    }
    $keystore = (Resolve-Path -LiteralPath $SigningKeystore).Path
    $signingAliasForBuild = $SigningAlias
    $signingPasswordSource = 'env:ECMMS_SIGNING_PASSWORD'
    $apk = Join-Path $output 'ECMMS-Mobile-1.5.apk'
    $resourceDirectory = Join-Path $output 'res'
    New-Item -ItemType Directory -Path $resourceDirectory -Force | Out-Null
    Copy-Item -Path (Join-Path $PSScriptRoot 'res/*') -Destination $resourceDirectory -Recurse -Force
    @"
<resources>
    <string name="app_name">ECMMS Mobile</string>
    <string name="maintenance_url">$($PublicUrl.AbsoluteUri)</string>
    <string name="connection_help">Can’t connect to Maintenance. Check that mobile data or Wi-Fi is available and retry.</string>
    <bool name="allow_debug_connection">false</bool>
</resources>
"@ | Set-Content -LiteralPath (Join-Path $resourceDirectory 'values/connection.xml') -Encoding utf8
    @'
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
'@ | Set-Content -LiteralPath (Join-Path $resourceDirectory 'xml/network_security.xml') -Encoding utf8
} elseif ($WifiHost -or $WifiCaCertificate) {
    if ($WifiHost -notmatch '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or
        $WifiHost -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or !$WifiCaCertificate) {
        throw 'Supply a private Wi-Fi IPv4 address and its CA certificate.'
    }
    $resourceDirectory = Join-Path $output 'wifi-res'
    New-Item -ItemType Directory -Path $resourceDirectory -Force | Out-Null
    Copy-Item -Path (Join-Path $PSScriptRoot 'res/*') -Destination $resourceDirectory -Recurse -Force
    $raw = Join-Path $resourceDirectory 'raw'
    New-Item -ItemType Directory -Path $raw -Force | Out-Null
    Copy-Item -LiteralPath $WifiCaCertificate -Destination (Join-Path $raw 'maintenance_wifi_ca.pem') -Force
    @"
<resources>
    <string name="app_name">ECMMS Maintenance</string>
    <string name="maintenance_url">https://${WifiHost}:5443/</string>
    <string name="connection_help">Can’t connect to Maintenance. Connect your phone to the same Wi-Fi as your computer and check that the maintenance servers are running.</string>
    <bool name="allow_debug_connection">true</bool>
</resources>
"@ | Set-Content -LiteralPath (Join-Path $resourceDirectory 'values/connection.xml') -Encoding utf8
    @"
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain>127.0.0.1</domain>
    </domain-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain>$WifiHost</domain>
        <trust-anchors><certificates src="@raw/maintenance_wifi_ca" /></trust-anchors>
    </domain-config>
</network-security-config>
"@ | Set-Content -LiteralPath (Join-Path $resourceDirectory 'xml/network_security.xml') -Encoding utf8
    $apk = Join-Path $output 'ECMMS-Maintenance-wifi.apk'
}

Invoke-AndroidTool (Join-Path $BuildTools 'aapt2.exe') @(
    'compile', '--dir', $resourceDirectory, '-o', $resources
)
$linkArguments = @(
    'link', '-o', $unsigned, '-I', $AndroidJar, '--java', $generated, '--manifest',
    (Join-Path $PSScriptRoot 'AndroidManifest.xml'), $resources
)
if ($PublicUrl) {
    $linkArguments += @(
        '--rename-manifest-package', 'com.ecmms.maintenance.mobile',
        '--custom-package', 'com.ecmms.maintenance',
        '--replace-version', '--version-code', '6', '--version-name', '1.5'
    )
}
Invoke-AndroidTool (Join-Path $BuildTools 'aapt2.exe') $linkArguments
$resourceClass = Join-Path $generated 'com/ecmms/maintenance/R.java'
Invoke-AndroidTool (Join-Path $JdkBin 'javac.exe') (@('--release', '11', '-classpath', $AndroidJar, '-d', $classes, $resourceClass) + $sources)
$classFiles = @(Get-ChildItem -LiteralPath $classes -Recurse -Filter '*.class' | ForEach-Object FullName)
Invoke-AndroidTool (Join-Path $BuildTools 'd8.bat') (@('--min-api', '26', '--lib', $AndroidJar, '--output', $output) + $classFiles)

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open($unsigned, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $archive, (Join-Path $output 'classes.dex'), 'classes.dex'
    ) | Out-Null
} finally {
    $archive.Dispose()
}

if (!(Test-Path -LiteralPath $keystore)) {
    Invoke-AndroidTool (Join-Path $JdkBin 'keytool.exe') @(
        '-genkeypair', '-keystore', $keystore, '-storepass', 'android',
        '-keypass', 'android', '-alias', 'androiddebugkey', '-keyalg', 'RSA',
        '-keysize', '2048', '-validity', '10000', '-dname', 'CN=ECMMS Local Debug'
    )
}
Invoke-AndroidTool (Join-Path $BuildTools 'zipalign.exe') @('-f', '4', $unsigned, $aligned)
Invoke-AndroidTool (Join-Path $BuildTools 'apksigner.bat') @(
    'sign', '--ks', $keystore, '--ks-key-alias', $signingAliasForBuild,
    '--ks-pass', $signingPasswordSource, '--key-pass', $signingPasswordSource, '--out', $apk, $aligned
)
Invoke-AndroidTool (Join-Path $BuildTools 'apksigner.bat') @('verify', $apk)
Write-Output $apk
