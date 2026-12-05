<#
  BayBoard Scan Bridge
  Watches a folder on the shop PC. Every scan-tool report that lands there (PDF, TXT,
  CSV or HTML from Autel, Matco, etc.) is sent to the shop's BayBoard Scan inbox, where
  it is filed onto the vehicle's open repair order by VIN. Sent files move to "Sent".

  Run once by hand to test, then add it to Windows Startup (see SETUP.md):
    powershell -ExecutionPolicy Bypass -File scan-bridge.ps1 -SupabaseUrl https://xxxx.supabase.co `
      -AnonKey eyJ... -InboxKey <shop scan key from Settings -> Scan tools> -Folder C:\ScanReports
  Add -Once to send what's there and exit, or -DryRun to only show what would be sent.
#>
param(
  [Parameter(Mandatory = $true)][string]$SupabaseUrl,
  [Parameter(Mandatory = $true)][string]$AnonKey,
  [Parameter(Mandatory = $true)][string]$InboxKey,
  [string]$Folder = 'C:\ScanReports',
  [int]$PollSeconds = 5,
  [switch]$Once,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$types = @{ '.pdf' = 'application/pdf'; '.txt' = 'text/plain'; '.csv' = 'text/csv'; '.htm' = 'text/html'; '.html' = 'text/html'; '.xml' = 'text/xml' }
$sent = Join-Path $Folder 'Sent'
$failed = Join-Path $Folder 'Failed'
New-Item -ItemType Directory -Force -Path $Folder, $sent, $failed | Out-Null
$endpoint = $SupabaseUrl.TrimEnd('/') + '/rest/v1/rpc/inbox_add'
$headers = @{ apikey = $AnonKey; Authorization = "Bearer $AnonKey" }

function Write-Log($msg) { Write-Host ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $msg) }

function Test-FileReady($path) {
  # Scan tools may still be writing the file: wait until its size stops changing.
  $a = (Get-Item $path).Length; Start-Sleep -Milliseconds 800; $b = (Get-Item $path).Length
  if ($a -ne $b -or $b -eq 0) { return $false }
  try { $s = [IO.File]::Open($path, 'Open', 'Read', 'None'); $s.Close(); return $true } catch { return $false }
}

function Send-Report($file) {
  $ext = $file.Extension.ToLower()
  $bytes = [IO.File]::ReadAllBytes($file.FullName)
  $dataUrl = 'data:' + $types[$ext] + ';base64,' + [Convert]::ToBase64String($bytes)
  if ($DryRun) { Write-Log ("Would send {0} ({1:N0} KB)" -f $file.Name, ($bytes.Length / 1KB)); return }
  $body = @{ p_key = $InboxKey; p_file_name = $file.Name; p_data = $dataUrl; p_source = 'bridge' } | ConvertTo-Json -Compress
  $null = Invoke-RestMethod -Method Post -Uri $endpoint -Headers $headers -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 60
  $dest = Join-Path $sent ("{0:yyyyMMdd-HHmmss}_{1}" -f (Get-Date), $file.Name)
  Move-Item -LiteralPath $file.FullName -Destination $dest
  Write-Log "Sent $($file.Name) to BayBoard"
}

Write-Log "BayBoard Scan Bridge watching $Folder"
while ($true) {
  $files = Get-ChildItem -LiteralPath $Folder -File | Where-Object { $types.ContainsKey($_.Extension.ToLower()) }
  foreach ($f in $files) {
    if (-not (Test-FileReady $f.FullName)) { continue }
    try { Send-Report $f }
    catch {
      Write-Log "Could not send $($f.Name): $($_.Exception.Message)"
      if ($_.Exception.Message -match 'Invalid scan key|too large|base64') { Move-Item -LiteralPath $f.FullName -Destination (Join-Path $failed $f.Name) -Force }
    }
  }
  if ($Once) { break }
  Start-Sleep -Seconds $PollSeconds
}
