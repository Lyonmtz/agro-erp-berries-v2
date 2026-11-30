<#
.SYNOPSIS
    Registra una tarea programada de Windows para respaldar PostgreSQL todos los días a las 22:30.
    Ejecutar en PowerShell (idealmente como Administrador).
#>
param(
    [string]$Hora = "22:30",
    [string]$ScriptPath = "C:\dev\agro-erp-berries-v2\scripts\backup_postgres.ps1"
)

$ErrorActionPreference = "Stop"
$TaskName = "AgroERP_Berries_Backup_Diario_Postgres"

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptPath`""
$trigger = New-ScheduledTaskTrigger -Daily -At $Hora
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Respaldo diario automático de PostgreSQL para Agro ERP Berries v2 (retención 30 días)." -Force
Write-Host "[OK] Tarea programada '$TaskName' instalada todos los días a las $Hora."
