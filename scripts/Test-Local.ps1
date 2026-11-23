param([string]$BaseUrl = 'http://localhost:18080')
$ErrorActionPreference = 'Stop'
$base = $BaseUrl.TrimEnd('/')
$health = Invoke-RestMethod "$base/api/health/"
if ($health.status -ne 'ok') { throw 'Health check failed.' }
$page = Invoke-WebRequest $base
if ($page.Content -notmatch 'id="root"') { throw 'React index not served.' }

$suffix = [guid]::NewGuid().ToString('N')
$sessions = @()
$usernames = @("owner-$suffix", "member-$suffix")
function Invoke-ChatApi($Session, $Path, $Payload) {
    $csrf = $Session.Cookies.GetCookies([uri]$base)['csrftoken'].Value
    Invoke-RestMethod "$base/api$Path" -Method Post -WebSession $Session -ContentType 'application/json' -Headers @{'X-CSRFToken' = $csrf; Origin = $base} -Body ($Payload | ConvertTo-Json -Compress)
}
foreach ($username in $usernames) {
    $null = Invoke-RestMethod "$base/api/auth/session/" -SessionVariable authSession
    $password = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) + '!aA7'
    $null = Invoke-ChatApi $authSession '/auth/register/' @{username = $username; email = "$username@example.com"; password = $password; confirmPassword = $password}
    $sessions += $authSession
}
$created = Invoke-ChatApi $sessions[0] '/rooms/' @{name = "Smoke $suffix"}
$room = $created.id
$null = Invoke-ChatApi $sessions[0] "/rooms/$room/members/" @{username = $usernames[1]}
$memberRooms = Invoke-RestMethod "$base/api/rooms/" -WebSession $sessions[1]
if ($room -notin $memberRooms.id) { throw 'Invited member cannot see room.' }
$wsUrl = $base -replace '^http', 'ws'
$clients = @([System.Net.WebSockets.ClientWebSocket]::new(), [System.Net.WebSockets.ClientWebSocket]::new())
$timeout = [System.Threading.CancellationTokenSource]::new(20000)
try {
    for ($index = 0; $index -lt $clients.Count; $index++) {
        $client = $clients[$index]
        $client.Options.Cookies = $sessions[$index].Cookies
        $client.Options.SetRequestHeader('Origin', $base)
        $null = $client.ConnectAsync([uri]"$wsUrl/ws/chat/$room/", $timeout.Token).GetAwaiter().GetResult()
    }
    $payload = @{ username = 'Smoke test'; content = 'Hello through Nginx + Redis + PostgreSQL' } | ConvertTo-Json -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    $null = $clients[0].SendAsync([ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $timeout.Token).GetAwaiter().GetResult()
    $received = @()
    foreach ($client in $clients) {
        $buffer = [byte[]]::new(8192)
        $stream = [System.IO.MemoryStream]::new()
        try {
            do {
                $frame = $client.ReceiveAsync([ArraySegment[byte]]::new($buffer), $timeout.Token).GetAwaiter().GetResult()
                if ($frame.MessageType -ne [System.Net.WebSockets.WebSocketMessageType]::Text) { throw 'Unexpected WebSocket frame.' }
                $stream.Write($buffer, 0, $frame.Count)
            } until ($frame.EndOfMessage)
            $received += ([Text.Encoding]::UTF8.GetString($stream.ToArray()) | ConvertFrom-Json)
        } finally { $stream.Dispose() }
    }
    if (!$received[0].id -or $received[0].id -ne $received[1].id) { throw 'Broadcast did not reach both clients.' }
    if ($received[0].username -ne $usernames[0]) { throw 'Sender identity is not verified.' }
    if ($received[0].content -ne 'Hello through Nginx + Redis + PostgreSQL') { throw 'Unexpected message.' }
    $history = @(Invoke-RestMethod "$base/api/rooms/$room/messages/" -WebSession $sessions[1])
    if ($history.Count -ne 1 -or $history[0].id -ne $received[0].id) { throw 'Message missing from REST history.' }
    Write-Output "PASS: registration, CSRF, private room, add member, two authenticated WebSockets and history. Test accounts and room $room are kept."
} finally {
    foreach ($client in $clients) { $client.Dispose() }
    $timeout.Dispose()
    foreach ($authSession in $sessions) { $null = Invoke-ChatApi $authSession '/auth/logout/' @{} }
}
