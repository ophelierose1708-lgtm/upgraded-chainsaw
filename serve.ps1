param([int]$Port = 8000)

$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Maison Cacao disponible sur http://localhost:$Port/ (Ctrl+C pour arrêter)"

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $relativePath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart('/'))
    if ([string]::IsNullOrWhiteSpace($relativePath)) {
        $relativePath = 'index.html'
    }

    $filePath = [IO.Path]::GetFullPath((Join-Path $root $relativePath))
    if (!$filePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath $filePath -PathType Leaf)) {
        $context.Response.StatusCode = 404
        $context.Response.Close()
        continue
    }

    $context.Response.ContentType = switch ([IO.Path]::GetExtension($filePath).ToLowerInvariant()) {
        '.html' { 'text/html; charset=utf-8' }
        '.css' { 'text/css; charset=utf-8' }
        '.js' { 'text/javascript; charset=utf-8' }
        '.obj' { 'text/plain' }
        default { 'application/octet-stream' }
    }
    $stream = [IO.File]::OpenRead($filePath)
    $context.Response.ContentLength64 = $stream.Length
    $stream.CopyTo($context.Response.OutputStream)
    $stream.Dispose()
    $context.Response.Close()
}
