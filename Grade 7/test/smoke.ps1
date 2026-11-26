# Smoke test: proves the pipeline end to end with the brand-free template film.
# Run from the project root:  powershell -ExecutionPolicy Bypass -File test/smoke.ps1
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
New-Item -ItemType Directory -Force test | Out-Null

Write-Host "`n== 1. 3-second test track (tools/audio.py) =="
python tools/audio.py synth --duration 3 --bpm 120 --seed 1 --out films/_template/audio.wav --sfx films/_template/sfx.json
if ($LASTEXITCODE) { throw 'audio.py failed' }
Copy-Item films/_template/audio.wav test/smoke.wav -Force
Copy-Item films/_template/beats.json test/beats.json -Force

Write-Host "`n== 2. Render run 1 -> test/smoke.mp4 =="
node render.mjs films/_template test/smoke.mp4 --hashes test/hashes-run1.txt --strict
if ($LASTEXITCODE) { throw 'render run 1 failed' }

Write-Host "`n== 3. Render run 2 -> test/smoke-run2.mp4 =="
node render.mjs films/_template test/smoke-run2.mp4 --hashes test/hashes-run2.txt --strict
if ($LASTEXITCODE) { throw 'render run 2 failed' }

Write-Host "`n== 4. Contact sheet =="
node tools/contact-sheet.mjs films/_template --out test/contact-sheet.png
if ($LASTEXITCODE) { throw 'contact sheet failed' }
Copy-Item test/contact-sheet.png films/_template/contact-sheet.png -Force

Write-Host "`n== 5. Determinism =="
$h1 = Get-Content test/hashes-run1.txt; $h2 = Get-Content test/hashes-run2.txt
$diff = Compare-Object $h1 $h2
$framesSame = -not $diff
Write-Host ("frame hashes run1 vs run2: {0} frames, {1}" -f $h1.Count, $(if ($framesSame) { 'IDENTICAL' } else { "$($diff.Count) DIFFERENT lines" }))
$m1 = (Get-FileHash test/smoke.mp4 -Algorithm SHA256).Hash; $m2 = (Get-FileHash test/smoke-run2.mp4 -Algorithm SHA256).Hash
Write-Host ("mp4 sha256 run1 vs run2: {0}" -f $(if ($m1 -eq $m2) { "IDENTICAL ($($m1.Substring(0,16))...)" } else { 'different bytes' }))
$fm1 = ffmpeg -v error -i test/smoke.mp4 -map 0:v -f framemd5 - | Where-Object { $_ -notmatch '^#' }
$fm2 = ffmpeg -v error -i test/smoke-run2.mp4 -map 0:v -f framemd5 - | Where-Object { $_ -notmatch '^#' }
Write-Host ("decoded video frames (framemd5) run1 vs run2: {0}" -f $(if (-not (Compare-Object $fm1 $fm2)) { "IDENTICAL ($($fm1.Count) frames)" } else { 'DIFFERENT' }))
node tools/check-determinism.mjs films/_template --against test/hashes-run1.txt
$shuffleOk = ($LASTEXITCODE -eq 0)

Write-Host "`n== 6. ffprobe =="
ffprobe -v error -show_entries stream=codec_type,codec_name,profile,pix_fmt,width,height,r_frame_rate,color_space,sample_rate,channels,duration -of compact test/smoke.mp4
$v = ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,pix_fmt -of csv=p=0 test/smoke.mp4
$ErrorActionPreference = 'Continue'
$lufs = cmd /c "ffmpeg -hide_banner -nostats -i test/smoke.mp4 -map 0:a -af ebur128 -f null - 2>&1" | Select-String '^\s+I:' | Select-Object -Last 1
Write-Host "audio loudness in mp4 (ebur128): $("$lufs".Trim())"

$ok = $framesSame -and $shuffleOk -and ($v -eq 'h264,yuv420p')
Write-Host ("`nSMOKE TEST: {0}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }))
if (-not $ok) { exit 1 }
