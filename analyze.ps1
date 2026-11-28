$dir = "$env:TEMP\ai-chat-flaky"
$pairFails = 0
for ($i = 1; $i -le 10; $i++) {
    $f = "$dir\pair_$i.log"
    if (Test-Path $f) {
        $log = Get-Content $f -Raw
        if ($log -match 'fail\s+(\d+)') {
            $v = [int]$Matches[1]
            if ($v -gt 0) { $pairFails++ }
            "pair $i : fail=$v"
        } else {
            "pair $i : no fail line"
        }
    } else {
        "pair $i : MISSING"
    }
}
"pair files with fail>0: $pairFails / 10"