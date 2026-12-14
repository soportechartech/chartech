# Herramientas de CharTech para Windows (las usan los archivos .bat)
param([string]$Action, [int]$Port = 3000)
$root = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $root 'public\img\favicon.ico'
$sh = New-Object -ComObject WScript.Shell
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'CharTech.lnk'

switch ($Action) {
  'enable' {
    $s = $sh.CreateShortcut($startupLnk)
    $s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $s.Arguments = '"' + (Join-Path $PSScriptRoot 'iniciar-oculto.vbs') + '"'
    $s.WorkingDirectory = $root
    $s.IconLocation = $icon
    $s.Save()
    Write-Host ''
    Write-Host ' Inicio automatico ACTIVADO: CharTech va a arrancar solo (sin ventanas) cada vez que inicies sesion en Windows.'
  }
  'disable' {
    if (Test-Path $startupLnk) { Remove-Item $startupLnk -Force }
    Write-Host ''
    Write-Host ' Inicio automatico DESACTIVADO.'
  }
  'desktop' {
    $desk = [Environment]::GetFolderPath('Desktop')
    $s = $sh.CreateShortcut((Join-Path $desk 'CharTech.lnk'))
    $s.TargetPath = Join-Path $root 'INICIAR CharTech.bat'
    $s.WorkingDirectory = $root
    $s.IconLocation = $icon
    $s.WindowStyle = 7
    $s.Description = 'Abrir CharTech'
    $s.Save()
    Write-Host ' Acceso directo "CharTech" creado en el Escritorio.'
  }
  'stop' {
    New-Item -ItemType File -Force -Path (Join-Path $root 'data\.detener') | Out-Null
    $procs = Get-CimInstance Win32_Process | Where-Object {
      $_.CommandLine -and $_.CommandLine -like "*$root*" -and (
        $_.CommandLine -like '*servidor.bat*' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.js*')
      )
    }
    foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
    Remove-Item (Join-Path $root 'data\.detener') -Force -ErrorAction SilentlyContinue
    Write-Host ' CharTech detenido.'
  }
  'firewall' {
    Get-NetFirewallRule -DisplayName 'CharTech' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName 'CharTech' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Private,Domain | Out-Null
    Write-Host ''
    Write-Host " Listo: los celulares y PCs de tu red (WiFi del local) ya pueden entrar a CharTech por el puerto $Port."
    Write-Host ' Importante: la red WiFi de Windows tiene que estar marcada como "Privada".'
    $ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress
    foreach ($ip in $ips) { Write-Host " Desde el celular abri:  http://$($ip):$Port" }
  }
  default { Write-Host 'Uso: herramientas.ps1 -Action enable|disable|desktop|stop|firewall' }
}
