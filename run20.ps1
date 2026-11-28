$dir = "$env:TEMP\ai-chat-flaky\phase3"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
for ($i = 1; $i -le 20; $i++) {
    $f = "$dir\full_$i.log"
    cmd /c "cd C:\Users\Administrator\Desktop\ai-chat && npm test > $f 2>&1"
    $log = Get-Content $f -Raw
    if ($log -match 'fail\s+(\d+)') { $v = [int]$Matches[1] } else { $v = -1 }
    if ($log -match 'pass\s+(\d+)') { $p = [int]$Matches[1] } else { $p = -1 }
    "run $i : pass=$p fail=$v"
}