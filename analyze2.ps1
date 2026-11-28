$dir = "$env:TEMP\ai-chat-flaky"
for ($i = 1; $i -le 10; $i++) {
    $f = "$dir\full_$i.log"
    if (Test-Path $f) {
        $log = Get-Content $f -Raw
        if ($log -match 'fail\s+(\d+)') {
            $v = [int]$Matches[1]
            if ($v -gt 0) {
                # find the failing test line
                $lines = $log -split "`n"
                foreach ($line in $lines) {
                    if ($line -like "*✖*") { "full $i : $line"; break }
                }
            } else {
                "full $i : pass"
            }
        } else {
            "full $i : no fail line"
        }
    } else {
        "full $i : MISSING"
    }
}