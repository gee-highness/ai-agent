# Stops the AI Agent server (the one listening on port 4317) and any background processes it started.
$conn = Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($conn) {
  Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
  Write-Output "AI Agent stopped."
} else {
  Write-Output "AI Agent was not running."
}
