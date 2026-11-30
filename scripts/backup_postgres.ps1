<#
.SYNOPSIS
    Respaldo diario automático de PostgreSQL (agro_v2_postgres) con compresión GZip y retención de 30 días.
.EXAMPLE
    .\scripts\backup_postgres.ps1
    .\scripts\backup_postgres.ps1 -BackupDir "D:\Respaldos_AgroERP" -RetentionDays 45
#>
param(
    [string]$ContainerName = "agro_v2_postgres",
    [string]$BackupDir = "C:\dev\agro-erp-berries-v2\backups\postgres",
    [int]$RetentionDays = 30
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
}

$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$rawSql = Join-Path $BackupDir "agro_erp_v2_$timestamp.sql"
$gzFile = "$rawSql.gz"

Write-Host "[Backup] Iniciando respaldo de $ContainerName -> $gzFile ..."

# Ejecutar pg_dump dentro del contenedor usando las credenciales internas del propio contenedor
$dumpCmd = 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl'
docker exec $ContainerName sh -c $dumpCmd | Out-File -FilePath $rawSql -Encoding utf8

if (-not (Test-Path $rawSql) -or (Get-Item $rawSql).Length -lt 1024) {
    throw "El archivo de respaldo resultó vacío o demasiado pequeño: $rawSql"
}

# Comprimir a .sql.gz usando .NET GZipStream
$inStream = [System.IO.File]::OpenRead($rawSql)
$outStream = [System.IO.File]::Create($gzFile)
$gzip = New-Object System.IO.Compression.GZipStream($outStream, [System.IO.Compression.CompressionMode]::Compress)
try {
    $inStream.CopyTo($gzip)
} finally {
    $gzip.Dispose()
    $outStream.Dispose()
    $inStream.Dispose()
}

Remove-Item $rawSql -Force

$sizeKb = [Math]::Round((Get-Item $gzFile).Length / 1KB, 1)
Write-Host "[Backup] OK: $gzFile ($sizeKb KB)"

# Limpiar respaldos más antiguos que RetentionDays
$cutoff = (Get-Date).AddDays(-$RetentionDays)
$expired = Get-ChildItem -Path $BackupDir -Filter "agro_erp_v2_*.sql.gz" | Where-Object { $_.LastWriteTime -lt $cutoff }
foreach ($f in $expired) {
    Remove-Item $f.FullName -Force
    Write-Host "[Backup] Purgado antiguo: $($f.Name)"
}
