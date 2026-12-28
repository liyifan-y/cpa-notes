param([int]$Port = 8765, [string]$Root)
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Start-Process ("http://127.0.0.1:{0}/index.html" -f $Port)
Write-Host ("Local server: http://127.0.0.1:{0}/index.html" -f $Port) -ForegroundColor Green
Write-Host "Keep this window open. Close it to stop the server."
$types = @{ '.html'='text/html; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.csv'='text/csv; charset=utf-8'; '.md'='text/plain; charset=utf-8' }
while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII)
    $requestLine = $reader.ReadLine()
    while ($true) { $line = $reader.ReadLine(); if ([string]::IsNullOrEmpty($line)) { break } }
    if (-not $requestLine) { $client.Close(); continue }
    $parts = $requestLine.Split(' ')
    $path = '/'
    if ($parts.Length -ge 2) { $path = $parts[1] }
    $path = $path.Split('?')[0]
    $path = [System.Uri]::UnescapeDataString($path)
    if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }
    $file = Join-Path $Root ($path.TrimStart('/').Replace('/', '\'))
    if (Test-Path -LiteralPath $file -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $ext = [System.IO.Path]::GetExtension($file).ToLower()
      $ct = 'application/octet-stream'
      if ($types.ContainsKey($ext)) { $ct = $types[$ext] }
      $header = "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
      $hb = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($hb, 0, $hb.Length)
      $stream.Write($bytes, 0, $bytes.Length)
    } else {
      $body = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
      $header = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
      $hb = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($hb, 0, $hb.Length)
      $stream.Write($body, 0, $body.Length)
    }
    $stream.Flush()
  } catch { }
  finally { $client.Close() }
}
