param($json,$out)
Add-Type -AssemblyName System.Speech
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$p = Get-Content $json -Raw | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$i = 0
foreach ($q in $p.PSObject.Properties) {
  $s.SelectVoice(@("Microsoft Zira Desktop","Microsoft David Desktop")[$i % 2]); $i++
  $s.Rate = -1
  $s.SetOutputToWaveFile((Join-Path $out ($q.Name + ".wav")), $f); $s.Speak($q.Value)
}
$s.Dispose()
