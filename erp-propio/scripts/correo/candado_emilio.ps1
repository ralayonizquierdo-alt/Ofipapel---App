# Candado de Exchange para E-milio (4/12/2026).
# Deja que la app de lectura de E-milio ("ERP Ofipapel - lectura compras") lea SOLO compras@ y ofipapelsl@ (Gerencia).
# 1) Mira si ya hay candado. 2) Si no, lo pone (pide confirmación). 3) Comprueba que E-milio sigue leyendo los dos buzones.
# Se ejecuta en un PC con Windows, con una cuenta de administrador de Microsoft 365. No guarda ninguna clave.
#   Solo diagnóstico:      .\candado_emilio.ps1 -SoloMirar
#   Volver a probar luego: .\candado_emilio.ps1 -SoloProbar

param([switch]$SoloMirar, [switch]$SoloProbar)
$ErrorActionPreference = 'Stop'

$Permitidos = @('compras@ofipapelsl.com', 'ofipapelsl@ofipapelsl.com')
$Grupo      = 'erp-lectura-compras@ofipapelsl.com'
$Emilio     = 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-proveedores'

function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Mal($t)   { Write-Host "  MAL $t" -ForegroundColor Red }
function Aviso($t) { Write-Host "  ··  $t" -ForegroundColor Yellow }

function Probar-Emilio {
  Write-Host "`nProbando E-milio de verdad (una pasada por los buzones)..." -ForegroundColor Cyan
  try {
    $r = Invoke-RestMethod -Method Post -Uri $Emilio -ContentType 'application/json' -Body '{}' -TimeoutSec 150
    if ($r.ok) { Ok "E-milio lee compras@ y Gerencia ($($r.procesados) documentos nuevos)." }
    else       { Mal "E-milio NO puede leer: $($r.error)" }
    return [bool]$r.ok
  } catch { Mal "No contesta E-milio: $($_.Exception.Message)"; return $false }
}

if ($SoloProbar) { Probar-Emilio | Out-Null; return }

# --- Conexión ---------------------------------------------------------------------------------------------------
if (-not (Get-Module -ListAvailable ExchangeOnlineManagement)) {
  Write-Host 'Instalando el módulo de Exchange Online (solo la primera vez)...'
  Install-Module ExchangeOnlineManagement -Scope CurrentUser -Force -AllowClobber
}
Import-Module ExchangeOnlineManagement
Connect-ExchangeOnline -ShowBanner:$false

$AppId = (Read-Host 'Pega el "Id. de aplicación (cliente)" de "ERP Ofipapel - lectura compras" (entra.microsoft.com > Registros de aplicaciones)').Trim()
if ($AppId -notmatch '^[0-9a-fA-F-]{36}$') { Mal 'Eso no parece un Id. de aplicación (36 caracteres con guiones).'; return }

# --- 1) ¿Hay candado hoy? ---------------------------------------------------------------------------------------
Write-Host "`n1) Estado actual" -ForegroundColor Cyan
$politicas = @(Get-ApplicationAccessPolicy | Where-Object { $_.AppId -eq $AppId })
if ($politicas) { $politicas | ForEach-Object { Ok "Política de acceso: $($_.AccessRight) sobre $($_.ScopeName)" } }
else            { Aviso 'No hay política de acceso para esta app.' }

try {
  $sp = Get-ServicePrincipal | Where-Object { $_.AppId -eq $AppId }
  if ($sp) {
    $rbac = @(Get-ManagementRoleAssignment -RoleAssigneeType ServicePrincipal | Where-Object { $_.RoleAssigneeName -eq $sp.Identity -or $_.App -eq $sp.Identity })
    if ($rbac) { $rbac | ForEach-Object { Aviso "RBAC para aplicaciones: $($_.Role) (ámbito: $($_.CustomResourceScope))" } }
  } else { Aviso 'Sin RBAC para aplicaciones (normal: el candado es la política de acceso).' }
} catch { Aviso "No he podido mirar el RBAC para aplicaciones: $($_.Exception.Message)" }

$control = Get-Mailbox -RecipientTypeDetails UserMailbox -ResultSize 200 | Where-Object { $Permitidos -notcontains $_.PrimarySmtpAddress.ToString().ToLower() } | Select-Object -First 1
function Test-Buzon($b) { (Test-ApplicationAccessPolicy -Identity $b -AppId $AppId).AccessCheckResult }
$estado = @{}
foreach ($b in $Permitidos + @($control.PrimarySmtpAddress.ToString())) { $estado[$b] = Test-Buzon $b }
foreach ($b in $Permitidos) { if ($estado[$b] -eq 'Granted') { Ok "$b -> puede leer" } else { Mal "$b -> NO puede leer ($($estado[$b]))" } }
$ctrl = $control.PrimarySmtpAddress.ToString()
$hayCandado = $estado[$ctrl] -eq 'Denied'
if ($hayCandado) { Ok "$ctrl (buzón de control) -> bloqueado: el candado está puesto." }
else             { Mal "$ctrl (buzón de control) -> la app PUEDE leerlo: no hay candado, lee todos los buzones." }

if ($SoloMirar) { Disconnect-ExchangeOnline -Confirm:$false; return }

# --- 2) Poner el candado ----------------------------------------------------------------------------------------
$todoBien = $hayCandado -and ($Permitidos | ForEach-Object { $estado[$_] -eq 'Granted' }) -notcontains $false
if ($todoBien) {
  Write-Host "`n2) Ya está bien puesto: no hay nada que cambiar." -ForegroundColor Cyan
} else {
  Write-Host "`n2) Poner el candado: la app solo podrá leer $($Permitidos -join ' y ')." -ForegroundColor Cyan
  if ((Read-Host '¿Lo pongo? (S/N)') -notmatch '^[sS]') { Aviso 'No se ha cambiado nada.'; Disconnect-ExchangeOnline -Confirm:$false; return }

  $g = Get-DistributionGroup -Identity $Grupo -ErrorAction SilentlyContinue
  if (-not $g) {
    $g = New-DistributionGroup -Name 'erp-lectura-compras' -PrimarySmtpAddress $Grupo -Type Security -Members $Permitidos
    Set-DistributionGroup -Identity $Grupo -HiddenFromAddressListsEnabled $true
    Ok "Grupo $Grupo creado."
  }
  $miembros = @(Get-DistributionGroupMember -Identity $Grupo | ForEach-Object { $_.PrimarySmtpAddress.ToString().ToLower() })
  foreach ($b in $Permitidos) { if ($miembros -notcontains $b) { Add-DistributionGroupMember -Identity $Grupo -Member $b; Ok "$b añadido al grupo." } }
  $sobran = $miembros | Where-Object { $Permitidos -notcontains $_ }
  if ($sobran) { Aviso "En el grupo hay más buzones que E-milio también podrá leer: $($sobran -join ', ')" }

  if (-not ($politicas | Where-Object { $_.AccessRight -eq 'RestrictAccess' })) {
    New-ApplicationAccessPolicy -AppId $AppId -PolicyScopeGroupId $Grupo -AccessRight RestrictAccess -Description 'E-milio solo lee compras y Gerencia' | Out-Null
    Ok 'Política de acceso creada.'
  }
  foreach ($b in $Permitidos + @($ctrl)) { $estado[$b] = Test-Buzon $b }
  foreach ($b in $Permitidos) { if ($estado[$b] -eq 'Granted') { Ok "$b -> puede leer" } else { Mal "$b -> NO puede leer ($($estado[$b]))" } }
  if ($estado[$ctrl] -eq 'Denied') { Ok "$ctrl -> bloqueado." } else { Mal "$ctrl -> sigue pudiendo leerlo." }
}

# --- 3) Prueba real ---------------------------------------------------------------------------------------------
Disconnect-ExchangeOnline -Confirm:$false
$bien = Probar-Emilio
if (-not $todoBien) {
  Aviso 'Microsoft tarda hasta 1 hora en aplicar el candado. Dentro de una hora, vuelve a probar con:'
  Write-Host '      .\candado_emilio.ps1 -SoloProbar'
}
if (-not $bien) { Aviso 'Si sale "ErrorAccessDenied" en un buzón: no está en el grupo erp-lectura-compras. Quita la política con Remove-ApplicationAccessPolicy si hay que dar marcha atrás.' }
