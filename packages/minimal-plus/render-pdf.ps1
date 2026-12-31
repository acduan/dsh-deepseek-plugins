param([Parameter(Mandatory)][string]$PdfPath)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).ProviderPath.TrimEnd('\') + '\'
$file = Get-Item -LiteralPath $PdfPath
if ($file.Extension -ne '.pdf' -or !$file.FullName.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Expected a workspace PDF' }
if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked file not supported' }
for ($entry = $file.Directory; $entry; $entry = $entry.Parent) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked path not supported' }
}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
}
function Wait-Result($Operation, [type]$ResultType) {
    $task = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    $task.GetAwaiter().GetResult()
}
$action = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and !$_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
}
$source = [IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream([IO.File]::OpenRead($file.FullName))
try {
$document = Wait-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($source)) ([Windows.Data.Pdf.PdfDocument])
$folder = New-Item -ItemType Directory -Path (Join-Path $root ('preview-' + [guid]::NewGuid().ToString('N')))
for ($index = 0; $index -lt $document.PageCount; $index++) {
    $page = $document.GetPage($index)
    $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    try {
        $null = $action.Invoke($null, @($page.RenderToStreamAsync($stream))).GetAwaiter().GetResult()
        $stream.Seek(0)
        $path = Join-Path $folder.FullName ('page-' + ($index + 1) + '.png')
        $output = [IO.File]::Open($path, 'CreateNew', 'Write')
        try { [IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream).CopyTo($output) } finally { $output.Dispose() }
        "RENDERED=$path"
    } finally { $stream.Dispose(); $page.Dispose() }
}
} finally { $source.Dispose() }
