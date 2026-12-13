# Démarrage automatique de MyPinMap sous Windows (au démarrage de l'ordinateur, même sans session ouverte).
# À lancer dans PowerShell « en tant qu'administrateur », depuis le dossier du projet :
#   powershell -ExecutionPolicy Bypass -File scripts\maison\windows-installer.ps1
# Pour retirer : Unregister-ScheduledTask -TaskName MyPinMap -Confirm:$false
$ErrorActionPreference = 'Stop'
$projet = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js est introuvable. Installez Node.js 22 LTS depuis https://nodejs.org puis relancez ce script." }
$cmd = Join-Path $projet 'scripts\maison\windows-demarrer.cmd'

# La tâche tourne sous le compte SYSTEM : on lui transmet le chemin complet de node.exe
$action    = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"`"$cmd`" `"$node`"`"" -WorkingDirectory $projet
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
               -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName 'MyPinMap' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'MyPinMap'
Start-Sleep -Seconds 3
try {
  $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3000/api/session' -TimeoutSec 5
  Write-Host "MyPinMap tourne : http://localhost:3000 (journal : $projet\data\serveur.log)" -ForegroundColor Green
} catch {
  Write-Host "La tâche est installée mais le serveur ne répond pas encore. Consultez $projet\data\serveur.log" -ForegroundColor Yellow
}
Write-Host "Pensez à empêcher la mise en veille : Paramètres > Système > Alimentation > Mise en veille : Jamais (sur secteur)."
