# Dot-sourced by the scripts that take Studio's window: a short, quiet rising chirp so whoever is at the keyboard
# knows the mouse and focus are about to go. [console]::Beep has no volume, so the tones are a WAV built in memory.
function Invoke-WarnBeep {
	$rate = 22050
	$amplitude = 0.12 * 32767
	$samples = New-Object System.Collections.Generic.List[int16]
	foreach ($frequency in 880, 1175, 1568) {
		$count = [int]($rate * 0.06)
		for ($i = 0; $i -lt $count; $i++) {
			# a short fade at each end avoids the click of a tone starting or stopping mid-wave
			$fade = [Math]::Min(1, [Math]::Min($i, $count - $i) / ($rate * 0.005))
			$samples.Add([int16]($amplitude * $fade * [Math]::Sin(2 * [Math]::PI * $frequency * $i / $rate)))
		}
		for ($i = 0; $i -lt [int]($rate * 0.03); $i++) { $samples.Add(0) }
	}

	$stream = New-Object System.IO.MemoryStream
	$writer = New-Object System.IO.BinaryWriter $stream
	$dataBytes = $samples.Count * 2
	$writer.Write([Text.Encoding]::ASCII.GetBytes("RIFF")); $writer.Write([int](36 + $dataBytes))
	$writer.Write([Text.Encoding]::ASCII.GetBytes("WAVEfmt ")); $writer.Write([int]16)
	$writer.Write([int16]1); $writer.Write([int16]1); $writer.Write([int]$rate); $writer.Write([int]($rate * 2))
	$writer.Write([int16]2); $writer.Write([int16]16)
	$writer.Write([Text.Encoding]::ASCII.GetBytes("data")); $writer.Write([int]$dataBytes)
	foreach ($sample in $samples) { $writer.Write($sample) }
	$writer.Flush()
	$stream.Position = 0

	(New-Object System.Media.SoundPlayer $stream).PlaySync()
}
