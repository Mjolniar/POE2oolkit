# Reads the text of a picture file with the OCR engine of Windows 10 and 11 (Windows.Media.Ocr). It opens no window and uses no network.
#   ocr.ps1 <picture>          one line of text per line of the picture
#   ocr.ps1 <picture> -Boxes   one line per word: x,y,width,height<TAB>number of the line<TAB>word. Places are pixels, lines count from 0.
# The output is UTF-8. A failure ends the script with an error text and exit code 1.
param([Parameter(Mandatory = $true, Position = 0)][string]$Picture, [switch]$Boxes)
$ErrorActionPreference = 'Stop'

# The classes of Windows this script calls. Naming them with their contract loads them.
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
Add-Type -AssemblyName System.Runtime.WindowsRuntime

# Windows answers these calls later. PowerShell 5.1 waits for them through the task form of .NET: AsTask with one type and one argument.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Get-Answer($Call, [type]$Of) {
  $t = $asTask.MakeGenericMethod($Of).Invoke($null, @($Call))
  $t.Wait()
  $t.Result
}

$file = Get-Answer ([Windows.Storage.StorageFile]::GetFileFromPathAsync([IO.Path]::GetFullPath($Picture))) ([Windows.Storage.StorageFile])
$stream = Get-Answer ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Get-Answer ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Get-Answer ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

# The labels of the game are English. Without the English language pack the languages of the user are tried.
$engine = $null
$english = New-Object Windows.Globalization.Language 'en-US'
if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($english)) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($english) }
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $engine) { throw 'No OCR language is installed. Add English in the language settings of Windows.' }
$result = Get-Answer ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$stream.Dispose()

$text = New-Object Text.StringBuilder
$n = 0
foreach ($line in $result.Lines) {
  if ($Boxes) {
    foreach ($word in $line.Words) {
      $r = $word.BoundingRect
      $null = $text.Append(('{0},{1},{2},{3}' -f [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height)).Append("`t$n`t").AppendLine($word.Text)
    }
  } else { $null = $text.AppendLine($line.Text) }
  $n++
}
# Bytes go out as they are: the code page of the console does not change them.
$bytes = [Text.Encoding]::UTF8.GetBytes($text.ToString())
$out = [Console]::OpenStandardOutput()
$out.Write($bytes, 0, $bytes.Length)
$out.Flush()
